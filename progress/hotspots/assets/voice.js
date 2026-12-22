/* HK狼人殺 — WebRTC mesh voice (Group A).
   window.HKVoice: start() / stop() / setMuted(bool) / toggleMute() /
   isMuted() / onSpeaking(fn). Signalling rides HKServer voice relay;
   ICE servers 入房後先派（2026-12-17 第二批）：room_joined.iceServers
   或 {type:'ice_servers'}，welcome 冇 ice 唔當 error（舊 server
   welcome 帶 ice 仍兼容）。Mesh = one peer connection per seat,
   fine for 6–12 players on audio only. Lower seat number offers.
   Honest failure: no server / no mic permission -> start() resolves
   {ok:false, reason} and nothing pretends to be on mic. */
(function () {
  "use strict";
  var stream = null;
  var peers = {}; // seat -> RTCPeerConnection
  var audios = {}; // seat -> <audio>
  var muted = true;
  var micAllowed = true; // 控麥: server policy (host mute / speech order / night)
  var speakingFns = [];
  var muteFns = [];
  var analyser = null, rafId = null, lastSpeaking = false;
  var audioCtx = null; /* ninefix57-C: 重用/關閉，唔好每局開一個唔關（瀏覽器有上限） */
  var started = false;
  var startPromise = null; // B6: start 並發鎖
  var startGen = 0; // ninefix47: stop() 令進行中嘅 start 失效，唔好復活
  var pendingSignals = []; // B1: 未 start 前到嘅 offer/ready/ice 唔掉棄，start 後重播
  var pendingIce = {};
  /* ICE（入房後接收）：iceServers=null 代表未收到 server 派嘅清單，
     建立 PeerConnection 前用最新一份；一直未收到就用 STUN 後備，
     唔扮 TURN 已接通。 */
  var iceServers = null;
  var iceWaiters = [];
  /* ninefix57-C: server 派嘅 ICE 清單消毒，壞條目唔好令 RTCPeerConnection throw 死 peer。 */
  function sanitizeIce57(list) {
    if (!Array.isArray(list)) return null;
    var out = [];
    list.slice(0, 8).forEach(function (x) {
      if (!x || typeof x !== "object") return;
      var urls = null;
      if (typeof x.urls === "string" && x.urls && x.urls.length <= 512) urls = x.urls;
      else if (Array.isArray(x.urls)) {
        urls = x.urls.filter(function (u) { return typeof u === "string" && u && u.length <= 512; }).slice(0, 4);
        if (!urls.length) urls = null;
      }
      if (!urls) return;
      var e = { urls: urls };
      if (typeof x.username === "string" && x.username.length <= 256) e.username = x.username;
      if (typeof x.credential === "string" && x.credential.length <= 256) e.credential = x.credential;
      out.push(e);
    });
    return out.length ? out : null;
  }
  function setIceServers(list) {
    list = sanitizeIce57(list); /* ninefix57-C */
    if (!list) return false;
    iceServers = list;
    var w = iceWaiters; iceWaiters = [];
    w.forEach(function (fn) { try { fn(list); } catch (e) {} });
    return true;
  }
  function currentIceServers() {
    if (iceServers) return iceServers;
    if (window.HKServer && HKServer.iceServers) {
      var fromClient = sanitizeIce57(HKServer.iceServers()); /* ninefix57-C */
      if (fromClient) return fromClient;
    }
    return [{ urls: "stun:stun.l.google.com:19302" }];
  }
  function waitIce(ms) {
    if (iceServers) return Promise.resolve(true);
    /* 舊 server welcome 帶 TURN 時 server-client 已存低，唔使再等 */
    var fromClient = window.HKServer && HKServer.iceServers &&
      sanitizeIce57(HKServer.iceServers()); /* ninefix57-C */
    if (Array.isArray(fromClient) && fromClient.some(function (x) {
      return String(x && x.urls || "").indexOf("turn") === 0;
    })) { iceServers = fromClient; return Promise.resolve(true); }
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(false); } }, ms);
      iceWaiters.push(function () {
        if (!done) { done = true; clearTimeout(timer); resolve(true); }
      });
    });
  }
  /* 遠端靜音過濾：hk-muted-players [{id,name,ts}]，座位身份由
     room_state players 對（playerId/id/userId 穩定 ID 優先，名做後備）。
     被靜音座位 audio volume=0+muted，解除即恢復。 */
  function mutedList() {
    try {
      var list = JSON.parse(localStorage.getItem("hk-muted-players") || "[]");
      /* ninefix57-C: null 行唔好令 isSeatMuted throw */
      return Array.isArray(list) ? list.filter(function (m) { return m && typeof m === "object"; }).slice(0, 100) : []; /* ninefix62-B 靜音名單封100，唔好每座位parse巨檔 */
    } catch (e) { return []; }
  }
  function seatPlayer(seat) {
    var st = window.HKServer && HKServer.lastState && HKServer.lastState();
    if (!st || !Array.isArray(st.players)) return null;
    return st.players.filter(function (p) { /* ninefix57-C */
      return p && typeof p === "object" && p.seat === Number(seat); })[0] || null;
  }
  /* 穩定 ID 優先（第三批）：room_state players 帶 playerId/id 就用佢對
     hk-muted-players 條目 id，同名唔同 id 唔誤傷；server 未派 id 或
     舊條目 id=name，先退回用名對（限制：無 id 時同名仍會一齊靜音）。 */
  function muteEntryMatches(m, id, name) {
    if (!m || typeof m !== "object") return false; /* ninefix57-C */
    if (id && m.id === id) return true;
    if (id && m.id && m.id !== m.name) return false;
    return !!(name && (m.name === name || m.id === name));
  }
  function isSeatMuted(seat) {
    var p = seatPlayer(seat);
    if (!p) return false;
    var id = p.playerId || p.id || p.userId || "";
    return mutedList().some(function (m) { return muteEntryMatches(m, id, p.name); });
  }
  function applyRemoteMute() {
    Object.keys(audios).forEach(function (seat) {
      var a = audios[seat], m = isSeatMuted(seat);
      a.muted = m;
      a.volume = m ? 0 : 1;
    });
  }

  function mySeat() {
    var r = window.HKServer && HKServer.room();
    return r ? r.seat : null;
  }
  /* 有效開咪（已 start＋用戶 unmute＋控麥容許）即通知 BGM duck 到近靜音，
     關咪／控麥禁咪／stop 先恢復；唔依賴 RMS 語音偵測或 STT。 */
  function emitMicOpen() {
    try {
      window.dispatchEvent(new CustomEvent("hk-mic-open",
        { detail: { open: !!(started && !muted && micAllowed), source: "mic" } }));
    } catch (e) {}
  }
  function notifySpeaking(seat, speaking) {
    speakingFns.slice().forEach(function (fn) { try { fn(seat, speaking); } catch (e) {} });
    try {
      window.dispatchEvent(new CustomEvent("hk-voice-speaking",
        { detail: { seat: seat, speaking: speaking } }));
    } catch (e) {}
  }
  function ensurePeer(seat) {
    if (peers[seat]) return peers[seat];
    var pc;
    try { pc = new RTCPeerConnection({ iceServers: currentIceServers() }); }
    catch (e) { return null; } /* ninefix57-C: 壞 ICE/瀏覽器拒絕唔好 throw 死事件處理 */
    peers[seat] = pc;
    if (stream) stream.getTracks().forEach(function (t) { pc.addTrack(t, stream); });
    pc.onicecandidate = function (e) {
      if (e.candidate) HKServer.voiceSignal("ice", seat, e.candidate);
    };
    pc.ontrack = function (e) {
      var a = audios[seat];
      if (!a) {
        a = document.createElement("audio");
        a.autoplay = true;
        a.playsInline = true;
        a.dataset.hkVoiceSeat = seat;
        document.body.appendChild(a);
        audios[seat] = a;
      }
      a.srcObject = e.streams[0];
      applyRemoteMute();
      a.play && a.play().catch(function () {});
    };
    pc.onconnectionstatechange = function () {
      if (["failed", "closed", "disconnected"].indexOf(pc.connectionState) !== -1) {
        // Keep the slot; a fresh offer from the peer rebuilds it.
      }
    };
    return pc;
  }
  function closePeer(seat) {
    if (peers[seat]) { try { peers[seat].close(); } catch (e) {} delete peers[seat]; }
    if (audios[seat]) { audios[seat].remove(); delete audios[seat]; }
  }
  function offerTo(seat) {
    var pc = ensurePeer(seat);
    if (!pc) return Promise.resolve(); /* ninefix57-C */
    return pc.createOffer()
      .then(function (o) { return pc.setLocalDescription(o); })
      .then(function () { HKServer.voiceSignal("offer", seat, pc.localDescription); })
      .catch(function () {});
  }
  var listening = false;
  function ensureListening() {
    if (listening || !window.HKServer) return;
    listening = true;
    HKServer.onEvent(onSignal);
  }
  function onSignal(ev) {
    if (!ev) return;
    /* ICE 入房後接收：兩個新形狀都 handle，welcome 舊形狀兼容；
       welcome 冇 iceServers 唔 error、唔清走已有清單。 */
    if (ev.type === "room_joined" || ev.type === "ice_servers" || ev.type === "welcome") {
      if (ev.iceServers) setIceServers(ev.iceServers);
      return;
    }
    if (ev.type === "room_state") { applyRemoteMute(); return; }
    if (ev.type === "reconnected") {
      /* ninefix47: WS 重連後語音要重新報到，唔係 peer 全部以為你仲喺度；
         已 failed/closed/disconnected 嘅 peer 清走，等對方 ready/offer 重建。 */
      if (started) {
        Object.keys(peers).forEach(function (seat) {
          var st = peers[seat] && peers[seat].connectionState;
          if (st === "failed" || st === "closed" || st === "disconnected") closePeer(seat);
        });
        HKServer.voiceSignal("ready", null, null, { muted: muted || !micAllowed });
        HKServer.voiceSignal("mute", null, null, { muted: muted || !micAllowed });
      }
      return;
    }
    if (ev.type !== "voice") return;
    /* ninefix57-C: fromSeat 只認 1–12 整數座位，999/2.5/字串 payload 唔開 peer、唔入發言燈 */
    if (!Number.isInteger(ev.fromSeat) || ev.fromSeat < 1 || ev.fromSeat > 12) return;
    if (!started && ev.kind !== "mute" && ev.kind !== "speaking") {
      /* B1: 跳頁後語音未重連好，offer/ready/ice 先排隊唔掉棄 */
      if (pendingSignals.length < 60) pendingSignals.push(ev);
      ensureListening();
      return;
    }
    var from = ev.fromSeat;
    if (from === mySeat()) return;
    if (ev.kind === "ready") {
      // Lower seat offers to avoid glare.
      if (mySeat() !== null && mySeat() < from) offerTo(from);
    } else if (ev.kind === "offer") {
      var pc = ensurePeer(from);
      if (!pc) return; /* ninefix57-C */
      pc.setRemoteDescription(ev.data)
        .then(function () {
          (pendingIce[from] || []).forEach(function (c) {
            pc.addIceCandidate(c).catch(function () {}); });
          delete pendingIce[from];
          return pc.createAnswer();
        })
        .then(function (a) { return pc.setLocalDescription(a); })
        .then(function () { HKServer.voiceSignal("answer", from, pc.localDescription); })
        .catch(function () {});
    } else if (ev.kind === "answer") {
      if (peers[from]) peers[from].setRemoteDescription(ev.data).then(function () {
        (pendingIce[from] || []).forEach(function (c) {
          peers[from].addIceCandidate(c).catch(function () {}); });
        delete pendingIce[from];
      }).catch(function () {});
    } else if (ev.kind === "ice") {
      if (!ev.data) return;
      if (peers[from] && peers[from].remoteDescription)
        peers[from].addIceCandidate(ev.data).catch(function () {});
      else { /* ninefix57-C: pending ICE 每座位封頂，flood 唔好食記憶體 */
        var q = pendingIce[from] = pendingIce[from] || [];
        if (q.length < 30) q.push(ev.data);
      }
    } else if (ev.kind === "leave") {
      closePeer(from);
    } else if (ev.kind === "speaking") {
      notifySpeaking(from, !!ev.speaking);
    } else if (ev.kind === "mute") {
      muteFns.slice().forEach(function (fn) { try { fn(from, !!ev.muted); } catch (e) {} });
    }
  }
  function watchSpeaking() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC || !stream) return;
      if (!audioCtx || audioCtx.state === "closed") audioCtx = new AC();
      var ctx = audioCtx;
      if (ctx.state === "suspended" && ctx.resume) ctx.resume().catch(function () {});
      var src = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      var data = new Uint8Array(analyser.frequencyBinCount);
      var tick = function () {
        if (!started) return;
        analyser.getByteTimeDomainData(data);
        var sum = 0;
        for (var i = 0; i < data.length; i++) { var v = (data[i] - 128) / 128; sum += v * v; }
        var rms = Math.sqrt(sum / data.length);
        var speaking = !muted && micAllowed && rms > 0.04;
        if (speaking !== lastSpeaking) {
          lastSpeaking = speaking;
          notifySpeaking(mySeat(), speaking);
          HKServer.voiceSignal("speaking", null, null, { speaking: speaking });
        }
        rafId = setTimeout(tick, 150);
      };
      tick();
    } catch (e) {}
  }

  ensureListening();
  window.addEventListener("hk-muted-changed", applyRemoteMute);
  window.addEventListener("storage", function (e) {
    if (e.key === "hk-muted-players") applyRemoteMute();
  });

  window.HKVoice = {
    start: function () {
      if (started) return Promise.resolve({ ok: true });
      if (startPromise) return startPromise; // B6 並發鎖：共用同一個 getUserMedia
      startPromise = window.HKVoice._startOnce().then(function (r) {
        startPromise = null; return r;
      }, function (e) { startPromise = null; throw e; });
      return startPromise;
    },
    _startOnce: function () {
      var myGen = ++startGen;
      if (!window.HKServer || !HKServer.isOnline() || !HKServer.room()) {
        return Promise.resolve({ ok: false, reason: "no_server_room",
          message: "語音未接通：未入伺服器房間（本機 Bot 房無真人語音）。" });
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia ||
          typeof RTCPeerConnection === "undefined") {
        return Promise.resolve({ ok: false, reason: "unsupported",
          message: "語音未接通：此瀏覽器不支援 WebRTC／麥克風。" });
      }
      /* 語音降噪開關（hk-settings denoise，預設開）接落 getUserMedia；
         之前 audio:true 完全冇讀設定，熄降噪無效（2026-12-15 語音測試） */
      var denoise = true;
      try { var _dn = JSON.parse(localStorage.getItem("hk-settings") || "{}").denoise; denoise = !(_dn === false || _dn === "false"); } catch (e) {} /* ninefix62-B 字串"false"照熄降噪 */
      /* 入咗房但 ICE 未到（新 protocol 入房後派）：等最多 1.5 秒，
         等唔到先用 STUN 後備開咪，結果標 iceFallback 誠實講明。 */
      return waitIce(1500).then(function (gotIce) {
        return navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: denoise, autoGainControl: true },
        video: false })
        .then(function (s) {
          if (myGen !== startGen) {
            /* ninefix47: start 期間已經 stop（離房/被踢），唔好復活語音 */
            try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
            return { ok: false, reason: "stopped",
              message: "語音未接通：已離開房間。" };
          }
          stream = s;
          started = true;
          muted = true;
          micAllowed = true; // B7: 清走上一頁/上一局 stale 控麥狀態，之後由 server policy 再套
          lastSpeaking = false;
          stream.getAudioTracks().forEach(function (t) { t.enabled = false; });
          ensureListening();
          HKServer.voiceSignal("ready", null, null, { muted: true });
          HKServer.voiceSignal("mute", null, null, { muted: true });
          watchSpeaking();
          /* B1: 重播跳頁期間排隊嘅 offer/ready/ice，聽者都接得返 */
          var queued = pendingSignals; pendingSignals = [];
          queued.forEach(function (ev) { try { onSignal(ev); } catch (e) {} });
          emitMicOpen(); /* start 後預設靜音：確保 BGM 唔留舊 duck */
          return { ok: true };
        })
        .catch(function (e) {
          return { ok: false, reason: "mic_denied",
            message: "語音未接通：麥克風權限被拒，未有開麥。" };
        }).then(function (r) {
          if (r && r.ok && !gotIce) r.iceFallback = true;
          return r;
        });
      });
    },
    stop: function () {
      startGen++; /* ninefix47: 進行中嘅 start（等 ICE/麥克風權限）即刻失效 */
      /* B8: stop 前通知 speaking=false，唔留假發言燈 */
      if (lastSpeaking) {
        lastSpeaking = false;
        notifySpeaking(mySeat(), false);
        if (window.HKServer && HKServer.isOnline())
          HKServer.voiceSignal("speaking", null, null, { speaking: false });
      }
      if (window.HKServer && HKServer.isOnline()) {
        HKServer.voiceSignal("mute", null, null, { muted: true });
        HKServer.voiceSignal("leave", null, null, {});
      }
      Object.keys(peers).forEach(function (s) { closePeer(s); });
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
      started = false;
      startPromise = null;
      pendingSignals = []; pendingIce = {};
      muted = true; micAllowed = true; // B7 reset stale 狀態
      try { if (window.HKStt) HKStt.stop(); } catch (e) {}
      if (rafId) clearTimeout(rafId);
      if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; analyser = null; } /* ninefix57-C */
      emitMicOpen(); /* stop＝關咪，BGM 恢復 */
    },
    setMuted: function (m) {
      muted = !!m;
      if ((muted || !micAllowed) && lastSpeaking) {
        lastSpeaking = false;
        notifySpeaking(mySeat(), false);
        if (window.HKServer && HKServer.isOnline() && started)
          HKServer.voiceSignal("speaking", null, null, { speaking: false });
      }
      var eff = muted || !micAllowed;
      if (stream) stream.getAudioTracks().forEach(function (t) { t.enabled = !eff; });
      if (window.HKServer && HKServer.isOnline()) {
        HKServer.voiceSignal("mute", null, null, { muted: eff });
      }
      /* 語音轉文字跟開咪：開咪發言即時辨識（只顯示俾自己），靜音即停 */
      try { if (window.HKStt) { if (!eff && started) HKStt.start(); else HKStt.stop(); } } catch (e) {}
      emitMicOpen(); /* unmute 即 duck，唔等講嘢／STT */
      return eff;
    },
    /* 控麥: allowed=false forces mic off even if user unmuted;
       restoring allowed re-enables only if user had unmuted. */
    setMicAllowed: function (allowed) {
      var next = !!allowed;
      if (next === micAllowed) { emitMicOpen(); return micAllowed; }
      micAllowed = next;
      var eff = muted || !micAllowed;
      if (stream) stream.getAudioTracks().forEach(function (t) { t.enabled = !eff; });
      try { if (window.HKStt) { if (!eff && started) HKStt.start(); else HKStt.stop(); } } catch (e) {}
      if (window.HKServer && HKServer.isOnline() && started) {
        HKServer.voiceSignal("mute", null, null, { muted: eff });
      }
      muteFns.slice().forEach(function (fn) {
        try { fn(mySeat(), eff); } catch (e) {} });
      emitMicOpen(); /* 控麥禁咪即恢復 BGM；解禁且用戶已 unmute 即再 duck */
      return micAllowed;
    },
    micAllowed: function () { return micAllowed; },
    userMuted: function () { return muted; },
    toggleMute: function () { return window.HKVoice.setMuted(!muted); },
    isMuted: function () { return muted || !micAllowed; },
    isMicOpen: function () { return !!(started && !muted && micAllowed); },
    isStarted: function () { return started; },
    onSpeaking: function (fn) { ensureListening(); speakingFns.push(fn); },
    onMute: function (fn) { ensureListening(); muteFns.push(fn); },
    peerSeats: function () { return Object.keys(peers).map(Number); },
    /* ICE 入房後接收（real-room 亦可轉交）＋遠端靜音過濾 */
    setIceServers: setIceServers,
    iceServers: function () { return iceServers; },
    currentIceServers: currentIceServers,
    refreshRemoteMute: applyRemoteMute,
    isSeatMuted: isSeatMuted,
    remoteMutedSeats: function () {
      return Object.keys(audios).filter(function (seat) { return audios[seat].muted; })
        .map(Number);
    },
    /* 入房預授權麥克風：大廳撳開始/開麥嗰下（用戶手勢）先攞權限，
       入局發言唔使先彈權限框卡住。真人房直接 start（靜音待命）；
       本機 Bot 房攞完權限即停 track，唔扮錄音/傳送。 */
    preauthorize: function () {
      if (started) return Promise.resolve({ ok: true });
      if (window.HKServer && HKServer.isOnline() && HKServer.room()) {
        return window.HKVoice.start();
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return Promise.resolve({ ok: false, reason: "unsupported",
          message: "此瀏覽器不支援麥克風。" });
      }
      var denoise = true;
      try { var _dn = JSON.parse(localStorage.getItem("hk-settings") || "{}").denoise; denoise = !(_dn === false || _dn === "false"); } catch (e) {} /* ninefix62-B 字串"false"照熄降噪 */
      return navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: denoise, autoGainControl: true },
        video: false })
        .then(function (s) {
          s.getTracks().forEach(function (tr) { tr.stop(); });
          return { ok: true, local: true };
        })
        .catch(function () {
          return { ok: false, reason: "mic_denied",
            message: "麥克風權限被拒，發言時開唔到咪，請去設定開返。" };
        });
    }
  };
})();

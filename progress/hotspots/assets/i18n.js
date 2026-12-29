/* HK狼人殺 — 顯示語言 core (ninefix27 拆載入,建基 live ninefix26 SW ninefix26)
   繁體中文(預設)/簡體中文/English。字典按語言拆檔 lazy load:
   zh-HK 只載本 core;zh-CN 另載 i18n-sc.js;en 另載 i18n-en.js。
   存 hk-ui-lang: zh-HK(預設繁) / zh-CN(簡) / en(英)。
   原文存 WeakMap,切換可即時來回唔使 reload;MutationObserver 跟動態內容同動態屬性（aria-label/title/placeholder/alt，ninefix30）。
   字典未到之前 tr() 原文直出,到步自動 apply() 全頁+派 hk-lang-change。
   圖片內烘字(牌匾/卡圖)唔會變,屬素材限制。 */
(function(){
"use strict";
if(window.HKI18n) return;
var KEY="hk-ui-lang";
function norm(v){ return v==="zh-CN"||v==="en" ? v : "zh-HK"; }
var lang="zh-HK";
try{ lang=norm(localStorage.getItem(KEY)); }catch(e){}
/* ninefix48-B: 無效 uilang（例 ?uilang=fr 嘅分享連結）唔可以洗走已存語言偏好；
   之前 norm() 跌返 zh-HK 仲寫入 localStorage，EN 用戶撳錯連結即刻變繁中。 */
try{ var q=new URLSearchParams(location.search).get("uilang");
  if(q==="zh-HK"||q==="zh-CN"||q==="en"){ lang=q; localStorage.setItem(KEY,lang); } }catch(e){}
/* ninefix44: html lang 即時同步(en/zh-CN/zh-HK),唔等apply;繁中值同靜態attr一致 */
function syncLang(){ try{ document.documentElement.lang=lang; }catch(e){} }
syncLang();
var SC=null,SC_PHRASE=null,EN=null,EN_KEYS=[],EN_BY_FIRST={},EN_CACHE=new Map();
var BASE=(function(){var c=document.currentScript;return c&&c.src?c.src.replace(/i18n\.js.*$/,""):"assets/";})();
/* ninefix46-B: SW CORE no longer preloads i18n-en.js (420KB) for zh users.
   EN users: once dictionary is adopted, warm the stable cache if missing so
   offline EN still works even when the first visit was not SW-controlled
   (runtime cache alone would miss that first fetch). HTTP cache makes the
   possible second fetch cheap; failures are silent. */
var _enWarmed=false;
function warmEnCache(){
  if(_enWarmed)return; _enWarmed=true;
  try{
    if(!window.caches||!/^https?:$/.test(location.protocol))return;
    var url=BASE+"i18n-en.js";
    caches.open("hk-cache-stable").then(function(c){
      return c.match(url).then(function(hit){ if(!hit)return c.add(url); });
    }).catch(function(){});
  }catch(e){}
}
function adopt(){
  var D=window.__HKI18nDicts||{};
  if(D["zh-CN"]&&!SC){ SC=D["zh-CN"].SC; SC_PHRASE=D["zh-CN"].SC_PHRASE; }
  if(D["en"]&&!EN){ EN=D["en"].EN; EN_KEYS=Object.keys(EN).sort(function(a,b){return b.length-a.length;});
    /* ninefix43: index keys by first code unit so toEN only tests keys that can
       possibly match; rank keeps the original longest-first order exactly. */
    EN_BY_FIRST={}; EN_KEYS.forEach(function(k,i){ var f=k[0]; (EN_BY_FIRST[f]||(EN_BY_FIRST[f]=[])).push([i,k]); }); warmEnCache(); }
}
function dictReady(v){ adopt(); return v==="zh-HK"||(v==="zh-CN"?!!SC:!!EN); }
var loading={};
function loadDict(v,cb){
  if(dictReady(v)){ if(cb)cb(true); return; }
  if(loading[v]){ loading[v].push(cb); return; }
  loading[v]=[cb];
  var sc=document.createElement("script");
  sc.src=BASE+(v==="en"?"i18n-en.js":"i18n-sc.js");
  sc.onload=function(){ var q=loading[v]; delete loading[v]; adopt(); apply(); watch(); unhide(); dispatch();
    q.forEach(function(f){ if(f)f(dictReady(v)); }); };
  sc.onerror=function(){
    /* ninefix48-B: 字典載入失敗自動重試一次（弱網/SW 暖 cache 未到），
       唔好成頁留繁中但 seg 顯示已揀 EN/簡中。 */
    if(!sc._retried){ sc._retried=true;
      setTimeout(function(){ var s2=document.createElement("script");
        s2.src=sc.src; s2.onload=sc.onload; s2.onerror=sc.onerror; s2._retried=true;
        (document.head||document.documentElement).appendChild(s2); },800);
      return; }
    var q=loading[v]; delete loading[v];
    q.forEach(function(f){ if(f)f(false); }); };
  (document.head||document.documentElement).appendChild(sc);
}
/* ninefix44: EN/簡體字典到步套用後即顯示(配合head提早載入隱藏;3秒保險仍在)。
   繁中從不隱藏,呢度唔郁。 */
function unhide(){ if(lang!=="zh-HK"&&dictReady(lang)&&document.documentElement.style.visibility==="hidden")
  document.documentElement.style.visibility=""; }
function dispatch(){ try{ window.dispatchEvent(new CustomEvent("hk-lang-change",{detail:{lang:lang}})); }catch(e){} }
function toSC(s){
  if(!SC) return s;
  for(var i=0;i<SC_PHRASE.length;i++) s=s.split(SC_PHRASE[i][0]).join(SC_PHRASE[i][1]);
  var out="";
  for(var j=0;j<s.length;j++){ var c=s[j]; out+=SC[c]||c; }
  return out;
}
function toEN(s){
  if(!EN) return s;
  var hit=EN_CACHE.get(s); if(hit!==undefined) return hit;
  var out=toENRaw(s);
  if(EN_CACHE.size>=8000) EN_CACHE.clear();
  EN_CACHE.set(s,out); return out;
}
function toENRaw(s){
  if(s.indexOf("\n")>=0) return s.split("\n").map(function(line){return toEN(line);}).join("\n");
  var lead=/^\s/.test(s)?" ":"", trail=/\s$/.test(s)?" ":"";
  var _t=s.trim(), _b=/^▪/.test(_t), _k=_t.replace(/^▪️?\s*/,"");
  if(_k&&EN[_k]!==undefined&&/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(_k)) return lead+(_b?"▪️ ":"")+EN[_k]+trail;
  s=s.replace(/共\s*(\d+)\s*板(?!子)/g," $1 boards total ")
     .replace(/第\s*(\d+)\s*夜/g," Night $1 ").replace(/第\s*(\d+)\s*[日天]/g," Day $1 ")
     .replace(/第\s*(\d+)\s*局/g," Game $1 ").replace(/第\s*(\d+)\s*輪/g," Round $1 ")
     .replace(/第\s*(\d+)\s*步/g," Step $1 ").replace(/第\s*(\d+)\s*名/g," No. $1 ")
     .replace(/第\s*(\d+)\s*張/g," Card $1 ").replace(/第\s*(\d+)\s*場/g," Game $1 ")
     .replace(/(\d+)號玩家/g," Player $1 ").replace(/(\d+)號位/g," Seat $1 ")
     .replace(/(^|[^\d.])(\d+)號/g,"$1 No. $2 ").replace(/(\d+)位房號/g," $1-digit room code ")
     .replace(/(^|[^\d.])(\d+)位(?!玩家|角色)/g,"$1 $2-digit ")
     .replace(/(^|[^\d.])(\d+)人(?![員們民])/g,"$1 $2 players ")
     .replace(/(^|[^\d.])(\d+)狼(?![人王美妃父女隊刀槍])/g,"$1 $2 Wolves ")
     .replace(/(^|[^\d.])(\d+)民(?![眾宿族])/g,"$1 $2 Villagers ")
     .replace(/(^|[^\d.])(\d+)神(?![職父隊民秘獸話])/g,"$1 $2 Gods ")
     .replace(/(^|[^\d.])(\d+)板(?!子)/g,"$1 $2 boards ")
     .replace(/(^|[^\d.])(\d+)分(?!鐘|類|析|配|別|開|頁|段)/g,"$1 $2 pts ")
     .replace(/(^|[^\d.])(\d+)票/g,"$1 $2 votes ").replace(/(^|[^\d.])(\d+)次/g,"$1 $2 times ")
     .replace(/(^|[^\d.])(\d+)場(?!景|次|外)/g,"$1 $2 games ")
     .replace(/人物(\d+)/g," Character $1 ").replace(/(\d{4})年(\d{1,2})月/g," $1-$2 ");
  /* ninefix43: candidate keys = groups whose first code unit occurs in s,
     processed in original rank order; chars introduced by a replacement add
     their groups (only ranks after the current key, as in the original scan,
     where earlier keys were already passed). Output is identical to scanning
     all EN_KEYS; verified by corpus diff in B/bench2.js. */
  var present=new Set(), cand=[];
  for(var j=0;j<s.length;j++){ var ch=s[j]; if(!present.has(ch)){ present.add(ch);
    var g=EN_BY_FIRST[ch]; if(g) for(var gi=0;gi<g.length;gi++) cand.push(g[gi]); } }
  cand.sort(function(a,b){return a[0]-b[0];});
  for(var i=0;i<cand.length;i++){ var rank=cand[i][0], k=cand[i][1];
    if(s.indexOf(k)>=0){ var ins=" "+EN[k]+" "; s=s.split(k).join(ins); var added=false;
      for(var j2=0;j2<ins.length;j2++){ var ch2=ins[j2]; if(!present.has(ch2)){ present.add(ch2);
        var g2=EN_BY_FIRST[ch2]; if(g2) for(var gi2=0;gi2<g2.length;gi2++) if(g2[gi2][0]>rank){ cand.push(g2[gi2]); added=true; } } }
      if(added){ var rest=cand.splice(i+1).sort(function(a,b){return a[0]-b[0];});
        for(var ri=0;ri<rest.length;ri++) cand.push(rest[ri]); } } }
  s=s.replace(/[ ]+/g," ")
     .replace(/ ([,.!?;:%）】」』])/g,"$1").replace(/([（【「『]) /g,"$1")
     .replace(/ ([，。：；！？、])/g,"$1").replace(/([，。：；！？、]) /g,"$1 ")
     .replace(/ \/ /g," / ").replace(/([A-Za-z]) ([’'])/g,"$1$2");
  s=s.replace(/^ +| +$/g,"");
  return lead+s+trail;
}
function tr(s){
  if(!s||lang==="zh-HK") return s;
  return lang==="zh-CN" ? toSC(s) : toEN(s);
}
var origText=new WeakMap(), origAttr=new WeakMap(), applying=false;
function skipNode(n){
  var p=n.parentNode;
  while(p&&p.nodeType===1){
    var t=p.tagName;
    if(t==="SCRIPT"||t==="STYLE"||t==="TEXTAREA"||t==="CODE") return true;
    if(p.hasAttribute&&p.hasAttribute("data-no-i18n")) return true;
    p=p.parentNode;
  }
  return false;
}
function doText(n){
  if(skipNode(n)) return;
  var cur=n.nodeValue;
  if(!cur||!/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(cur)&&!origText.has(n)) return;
  var rec=origText.get(n);
  if(rec===undefined){ rec={o:cur,last:cur}; origText.set(n,rec); }
  else if(cur!==rec.last){ rec.o=cur; }
  var next=tr(rec.o); rec.last=next;
  if(next!==cur) n.nodeValue=next;
}
var ATTRS=["placeholder","title","aria-label","alt"];
function doAttrs(el){
  if(!el.getAttribute||el.hasAttribute("data-no-i18n")) return;
  var store=origAttr.get(el); if(!store){ store={}; origAttr.set(el,store); }
  ATTRS.forEach(function(a){
    var cur=el.getAttribute(a); if(cur==null) return;
    if(store[a]===undefined){ if(!/[\u4e00-\u9fff]/.test(cur)) return; store[a]={o:cur,last:cur}; }
    else if(cur!==store[a].last) store[a].o=cur;
    var next=tr(store[a].o); store[a].last=next;
    if(next!==cur) el.setAttribute(a,next);
  });
}
function apply(root){
  if(applying) return; applying=true;
  try{
    syncLang();
    if(document.title){
      if(!apply._t){ apply._t=document.title; apply._last=document.title; }
      else if(document.title!==apply._last) apply._t=document.title;
      apply._last=tr(apply._t);
      if(document.title!==apply._last) document.title=apply._last;
    }
    root=root||document.body; if(!root){ return; }
    var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    var nodes=[],n;
    while((n=w.nextNode())) nodes.push(n);
    nodes.forEach(doText);
    if(root.querySelectorAll) root.querySelectorAll("[placeholder],[title],[aria-label],[alt]").forEach(doAttrs);
    if(root.nodeType===1) doAttrs(root);
  }finally{ applying=false; }
}
var obs=null,titleObs=null;
function watchTitle(){
  /* ninefix48-B: 動態改 title（例入房後改房號）之前無人觀察，
     EN/簡中頁會留繁中 title 直到下次切語言。 */
  if(titleObs||!window.MutationObserver) return;
  var t=document.querySelector("title"); if(!t) return;
  titleObs=new MutationObserver(function(){
    if(applying||lang==="zh-HK") return;
    if(document.title&&document.title!==apply._last) apply();
  });
  titleObs.observe(t,{childList:true,characterData:true,subtree:true});
}
function watch(){
  watchTitle();
  if(obs||!window.MutationObserver||!document.body) return;
  obs=new MutationObserver(function(muts){
    if(applying||lang==="zh-HK") return;
    muts.forEach(function(m){
      if(m.type==="attributes") { applying=true; try{doAttrs(m.target);}finally{applying=false;} }
      else if(m.type==="characterData") { applying=true; try{doText(m.target);}finally{applying=false;} }
      else m.addedNodes.forEach(function(nd){
        if(nd.nodeType===3){ applying=true; try{doText(nd);}finally{applying=false;} }
        else if(nd.nodeType===1) apply(nd);
      });
    });
  });
  obs.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:ATTRS});
}
function set(v){
  lang=norm(v); syncLang();
  try{ localStorage.setItem(KEY,lang); }catch(e){}
  if(!dictReady(lang)) loadDict(lang);
  apply(); watch(); dispatch();
  return lang;
}
window.HKI18n={get:function(){return lang;},set:set,t:tr,apply:apply,ready:function(cb){ loadDict(lang,cb); },dictReady:function(){ return dictReady(lang); },
  names:{"zh-HK":"繁體中文","zh-CN":"简体中文",en:"English"}};
/* ninefix62-E: EN layout out-of-bounds fixes (full-page sweep 2026-12-23, live ninefix61).
   EN text is wider than the zh design boxes: tabs fell off-screen (boards 12p tab x383-512,
   ranking Friends x343-455, roles Third Party x359-453), minigames title/reward/card-name/
   button text overflowed their frames, pet-dispatch titles+time ran past the card, etc.
   One EN-only style, scoped html[lang="en"] + page filename; zh-HK/zh-CN unchanged.
   Baked-in Chinese art (mode cards, plaque buttons) is an asset limit, not touched here. */
(function(){
  try{
    var page=(location.pathname.split("/").pop()||"index.html");
    var TAB="min-width:0!important;white-space:normal!important;line-height:1.05!important;letter-spacing:0!important;padding-left:2px!important;padding-right:2px!important;overflow:hidden!important;text-align:center!important";
    var CSS={
      "minigames.html":
        'html[lang="en"] .mg-head .std-title{max-width:56vw!important}'+
        'html[lang="en"] .mg-head .std-title>span{font-size:21px!important;letter-spacing:0!important;white-space:nowrap!important}'+
        'html[lang="en"] .mg-reward .rw-tx{left:26px!important;width:60px!important}'+
        'html[lang="en"] .mg-reward .rw-t{font-size:8.5px!important;white-space:normal!important;text-align:center!important;line-height:1.05!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .tabs .tab{'+TAB+';font-size:10px!important;padding-left:4px!important;padding-right:4px!important}'+ /* ninefix63-C */
        'html[lang="en"] .gname{font-size:18px!important;letter-spacing:0!important;white-space:normal!important;line-height:1.1!important}'+
        'html[lang="en"] .mpill{white-space:normal!important;text-align:center!important;line-height:1.1!important;height:auto!important;min-height:20px!important}'+
        'html[lang="en"] .desc{white-space:normal!important}'+
        'html[lang="en"] .game{height:auto!important;min-height:119px!important}'+'html[lang="en"] .g-in{height:auto!important}'+'html[lang="en"] .gtext{gap:4px!important}'+'html[lang="en"] .gbtn{width:auto!important;min-width:104px!important;max-width:100%!important;padding:0 10px 2px!important;font-size:12.5px!important;white-space:nowrap!important}',
      "boards.html":
        'html[lang="en"] #tabs button,html[lang="en"] #subtabs12 button{'+TAB+';font-size:11px!important}'+
        /* ninefix70-B: EN boards tab text touching frame edge (Third-Party Boards gap 4.6px @375) */
        'html[lang="en"] #phone #tabs button,html[lang="en"] #phone #subtabs12 button{font-size:10px!important;padding-left:6px!important;padding-right:6px!important}'+
        'html[lang="en"] .rowtext h2{font-size:15px!important}'+
        /* ninefix63-C: legend row back in ninefix62 (wolf-spirit Bot-gated); EN ran x-37..427 at 390, cut both sides */
        'html[lang="en"] #phone #modelLegend{flex-wrap:wrap!important;white-space:normal!important;padding:7px 14px 0!important;gap:4px 6px!important;font-size:10.5px!important;line-height:1.3!important}'+
        'html[lang="en"] #phone #modelLegend .modepill{font-size:10px!important;padding:0 6px!important;letter-spacing:0!important}',
      "ranking.html":
        'html[lang="en"] #rtabs button{'+TAB+';font-size:11px!important}'+
        'html[lang="en"] #phone .mebar .mn{font-size:13px!important;letter-spacing:0!important;left:24px!important}'+
        /* ninefix69-B: EN ranking tab text under side diamonds */
        'html[lang="en"] #rtabs button{padding-left:13px!important;padding-right:13px!important}', /* ninefix63-C: Unranked under avatar */
      "roles.html":
        /* ninefix63-C: 62E selector lost to #phone #ftabs button nowrap; EN tab labels were cut */
        'html[lang="en"] #phone #ftabs button{'+TAB+';font-size:10.5px!important;height:auto!important;min-height:34px!important;padding-top:2px!important;padding-bottom:2px!important;letter-spacing:0!important;text-indent:0!important}'+
        /* ninefix70-B: EN roles tab text touching pill edge (Werewolf gap 3.3px @375) */
        'html[lang="en"] #phone #ftabs button{font-size:9.5px!important;padding-left:5px!important;padding-right:5px!important}',
      "guild-search.html":
        'html[lang="en"] .tabs button{'+TAB+';font-size:11.5px!important}',
      "create-room.html":
        /* ninefix63-C: seg button specificity/font + taller seg for 2-line EN */
        'html[lang="en"] body #phone .seg{height:auto!important;min-height:42px!important}'+
        'html[lang="en"] body #phone .seg button{'+TAB+';font-size:11px!important}',
      "join-room.html":
        /* ninefix63-C: seg button specificity/font + taller seg for 2-line EN */
        'html[lang="en"] body #phone .seg{height:auto!important;min-height:42px!important}'+
        'html[lang="en"] body #phone .seg button{'+TAB+';font-size:11px!important}',
      "pet-dispatch.html":
        'html[lang="en"] .mrow1 h2{min-width:0!important;flex:1 1 auto!important;overflow:hidden!important;text-overflow:ellipsis!important;font-size:14px!important;letter-spacing:0!important}'+
        'html[lang="en"] .mrow1 .st.time{flex:none!important}'+
        'html[lang="en"] .rw i{white-space:normal!important;text-align:center!important;line-height:1.1!important}',
      "pet-breakthrough.html":
        'html[lang="en"] .mat .ml{white-space:normal!important;text-align:center!important;line-height:1.15!important;font-size:10.5px!important;max-width:104px!important}',
      "player-card.html":
        'html[lang="en"] .pc153-guild{max-width:148px!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important;box-sizing:border-box!important}',
      "tasks.html":
        'html[lang="en"] .signin .day .drw{white-space:normal!important;text-align:center!important;line-height:1.1!important;font-size:7.5px!important;transform:none!important;max-width:100%!important}'+
        /* ninefix63-C: EN reward lines spilled under the 76px sign-in cells */
        /* resume fix: 138px panel left reward text under the frame ornament (cand screenshot still cut);
           taller panel + double-ID drw (page #phone rule/font-boost kept 9.5px) */
        'html[lang="en"] #phone#phone .signpanel{height:auto!important;min-height:156px!important}'+
        'html[lang="en"] #phone .signin{padding-top:32px!important}'+
        'html[lang="en"] #phone .signin .day{height:102px!important}'+
        'html[lang="en"] #phone .signin .day .dicon{height:20px!important}'+
        'html[lang="en"] #phone#phone .signin .day .drw{font-size:8.5px!important;line-height:1.15!important}'+
        'html[lang="en"] #phone#phone .signin .day .ck{min-height:0!important;font-size:8.5px!important;line-height:1.2!important}'+
        'html[lang="en"] .task .tt{white-space:normal!important;line-height:1.2!important}',
      "settlement.html":
        'html[lang="en"] #phone .settabs button{'+TAB+';font-size:11px!important;height:auto!important;min-height:36px!important;padding-top:3px!important;padding-bottom:3px!important}'+ /* ninefix63-C */
        'html[lang="en"] .setbtn{padding:0 6px!important;min-width:0!important}'+
        'html[lang="en"] .setbtn span{font-size:12px!important;white-space:normal!important;text-align:center!important;line-height:1.1!important}',
      "profile-change.html":
        'html[lang="en"] #phone .tabs a,html[lang="en"] #phone .tabs button{font-size:8.5px!important;white-space:normal!important;line-height:1.05!important;overflow:hidden!important}',
      "profile-change-dynamic.html":
        'html[lang="en"] #phone .tabs a,html[lang="en"] #phone .tabs button{font-size:8.5px!important;white-space:normal!important;line-height:1.05!important;overflow:hidden!important}',
      "profile.html":
        'html[lang="en"] #phone .tabs a,html[lang="en"] #phone .tabs button{font-size:8.5px!important;white-space:normal!important;line-height:1.05!important;overflow:hidden!important}',
      "shop.html":
        'html[lang="en"] #phone .tabs button::after{font-size:9px!important;line-height:1.05!important;text-align:center!important;padding:0 1px!important;box-sizing:border-box!important}'+
        'html[lang="en"] .item .nm{font-size:12.5px!important;white-space:normal!important;line-height:1.15!important}',
      "shop-dynamic.html":
        'html[lang="en"] #phone .tabs button::after{font-size:9px!important;line-height:1.05!important;text-align:center!important;padding:0 1px!important;box-sizing:border-box!important}'+
        'html[lang="en"] .item .nm{font-size:12.5px!important;white-space:normal!important;line-height:1.15!important}',
      "shop-items.html":
        'html[lang="en"] .item .nm,html[lang="en"] .nm{font-size:12.5px!important;white-space:normal!important;line-height:1.15!important}',
      "guild.html":
        /* ninefix64-C: EN guild head cut at 375 (sw138>cw133) */
        'html[lang="en"] #phone #headName{font-size:17px!important;letter-spacing:0!important}',
      "pet-nest.html":
        /* ninefix64-C: EN Travel Journal / Pet Blind Box cut at right edge */
        'html[lang="en"] .nest-journal span{font-size:10px!important;letter-spacing:0!important;white-space:nowrap!important}'+
        'html[lang="en"] body #phone #view-room .nest-act-btn{font-size:11.5px!important;letter-spacing:0!important;gap:3px!important}'+
        'html[lang="en"] body #phone #view-room .nest-act-btn .nest-ic{width:15px!important;height:15px!important}',
      "lobby-6.html":
        'html[lang="en"] #row1Text,html[lang="en"] #row2Text{white-space:normal!important;line-height:1.1!important}'+
        /* ninefix64-C: EN lobby button text over button art edges */
        'html[lang="en"] #phone .lobbybtn{font-size:12px!important;letter-spacing:0!important;padding:0 14px!important}'+
        'html[lang="en"] #phone .sidebtn{font-size:9.5px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .cap{font-size:9px!important;letter-spacing:0!important}'+
        /* ninefix63-C: EN room line overlapped phase text in gamebar */
        'html[lang="en"] #phone .gamebar .room{left:38px!important;top:27px!important;font-size:9px!important;line-height:1.3!important;max-width:110px!important;white-space:normal!important}'+
        /* ninefix65-B: EN lobby centre text inside plaque, off sun badge */
        'html[lang="en"] #phone .gamebar .phase{left:141px!important;transform:none!important;top:38px!important;width:108px!important;min-width:0!important;height:auto!important;padding:0!important}'+
        'html[lang="en"] #phone .gamebar .phase #occCount{font-size:8px!important;letter-spacing:0!important;line-height:1.15!important;white-space:normal!important;text-align:center!important}'+
        /* ninefix66-merge: EN lobby system panel bottom text clipped on ornament + Change Board icon clipped at left edge (D regression) */
        'html[lang="en"] #phone .panel{padding-bottom:14px!important}'+
        'html[lang="en"] #phone .panel h2{font-size:11px!important;line-height:1.25!important;margin-top:10px!important}'+
        'html[lang="en"] #phone .panel .rows{padding:0 12px!important;margin-top:5px!important;max-height:none!important;overflow:visible!important}'+
        'html[lang="en"] #phone .panel .rows p{font-size:10px!important;line-height:1.35!important}'+
        'html[lang="en"] #phone .panel .sys,html[lang="en"] #phone #statusText{font-size:9.5px!important;line-height:1.35!important}'+
        'html[lang="en"] #phone .panel .divider{height:7px!important;margin-top:2px!important}'+
        'html[lang="en"] #phone .cap{width:auto!important;min-width:72px!important;padding:0 10px!important;box-sizing:border-box!important}'+
        'html[lang="en"] #phone .cap img{height:10px!important;flex:none!important}'+
        /* ninefix68-B: EN lobby system panel bottom text on ornament */
        'html[lang="en"] #phone .panel{height:auto!important;min-height:0!important;padding-bottom:26px!important}',
      "lobby-12.html":
        'html[lang="en"] #row1Text,html[lang="en"] #row2Text{white-space:normal!important;line-height:1.1!important}'+
        /* ninefix64-C: EN lobby button text over button art edges */
        'html[lang="en"] #phone .lobbybtn{font-size:12px!important;letter-spacing:0!important;padding:0 14px!important}'+
        'html[lang="en"] #phone .sidebtn{font-size:9.5px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .cap{font-size:9px!important;letter-spacing:0!important}'+
        /* ninefix63-C: EN room line overlapped phase text in gamebar */
        'html[lang="en"] #phone .gamebar .room{left:38px!important;top:27px!important;font-size:9px!important;line-height:1.3!important;max-width:110px!important;white-space:normal!important}'+
        /* ninefix65-B: EN lobby centre text inside plaque, off sun badge */
        'html[lang="en"] #phone .gamebar .phase{left:141px!important;transform:none!important;top:38px!important;width:108px!important;min-width:0!important;height:auto!important;padding:0!important}'+
        'html[lang="en"] #phone .gamebar .phase #occCount{font-size:8px!important;letter-spacing:0!important;line-height:1.15!important;white-space:normal!important;text-align:center!important}'+
        /* ninefix66-merge: EN lobby system panel bottom text clipped on ornament + Change Board icon clipped at left edge (D regression) */
        'html[lang="en"] #phone .panel{padding-bottom:14px!important}'+
        'html[lang="en"] #phone .panel h2{font-size:11px!important;line-height:1.25!important;margin-top:10px!important}'+
        'html[lang="en"] #phone .panel .rows{padding:0 12px!important;margin-top:5px!important;max-height:none!important;overflow:visible!important}'+
        'html[lang="en"] #phone .panel .rows p{font-size:10px!important;line-height:1.35!important}'+
        'html[lang="en"] #phone .panel .sys,html[lang="en"] #phone #statusText{font-size:9.5px!important;line-height:1.35!important}'+
        'html[lang="en"] #phone .panel .divider{height:7px!important;margin-top:2px!important}'+
        'html[lang="en"] #phone .cap{width:auto!important;min-width:72px!important;padding:0 10px!important;box-sizing:border-box!important}'+
        'html[lang="en"] #phone .cap img{height:10px!important;flex:none!important}'+
        /* ninefix68-B: EN lobby system panel bottom text on ornament */
        'html[lang="en"] #phone .panel{height:auto!important;min-height:0!important;padding-bottom:26px!important}',
      "lobby-fun.html":
        'html[lang="en"] #row1Text,html[lang="en"] #row2Text{white-space:normal!important;line-height:1.1!important}'+
        /* ninefix64-C: EN lobby button text over button art edges */
        'html[lang="en"] #phone .lobbybtn{font-size:12px!important;letter-spacing:0!important;padding:0 14px!important}'+
        'html[lang="en"] #phone .sidebtn{font-size:9.5px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .cap{font-size:9px!important;letter-spacing:0!important}'+
        /* ninefix63-C: EN room line overlapped phase text in gamebar */
        'html[lang="en"] #phone .gamebar .room{left:38px!important;top:27px!important;font-size:9px!important;line-height:1.3!important;max-width:110px!important;white-space:normal!important}'+
        /* ninefix65-B: EN lobby centre text inside plaque, off sun badge */
        'html[lang="en"] #phone .gamebar .phase{left:141px!important;transform:none!important;top:38px!important;width:108px!important;min-width:0!important;height:auto!important;padding:0!important}'+
        'html[lang="en"] #phone .gamebar .phase #occCount{font-size:8px!important;letter-spacing:0!important;line-height:1.15!important;white-space:normal!important;text-align:center!important}'+
        /* ninefix66-merge: EN lobby system panel bottom text clipped on ornament + Change Board icon clipped at left edge (D regression) */
        'html[lang="en"] #phone .panel{padding-bottom:14px!important}'+
        'html[lang="en"] #phone .panel h2{font-size:11px!important;line-height:1.25!important;margin-top:10px!important}'+
        'html[lang="en"] #phone .panel .rows{padding:0 12px!important;margin-top:5px!important;max-height:none!important;overflow:visible!important}'+
        'html[lang="en"] #phone .panel .rows p{font-size:10px!important;line-height:1.35!important}'+
        'html[lang="en"] #phone .panel .sys,html[lang="en"] #phone #statusText{font-size:9.5px!important;line-height:1.35!important}'+
        'html[lang="en"] #phone .panel .divider{height:7px!important;margin-top:2px!important}'+
        'html[lang="en"] #phone .cap{width:auto!important;min-width:72px!important;padding:0 10px!important;box-sizing:border-box!important}'+
        'html[lang="en"] #phone .cap img{height:10px!important;flex:none!important}'+
        /* ninefix68-B: EN lobby system panel bottom text on ornament */
        'html[lang="en"] #phone .panel{height:auto!important;min-height:0!important;padding-bottom:26px!important}',
      "hall-6.html":
        'html[lang="en"] .guidebar span{white-space:normal!important;line-height:1.1!important}'+
        /* ninefix67-B: EN hall 3rd Bot-room Join centre under sticky queue panel/Quick Match */
        'html[lang="en"] #phone main{padding-top:2px!important}'+
        'html[lang="en"] #phone .introcard{padding:6px 80px 6px 14px!important}'+
        'html[lang="en"] #phone .introcard h2{font-size:20px!important;line-height:1.15!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .sub,html[lang="en"] #phone .introcard .online{font-size:9.5px!important;line-height:1.25!important;margin-top:1px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .modeline{margin-top:3px!important;font-size:10.5px!important;line-height:1.3!important;max-width:262px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .modepill{font-size:10px!important;padding:1px 8px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .introart{width:64px!important;height:64px!important;right:6px!important;bottom:6px!important}'+
        'html[lang="en"] #phone .introcard .introart img{width:72px!important;height:72px!important;left:-2px!important;top:-4px!important}'+
        'html[lang="en"] #phone #hkRookieGuide{padding-top:4px!important;padding-bottom:4px!important;margin-top:3px!important}'+
        'html[lang="en"] #phone #hkRookieGuide button{min-height:28px!important;height:28px!important;padding:2px 12px!important;font-size:13px!important}'+
        'html[lang="en"] #phone .tutrow{min-height:34px!important;padding-top:4px!important;padding-bottom:4px!important;margin-top:3px!important}'+
        'html[lang="en"] #phone .seclabel{height:14px!important;margin:3px 0 2px!important}'+
        'html[lang="en"] #phone .seclabel span{font-size:12px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .roomrow{height:34px!important;min-height:34px!important;margin-bottom:3px!important}'+
        'html[lang="en"] #phone .roomrow .rinfo{font-size:13px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone #hkQueuePanel{padding:4px 8px!important;margin-bottom:3px!important}'+
        'html[lang="en"] #phone #hkQueuePanel button{min-height:32px!important;padding:4px 10px!important}'+
        'html[lang="en"] #phone #hkQueuePanel select{padding:4px 8px!important}'+
        'html[lang="en"] #phone #hkQueueStatus{font-size:10px!important;line-height:1.25!important;margin-top:2px!important;letter-spacing:0!important}',
      "hall-12.html":
        /* ninefix67-B: EN hall 3rd Bot-room Join centre under sticky queue panel/Quick Match */
        'html[lang="en"] #phone main{padding-top:2px!important}'+
        'html[lang="en"] #phone .introcard{padding:6px 80px 6px 14px!important}'+
        'html[lang="en"] #phone .introcard h2{font-size:20px!important;line-height:1.15!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .sub,html[lang="en"] #phone .introcard .online{font-size:9.5px!important;line-height:1.25!important;margin-top:1px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .modeline{margin-top:3px!important;font-size:10.5px!important;line-height:1.3!important;max-width:262px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .modepill{font-size:10px!important;padding:1px 8px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .introart{width:64px!important;height:64px!important;right:6px!important;bottom:6px!important}'+
        'html[lang="en"] #phone .introcard .introart img{width:72px!important;height:72px!important;left:-2px!important;top:-4px!important}'+
        'html[lang="en"] #phone #hkRookieGuide{padding-top:4px!important;padding-bottom:4px!important;margin-top:3px!important}'+
        'html[lang="en"] #phone #hkRookieGuide button{min-height:28px!important;height:28px!important;padding:2px 12px!important;font-size:13px!important}'+
        'html[lang="en"] #phone .tutrow{min-height:34px!important;padding-top:4px!important;padding-bottom:4px!important;margin-top:3px!important}'+
        'html[lang="en"] #phone .seclabel{height:14px!important;margin:3px 0 2px!important}'+
        'html[lang="en"] #phone .seclabel span{font-size:12px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .roomrow{height:34px!important;min-height:34px!important;margin-bottom:3px!important}'+
        'html[lang="en"] #phone .roomrow .rinfo{font-size:13px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone #hkQueuePanel{padding:4px 8px!important;margin-bottom:3px!important}'+
        'html[lang="en"] #phone #hkQueuePanel button{min-height:32px!important;padding:4px 10px!important}'+
        'html[lang="en"] #phone #hkQueuePanel select{padding:4px 8px!important}'+
        'html[lang="en"] #phone #hkQueueStatus{font-size:10px!important;line-height:1.25!important;margin-top:2px!important;letter-spacing:0!important}',
      "hall-fun.html":
        /* ninefix67-B: EN hall 3rd Bot-room Join centre under sticky queue panel/Quick Match */
        'html[lang="en"] #phone main{padding-top:2px!important}'+
        'html[lang="en"] #phone .introcard{padding:6px 80px 6px 14px!important}'+
        'html[lang="en"] #phone .introcard h2{font-size:20px!important;line-height:1.15!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .sub,html[lang="en"] #phone .introcard .online{font-size:9.5px!important;line-height:1.25!important;margin-top:1px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .modeline{margin-top:3px!important;font-size:10.5px!important;line-height:1.3!important;max-width:262px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .modepill{font-size:10px!important;padding:1px 8px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .introcard .introart{width:64px!important;height:64px!important;right:6px!important;bottom:6px!important}'+
        'html[lang="en"] #phone .introcard .introart img{width:72px!important;height:72px!important;left:-2px!important;top:-4px!important}'+
        'html[lang="en"] #phone #hkRookieGuide{padding-top:4px!important;padding-bottom:4px!important;margin-top:3px!important}'+
        'html[lang="en"] #phone #hkRookieGuide button{min-height:28px!important;height:28px!important;padding:2px 12px!important;font-size:13px!important}'+
        'html[lang="en"] #phone .tutrow{min-height:34px!important;padding-top:4px!important;padding-bottom:4px!important;margin-top:3px!important}'+
        'html[lang="en"] #phone .seclabel{height:14px!important;margin:3px 0 2px!important}'+
        'html[lang="en"] #phone .seclabel span{font-size:12px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone .roomrow{height:34px!important;min-height:34px!important;margin-bottom:3px!important}'+
        'html[lang="en"] #phone .roomrow .rinfo{font-size:13px!important;letter-spacing:0!important}'+
        'html[lang="en"] #phone #hkQueuePanel{padding:4px 8px!important;margin-bottom:3px!important}'+
        'html[lang="en"] #phone #hkQueuePanel button{min-height:32px!important;padding:4px 10px!important}'+
        'html[lang="en"] #phone #hkQueuePanel select{padding:4px 8px!important}'+
        'html[lang="en"] #phone #hkQueueStatus{font-size:10px!important;line-height:1.25!important;margin-top:2px!important;letter-spacing:0!important}',
      "index.html":
        'html[lang="en"] .pc153-guild{max-width:148px!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important;box-sizing:border-box!important}',
      "day.html":
        'html[lang="en"] .pc153-guild{max-width:148px!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important;box-sizing:border-box!important}',
      "night.html":
        'html[lang="en"] .pc153-guild{max-width:148px!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important;box-sizing:border-box!important}',
      "friends.html":
        /* ninefix69-B: EN friends tab text under side diamonds */
        'html[lang="en"] .tabs button,html[lang="en"] .ftabs button{'+TAB+';font-size:9.5px!important;padding-left:8px!important;padding-right:8px!important}'+
        /* ninefix70-B: EN friends search placeholder tail cut (nicknan) */
        'html[lang="en"] #phone input[type="search"],html[lang="en"] #phone input[type="text"]{font-size:13px!important}',
      /* ninefix65-merge: EN draw-card topbar overlap (room line over centre
         phase/timer, 390+375). EN-only: left room wraps inside left zone,
         centre phase title shrinks inside plaque; zh/sc untouched. */
      "draw-card.html":
        'html[lang="en"] #phone .gamebar .room,html[lang="en"] #phone #cineRoom{top:24px!important;font-size:8.5px!important;letter-spacing:0!important;line-height:1.2!important;max-width:82px!important;white-space:normal!important}'+
        'html[lang="en"] #phone .gamebar .room #modeLabel,html[lang="en"] #phone #cineRoom *{white-space:normal!important}'+
        'html[lang="en"] #phone .gamebar .room .who2{top:58px!important;line-height:1.4!important;white-space:nowrap!important}'+
        'html[lang="en"] #phone .gamebar .phase b{font-size:8.5px!important;letter-spacing:0!important;white-space:nowrap!important}'+
        'html[lang="en"] #phone #cinePlaque{font-size:9.5px!important;letter-spacing:0!important}',
      /* ninefix69-B: EN pity text 2 lines spilled above/below fixed 28px bar */
      "gacha.html":
        'html[lang="en"] #phone .pity{height:auto!important;min-height:28px!important;line-height:1.3!important;padding:6px 44px!important;box-sizing:border-box!important}',
      /* ninefix69-B: EN pity text 2 lines spilled above/below fixed 28px bar */
      "gacha-star.html":
        'html[lang="en"] #phone .pity{height:auto!important;min-height:28px!important;line-height:1.3!important;padding:6px 44px!important;box-sizing:border-box!important}'
    };
    var css=CSS[page];
    if(!css||document.getElementById("hk-en-layout-62e"))return;
    var st=document.createElement("style");
    st.id="hk-en-layout-62e";
    st.textContent="@media (max-width:767px){"+css+"}";
    (document.head||document.documentElement).appendChild(st);
  }catch(e){}
})();
function init(){ if(!dictReady(lang)) loadDict(lang); apply(); watch(); unhide(); dispatch(); }
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",init);
else init();
window.addEventListener("storage",function(e){ if(e.key===KEY){ lang=norm(e.newValue); syncLang();
  /* ninefix48-B: 跨 tab 切語言要派 hk-lang-change，唔係 settings 嗰頁
     seg 選中狀態會留舊語言（字典已載入時之前完全無事件）。字典未到
     就等 loadDict onload 派，唔重複。 */
  if(!dictReady(lang)) loadDict(lang); apply(); watch();
  if(dictReady(lang)) dispatch(); } });
})();

/* 2026-12-29 baked-plaque language variants, batch 2 (candidate, not live):
   baked Traditional text that dictionary translation cannot reach swaps to
   same-size re-lettered EN/SC variants (frame/art unchanged); zh-HK keeps
   originals, SC plaques whose characters are identical keep the original
   file. <img> plaques swap generically by filename map; CSS-background
   plaques swap by page-guarded html[lang] rules. Batch-1 generic .bigbtn
   create-plaque rule is narrowed to create-room only (it previously
   overrode settings support/logout + terms agree with Create Room art). */
(function(){
  var page=(location.pathname.split("/").pop()||"").toLowerCase().replace(/\.html$/,"");
  if(page) document.documentElement.classList.add("hk-pg-"+page);
  var IMG={"modecard-rookie.png":["modecard-rookie-en.png","modecard-rookie-sc.png"],"modecard-fun.png":["modecard-fun-en.png","modecard-fun-sc.png"],"modecard-adv.png":["modecard-adv-en.png","modecard-adv-sc.png"],"tasks144-sign-ic3.png":["tasks144-sign-ic3-en.png","tasks144-sign-ic3-sc.png"],"settings163-back.png":["settings163-back-en.png",null],"settings163-sec-audio.png":["settings163-sec-audio-en.png","settings163-sec-audio-sc.png"],"settings163-sec-game.png":["settings163-sec-game-en.png","settings163-sec-game-sc.png"],"settings163-sec-account.png":["settings163-sec-account-en.png","settings163-sec-account-sc.png"],"shop208-back.png":["shop208-back-en.png",null],"shop208-gacha.png":["shop208-gacha-en.png",null],"shop-div-limited-full.png":["shop-div-limited-full-en.png",null],"shop-div-popular-full.png":["shop-div-popular-full-en.png","shop-div-popular-full-sc.png"],"shop-div-featured-full.png":["shop-div-featured-full-en.png","shop-div-featured-full-sc.png"],"shop142-div-entrance.png":["shop142-div-entrance-en.png","shop142-div-entrance-sc.png"],"shop142-div-speaking.png":["shop142-div-speaking-en.png","shop142-div-speaking-sc.png"],"shop142-div-chatframe.png":["shop142-div-chatframe-en.png",null],"topup148-back.png":["topup148-back-en.png",null],"g136-back.png":["g136-back-en.png",null],"g136-layer-title-base.png":["g136-layer-title-base-en.png",null],"g136-rate.png":["g136-rate-en.png","g136-rate-sc.png"],"g136-banner.png":["g136-banner-en.png","g136-banner-sc.png"],"g136-chip-ssr.png":["g136-chip-ssr-en.png","g136-chip-ssr-sc.png"],"g136-chip-sr.png":["g136-chip-sr-en.png","g136-chip-sr-sc.png"],"g136-chip-evo.png":["g136-chip-evo-en.png","g136-chip-evo-sc.png"],"g136-chip-snack.png":["g136-chip-snack-en.png","g136-chip-snack-sc.png"],"g136-chip-travel.png":["g136-chip-travel-en.png",null],"gachastar162-back.png":["gachastar162-back-en.png",null],"gachastar162-title.png":["gachastar162-title-en.png","gachastar162-title-sc.png"],"gachastar162-rate.png":["gachastar162-rate-en.png","gachastar162-rate-sc.png"],"gachastar162-banner.png":["gachastar162-banner-en.png",null],"gachastar162-chip-frame.png":["gachastar162-chip-frame-en.png","gachastar162-chip-frame-sc.png"],"gachastar162-chip-cardback.png":["gachastar162-chip-cardback-en.png",null],"gachastar162-chip-scene.png":["gachastar162-chip-scene-en.png","gachastar162-chip-scene-sc.png"],"gachastar162-chip-fx.png":["gachastar162-chip-fx-en.png",null],"gachastar162-chip-item.png":["gachastar162-chip-item-en.png",null],"gachastar160-rates.png":["gachastar160-rates-en.png","gachastar160-rates-sc.png"],"friends199-add.png":["friends199-add-en.png",null],"friends199-btn-join.png":["friends199-btn-join-en.png",null],"friends199-btn-invite.png":["friends199-btn-invite-en.png",null],"petnest151-detail-codex.png":["petnest151-detail-codex-en.png","petnest151-detail-codex-sc.png"],"petnest151-medal-feed.png":["petnest151-medal-feed-en.png","petnest151-medal-feed-sc.png"],"petnest151-medal-travel.png":["petnest151-medal-travel-en.png",null],"petnest151-detail-bg.jpg":["petnest151-detail-bg-en.jpg","petnest151-detail-bg-sc.jpg"],"petnest151-detail-deploy.png":["petnest151-detail-deploy-en.png","petnest151-detail-deploy-sc.png"],"petnest151-detail-gacha.png":["petnest151-detail-gacha-en.png","petnest151-detail-gacha-sc.png"],"mg-back.png":["mg-back-en.png",null],"minigames-invite.png":["minigames-invite-en.png","minigames-invite-sc.png"],"lobby139-host-plaque.png":["lobby139-host-plaque-en.png",null]};
  var applying=false, queued=false;
  function swapImgs(){
    if(applying) return;
    applying=true;
    try{
      var cur=(window.HKI18n&&window.HKI18n.get())||document.documentElement.lang||"zh-HK";
      document.querySelectorAll("img").forEach(function(img){
        var src=img.getAttribute("src")||"";
        var m=src.match(/^(.*?\/)?([^\/?#]+)([?#].*)?$/);
        if(!m) return;
        var base=m[2], key=IMG[base]?base:base.replace(/-(?:en|sc)(\.[^.]+)$/,"$1");
        var ent=IMG[key];
        if(!ent) return;
        var target=cur==="en"?ent[0]:cur==="zh-CN"?(ent[1]||key):key;
        if(!target||target===base) return;
        img.setAttribute("src",(m[1]||"")+target+(m[3]||""));
      });
    }catch(e){}
    applying=false;
  }
  var CSS="html[lang=\"en\"] #phone .duobtn .goldbig{background-image:url(assets/crops/qaA-hall-duo-gold-en.png)!important}html[lang=\"en\"] #phone .duobtn .darkbig{background-image:url(assets/crops/qaA-hall-duo-dark-en.png)!important}html[lang=\"zh-CN\"] #phone .duobtn .darkbig{background-image:url(assets/crops/qaA-hall-duo-dark-sc.png)!important}html[lang=\"en\"] #phone .roomrow .join{background-image:url(assets/crops/qaA-hall-join-en.png)!important}html[lang=\"en\"] #phone #panel-join .roomrow .join{background-image:url(assets/crops/cr98-join-en.png)!important}html[lang=\"en\"].hk-pg-create-room #phone .bigbtn{background-image:url(assets/crops/hall166-create-plaque-en.png)!important}html[lang=\"zh-CN\"].hk-pg-create-room #phone .bigbtn{background-image:url(assets/crops/hall166-create-plaque-sc.png)!important}html[lang=\"en\"] #phone .hallhead .titlebar .back{background-image:url(assets/crops/hall166-back-en.png)!important}html[lang=\"en\"] body #phone#phone .topbar.hk-topbar.hk-topbar .taskbtn-hp.taskbtn-hp{background-image:url(assets/crops/topbar-taskbtn-en.png)!important}html[lang=\"zh-CN\"] body #phone#phone .topbar.hk-topbar.hk-topbar .taskbtn-hp.taskbtn-hp{background-image:url(assets/crops/topbar-taskbtn-sc.png)!important}html[lang=\"en\"] body #phone#phone .topbar.hk-topbar.hk-topbar .spectatebtn-hp.spectatebtn-hp{background-image:url(assets/crops/topbar-spectatebtn-en.png)!important}html[lang=\"zh-CN\"] body #phone#phone .topbar.hk-topbar.hk-topbar .spectatebtn-hp.spectatebtn-hp{background-image:url(assets/crops/topbar-spectatebtn-sc.png)!important}html[lang=\"en\"] body #phone#phone .topbar.hk-topbar.hk-topbar .msgbtn-hp.msgbtn-hp{background-image:url(assets/crops/topbar-msgbtn-en.png)!important}html[lang=\"zh-CN\"] body #phone#phone .topbar.hk-topbar.hk-topbar .msgbtn-hp.msgbtn-hp{background-image:url(assets/crops/topbar-msgbtn-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .titlebar a.backbtn{background-image:url(assets/crops/tasks144-back-en.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .signpanel::before{background-image:url(assets/crops/tasks144-sign-frame-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .signpanel::before{background-image:url(assets/crops/tasks144-sign-frame-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .tabs button[data-ttab=\"daily\"].on{background-image:url(assets/crops/tasks144-tab-daily-on-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .tabs button[data-ttab=\"daily\"].on{background-image:url(assets/crops/tasks144-tab-daily-on-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .tabs button[data-ttab=\"daily\"]:not(.on){background-image:url(assets/crops/tasks144-tab-daily-off-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .tabs button[data-ttab=\"daily\"]:not(.on){background-image:url(assets/crops/tasks144-tab-daily-off-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .tabs button[data-ttab=\"weekly\"].on{background-image:url(assets/crops/tasks144-tab-weekly-on-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .tabs button[data-ttab=\"weekly\"].on{background-image:url(assets/crops/tasks144-tab-weekly-on-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .tabs button[data-ttab=\"weekly\"]:not(.on){background-image:url(assets/crops/tasks144-tab-weekly-off-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .tabs button[data-ttab=\"weekly\"]:not(.on){background-image:url(assets/crops/tasks144-tab-weekly-off-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .tabs button[data-ttab=\"newbie\"].on{background-image:url(assets/crops/tasks144-tab-newbie-on-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .tabs button[data-ttab=\"newbie\"].on{background-image:url(assets/crops/tasks144-tab-newbie-on-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .tabs button[data-ttab=\"newbie\"]:not(.on){background-image:url(assets/crops/tasks144-tab-newbie-off-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .tabs button[data-ttab=\"newbie\"]:not(.on){background-image:url(assets/crops/tasks144-tab-newbie-off-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .tabs button[data-ttab=\"achieve\"].on{background-image:url(assets/crops/tasks144-tab-achieve-on-en.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .tabs button[data-ttab=\"achieve\"]:not(.on){background-image:url(assets/crops/tasks144-tab-achieve-off-en.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .task .gbtn.claim{background-image:url(assets/crops/tasks144-btn-claim-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .task .gbtn.claim{background-image:url(assets/crops/tasks144-btn-claim-sc.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .task .gbtn.go{background-image:url(assets/crops/tasks144-btn-go-en.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .task .gbtn.doing:not([data-locked=\"1\"]){background-image:url(assets/crops/tasks144-btn-doing-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .task .gbtn.doing:not([data-locked=\"1\"]){background-image:url(assets/crops/tasks144-btn-doing-sc.png)!important}html[lang=\"zh-HK\"].hk-pg-tasks #phone .task .gbtn.doing[data-locked=\"1\"]{background-image:url(assets/crops/tasks144-btn-locked.png)!important}html[lang=\"en\"].hk-pg-tasks #phone .task .gbtn.doing[data-locked=\"1\"]{background-image:url(assets/crops/tasks144-btn-locked-en.png)!important}html[lang=\"zh-CN\"].hk-pg-tasks #phone .task .gbtn.doing[data-locked=\"1\"]{background-image:url(assets/crops/tasks144-btn-locked-sc.png)!important}html[lang=\"en\"].hk-pg-settings #phone #supportBtn.bigbtn.support{background-image:url(assets/crops/settings163-btn-support-en.png)!important}html[lang=\"en\"].hk-pg-settings #phone #logoutBtn.bigbtn.logout:not(.loginmode){background-image:url(assets/crops/settings163-btn-logout-en.png)!important}html[lang=\"zh-CN\"].hk-pg-settings #phone #logoutBtn.bigbtn.logout:not(.loginmode){background-image:url(assets/crops/settings163-btn-logout-sc.png)!important}html[lang=\"en\"].hk-pg-terms #phone #agreeBtn.bigbtn{background-image:url(assets/crops/settings163-btn-agree-en.png)!important}html[lang=\"zh-CN\"].hk-pg-terms #phone #agreeBtn.bigbtn{background-image:url(assets/crops/settings163-btn-agree-sc.png)!important}html[lang=\"en\"].hk-pg-gacha #phone #singleBtn{background-image:url(assets/crops/g136-pull-dark-en.png)!important}html[lang=\"zh-CN\"].hk-pg-gacha #phone #singleBtn{background-image:url(assets/crops/g136-pull-dark-sc.png)!important}html[lang=\"en\"].hk-pg-gacha #phone #tenBtn{background-image:url(assets/crops/g136-pull-gold-en.png)!important}html[lang=\"zh-CN\"].hk-pg-gacha #phone #tenBtn{background-image:url(assets/crops/g136-pull-gold-sc.png)!important}html[lang=\"en\"].hk-pg-gacha-star #phone #singleBtn{background-image:url(assets/crops/gachastar162-pull-dark-en.png)!important}html[lang=\"zh-CN\"].hk-pg-gacha-star #phone #singleBtn{background-image:url(assets/crops/gachastar162-pull-dark-sc.png)!important}html[lang=\"en\"].hk-pg-gacha-star #phone #tenBtn{background-image:url(assets/crops/gachastar162-pull-gold-en.png)!important}html[lang=\"zh-CN\"].hk-pg-gacha-star #phone #tenBtn{background-image:url(assets/crops/gachastar162-pull-gold-sc.png)!important}html[lang=\"en\"].hk-pg-lobby-12 #phone #dodgeBtnHost.dodge{background-image:url(assets/crops/lobby139-dodge-card-en.png)!important}html[lang=\"zh-CN\"].hk-pg-lobby-12 #phone #dodgeBtnHost.dodge{background-image:url(assets/crops/lobby139-dodge-card-sc.png)!important}html[lang=\"en\"].hk-pg-mail #phone .backrow a.back{background-image:url(assets/crops/settings163-back-en.png)!important}html.hk-pg-settings #phone #logoutBtn.bigbtn.logout.loginmode{background-image:url(assets/crops/settings163-btn-logout-blank.png)!important;background-size:100% 100%!important;background-position:center!important;background-color:transparent!important;border:0!important;color:#fff3d6!important;text-shadow:0 1px 2px rgba(0,0,0,.65)!important;font-size:15px!important;font-weight:900!important;letter-spacing:0!important;line-height:1.1!important;white-space:normal!important;padding:0 8px!important}html[lang=\"en\"].hk-pg-settings #phone #logoutBtn.bigbtn.logout.loginmode{font-size:12.5px!important}html[lang=\"en\"].hk-pg-friends #phone .fbtn .fbtntxt{font-size:9px!important;letter-spacing:0!important}html[lang=\"en\"].hk-pg-friends #phone #addBtn .addtxt{font-size:11px!important;letter-spacing:0!important}";
  function inject(){
    if(document.getElementById("hk-plaque-i18n")) return;
    var st=document.createElement("style"); st.id="hk-plaque-i18n"; st.textContent=CSS;
    (document.head||document.documentElement).appendChild(st);
  }
  function topbar(){
    if(!window.HKI18n) return;
    document.querySelectorAll(".taskbtn-hp,.spectatebtn-hp,.msgbtn-hp").forEach(function(el){
      el.childNodes.forEach(function(n){
        if(n.nodeType===3&&/[\u4e00-\u9fff]/.test(n.nodeValue)) n.nodeValue=window.HKI18n.t(n.nodeValue);
      });
    });
  }
  function run(){ inject(); swapImgs(); topbar();
    setTimeout(function(){swapImgs();topbar();},1200);
    setTimeout(function(){swapImgs();topbar();},3200); }
  /* dynamic renders (friends buttons, task rows, shop panes) insert <img>
     after load: observe and re-swap, debounced; swapImgs only writes when
     the target differs, so our own src writes cannot loop. */
  function watch(){
    if(!window.MutationObserver||!document.body) return;
    new MutationObserver(function(){
      if(applying||queued) return;
      queued=true;
      setTimeout(function(){ queued=false; swapImgs(); },60);
    }).observe(document.body,{childList:true,subtree:true,
      attributes:true,attributeFilter:["src"]});
  }
  function start(){ run(); watch(); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start);
  else start();
  window.addEventListener("hk-lang-change",run);
})();

/* G4 candidate 2026-12-29 — append to assets/i18n.js after the baked-plaque IIFE.
   login217-bg / settle216-topbar: EN/SC same-size re-lettered variants
   (logo HK狼人殺 untouched; only baked text zones erased + rewritten).
   night213-bg pills: HTML overlay labels, because #skillBtn text is dynamic
   (role skill label) and cannot be baked. zh-HK keeps originals everywhere. */
(function () {
  "use strict";
  var page = (location.pathname.split("/").pop() || "").toLowerCase();
  var isLogin = page === "login.html";
  var isNight = page === "night.html";
  var isSettle = page === "settlement.html";
  if (!isLogin && !isNight && !isSettle) return;
  document.documentElement.classList.add(
    isLogin ? "hk-g4-login" : isNight ? "hk-g4-night" : "hk-g4-settle");

  var CSS =
    /* login full-page background variants */
    'html[lang="en"].hk-g4-login #phone{background-image:url(assets/crops/login217-bg-en.webp)!important}' +
    'html[lang="zh-CN"].hk-g4-login #phone{background-image:url(assets/crops/login217-bg-sc.webp)!important}' +
    /* terms/privacy hotspots follow the re-lettered words (measured, see mapping.json) */
    'html[lang="en"].hk-g4-login #termsLink{left:54%!important;width:9%!important}' +
    'html[lang="en"].hk-g4-login #privacyLink{left:64%!important;width:18.5%!important}' +
    'html[lang="zh-CN"].hk-g4-login #termsLink{left:43%!important;width:19%!important}' +
    'html[lang="zh-CN"].hk-g4-login #privacyLink{left:63.5%!important;width:19%!important}' +
    /* settlement topbar variants */
    'html[lang="en"].hk-g4-settle .settop{background-image:url(assets/crops/settle216-topbar-en.jpg)!important}' +
    'html[lang="zh-CN"].hk-g4-settle .settop{background-image:url(assets/crops/settle216-topbar-sc.jpg)!important}' +
    /* night pills overlay (EN/SC only; zh-HK baked pills stay) */
    '.hk-g4-pill{position:absolute;top:81.25%;width:15.5%;height:3.1%;z-index:7;' +
    'display:none;align-items:center;justify-content:center;gap:.7cqw;padding:0 .9cqw;' +
    'border:1px solid #c9a227;border-radius:999px;color:#ffe9c8;pointer-events:none;' +
    'font-family:"Noto Serif TC","Noto Sans TC",serif;font-weight:700;line-height:1;white-space:nowrap;' +
    'box-shadow:inset 0 1px 0 rgba(255,233,168,.45),0 1px 3px rgba(0,0,0,.55)}' +
    'html[lang="en"] .hk-g4-pill,html[lang="zh-CN"] .hk-g4-pill{display:flex}' +
    '.hk-g4-pill.pass{left:1.8%;background:linear-gradient(180deg,#6f5c3d,#46371f)}' +
    '.hk-g4-pill.skill{left:17.9%;background:linear-gradient(180deg,#b0823c,#7a551f)}' +
    '.hk-g4-pill svg{flex:none;width:2.7cqw;height:2.7cqw;fill:#f5d76e}' +
    '.hk-g4-pill .lb{flex:none;overflow:hidden}';

  function injectCss() {
    if (document.getElementById("hk-g4-i18n")) return;
    var st = document.createElement("style");
    st.id = "hk-g4-i18n"; st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  /* EN dictionary skill labels that cannot fit a pill at readable size.
     Keys are the exact dictionary outputs for SKILL_LABELS values. */
  var SHORT_EN = {
    "made their kill": "Strike", "Self-Destruct": "Blast",
    "Reflect Damage": "Reflect", "Save / Poison": "Save/Poison",
    "Choose Role Model": "Role Model", "role model": "Role Model",
    "Demon Hunter": "Hunt", "Time Shuttle": "Shuttle",
    "Shadow Strike": "Strike", "Link Lovers": "Link",
    "Gift Item": "Gift", "Dance Step": "Dance", "Gravekeeper": "Tomb",
    "Make Your Case": "Speak", "Wolf Team": "Wolves"
  };
  var MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 1 0-7 0v5A3.5 3.5 0 0 0 12 15zm6-3.5a6 6 0 0 1-11.3 2.8H5a7.5 7.5 0 0 0 6 7.3V23h2v-1.7a7.5 7.5 0 0 0 6-7.3h-1.7A6 6 0 0 1 18 11.5z" transform="scale(0.92) translate(1,0)"/></svg>';
  var SPARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 2l1.6 6.2L19 10l-6.4 1.8L11 18l-1.6-6.2L3 10l6.4-1.8L11 2zm7 11l.9 3.1L22 17l-3.1.9L18 21l-.9-3.1L14 17l3.1-.9L18 13z"/></svg>';

  function fitLabel(pill) {
    var lb = pill.querySelector(".lb");
    if (!lb) return;
    var icon = pill.querySelector("svg");
    var avail = pill.clientWidth - (icon ? icon.clientWidth : 0)
      - pill.clientWidth * 0.045 - 6; /* gap + padding + border */
    var size = 2.9; /* cqw, = 11.3px at 390px phone width */
    lb.style.fontSize = size + "cqw";
    while (size > 1.8 && lb.scrollWidth > avail) {
      size -= 0.12;
      lb.style.fontSize = size + "cqw";
    }
  }

  function syncPills() {
    if (!isNight) return;
    var lang = (window.HKI18n && window.HKI18n.get()) || document.documentElement.lang;
    [["passBtn", "pass"], ["skillBtn", "skill"]].forEach(function (pair) {
      var btn = document.getElementById(pair[0]);
      var pill = document.querySelector(".hk-g4-pill." + pair[1]);
      if (!btn || !pill) return;
      var text = (btn.textContent || "").trim();
      if (lang === "en" && SHORT_EN[text]) text = SHORT_EN[text];
      var lb = pill.querySelector(".lb");
      if (lb.textContent !== text) lb.textContent = text;
      fitLabel(pill);
    });
  }

  function buildPills() {
    if (!isNight) return;
    var phone = document.getElementById("phone");
    if (!phone || phone.querySelector(".hk-g4-pill")) { syncPills(); return; }
    [["pass", MIC], ["skill", SPARK]].forEach(function (pair) {
      var pill = document.createElement("div");
      pill.className = "hk-g4-pill " + pair[0];
      pill.setAttribute("aria-hidden", "true"); /* button keeps the accessible name */
      pill.innerHTML = pair[1] + '<span class="lb"></span>';
      phone.appendChild(pill);
    });
    ["passBtn", "skillBtn"].forEach(function (id) {
      var btn = document.getElementById(id);
      if (btn && window.MutationObserver) {
        new MutationObserver(syncPills).observe(btn,
          { childList: true, characterData: true, subtree: true });
      }
    });
    syncPills();
  }

  function run() { injectCss(); buildPills(); syncPills(); }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else run();
  window.addEventListener("hk-lang-change", function () {
    run(); setTimeout(syncPills, 350); setTimeout(syncPills, 1200);
  });
  window.addEventListener("resize", syncPills);
})();

/* ============================================================================
   HK狼人殺 role-card i18n — PATCH DRAFT (2026-12-29, candidate, NOT live)
   Append verbatim to the END of progress/hotspots/assets/i18n.js
   (base: i18n-plaque2-push/progress/hotspots/assets/i18n.js, plaque batch 2),
   AFTER the baked-plaque IIFE and the g4 overlay IIFE. No other file changes.

   What it does
   - en    -> assets/roles-i18n/NNN-en.webp   (all 150)
   - zh-CN -> assets/roles-i18n/NNN-sc.webp   (all 150; faction ribbon differs
              on every card, so no SC "same glyph, keep original" shortcut)
   - zh-HK -> original card, EXCEPT the 17 renamed roles below, which swap to
              assets/roles-i18n/NNN-tc.webp (new name re-lettered). The remote
              originals under progress/assets/.../official/ are NOT overwritten.
   - Only full-card <img> srcs are swapped (remote official card, local
     assets/roles/NNN.webp 001-007, assets/roles/150_*.jpg). set-art /
     role-standee crops carry no baked name and are left untouched.
   - roles.html grid paints cards as CSS background data-URIs (roles-hd-*.js),
     role-detail.html first paints an HD/thumb data-URI: both get page-guarded
     handling below. Everywhere else the generic img swap covers the page
     (boards / draw-card / settlement / identity-card / skill-fx / tutorial).
   - Fallback: a variant 404 restores the exact original src the page set,
     marks that (no,lang) failed for the session, and stops the error from
     reaching the page's own fallback chain (so the chain does not skip past
     the original card). If the restored original ALSO fails, that second
     error is not intercepted and the page chain proceeds as today.
   ============================================================================ */
(function () {
  "use strict";
  if (window.HKRoleCardI18n) return;

  /* 17 TC repair cards (tc_repair_needed in data.json, rendered
     NNN-tc.webp): 031 邱比特->丘比特, 035 小紅帽->緋紅信使, 036 狼外婆->假面狼婆,
     037 孫悟空->靈猴守護者, 038 白骨精->骨魅, 052 美羊羊->雪絨少女,
     053 紅太狼->緋紅狼后, 063 黑寡婦->毒蛛夫人, 068 金剛狼->鋼爪孤狼,
     077 愛麗絲->夢境少女, 078 紅心女王->心紋女王, 081 灰姑娘->灰燼舞者,
     093 混血兒->混子, 103 桃樂斯->旋風旅人, 133 項少龍->穿越劍客,
     143 白雪公主->雪冕傳承者, 148 瘋狂黑市->瘋狂黑商. */
  var TC_FIX = {31:1, 35:1, 36:1, 37:1, 38:1, 52:1, 53:1, 63:1, 68:1,
                77:1, 78:1, 81:1, 93:1, 103:1, 133:1, 143:1, 148:1};

  /* roles.html grid thumb tier: false = grid uses the same 832px file as
     everywhere else (simplest, matches the 317-file candidate list).
     Flip to true ONLY if roles-i18n/thumb/NNN-{en,sc,tc}.webp (288px) are
     also generated; grid scroll then costs ~5MB instead of ~20MB. */
  var USE_THUMB = false;

  var BASE = (function () {
    var c = document.currentScript;
    return c && c.src ? c.src.replace(/i18n\.js.*$/, "") : "assets/";
  })();
  var page = (location.pathname.split("/").pop() || "").toLowerCase()
               .replace(/\.html$/, "");
  var failed = {};              /* "35|en" -> 1, session-only */
  var orig = new WeakMap();     /* img -> {no, src} page-set original */
  var bgOrig = new WeakMap();   /* .rthumb -> original backgroundImage */
  var applying = false;

  function pad(no) { return String(no).padStart(3, "0"); }
  function lang() {
    return (window.HKI18n && window.HKI18n.get()) ||
           document.documentElement.lang || "zh-HK";
  }
  function variant(no) {
    var l = lang();
    if (l === "en") return "en";
    if (l === "zh-CN") return "sc";
    return TC_FIX[no] ? "tc" : null;
  }
  function variantUrl(no, thumb) {
    var v = variant(no);
    if (!v || failed[no + "|" + v]) return null;
    return BASE + "roles-i18n/" + (thumb && USE_THUMB ? "thumb/" : "") +
           pad(no) + "-" + v + ".webp";
  }
  /* Full-card src patterns only. Returns role no or 0. */
  function parseCardSrc(src) {
    var m = src.match(/\/official\/(\d{3})_[^/?#]+\.webp(?:[?#].*)?$/) ||
            src.match(/(?:^|\/)assets\/roles\/(\d{3})\.webp(?:[?#].*)?$/) ||
            src.match(/(?:^|\/)assets\/roles\/150_[^/?#]+\.jpg(?:[?#].*)?$/) ||
            src.match(/\/roles-i18n\/(?:thumb\/)?(\d{3})-(?:en|sc|tc)\.webp(?:[?#].*)?$/);
    if (!m) return 0;
    var no = m[1] ? parseInt(m[1], 10) : 150;
    return no >= 1 && no <= 150 ? no : 0;
  }
  function isVariantSrc(src) { return /\/roles-i18n\//.test(src); }

  function swapImg(img) {
    var src = img.getAttribute("src") || "";
    if (!src || src.indexOf("data:") === 0) return;
    var no = parseCardSrc(src);
    if (!no) return;
    var rec = orig.get(img);
    if (!isVariantSrc(src)) { rec = {no: no, src: src}; orig.set(img, rec); }
    else if (!rec) { rec = {no: no, src: null}; orig.set(img, rec); }
    var target = variantUrl(no) || rec.src;
    if (target && target !== src) {
      applying = true;
      img.setAttribute("src", target);
      applying = false;
    }
  }

  /* Variant 404 -> restore original, swallow this one error so the page's
     own onerror chain (identity-card / draw-card / skill-fx / boards inline /
     settlement data-cands) does not advance past the original card.
     Capture phase on document runs before target-phase handlers. */
  document.addEventListener("error", function (e) {
    var img = e.target;
    if (!img || img.tagName !== "IMG") return;
    var src = img.getAttribute("src") || "";
    var m = src.match(/\/roles-i18n\/(?:thumb\/)?(\d{3})-(en|sc|tc)\.webp/);
    if (!m) return;
    failed[parseInt(m[1], 10) + "|" + m[2]] = 1;
    var rec = orig.get(img);
    if (rec && rec.src && rec.src !== src) {
      e.stopPropagation();
      applying = true;
      img.setAttribute("src", rec.src);
      applying = false;
    }
    /* rec.src unknown (page set a variant directly): let the page chain run */
  }, true);

  /* ---- roles.html grid: .rthumb background data-URI (roles-hd-*.js) ---- */
  function swapThumb(el) {
    var no = parseInt(el.getAttribute("data-i"), 10) + 1;
    if (!(no >= 1 && no <= 150)) return;
    var cur = el.style.backgroundImage || "";
    var url = variantUrl(no, true);
    if (!url) {                       /* zh-HK non-fix, or variant failed */
      var o = bgOrig.get(el);
      if (o && isVariantSrc(cur)) el.style.backgroundImage = o;
      else if (!o && isVariantSrc(cur)) {
        el.style.backgroundImage = "";
        el.classList.remove("on");    /* HD chunk repaints TC when it lands */
      }
      return;
    }
    if (cur.indexOf(url) !== -1) return;
    if (cur && cur.indexOf("data:") !== -1) bgOrig.set(el, cur);
    /* Probe first: a background 404 is not observable, and the TC HD
       placeholder must stay up until the variant is known good. */
    var probe = new Image();
    probe.onload = function () {
      if (variantUrl(no, true) !== url) return;   /* language moved on */
      el.style.backgroundImage = 'url("' + url + '")';
      el.classList.add("on");
    };
    probe.onerror = function () {
      failed[no + "|" + variant(no)] = 1;          /* keep TC HD placeholder */
    };
    probe.src = url;
  }
  var thumbIO = null;
  function watchThumbs() {
    if (page !== "roles" || !window.IntersectionObserver) return;
    if (!thumbIO) {
      thumbIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          en.target.dataset.hkCardNear = "1";
          var th = en.target.querySelector(".rthumb");
          if (th) swapThumb(th);
          thumbIO.unobserve(en.target);
        });
      }, {root: document.getElementById("scroller"), rootMargin: "250px 0px"});
    }
    document.querySelectorAll(".rcard:not([data-hk-card-obs])")
      .forEach(function (card) {
        card.setAttribute("data-hk-card-obs", "1");
        thumbIO.observe(card);
      });
  }
  function swapNearThumbs() {
    if (page !== "roles") return;
    document.querySelectorAll(".rcard[data-hk-card-near] .rthumb")
      .forEach(swapThumb);
  }

  /* ---- role-detail.html: #art may hold an HD/thumb/150 data-URI ---- */
  function swapDetailArt() {
    if (page !== "role-detail") return;
    var art = document.getElementById("art");
    if (!art) return;
    var no = parseInt(new URLSearchParams(location.search).get("no"), 10);
    if (!(no >= 1 && no <= 150)) return;
    var src = art.getAttribute("src") || "";
    var url = variantUrl(no);
    if (!url) {
      var rec = orig.get(art);
      if (rec && rec.src && isVariantSrc(src)) {
        applying = true; art.setAttribute("src", rec.src); applying = false;
      }
      return;
    }
    if (src === url) return;
    if (src && !isVariantSrc(src)) orig.set(art, {no: no, src: src});
    applying = true;
    art.setAttribute("src", url);
    applying = false;
    art.style.display = "block";
    var load = document.getElementById("artload");
    if (load) load.style.display = "none";
  }

  function runAll() {
    document.querySelectorAll("img").forEach(swapImg);
    swapDetailArt();
    watchThumbs();
    swapNearThumbs();
  }

  /* Targeted observer (no full-page scan per mutation, no debounce:
     MutationObserver microtask runs before paint, so a page setting the TC
     original is re-pointed at the variant before the TC frame is shown). */
  function watch() {
    if (!window.MutationObserver || !document.body) return;
    new MutationObserver(function (muts) {
      if (applying) return;
      muts.forEach(function (mu) {
        if (mu.type === "attributes") {
          var t = mu.target;
          if (t.tagName === "IMG") {
            if (page === "role-detail" && t.id === "art") swapDetailArt();
            else swapImg(t);
          } else if (mu.attributeName === "style" &&
                     t.classList && t.classList.contains("rthumb")) {
            /* HD chunk just painted TC over us: re-apply variant if near */
            var card = t.closest(".rcard");
            if (card && card.dataset.hkCardNear) swapThumb(t);
          }
        } else {
          mu.addedNodes.forEach(function (n) {
            if (n.nodeType !== 1) return;
            if (n.tagName === "IMG") swapImg(n);
            if (n.querySelectorAll) n.querySelectorAll("img").forEach(swapImg);
          });
          if (page === "roles") watchThumbs();
        }
      });
    }).observe(document.body, {childList: true, subtree: true,
      attributes: true, attributeFilter: ["src", "style"]});
  }

  function start() { runAll(); watch(); }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
  window.addEventListener("hk-lang-change", runAll);

  /* Optional phase-2 hook: call sites that build a card URL themselves
     (draw-card preload, identity-card/skill-fx candidate chains,
     role-detail head preload) can ask for the variant up front and skip
     the TC download + swap entirely. Phase 1 does not need this. */
  window.HKRoleCardI18n = {
    url: function (no, originalSrc) { return variantUrl(no) || originalSrc; },
    variant: variant,
    tcFix: TC_FIX
  };
})();

/* ============================================================================
   HK狼人殺 pet-card i18n (2026-12-29, candidate, NOT live)
   Append verbatim to END of progress/hotspots/assets/i18n.js, after the
   role-card IIFE. Leung approved the sample texture + two-line long names.
   - en    -> assets/pets-i18n/<slug>-en.jpg   (18) + codex-moonwolf-en.jpg
   - zh-CN -> assets/pets-i18n/<slug>-sc.jpg   (18) + codex-moonwolf-sc.jpg
   - zh-HK -> original card untouched.
   Only <img> srcs matching assets/crops/pet-card-<slug>.jpg or
   assets/crops/petcodex152-card-moonwolf.jpg are swapped (pet-codex /
   pet-detail / pet-nest / pet-dispatch / gacha / index). Variant 404
   restores the exact original src and marks (slug,lang) failed for the
   session, mirroring the role-card fallback.
   ============================================================================ */
(function () {
  "use strict";
  if (window.HKPetCardI18n) return;
  var BASE = (function () {
    var c = document.currentScript;
    return c && c.src ? c.src.replace(/i18n\.js.*$/, "") : "assets/";
  })();
  var failed = {};
  var orig = new WeakMap();
  var applying = false;
  function lang() {
    return (window.HKI18n && window.HKI18n.get()) ||
           document.documentElement.lang || "zh-HK";
  }
  function variant() {
    var l = lang();
    return l === "en" ? "en" : (l === "zh-CN" ? "sc" : null);
  }
  function parseSrc(src) {
    var m = src.match(/(?:^|\/)assets\/crops\/pet-card-([a-z-]+)\.jpg(?:[?#].*)?$/) ||
            src.match(/\/pets-i18n\/(codex-moonwolf|[a-z-]+)-(?:en|sc)\.jpg(?:[?#].*)?$/);
    if (m) return m[1];
    if (/(?:^|\/)assets\/crops\/petcodex152-card-moonwolf\.jpg(?:[?#].*)?$/.test(src))
      return "codex-moonwolf";
    return null;
  }
  function isVariantSrc(src) { return /\/pets-i18n\//.test(src); }
  function variantUrl(slug) {
    var v = variant();
    if (!v || failed[slug + "|" + v]) return null;
    return BASE + "pets-i18n/" + slug + "-" + v + ".jpg";
  }
  function swapImg(img) {
    var src = img.getAttribute("src") || "";
    if (!src || src.indexOf("data:") === 0) return;
    var slug = parseSrc(src);
    if (!slug) return;
    var rec = orig.get(img);
    if (!isVariantSrc(src)) { rec = {slug: slug, src: src}; orig.set(img, rec); }
    else if (!rec) { rec = {slug: slug, src: null}; orig.set(img, rec); }
    var target = variantUrl(slug) || rec.src;
    if (target && target !== src) {
      applying = true;
      img.setAttribute("src", target);
      applying = false;
    }
  }
  document.addEventListener("error", function (e) {
    var img = e.target;
    if (!img || img.tagName !== "IMG") return;
    var src = img.getAttribute("src") || "";
    if (!isVariantSrc(src)) return;
    var slug = parseSrc(src);
    var rec = orig.get(img);
    if (!slug || !rec || !rec.src) return;
    var v = variant();
    if (v) failed[slug + "|" + v] = 1;
    e.stopPropagation();
    applying = true;
    img.setAttribute("src", rec.src);
    applying = false;
  }, true);
  function runAll() { document.querySelectorAll("img").forEach(swapImg); }
  function watch() {
    if (!window.MutationObserver || !document.body) return;
    new MutationObserver(function (muts) {
      if (applying) return;
      muts.forEach(function (mu) {
        if (mu.type === "attributes") {
          if (mu.target.tagName === "IMG") swapImg(mu.target);
        } else {
          mu.addedNodes.forEach(function (n) {
            if (n.nodeType !== 1) return;
            if (n.tagName === "IMG") swapImg(n);
            if (n.querySelectorAll) n.querySelectorAll("img").forEach(swapImg);
          });
        }
      });
    }).observe(document.body, {childList: true, subtree: true,
      attributes: true, attributeFilter: ["src"]});
  }
  function start() { runAll(); watch(); }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
  window.addEventListener("hk-lang-change", runAll);
  window.HKPetCardI18n = {
    url: function (slug, originalSrc) { return variantUrl(slug) || originalSrc; }
  };
})();

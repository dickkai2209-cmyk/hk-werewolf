/* HK狼人殺 — 身份迴避卡：大廳顯示今局板子全部身份，揀一個迴避。
   揀咗只係預留（sessionStorage hk-dodge-selection），開局抽牌先扣 1 張；
   離開／改板／取消都唔扣。抽牌時保證自己唔會抽中揀咗嘅身份。 */
(function (root) {
  "use strict";
  var DECKS = {"6-rookie":["狼人","狼人","預言家","獵人","平民","平民"],"8-standard":["狼人","狼人","預言家","女巫","獵人","平民","平民","平民"],"8-wolfking-guard":["狼人","狼王","預言家","獵人","守衛","平民","平民","平民"],"8-fool":["狼人","狼人","預言家","女巫","獵人","平民","平民","混子"],"8-idiot-fun":["狼人","狼人","預言家","女巫","白癡","平民","平民","平民"],"10-standard":["狼人","狼人","狼人","預言家","女巫","獵人","白癡","平民","平民","平民"],"10-wolfking-guard":["狼人","狼人","狼王","預言家","女巫","獵人","守衛","平民","平民","平民"],"10-knight-dreamer":["狼人","狼人","狼王","預言家","女巫","騎士","攝夢人","平民","平民","平民"],"10-cupids":["狼人","狼人","狼人","預言家","女巫","獵人","丘比特","平民","平民","平民"],"10-fool":["狼人","狼人","狼人","預言家","女巫","獵人","平民","平民","平民","混子"],"12-standard":["狼人","狼人","狼人","狼人","預言家","女巫","獵人","白癡","平民","平民","平民","平民"],"12-fool":["狼人","狼人","狼人","狼人","預言家","女巫","獵人","白癡","平民","平民","平民","混子"],"12-wolfking-guard":["狼人","狼人","狼人","狼王","預言家","女巫","獵人","守衛","平民","平民","平民","平民"],"12-wolfking-dreamer":["狼人","狼人","狼人","狼王","預言家","女巫","獵人","攝夢人","平民","平民","平民","平民"],"12-gargoyle":["狼人","狼人","狼人","石像鬼","預言家","女巫","獵人","守墓人","平民","平民","平民","平民"],"12-wolfbeauty":["狼人","狼人","狼人","狼美人","預言家","女巫","騎士","守衛","平民","平民","平民","平民"],"12-bloodmoon":["狼人","狼人","狼人","血月使徒","預言家","女巫","獵魔人","白癡","平民","平民","平民","平民"],"12-nightmare":["狼人","狼人","狼人","夢魘","預言家","女巫","獵人","攝夢人","平民","平民","平民","平民"],"12-mechwolf":["狼人","狼人","狼人","機械狼","守衛","女巫","獵人","通靈師","平民","平民","平民","平民"],"12-wolflady":["狼人","狼人","狼人","狼妃","預言家","女巫","守衛","王子","平民","平民","平民","平民"],"12-narnia":["狼人","狼人","狼人","白女巫","預言家","女巫","獅子","熊貓","平民","平民","平民","平民"],"12-oz":["狼人","狼人","壞女巫","預言家","女巫","桃樂斯","平民","平民","平民","白牌","白牌","白牌"],"12-doublemech":["狼人","狼人","大機","小機","守衛","女巫","獵人","通靈師","平民","平民","平民","平民"],"12-phantom":["狼人","狼人","覺醒機械狼","石像鬼","幻影侍衞","女巫","獵人","通靈師","平民","平民","平民","平民"],"12-supertrader":["狼人","狼人","狼人","狼王","預言家","女巫","守衛","超級黑商","平民","平民","平民","平民"],"12-qin":["狼人","狼人","夢魘","秦始皇","預言家","女巫","攝夢人","項少龍","平民","平民","平民","平民"],"12-bearking":["狼人","狼人","狼王","預言家","女巫","獵人","攝夢人","熊","平民","平民","平民","平民"],"12-trickster":["狼人","狼人","狼人","詭術師","預言家","女巫","魔術師","王子","平民","平民","平民","平民"],"12-darknight":["狼人","狼人","夜魘","吸血鬼","預言家","女巫","守衛","神父","平民","平民","平民","平民"],"12-masquerade":["狼人","狼人","狼人","假面","預言家","女巫","白癡","舞者","平民","平民","平民","平民"],"12-wolffamily":["狼人","狼人","狼父","狼女","預言家","女巫","聖僧","聖徒","平民","平民","平民","平民"],"12-bride":["狼人","狼人","狼王","預言家","女巫","守衛","獵人","平民","平民","平民","平民","鬼魅新娘"],"12-shadow":["狼人","狼人","狼人","預言家","女巫","守衛","平民","平民","平民","影子","復仇者","混子"],"12-zombie":["狼人","狼人","狼人","狼王","預言家","女巫","守衛","獵人","平民","平民","平民","殭屍"],"12-nightmare-knight":["狼人","狼人","狼人","惡靈騎士","預言家","女巫","獵人","守衛","平民","平民","平民","平民"],"12-white-wolf-king":["狼人","狼人","狼人","白狼王","預言家","女巫","獵人","騎士","平民","平民","平民","平民"],"12-crow":["狼人","狼人","狼人","狼人","預言家","女巫","獵人","烏鴉","平民","平民","平民","平民"],"12-black-market":["狼人","狼人","狼人","狼人","預言家","女巫","獵人","黑市商人","平民","平民","平民","平民"],"12-magician":["狼人","狼人","狼人","狼王","預言家","女巫","魔術師","守衛","平民","平民","平民","平民"]};
  var WOLF = ["狼人", "狼王", "白狼王", "惡靈騎士", "石像鬼", "狼美人", "血月使徒", "夢魘", "機械狼", "狼妃", "白女巫", "壞女巫", "大機", "小機", "覺醒機械狼", "詭術師", "秦始皇", "夜魘", "吸血鬼", "假面", "狼父", "狼女"];
  var THIRD = ["鬼魅新娘", "影子", "復仇者", "殭屍", "白牌"];
  var SEL_KEY = "hk-dodge-selection";
  function ls(k){try{return localStorage.getItem(k)}catch(e){return null}}
  function tester(){return !!root.HK_TESTER}
  function countKey(){return tester()?"hk-dodge-cards-tester":"hk-dodge-cards"}
  function count(){var raw=ls(countKey());if(raw===null)return tester()?99:0;var v=parseInt(raw,10);return isNaN(v)||v<0?0:Math.min(v,9999)} /* ninefix55-C cap */
  function setCount(n){try{localStorage.setItem(countKey(),String(Math.min(9999,Math.max(0,Math.floor(Number(n))||0))))}catch(e){}}
  function deck(board){return (Object.prototype.hasOwnProperty.call(DECKS,board)?DECKS[board]:[]).slice()} /* ninefix55-C 原型板 */
  function roles(board){
    var out=[],seen={};
    deck(board).forEach(function(r){if(!seen[r]){seen[r]={role:r,count:0};out.push(seen[r])}seen[r].count++});
    return out;
  }
  function faction(r){return WOLF.indexOf(r)!==-1?"狼人陣營":(THIRD.indexOf(r)!==-1?"第三方":(r==="平民"?"平民":"神職"))}
  function selection(){try{return JSON.parse(sessionStorage.getItem(SEL_KEY)||"null")}catch(e){return null}}
  function selectedRole(board,room){var s=selection();if(!s||typeof s!=="object"||Array.isArray(s))return "";
    /* ninefix59-B: 毒值預留（role 非字串/唔喺今局牌堆）當無揀，唔好出 [object Object]/扣卡 */
    return s.board===board&&(!s.room||!room||String(s.room)===String(room))&&typeof s.role==="string"&&deck(board).indexOf(s.role)!==-1?s.role:""}
  function select(board,room,role){
    if(deck(board).indexOf(role)===-1||count()<1)return false;
    try{sessionStorage.setItem(SEL_KEY,JSON.stringify({board:board,room:String(room||""),role:role,ts:Date.now()}))}catch(e){return false}
    return true;
  }
  function clear(){try{sessionStorage.removeItem(SEL_KEY)}catch(e){}}
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
  function ensureCss(){
    if(document.getElementById("hkDodgeCss"))return;
    var st=document.createElement("style");st.id="hkDodgeCss";
    st.textContent=[
      ".dodge-roles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0}",
      ".dodge-role{appearance:none;border:1px solid #8a6d1f;border-radius:10px;padding:9px 4px 7px;background:linear-gradient(180deg,#2b1b4d,#1a1033);color:#f3e9c8;font:inherit;cursor:pointer;text-align:center}",
      ".dodge-role b{display:block;font-size:15px;line-height:1.25;color:#ffe9a8}",
      ".dodge-role span{display:block;font-size:10px;line-height:1.5;color:#b9a86a}",
      ".dodge-role.on{border-color:#ffe9a8;background:linear-gradient(180deg,#6b4d08,#3d2c05);box-shadow:0 0 0 1px #ffe9a8 inset}",
      ".dodge-role:disabled{opacity:.45;cursor:not-allowed}",
      ".dodge-status{font-size:12px;line-height:1.7;color:#e8dcc0;text-align:center;margin:4px 0 8px}",
      ".dodge-status b{color:#f5d76e}"
    ].join("");
    document.head.appendChild(st);
  }
  function sheetHtml(board,room){
    ensureCss();
    var c=count(),sel=selectedRole(board,room),list=roles(board);
    var h='<h2>身份迴避卡</h2>';
    h+='<div class="dodgeinfo"><img loading="lazy" decoding="async" src="assets/crops/ic-chest.png" alt="迴避卡"><div><p>擁有數量：<b class="gold">迴避卡 ×'+c+'</b></p><p style="font-size:12px;color:#b9a86a">揀一個今局身份，開局唔會抽中</p></div></div>';
    if(!list.length)h+='<p class="dodge-status">未識別今局板子，暫時揀唔到身份。</p>';
    else{
      h+='<div class="dodge-roles" role="group" aria-label="今局全部身份">';
      list.forEach(function(x){
        h+='<button type="button" class="dodge-role'+(x.role===sel?" on":"")+'" data-dodge-role="'+esc(x.role)+'" data-dodge-board="'+esc(board)+'" data-dodge-room="'+esc(room||"")+'" aria-pressed="'+(x.role===sel)+'"'+(c<1?" disabled":"")+'><b>'+esc(x.role)+(x.count>1?" ×"+x.count:"")+'</b><span>'+faction(x.role)+'</span></button>';
      });
      h+='</div>';
    }
    h+='<p class="dodge-status">'+(c<1?'你未有迴避卡，去商城買咗先用得。':sel?'已揀迴避「<b>'+esc(sel)+'</b>」，開局抽牌時扣 1 張；未開局可隨時改／取消，唔扣卡。':'撳上面一個身份就預留迴避，開局抽牌時先扣 1 張。')+'</p>';
    h+='<div class="rowbtns">'+(sel?'<button type="button" class="ghostbtn" data-dodge-clear="1" data-dodge-board="'+esc(board)+'" data-dodge-room="'+esc(room||"")+'">取消迴避</button>':"")+(c<1?'<button type="button" class="goldbtn" data-dodge-shop="1">去商城</button>':"")+'<button type="button" class="goldbtn" data-act="close">關閉</button></div>';
    return h;
  }
  /* 抽牌頁用：驗證預留、扣 1 張、保證 deck[0]（自己張牌）唔係迴避身份。
     回傳迴避咗嘅身份；無預留／無卡／身份唔喺今局牌堆就回傳 "" 唔扣卡。 */
  function consumeForDraw(board,room,deckArr){
    if(!Array.isArray(deckArr))return ""; /* ninefix59-B 錯型牌堆唔好 throw/扣卡 */
    var role=selectedRole(board,room);
    if(!role)return "";
    clear();
    if(count()<1||!deckArr||deckArr.indexOf(role)===-1)return "";
    if(deckArr.every(function(r){return r===role}))return "";
    setCount(count()-1);
    if(deckArr[0]===role){
      var idx=-1;
      for(var i=1;i<deckArr.length;i++)if(deckArr[i]!==role){idx=i;break}
      if(idx>0){var t=deckArr[0];deckArr[0]=deckArr[idx];deckArr[idx]=t}
    }
    return role;
  }
  /* 翻牌後重抽：扣 1 張，排除原身份，喺剩餘牌堆隨機換一張唔同身份畀自己
     （deck[0] 係自己張牌；換走嗰張入返牌堆，總牌數/配置不變）。每局一次由
     呼叫方以 used 標記把關；庫存 0 / 無其他身份回傳 "" 唔扣卡。 */
  function redrawExclude(board,room,deckArr,origRole,rnd){
    if(count()<1||!Array.isArray(deckArr)||deckArr.length<2||deckArr[0]!==origRole)return "";
    var idxs=[];
    for(var i=1;i<deckArr.length;i++)if(deckArr[i]!==origRole)idxs.push(i);
    if(!idxs.length)return "";
    /* ninefix59-B: rnd 毒值（>=1/NaN/負/非數字）夾返 [0,1)，唔好換出 undefined 仲扣卡 */
    var rv=typeof rnd==="function"?Number(rnd()):Math.random();
    if(!isFinite(rv))rv=0; rv=Math.min(0.999999,Math.max(0,rv));
    setCount(count()-1);
    var pickIdx=idxs[Math.floor(rv*idxs.length)];
    var t=deckArr[0];deckArr[0]=deckArr[pickIdx];deckArr[pickIdx]=t;
    return deckArr[0];
  }
  function consumeForServer(board){
    var sel=selection(); if(!sel||typeof sel!=="object"||Array.isArray(sel)||sel.board!==board||typeof sel.role!=="string")return "";
    clear(); if(count()<1||deck(board).indexOf(sel.role)===-1)return ""; setCount(count()-1); return sel.role; /* ninefix55-C: 假身份唔扣卡 */
  }
  function notifyServer(role){try{if(root.HKServer&&HKServer.isOnline()&&HKServer.dodgeRole)HKServer.dodgeRole(role||null)}catch(e){}}
  if(typeof document!=="undefined"&&!root.__hkDodgeBound){
    root.__hkDodgeBound=true;
    document.addEventListener("click",function(e){
      var t=e.target.closest?e.target.closest("[data-dodge-role],[data-dodge-clear],[data-dodge-shop]"):null;
      if(!t)return;
      if(t.hasAttribute("data-dodge-shop")){location.href="shop-items.html";return}
      var sheet=document.getElementById("sheetBody");
      if(t.hasAttribute("data-dodge-clear")){
        clear(); notifyServer(null);
        if(sheet&&t.dataset&&sheet.contains(t))sheet.innerHTML=sheetHtml(t.getAttribute("data-dodge-board")||"",t.getAttribute("data-dodge-room")||"");
        return;
      }
      var board=t.getAttribute("data-dodge-board"),room=t.getAttribute("data-dodge-room"),role=t.getAttribute("data-dodge-role");
      if(select(board,room,role)){notifyServer(role);if(sheet)sheet.innerHTML=sheetHtml(board,room)}
    });
  }
  root.HKDodge={DECKS:DECKS,deck:deck,roles:roles,count:count,selection:selection,selectedRole:selectedRole,select:select,clear:clear,sheetHtml:sheetHtml,consumeForDraw:consumeForDraw,redrawExclude:redrawExclude,consumeForServer:consumeForServer,notifyServer:notifyServer};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.HKDodge;
})(typeof window!=="undefined"?window:globalThis);

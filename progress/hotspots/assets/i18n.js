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
try{ var q=new URLSearchParams(location.search).get("uilang"); if(q){ lang=norm(q); localStorage.setItem(KEY,lang); } }catch(e){}
var SC=null,SC_PHRASE=null,EN=null,EN_KEYS=[];
var BASE=(function(){var c=document.currentScript;return c&&c.src?c.src.replace(/i18n\.js.*$/,""):"assets/";})();
function adopt(){
  var D=window.__HKI18nDicts||{};
  if(D["zh-CN"]&&!SC){ SC=D["zh-CN"].SC; SC_PHRASE=D["zh-CN"].SC_PHRASE; }
  if(D["en"]&&!EN){ EN=D["en"].EN; EN_KEYS=Object.keys(EN).sort(function(a,b){return b.length-a.length;}); }
}
function dictReady(v){ adopt(); return v==="zh-HK"||(v==="zh-CN"?!!SC:!!EN); }
var loading={};
function loadDict(v,cb){
  if(dictReady(v)){ if(cb)cb(true); return; }
  if(loading[v]){ loading[v].push(cb); return; }
  loading[v]=[cb];
  var sc=document.createElement("script");
  sc.src=BASE+(v==="en"?"i18n-en.js":"i18n-sc.js");
  sc.onload=function(){ var q=loading[v]; delete loading[v]; adopt(); apply(); watch(); dispatch();
    q.forEach(function(f){ if(f)f(dictReady(v)); }); };
  sc.onerror=function(){ var q=loading[v]; delete loading[v];
    q.forEach(function(f){ if(f)f(false); }); };
  (document.head||document.documentElement).appendChild(sc);
}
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
  for(var i=0;i<EN_KEYS.length;i++){ var k=EN_KEYS[i]; if(s.indexOf(k)>=0) s=s.split(k).join(" "+EN[k]+" "); }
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
    document.documentElement.lang = lang==="en"?"en":lang;
    if(document.title){
      if(!apply._t){ apply._t=document.title; apply._last=document.title; }
      else if(document.title!==apply._last) apply._t=document.title;
      apply._last=tr(apply._t); document.title=apply._last;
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
var obs=null;
function watch(){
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
  lang=norm(v);
  try{ localStorage.setItem(KEY,lang); }catch(e){}
  if(!dictReady(lang)) loadDict(lang);
  apply(); watch(); dispatch();
  return lang;
}
window.HKI18n={get:function(){return lang;},set:set,t:tr,apply:apply,ready:function(cb){ loadDict(lang,cb); },dictReady:function(){ return dictReady(lang); },
  names:{"zh-HK":"繁體中文","zh-CN":"简体中文",en:"English"}};
function init(){ if(!dictReady(lang)) loadDict(lang); apply(); watch(); dispatch(); }
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",init);
else init();
window.addEventListener("storage",function(e){ if(e.key===KEY){ lang=norm(e.newValue); if(!dictReady(lang)) loadDict(lang); apply(); watch(); } });
})();

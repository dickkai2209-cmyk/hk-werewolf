/* 裝備場景套用：主頁 / 遊戲大廳(hall+lobby) / 遊戲中(抽卡/夜晚/白天/結算)
   Leung 2026-12-14「裝備另一個場景後，新場景會出現在(主頁、遊戲大廳及遊戲中)」
   讀 hk-equipped-scene（商城/我的・更換場景寫入）；預設維多利亞港唔郁原設計背景。
   非預設先按需載入該場景內嵌圖 assets/scene-bg-<slug>.js（binary 未上線都即時顯示），
   白天頁用日版、其餘用夜版。解壓包上線後可改讀 assets/scenes/ 原圖刪走內嵌檔。 */
(function(){
var SLUG={'維多利亞港':'victoria','香港・山頂景':'peak','香港・山頂夜景':'peak','香港・霓虹旺角':'mongkok',
 '台灣・九份山城':'jiufen','台灣・台北101星空':'taipei101',
 '日本・京都鳥居':'kyoto','日本・富士山月':'fuji','日本・富士山月夜':'fuji'};
var CANON={'香港・山頂夜景':'香港・山頂景','日本・富士山月夜':'日本・富士山月'};
/* 各頁壓暗程度：場景要睇得清，文字/座位亦要讀得清 */
function overlay(page){
 if(page==='day')return 'linear-gradient(rgba(8,4,16,.08),rgba(8,4,16,.02) 45%,rgba(8,4,16,.14))';
 if(page==='night')return 'linear-gradient(rgba(5,3,14,.48),rgba(5,3,14,.32) 45%,rgba(5,3,14,.58))';
 if(page==='settlement')return 'linear-gradient(rgba(8,4,16,.58),rgba(8,4,16,.46) 45%,rgba(8,4,16,.62))';
 if(page.indexOf('hall')===0||page==='draw-card')return 'linear-gradient(rgba(8,4,16,.38),rgba(8,4,16,.24) 45%,rgba(8,4,16,.45))';
 if(page==='index')return 'linear-gradient(to bottom,rgba(16,12,28,0),rgba(16,12,28,0))'; /* 首頁:唔加頂底半透明黑邊條,場景原圖貼齊 */
 return 'linear-gradient(rgba(8,4,16,.14),rgba(8,4,16,.05) 45%,rgba(8,4,16,.24))'; /* lobby */
}
function pageName(){var m=location.pathname.match(/([^\/]+)\.html$/);return m?m[1]:'index';}
function equipped(){try{return localStorage.getItem('hk-equipped-scene')||'維多利亞港';}catch(e){return '維多利亞港';}}
function applyBg(name,data){
 var phone=document.getElementById('phone'); if(!phone)return;
 var page=pageName(), mode=(window.HKSceneFX?HKSceneFX.resolved():(page==='day'?'day':'night')),
     src=(mode==='day')?data[1]:data[0];
 var img=new Image();
 img.onload=function(){
  phone.classList.add('hk-scene-on');
  phone.setAttribute('data-hk-scene',name);
  /* 首頁有固定背景層(100lvh)就只套嗰層,#phone保持透明唔雙重疊圖出接縫;
     其他頁照舊套#phone,鋪滿至底欄後方唔露空隙 */
  var hb=document.getElementById('hkHomeBg');
  if(!hb){
   phone.style.setProperty('background-image',overlay(page)+',url('+src+')','important');
   phone.style.setProperty('background-size','cover','important');
   phone.style.setProperty('background-position','center bottom','important');
   phone.style.setProperty('background-repeat','no-repeat','important');
  }
  if(hb){hb.style.setProperty('background-image',overlay(page)+',url('+src+')','important');
   hb.style.setProperty('background-size','auto 108%','important');
   hb.style.setProperty('background-position','center 65%','important'); /* 首頁地面貼紫色欄:伸入導覽頂金飾帶,石地直接貼紫色 */
   hb.style.setProperty('background-repeat','no-repeat','important');}
  /* 抽卡頁前景 cine 圖一齊換，唔好疊返維港 */
  document.querySelectorAll('img.cine-bg').forEach(function(el){el.src=src;});
 };
 img.src=src;
}
function run(){
 var name=equipped(); name=Object.prototype.hasOwnProperty.call(CANON,name)?CANON[name]:name; /* ninefix59-B 原型場景名 */
 var slug=Object.prototype.hasOwnProperty.call(SLUG,name)?SLUG[name]:null; if(!slug)return; /* 未知場景：保留原設計 */
 var mode=(window.HKSceneFX?HKSceneFX.resolved():(pageName()==='day'?'day':'night'));
 if(!document.getElementById('hk-scene-style')){
  var st0=document.createElement('style'); st0.id='hk-scene-style';
  st0.textContent='#phone.hk-scene-on::before{display:none!important}';
  (document.head||document.documentElement).appendChild(st0);
 }
 if(name==='維多利亞港'&&(mode==='night'||pageName()==='day')){
  /* 預設維港夜晚=原設計夜景；白天頁由 day.html 同步載入
     assets/day-victoria-bg.js（Leung 2026-12-14 白天維港新圖）做底圖。
     清走之前其他場景留低嘅 inline 底圖還原。 */
  var ph=document.getElementById('phone');
  if(ph&&ph.classList.contains('hk-scene-on')){
   ph.classList.remove('hk-scene-on');ph.removeAttribute('data-hk-scene');
   ['background-image','background-size','background-position','background-repeat'].forEach(function(k){ph.style.removeProperty(k);});
   var hb=document.getElementById('hkHomeBg');
   if(hb)['background-image','background-size','background-position','background-repeat'].forEach(function(k){hb.style.removeProperty(k);});
  }
  return;
 }
 if(name==='維多利亞港'&&mode==='day'){
  /* 主頁/大廳/遊戲中預設維港日間：用同一張 Leung 白天維港新圖，
     唔再用舊寫實 scene-victoria-day。 */
  var applyDay=function(){if(window.HK_DAY_VICTORIA_BG)applyBg(name,[null,window.HK_DAY_VICTORIA_BG]);};
  if(window.HK_DAY_VICTORIA_BG){applyDay();return;}
  var ds=document.createElement('script');
  ds.src='assets/day-victoria-bg.js'; ds.onload=applyDay;
  (document.head||document.documentElement).appendChild(ds);
  return;
 }
 if(!document.getElementById('hk-scene-style')){
  var st=document.createElement('style'); st.id='hk-scene-style';
  /* 主頁 ::before 係維港模糊接縫層，換場景後要收起，唔好中間疊返維港 */
  st.textContent='#phone.hk-scene-on::before{display:none!important}';
  (document.head||document.documentElement).appendChild(st);
 }
 var ready=function(){var d=window.HK_SCENE_BG&&Object.prototype.hasOwnProperty.call(window.HK_SCENE_BG,name)?window.HK_SCENE_BG[name]:null; if(d)applyBg(name,d);};
 if(window.HK_SCENE_BG&&Object.prototype.hasOwnProperty.call(window.HK_SCENE_BG,name)&&window.HK_SCENE_BG[name]){ready();return;}
 var s=document.createElement('script');
 s.src='assets/scene-bg-'+slug+'.js'; s.onload=ready;
 (document.head||document.documentElement).appendChild(s);
}
window.HKApplyEquippedScene=run;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);else run();
/* 另一分頁/頁面改裝備即時跟（storage 事件） */
window.addEventListener('storage',function(e){if(e.key==='hk-equipped-scene'||e.key==='hk-scene-mode')run();});
window.addEventListener('hk-scene-mode-change',run);
})();

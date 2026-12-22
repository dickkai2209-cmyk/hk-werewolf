/* HK狼人殺 — 7場景日夜環境動態 (Leung 2026-12-14)
   維多利亞港/山頂景/霓虹旺角/九份山城/台北101星空/京都鳥居/富士山月
   輕量 Canvas 粒子+光影疊加層，唔變形底圖；rAF 驅動、離屏/隱藏自動停、
   prefers-reduced-motion 唔建 canvas。全部粒子純Canvas路徑(arc/gradient/貝茲),
   嚴禁fillText畫Unicode星光雪花符號(手機缺字變☒方格)。日夜聯動：
   night.html=黑夜、day.html=白天（對局優先）；其餘頁跟 hk-scene-mode
   （auto=跟隨香港時間 06–18 白天、day=強制白天、night=強制黑夜，預設黑夜保首頁原設計）。 */
(function(){
"use strict";
var SLUG={'維多利亞港':'victoria','香港・山頂景':'peak','香港・山頂夜景':'peak',
 '香港・霓虹旺角':'mongkok','台灣・九份山城':'jiufen','台灣・台北101星空':'taipei101',
 '日本・京都鳥居':'kyoto','日本・富士山月':'fuji','日本・富士山月夜':'fuji'};
function pageName(){var m=location.pathname.match(/([^\/]+)\.html$/);return m?m[1]:'index';}
function pref(){try{var v=localStorage.getItem('hk-scene-mode');return (v==='auto'||v==='day'||v==='night')?v:'night';}catch(e){return 'night';}}
function hkHour(){try{return parseInt(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Hong_Kong',hour:'2-digit',hour12:false}).format(new Date()),10)%24;}catch(e){return new Date().getHours();}}
function resolved(){
 var p=pageName();
 if(p==='night')return 'night';
 if(p==='day')return 'day';
 var m=pref();
 if(m==='auto'){var h=hkHour();return (h>=6&&h<18)?'day':'night';}
 return m;
}
function sceneName(){try{return localStorage.getItem('hk-equipped-scene')||'維多利亞港';}catch(e){return '維多利亞港';}}
function slug(){var n=sceneName();return Object.prototype.hasOwnProperty.call(SLUG,n)?SLUG[n]:'victoria';} /* ninefix59-B 原型場景名 */

var canvas=null,ctx=null,raf=0,running=false,W=0,H=0,parts=[],seed=1,t0=0,lastKey='';
function rnd(){seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;}
function buildParts(){
 parts=[];seed=987654321;
 var s=slug(),day=resolved()==='day',i;
 function add(type,n,fn){for(i=0;i<n;i++){var p={type:type,x:rnd(),y:rnd(),ph:rnd()*6.283,sp:.5+rnd(),sz:.6+rnd()};if(fn)fn(p,i);parts.push(p);}}
 if(day){
  add('cloud',5,function(p){p.y=.04+rnd()*.22;p.sz=1.4+rnd()*1.6;});
  add('dust',14,function(p){p.y=rnd()*.8;});
 }else{
  if(s!=='mongkok')add('star',26,function(p){p.y=rnd()*.45;});
  add('dust',10,function(p){p.y=rnd()*.85;});
 }
 if(s==='victoria'){
  add('shimmer',38,function(p){p.y=.56+rnd()*.27;}); /* 維港水波反光：集中海面帶，密度加強 */
  if(!day){add('citylight',18,function(p){p.y=.34+rnd()*.2;});add('ferry',1);add('meteor',1);}
  else add('gull',4,function(p){p.y=.1+rnd()*.2;});
 }else if(s==='peak'){
  add('mist',6,function(p){p.y=.4+rnd()*.32;p.sz=1.6+rnd();});
  if(!day){add('citylight',34,function(p){p.y=.52+rnd()*.38;});add('cable',1);}
 }else if(s==='mongkok'){
  /* 2026-12-14 Leung 旺角細節加強:霓虹招牌集中街景帶閃爍、紅燈籠成串左右擺、
     暖色光塵;canvas喺卡片/人物後面,唔遮UI唔變形底圖 */
  add('neon',14,function(p){p.x=.05+rnd()*.9;p.y=.62+rnd()*.22;});
  add('lantern',8,function(p){p.x=.06+i*.125;p.y=.58+(i%2)*.1;});
  add('warmdust',20);
 }else if(s==='jiufen'){
  add('lantern',10,function(p){p.x=.08+rnd()*.84;p.y=.28+rnd()*.44;});
  add('mist',7,function(p){p.y=.34+rnd()*.46;p.sz=1.7+rnd();}); /* 山谷緩流薄霧 */
  if(!day)add('firefly',12,function(p){p.y=.45+rnd()*.45;});
 }else if(s==='taipei101'){
  add('beacon',1);add('towerflow',1);
  if(!day)add('meteor',1);else add('glint',6,function(p){p.x=.42+rnd()*.2;p.y=.15+rnd()*.5;});
 }else if(s==='kyoto'){
  add('petal',26);
  add('candle',4,function(p){p.x=.12+i*.25;p.y=.72+(i%2)*.1;});
  if(day)add('sunspot',8);
 }else if(s==='fuji'){
  add('cloudsea',7,function(p){p.y=.4+rnd()*.24;p.sz=2+rnd()*1.2;}); /* 山腰雲海橫移 */
  add('shimmer',22,function(p){p.y=.76+rnd()*.2;}); /* 湖面/前景水波反光 */
  if(day)add('glint',8,function(p){p.x=.3+rnd()*.4;p.y=.12+rnd()*.22;});
 }
}
function resize(){
 if(!canvas||!canvas.parentNode)return;
 var r=canvas.parentNode.getBoundingClientRect();
 var dpr=1; /* perf 2026-12-14:柔光粒子dpr1足夠,全屏canvas像素-56%唔lag */
 W=Math.max(1,Math.round(r.width));H=Math.max(1,Math.round(r.height));
 canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);
 ctx.setTransform(dpr,0,0,dpr,0,0);
}
function glow(x,y,r,color,a){
 var g=ctx.createRadialGradient(x,y,0,x,y,r);
 g.addColorStop(0,'rgba('+color+','+a+')');g.addColorStop(1,'rgba('+color+',0)');
 ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,r,0,6.283);ctx.fill();
}
function draw(t){
 if(!ctx)return;
 var day=resolved()==='day',s=slug();
 ctx.clearRect(0,0,W,H);
 /* 白天晨光/藍天過渡層（底圖已有日版，呢層只做柔和提亮，唔做白霧） */
 if(day){
  var lg=ctx.createLinearGradient(0,0,0,H*.5);
  lg.addColorStop(0,'rgba(150,205,255,.16)');lg.addColorStop(1,'rgba(255,240,200,0)');
  ctx.fillStyle=lg;ctx.fillRect(0,0,W,H*.5);
 }
 for(var i=0;i<parts.length;i++){
  var p=parts[i],x,y,a;
  switch(p.type){
   case 'star':{ /* 純路徑四角星芒+圓心,唔用Unicode星號 */
    a=.25+.65*Math.abs(Math.sin(t*.7*p.sp+p.ph));
    x=p.x*W;y=p.y*H;var sr=(2.6+2.2*a)*p.sz;
    ctx.fillStyle='rgba(255,246,210,'+a.toFixed(2)+')';
    ctx.beginPath();
    ctx.moveTo(x,y-sr);ctx.quadraticCurveTo(x,y,x+sr,y);ctx.quadraticCurveTo(x,y,x,y+sr);
    ctx.quadraticCurveTo(x,y,x-sr,y);ctx.quadraticCurveTo(x,y,x,y-sr);ctx.fill();
    ctx.beginPath();ctx.arc(x,y,1.05*p.sz,0,6.283);ctx.fill();break;}
   case 'cloud':
    x=(((p.x+t*.004*p.sp)%1.3)-.15)*W;y=p.y*H;
    glow(x,y,34*p.sz,'255,255,255',day?.20:.07);
    glow(x+26*p.sz,y+4,24*p.sz,'255,255,255',day?.16:.05);break;
   case 'cloudsea': /* 富士山腰雲海:寬扁半透明層緩慢橫移 */
    x=(((p.x+t*.005*p.sp)%1.5)-.25)*W;y=p.y*H+Math.sin(t*.18+p.ph)*3;
    ctx.save();ctx.translate(x,y);ctx.scale(1,.16);
    glow(0,0,72*p.sz,day?'255,255,255':'205,215,245',day?.16:.11);
    glow(46*p.sz,6,50*p.sz,day?'255,255,255':'190,200,235',day?.12:.08);
    ctx.restore();break;
   case 'mist':
    x=(((p.x+t*.006*p.sp)%1.4)-.2)*W;y=p.y*H+Math.sin(t*.25+p.ph)*4;
    ctx.save();ctx.translate(x,y);ctx.scale(1,.22);
    glow(0,0,52*p.sz,day?'255,255,255':'190,200,230',day?.13:.08);ctx.restore();break;
   case 'dust':case 'warmdust':
    x=(p.x+Math.sin(t*.3*p.sp+p.ph)*.012)*W;
    y=((p.y-t*.008*p.sp)%1+1)%1*H;
    a=.18+.3*Math.abs(Math.sin(t*.9+p.ph));
    ctx.fillStyle=p.type==='warmdust'?'rgba(255,190,110,'+a.toFixed(2)+')':
      (day?'rgba(255,240,190,'+a.toFixed(2)+')':'rgba(255,225,160,'+a.toFixed(2)+')');
    ctx.beginPath();ctx.arc(x,y,1.3*p.sz,0,6.283);ctx.fill();break;
   case 'shimmer':
    x=p.x*W+Math.sin(t*1.4*p.sp+p.ph)*7;y=p.y*H;
    a=(day?.26:.4)*Math.abs(Math.sin(t*1.8*p.sp+p.ph));
    ctx.strokeStyle=day?'rgba(255,255,235,'+a.toFixed(2)+')':'rgba(255,214,140,'+a.toFixed(2)+')';
    ctx.lineWidth=1;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x-4.5*p.sz,y);ctx.lineTo(x+4.5*p.sz,y);ctx.stroke();break;
   case 'citylight':
    a=.3+.6*Math.abs(Math.sin(t*1.1*p.sp+p.ph));
    ctx.fillStyle='rgba(255,205,120,'+a.toFixed(2)+')';
    ctx.fillRect(p.x*W,p.y*H,1.8,2.4);break;
   case 'ferry':
    x=(((t*.04)%1.3)-.15)*W;y=H*.66+Math.sin(t*1.6)*1.5; /* 小輪約32秒橫過海面，肉眼跟得到 */
    glow(x,y,15,'255,220,150',.9);
    ctx.fillStyle='rgba(255,240,200,.95)';ctx.beginPath();ctx.arc(x,y,1.8,0,6.283);ctx.fill();
    ctx.strokeStyle='rgba(255,220,150,.3)';ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x-13,y+3);ctx.lineTo(x-3,y+3);ctx.stroke();break;
   case 'meteor':{
    var cyc=(t*.11+p.ph)%1; /* 流星約每9秒一劃 */
    if(cyc<.12){var k=cyc/.12;x=W*(.85-k*.45);y=H*(.06+k*.16);
     var mg=ctx.createLinearGradient(x,y,x+42,y-15);
     mg.addColorStop(0,'rgba(255,255,255,'+(.9*(1-k)).toFixed(2)+')');mg.addColorStop(1,'rgba(255,255,255,0)');
     ctx.strokeStyle=mg;ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+42,y-15);ctx.stroke();}
    break;}
   case 'gull':
    x=(((p.x+t*.02*p.sp)%1.2)-.1)*W;y=p.y*H+Math.sin(t*1.3+p.ph)*5;
    var flap=Math.sin(t*7*p.sp+p.ph)*3.2;
    ctx.strokeStyle='rgba(255,255,255,.75)';ctx.lineWidth=1.4;
    ctx.beginPath();ctx.moveTo(x-6,y+flap);ctx.quadraticCurveTo(x-2,y-2.5,x,y);
    ctx.quadraticCurveTo(x+2,y-2.5,x+6,y+flap);ctx.stroke();break;
   case 'cable':{
    var kk=(Math.sin(t*.11)+1)/2;x=W*(.18+kk*.6);y=H*(.72-kk*.34);
    glow(x,y,11,'255,225,160',.85);
    ctx.fillStyle='rgba(255,240,200,.95)';ctx.fillRect(x-2.5,y-2,5,4);break;}
   case 'neon':{
    /* 霓虹招牌:直身招牌光管+光暈,呼吸閃爍兼偶爾跳閃熄一熄(白天收弱) */
    var cols=['255,90,160','90,220,255','255,200,80','150,255,170','200,130,255'];
    var col=cols[i%cols.length];
    var flick=(Math.sin(t*9*p.sp+p.ph)>.88)?.12:(.6+.38*Math.sin(t*2.2+p.ph));
    flick*=day?.55:1;
    x=p.x*W;y=p.y*H;
    glow(x,y,24*p.sz,col,Math.max(.06,flick*.62)); /* 招牌局部閃爍光暈 */
    ctx.fillStyle='rgba('+col+','+Math.max(.04,flick*.16).toFixed(2)+')';
    ctx.beginPath();ctx.ellipse(x,y,7*p.sz,13*p.sz,0,0,6.283);ctx.fill();
    ctx.fillStyle='rgba('+col+','+Math.max(.08,flick*.85).toFixed(2)+')';
    ctx.beginPath();ctx.ellipse(x,y,2.4*p.sz,9*p.sz,0,0,6.283);ctx.fill();
    ctx.fillStyle='rgba(255,255,255,'+Math.max(.05,flick*.5).toFixed(2)+')';
    ctx.fillRect(x-.7,y-7*p.sz,1.4,14*p.sz);break;}
   case 'lantern':{
    /* 紅燈籠:吊線頂點做軸左右擺(±約9度)+明暗呼吸,唔係成粒平移 */
    var ang=Math.sin(t*1.35+p.ph)*.16,len=17*p.sz;
    var px=p.x*W,py=p.y*H-len;
    x=px+Math.sin(ang)*len;y=py+Math.cos(ang)*len;
    a=(.62+.32*Math.sin(t*1.7+p.ph))*(day?.7:1);
    ctx.strokeStyle='rgba(255,190,120,.45)';ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(x,y-6*p.sz);ctx.stroke();
    glow(x,y,21*p.sz,'255,110,60',a*.72); /* 暖紅呼吸光暈 */
    ctx.fillStyle='rgba(235,72,48,'+Math.min(1,a+.25).toFixed(2)+')';
    ctx.beginPath();ctx.ellipse(x,y,4.8*p.sz,6.1*p.sz,ang*.6,0,6.283);ctx.fill();
    ctx.fillStyle='rgba(255,190,110,'+a.toFixed(2)+')';
    ctx.beginPath();ctx.ellipse(x,y,2.5*p.sz,4.2*p.sz,ang*.6,0,6.283);ctx.fill();
    ctx.fillStyle='rgba(255,220,150,.9)';
    ctx.fillRect(x-2.2*p.sz,y-7.4*p.sz,4.4*p.sz,1.8*p.sz);
    ctx.fillRect(x-2.2*p.sz,y+5.6*p.sz,4.4*p.sz,1.8*p.sz);break;}
   case 'firefly':
    x=(p.x+Math.sin(t*.6*p.sp+p.ph)*.03)*W;
    y=(p.y+Math.cos(t*.5*p.sp+p.ph)*.025)*H;
    a=Math.max(0,Math.sin(t*1.6+p.ph))*.85;
    if(a>.03)glow(x,y,6,'190,255,150',a*.7);break;
   case 'beacon':
    a=(Math.sin(t*2.6)>0)?.95:.12;
    glow(W*.52,H*.1,11,'255,70,70',a*.7);
    ctx.fillStyle='rgba(255,90,90,'+a.toFixed(2)+')';
    ctx.beginPath();ctx.arc(W*.52,H*.1,2.2,0,6.283);ctx.fill();break;
   case 'towerflow':{
    var yy=H*(.16+((t*.05)%1)*.5);
    glow(W*.52,yy,16,day?'180,225,255':'255,215,140',day?.35:.45);break;}
   case 'glint':
    a=Math.max(0,Math.sin(t*2.4*p.sp+p.ph))*.8;
    if(a>.05)glow(p.x*W,p.y*H,7,'255,250,220',a*.65);break;
   case 'petal':
    x=(((p.x+t*.016*p.sp)%1.15)-.07)*W+Math.sin(t*1.2+p.ph)*9;
    y=(((p.y+t*.03*p.sp)%1.1)-.05)*H;
    ctx.save();ctx.translate(x,y);ctx.rotate(t*1.4*p.sp+p.ph);
    ctx.fillStyle=day?'rgba(255,190,215,.85)':'rgba(255,165,200,.62)';
    var pw=4.2*p.sz,ph2=2.4*p.sz; /* 貝茲櫻花瓣:尖尾圓頭,唔用Unicode花符號 */
    ctx.beginPath();ctx.moveTo(-pw,0);
    ctx.bezierCurveTo(-pw*.4,-ph2,pw*.5,-ph2,pw,0);
    ctx.bezierCurveTo(pw*.5,ph2,-pw*.4,ph2,-pw,0);ctx.fill();ctx.restore();break;
   case 'candle':
    a=.6+.35*Math.sin(t*7*p.sp+p.ph)+.12*Math.sin(t*13+p.ph);
    glow(p.x*W,p.y*H,14*p.sz,'255,180,90',Math.max(.15,a)*.55);break;
   case 'sunspot':
    a=.12+.14*Math.abs(Math.sin(t*.8+p.ph));
    glow(p.x*W,p.y*H,20*p.sz,'255,240,180',a);break;
  }
 }
}
var lastDraw=0;
function loop(ts){
 if(!running)return;
 raf=requestAnimationFrame(loop);
 if(!t0)t0=ts;
 /* perf 2026-12-14:環境粒子慢漂,30fps足夠,慳一半全屏重繪唔lag */
 if(ts-lastDraw<33)return;
 lastDraw=ts;
 draw((ts-t0)/1000);
}
function start(){
 if(running||!canvas)return;
 if(document.hidden)return;
 running=true;t0=0;raf=requestAnimationFrame(loop);
}
function stop(){running=false;if(raf)cancelAnimationFrame(raf);raf=0;}
function refresh(){
 var key=slug()+'/'+resolved();
 if(key!==lastKey){lastKey=key;buildParts();}
 if(canvas){canvas.dataset.scene=slug();canvas.dataset.mode=resolved();resize();}
 syncSeg();
}
function mount(){
 var reduced=false;
 try{reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(e){}
 var p=pageName();
 var fxPage=(p==='index'||p==='day'||p==='night'||p==='draw-card'||p==='settlement'||
   p.indexOf('hall-')===0||p.indexOf('lobby-')===0||p==='profile-change');
 var host=fxPage?(document.getElementById('sceneBox')||document.getElementById('phone')):null;
 if(host&&!reduced&&!host.querySelector('.hk-scenefx')){
  canvas=document.createElement('canvas');
  canvas.className='hk-scenefx';canvas.setAttribute('aria-hidden','true');
  canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none';
  host.insertBefore(canvas,host.firstChild);
  ctx=canvas.getContext('2d');
  if(window.ResizeObserver)new ResizeObserver(function(){resize();}).observe(host);
  window.addEventListener('resize',resize);
 }
 injectSeg();bindSeg();refresh();start();
}
/* ---- 日夜選擇掣（設定頁靜態掣 + 更換場景注入掣共用） ---- */
function segBtn(mode,label){
 return '<button type="button" data-scenemode="'+mode+'" style="padding:5px 9px;border-radius:8px;border:1.5px solid #d4af37;background:rgba(14,8,28,.94);color:#ffe9a8;font-weight:700;font-size:12px;box-shadow:none;text-shadow:none;cursor:pointer;white-space:nowrap">'+label+'</button>';
}
function injectSeg(){
 var box=document.getElementById('equipBox');
 if(!box||document.getElementById('sceneModeSeg'))return;
 var d=document.createElement('div');
 d.id='sceneModeSeg';
 d.style.cssText='display:none;align-items:center;justify-content:center;gap:6px;padding:8px 6px 2px;flex-wrap:wrap';
 d.innerHTML='<span style="color:#ffe9a8;font-size:12px;font-weight:700">場景日夜</span>'+
  segBtn('auto','跟隨香港時間')+segBtn('day','強制白天')+segBtn('night','強制黑夜');
 box.insertBefore(d,box.firstChild);
 var grid=document.getElementById('equipGrid');
 var sync=function(){d.style.display=(grid&&grid.querySelector('img[data-scene]'))?'flex':'none';};
 sync();
 if(grid&&window.MutationObserver)new MutationObserver(sync).observe(grid,{childList:true});
}
function syncSeg(){
 var m=pref();
 document.querySelectorAll('[data-scenemode]').forEach(function(b){
  var on=b.getAttribute('data-scenemode')===m;
  b.style.background=on?'linear-gradient(180deg,#ffe9a8,#d9a92c)':'rgba(14,8,28,.94)';
  b.style.color=on?'#241a05':'#ffe9a8';
  b.setAttribute('aria-pressed',on?'true':'false');
 });
}
function bindSeg(){
 document.querySelectorAll('[data-scenemode]').forEach(function(b){
  if(b.__hkSceneBound)return;b.__hkSceneBound=true;
  b.addEventListener('click',function(){setMode(b.getAttribute('data-scenemode'));});
 });
}
function setMode(m){
 if(m!=='auto'&&m!=='day'&&m!=='night')return;
 try{localStorage.setItem('hk-scene-mode',m);}catch(e){}
 refresh();
 try{window.dispatchEvent(new CustomEvent('hk-scene-mode-change',{detail:{mode:m,resolved:resolved()}}));}catch(e){}
}
window.HKSceneFX={pref:pref,resolved:resolved,setMode:setMode,refresh:refresh,slug:slug};
document.addEventListener('visibilitychange',function(){if(document.hidden)stop();else start();});
window.addEventListener('storage',function(e){
 if(e.key==='hk-equipped-scene'||e.key==='hk-scene-mode')refresh();
});
/* auto 模式跨越 06:00/18:00 自動切換 */
setInterval(function(){if(pref()==='auto')refresh();},60000);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
})();

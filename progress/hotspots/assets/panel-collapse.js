/* 中間視窗摺疊 2026-12-14: 撳掣收起成個 #panel,只留右上角細掣;再撳開返 */
(function(){
  var panel=document.getElementById('panel');
  if(!panel||document.querySelector('.hk-panel-toggle'))return;
  var host=panel.closest('#phone')||panel.parentElement||document.body;
  var style=document.createElement('style');
  style.textContent=
    '#phone>.hk-panel-toggle,.hk-panel-toggle{position:absolute;z-index:999!important;pointer-events:auto!important;width:30px;height:30px;padding:0;border-radius:50%;'+
    'border:1px solid rgba(232,201,116,.95);background:rgba(24,16,48,.92);color:#ffe9a8;cursor:pointer;'+
    'display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent;'+
    'box-shadow:0 2px 8px rgba(0,0,0,.35)}'+
    '.hk-panel-toggle:active{transform:scale(.92)}'+
    '.hk-panel-toggle svg{width:15px;height:15px;display:block;fill:currentColor;pointer-events:none}'+
    '#panel.hk-collapsed{display:none!important}'+
    '.hk-panel-frame-patch{position:absolute;inset:0;z-index:2;display:none;pointer-events:none;'+
    'background:radial-gradient(ellipse at 50% 42%,rgba(92,104,142,.96),rgba(24,34,66,.98) 62%,rgba(10,18,38,.98));'+
    'background-size:cover;background-position:center bottom;background-repeat:no-repeat}'+
    '.hk-panel-frame-patch.on{display:block}';
  document.head.appendChild(style);

  var btn=document.createElement('button');
  btn.type='button';
  btn.className='hk-panel-toggle';

  var isNight=/\/night\.html$/.test(location.pathname);
  var patch=null;
  if(isNight){
    patch=document.createElement('div');
    patch.className='hk-panel-frame-patch';
    patch.setAttribute('aria-hidden','true');
    panel.parentElement.insertBefore(patch,panel);
  }
  var patchLoading=false;
  function loadPatchBg(){
    if(!patch||patchLoading)return;
    var apply=function(){
      var d=window.HK_SCENE_BG&&window.HK_SCENE_BG['維多利亞港'];
      if(d&&d[0])patch.style.backgroundImage='linear-gradient(rgba(5,3,14,.48),rgba(5,3,14,.32) 45%,rgba(5,3,14,.58)),url('+d[0]+')';
    };
    if(window.HK_SCENE_BG&&window.HK_SCENE_BG['維多利亞港']){apply();return;}
    patchLoading=true;
    var sc=document.createElement('script');
    sc.src='assets/scene-bg-victoria.js';
    sc.onload=apply;
    document.head.appendChild(sc);
  }
  function updatePatch(){
    if(!patch)return;
    var on=panel.classList.contains('hk-collapsed')&&!host.classList.contains('hk-scene-on');
    patch.classList.toggle('on',on);
    if(on)loadPatchBg();
  }
  var ratioX=null,ratioY=null;
  function place(){
    var hr=host.getBoundingClientRect();
    if(!hr.width||!hr.height)return;
    if(!panel.classList.contains('hk-collapsed')){
      var pr=panel.getBoundingClientRect();
      if(pr.width&&pr.height){
        /* 掣貼住視窗右上角內側;收起後留喺同一位置 */
        ratioX=(pr.right-hr.left-35)/hr.width;
        ratioY=(pr.top-hr.top+5)/hr.height;
        if(patch){
          var ex=hr.width*0.032,ey=hr.height*0.009;
          var t=Math.max(0,(pr.top-hr.top-ey)/hr.height*100),
              r=Math.max(0,(hr.right-pr.right-ex)/hr.width*100),
              b=Math.max(0,(hr.bottom-pr.bottom-ey)/hr.height*100),
              l=Math.max(0,(pr.left-hr.left-ex)/hr.width*100);
          patch.style.clipPath='inset('+t+'% '+r+'% '+b+'% '+l+'% round 6px)';
        }
      }
    }
    if(ratioX===null||ratioY===null)return;
    btn.style.left=Math.max(2,Math.min(hr.width-32,ratioX*hr.width))+'px';
    btn.style.top=Math.max(2,Math.min(hr.height-32,ratioY*hr.height))+'px';
  }
  function sync(){
    var c=panel.classList.contains('hk-collapsed');
    btn.innerHTML=c
      ?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17 4 8h16z"/></svg>'
      :'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7l8 9H4z"/></svg>';
    btn.setAttribute('aria-expanded',c?'false':'true');
    btn.setAttribute('aria-label',c?'展開中間視窗':'收起成個中間視窗');
    btn.title=c?'展開視窗':'收起視窗';
    updatePatch();
  }
  btn.addEventListener('click',function(e){
    e.preventDefault();
    e.stopPropagation();
    if(!panel.classList.contains('hk-collapsed'))place();
    panel.classList.toggle('hk-collapsed');
    try{sessionStorage.setItem('hk-panel-collapsed',panel.classList.contains('hk-collapsed')?'1':'0');}catch(_){}
    sync();
    place();
  });
  host.appendChild(btn);
  place();
  try{if(sessionStorage.getItem('hk-panel-collapsed')==='1')panel.classList.add('hk-collapsed');}catch(_){}
  sync();
  place();
  requestAnimationFrame(place);
  setTimeout(place,350);
  window.addEventListener('resize',place);
  window.addEventListener('orientationchange',function(){setTimeout(place,80);});
  if(patch&&window.MutationObserver){
    try{new MutationObserver(updatePatch).observe(host,{attributes:true,attributeFilter:['class']});}catch(_){}
    setTimeout(loadPatchBg,1500);
  }
  if(window.ResizeObserver){
    try{
      var ro=new ResizeObserver(function(){place();});
      ro.observe(host);
      ro.observe(panel);
    }catch(_){}
  }
})();

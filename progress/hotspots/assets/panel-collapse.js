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
    '.hk-panel-frame-patch{position:absolute;left:27.5%;top:33%;width:45%;height:34%;z-index:0;display:none;pointer-events:none;'
    +'background:url(data:image/webp;base64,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) center/100% 100% no-repeat}'+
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
  function updatePatch(){
    if(!patch)return;
    var on=panel.classList.contains('hk-collapsed')&&!host.classList.contains('hk-scene-on');
    patch.classList.toggle('on',on);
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
  }
  if(window.ResizeObserver){
    try{
      var ro=new ResizeObserver(function(){place();});
      ro.observe(host);
      ro.observe(panel);
    }catch(_){}
  }
})();

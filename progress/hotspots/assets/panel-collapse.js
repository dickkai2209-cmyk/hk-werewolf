/* 中間視窗摺疊 2026-12-14: night/day #panel 可摺起只剩標題列,方便睇座位 */
(function(){
  var panel=document.getElementById('panel');
  if(!panel||panel.querySelector('.hk-panel-toggle'))return;
  var style=document.createElement('style');
  style.textContent=
    '#panel .hk-panel-toggle{position:absolute;right:5px;top:5px;z-index:9;width:27px;height:27px;padding:0;border-radius:50%;'+
    'border:1px solid rgba(232,201,116,.9);background:rgba(24,16,48,.88);color:#ffe9a8;font-size:13px;line-height:1;cursor:pointer;'+
    'display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent}'+
    '#panel .hk-panel-toggle:active{transform:scale(.92)}'+
    '#panel{transition:height .25s ease,max-height .25s ease}'+
    '#panel.hk-collapsed{height:auto!important;max-height:64px!important;min-height:0!important}'+
    '#panel.hk-collapsed #panelBody,#panel.hk-collapsed #panelMore{display:none!important}'+
    '#panel.hk-collapsed h2{padding-right:34px}';
  document.head.appendChild(style);
  var btn=document.createElement('button');
  btn.type='button';btn.className='hk-panel-toggle';
  function sync(){
    var c=panel.classList.contains('hk-collapsed');
    btn.textContent=c?'▾':'▴';
    btn.setAttribute('aria-expanded',c?'false':'true');
    btn.setAttribute('aria-label',c?'展開中間視窗':'摺疊中間視窗');
    btn.title=c?'展開':'摺疊';
  }
  btn.addEventListener('click',function(e){
    e.stopPropagation();
    panel.classList.toggle('hk-collapsed');
    try{sessionStorage.setItem('hk-panel-collapsed',panel.classList.contains('hk-collapsed')?'1':'0');}catch(_){}
    sync();
  });
  panel.appendChild(btn);
  try{if(sessionStorage.getItem('hk-panel-collapsed')==='1')panel.classList.add('hk-collapsed');}catch(_){}
  sync();
})();

/* 部件 rig 載入器（寵物+人物）：按需載 assets/pet-rig/<slug>.js 或 assets/char-rig/<slug>.js
   mountRig(container,kind,slug,heightPx)：成功回 true；失敗保留原圖。 */
(function(){
  var loaded={};
  function build(el,d,slug,heightPx){
    var rig=document.createElement('span');
    rig.className='petrig'+(heightPx?' rigabs':''); rig.dataset.pet=slug; rig.setAttribute('aria-hidden','true');
    if(heightPx){rig.style.height=heightPx+'px';rig.style.width=Math.round(heightPx*d.ar)+'px';rig.style.bottom='4px';}
    var seed=0;for(var i=0;i<slug.length;i++)seed+=slug.charCodeAt(i);
    function layer(src,cls,px,py,delay){
      var im=document.createElement('img');im.src=src;im.alt='';im.className=cls;im.draggable=false;
      if(px!=null)im.style.transformOrigin=px+'% '+py+'%';
      if(delay)im.style.animationDelay=delay+'s';
      rig.appendChild(im);
    }
    layer(d.base,'pr-base',null,null,-(seed%7)*0.31);
    d.parts.forEach(function(p,i){layer(p.src,'pr-'+p.a,p.px,p.py,-((seed+i*3)%9)*0.37);});
    el.appendChild(rig);return true;
  }
  window.mountRig=function(el,kind,slug,heightPx){
    if(!el||!slug)return false;
    var store=kind==='char'?window.HKCHARRIG:window.HKPETRIG;
    if(store&&store[slug])return build(el,store[slug],slug,heightPx);
    var key=kind+'/'+slug;
    if(loaded[key])return false; loaded[key]=1;
    var s=document.createElement('script');
    s.src='assets/'+(kind==='char'?'char-rig':'pet-rig')+'/'+slug+'.js';
    s.onload=function(){var st=kind==='char'?window.HKCHARRIG:window.HKPETRIG;
      if(st&&st[slug]&&build(el,st[slug],slug,heightPx)){var im=el.querySelector('img:not(.petrig img)');if(im)im.style.opacity='0';}};
    document.head.appendChild(s);return false;
  };
})();

/* 部件 rig 載入器（寵物+人物）：按需載 assets/pet-rig/<slug>.js 或 assets/char-rig/<slug>.js
   mountRig(container,kind,slug,heightPx)：成功回 true；失敗保留原圖。
   2026-12-14 重構：呼吸（CSS pr-breathe 腳底原點）+ 自動眨眼（2.5–4.5s 隨機、偶爾連眨）
   + 點擊專屬開心反應/愛心粒子 + 機械齒輪/鏡片、鬼火繞行、兔鼻抽動。嚴禁整張 translateY。 */
(function(){
  var loaded={};
  /* 眼位 [x1,y,x2,y,眼闊%,眼皮色]（x2=0 單眼側面）；座標按透明原圖量度估算 */
  var EYES={
    bat:[50,38,62,38,8,'#5a4a63'],bear:[48,30,64,30,8,'#a97a52'],bee:[44,42,58,42,9,'#f2c94c'],
    blackcat:[48,38,64,38,9,'#2b2b33'], 'bloodmoon-king':[48,32,62,32,8,'#3a2a30'],
    crow:[68,22,0,0,7,'#23232e'],deer:[30,48,0,0,9,'#7fae5a'],dove:[38,36,0,0,8,'#f4f1ea'],
    fox:[44,42,60,42,8,'#a8d8f0'],lion:[48,44,64,44,8,'#d9a45b'],mechwolf:[46,36,62,36,8,'#8a8f98'],
    moonrabbit:[72,42,84,42,7,'#f6efe6'],moonwolf:[44,36,60,36,8,'#6b7684'],owl:[48,52,64,52,9,'#c9a06a'],
    panda:[48,44,64,44,8,'#f2efe8'],penguin:[48,38,64,38,8,'#3a3f4a'],shiba:[50,40,66,40,8,'#e8a860'],
    unicorn:[34,52,0,0,8,'#3c3a63']
  };
  /* 舊動態/舊層清除（2026-12-14 Leung：人物同寵物舊動態移除，動時會重疊）：
     mount 前清走容器內所有舊 rig/mesh，並隱藏原圖——永遠只有一層喺度郁，
     快取路徑同切換寵物都唔會雙重疊圖。sceneBox 只隱藏對應嗰張，唔誤傷另一隻。 */
  function clearOld(el,kind){
    /* 只清同類舊層：寵物唔刪人物 mesh，人物唔刪寵物 rig */
    el.querySelectorAll('.petrig').forEach(function(x){
      var isChar=!!x.querySelector('.pr-chead,.pr-cupper,.pr-chem');
      if((kind==='char')===isChar)x.remove();
    });
    if(kind==='char')el.querySelectorAll('.charmesh').forEach(function(x){if(x.__stop)x.__stop();x.remove();});
    var sel=kind==='char'?'img.hero-char,img#homeCharImg':'img.hero-pet,img#homePetImg,.pet-hot>img,.petstage>img';
    var imgs=el.querySelectorAll(sel);
    if(!imgs.length)imgs=el.querySelectorAll('img');
    imgs.forEach(function(im){im.style.opacity='0';im.style.visibility='hidden';im.style.animation='none';});
  }
  function restoreOld(el){
    el.querySelectorAll('img').forEach(function(im){im.style.opacity='';im.style.visibility='';im.style.animation='none';});
  }
  function build(el,d,slug,heightPx,kind){
    clearOld(el,kind);
    var rig=document.createElement('span');
    rig.className='petrig'+(heightPx?' rigabs':''); rig.dataset.pet=slug; rig.setAttribute('aria-hidden','true');
    if(heightPx){rig.style.height=heightPx+'px';rig.style.width=Math.round(heightPx*d.ar)+'px';rig.style.bottom='4px';}
    var seed=0;for(var i=0;i<slug.length;i++)seed+=slug.charCodeAt(i);
    rig.style.animationDelay=(-(seed%7)*0.31)+'s';/* 容器呼吸相位錯開，唔齊上齊落 */
    function layer(src,cls,px,py,delay){
      var im=document.createElement('img');im.src=src;im.alt='';im.className=cls;im.draggable=false;
      if(px!=null)im.style.transformOrigin=px+'% '+py+'%';
      if(delay)im.style.animationDelay=delay+'s';
      rig.appendChild(im);
    }
    layer(d.base,'pr-base',null,null,-(seed%7)*0.31);
    d.parts.forEach(function(p,i){layer(p.src,'pr-'+p.a,p.px,p.py,-((seed+i*3)%9)*0.37);});
    if(kind==='pet'){
      var head=null,headIdx=0;d.parts.forEach(function(p,i){if(p.a==='head'){head=p;headIdx=i;}});
      /* 眨眼層跟頭部同動畫同軸心，眼皮先至貼住眼 */
      var e=EYES[slug];
      if(e){
        var bl=document.createElement('span');bl.className='pr-blinklayer pr-head';
        if(head){bl.style.transformOrigin=head.px+'% '+head.py+'%';bl.style.animationDelay=(-((seed+headIdx*3)%9)*0.37)+'s';}
        [[e[0],e[1]],[e[2],e[3]]].forEach(function(pt){
          if(!pt[0])return;
          var lid=document.createElement('span');lid.className='pr-lid';
          lid.style.left=(pt[0]-e[4]/2)+'%';lid.style.top=(pt[1]-e[4]*0.62)+'%';
          lid.style.width=e[4]+'%';lid.style.height=(e[4]*1.35)+'%';lid.style.background=e[5];
          bl.appendChild(lid);
        });
        rig.appendChild(bl);
        (function blink(){
          setTimeout(function(){
            if(!rig.isConnected)return;
            rig.classList.add('blink');
            setTimeout(function(){rig.classList.remove('blink');
              if(Math.random()<0.25)setTimeout(function(){rig.classList.add('blink');
                setTimeout(function(){rig.classList.remove('blink');},130);},170);
            },130);
            blink();
          },2500+Math.random()*2000);
        })();
      }
      if(slug==='mechwolf'){
        var gear=document.createElement('span');gear.className='pr-gear';
        gear.style.left='50%';gear.style.top='64%';
        gear.innerHTML='<svg viewBox="0 0 100 100" width="100%" height="100%"><path fill="#c9a24d" stroke="#7a5c1e" stroke-width="3" d="M50 6l6 12 13-5 2 14 14 2-5 13 12 6-12 6 5 13-14 2-2 14-13-5-6 12-6-12-13 5-2-14-14-2 5-13-12-6 12-6-5-13 14-2 2-14 13 5z"/><circle cx="50" cy="50" r="15" fill="#5a4632" stroke="#e8c877" stroke-width="4"/></svg>';
        rig.appendChild(gear);
        var lens=document.createElement('span');lens.className='pr-lens';
        lens.style.left='56%';lens.style.top='36%';rig.appendChild(lens);
      }
      if(slug==='fox'){
        var orb=document.createElement('span');orb.className='pr-fireorbit';
        [[2,58],[92,30],[78,88]].forEach(function(p,i){
          var f=document.createElement('span');f.className='pr-fire';
          f.style.left=p[0]+'%';f.style.top=p[1]+'%';f.style.animationDelay=(-i*0.23)+'s';
          orb.appendChild(f);
        });
        rig.appendChild(orb);
      }
      if(slug==='moonrabbit'){
        var nose=document.createElement('span');nose.className='pr-nose';
        nose.style.left='79%';nose.style.top='50%';rig.appendChild(nose);
      }
      /* 點擊：專屬開心動作（CSS .happy 加速尾/翼/頭/掌+壓縮）+ 愛心星塵。
         listener 只綁一次、用 el.__rig 指最新嗰隻，切換寵物唔疊加反應。 */
      el.__rig=rig;
      if(!el.__rigClickBound){el.__rigClickBound=true;
      el.addEventListener('click',function(){
        var rig=el.__rig;if(!rig||!rig.isConnected)return;
        rig.classList.remove('happy');void rig.offsetWidth;rig.classList.add('happy');
        for(var i=0;i<6;i++){
          var h=document.createElement('span');h.className='pr-heart';h.textContent=i%2?'✦':'♥';
          h.style.left=(32+Math.random()*36)+'%';h.style.top=(18+Math.random()*22)+'%';
          h.style.setProperty('--hx',(Math.random()*36-18)+'px');
          h.style.animationDelay=(i*0.07)+'s';rig.appendChild(h);
          setTimeout(function(x){x.remove();},1300,h);
        }
        setTimeout(function(){rig.classList.remove('happy');},950);
      });}
    }
    el.__rig=rig;
    el.appendChild(rig);return true;
  }
  window.mountRig=function(el,kind,slug,heightPx){
    if(!el||!slug)return false;
    var gen=(el.__rigGen||0)+1;el.__rigGen=gen;
    var store=kind==='char'?window.HKCHARRIG:window.HKPETRIG;
    if(store&&store[slug])return build(el,store[slug],slug,heightPx,kind);
    var key=kind+'/'+slug;
    if(loaded[key]){
      /* 載入中：等到再 mount，generation 守門，舊請求唔會疊上新寵 */
      var tries=0,iv=setInterval(function(){tries++;
        var st=kind==='char'?window.HKCHARRIG:window.HKPETRIG;
        if(st&&st[slug]){clearInterval(iv);if(el.__rigGen===gen)build(el,st[slug],slug,heightPx,kind);}
        else if(tries>60||el.__rigGen!==gen)clearInterval(iv);
      },100);
      return false;
    }
    loaded[key]=1;
    var s=document.createElement('script');
    s.src='assets/'+(kind==='char'?'char-rig':'pet-rig')+'/'+slug+'.js';
    s.onload=function(){var st=kind==='char'?window.HKCHARRIG:window.HKPETRIG;
      if(el.__rigGen===gen&&st&&st[slug])build(el,st[slug],slug,heightPx,kind);};
    s.onerror=function(){loaded[key]=0;if(el.__rigGen===gen)restoreOld(el);};
    document.head.appendChild(s);return false;
  };
})();

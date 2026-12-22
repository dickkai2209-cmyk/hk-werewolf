/* 寵物無損 GPU 整圖動態（2026-12-14 Leung：停用 Mesh Warping，五官100%唔崩）
   - 徹底停用寵物 Mesh 網格頂點扭曲：唔載 mesh-gl、唔切三角形、
     唔做局部頂點波浪、唔畫假眼皮/遮罩貼片。眼/鼻/嘴/齒輪/羽毛
     等原畫線條永遠完整銳利。
   - 直接用完整透明原圖（assets/pet-transparent/<slug>.js），
     嚴禁 base+部件合成：部件切割邊會喺面/耳留低破裂接縫線
     （2026-12-14 月餅兔寶實測）。畫面永遠只有一張 <img>；
     動態係 CSS GPU 整圖變形
     （transform-origin:50% 95% 底部鎖定，見 pet-rig.css），
     均勻 scale/rotate/translate，內部像素相對位置永遠唔變。
   - 分組習性（18隻全覆蓋）：
     beast 犬狼/貓狐獅 2.8s 呼吸 scaleY1->1.028 scaleX1->0.986 rotate±1deg，腳貼地；
     fly-hover 蝙蝠/蜜蜂/烏鴉 translateY0->-3px rotate±1.5deg 輕柔懸浮；
     fly-ground 白鴿/貓頭鷹 腳底接地點頭 scaleY1->1.03；
     gentle 溫馴/魔法 3.4s rotate±1.2deg scaleY1->1.022。
   - 外圍專屬柔光粒子只喺寵物四周邊緣，唔覆蓋本體/五官。
   - 源圖映射入中央70%（四邊15%安全邊距），角/翼/尾唔切邊；
     非舞台 rig 按 1/0.70 補償、舞台 rig 放大至寵物佔舞台約76%，
     視覺大小/腳底位置同舊版一致，唔踩下方24px名稱欄。
   mountRig(container,"pet",slug,heightPx)；失敗還原原圖（原圖行同一組 GPU 動態，唔靜止）。 */
(function(){
  var loaded={};
  var REDUCED=false;
  try{REDUCED=matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(e){}
  var INSET=0.15, SCALE=1-INSET*2; /* 0.70：四邊15%安全邊距，角/翼/尾唔切 */
  /* 習性分組：18隻全覆蓋（同 assets/pet-rig/ 18個數據檔一一對應） */
  var GROUP={bat:'fly',bee:'fly',crow:'fly',dove:'fly',owl:'fly',
    shiba:'beast',moonwolf:'beast','bloodmoon-king':'beast',mechwolf:'beast',blackcat:'beast',fox:'beast',lion:'beast',
    deer:'gentle',moonrabbit:'gentle',panda:'gentle',bear:'gentle',penguin:'gentle',unicorn:'gentle'};
  /* 動態模式：飛行分懸浮（蝙蝠/蜜蜂/烏鴉）同接地點頭（白鴿/貓頭鷹） */
  var MOTION={bat:'fly-hover',bee:'fly-hover',crow:'fly-hover',dove:'fly-ground',owl:'fly-ground'};
  function own60(o,k){return Object.prototype.hasOwnProperty.call(o,k);} /* ninefix60-B */
  function motionOf(slug){return (own60(MOTION,slug)?MOTION[slug]:null)||(own60(GROUP,slug)?GROUP[slug]:null)||'gentle';}
  /* 外圍粒子主題色（只喺邊緣柔光，唔遮本體） */
  var PARTICLE={unicorn:'stardust',fox:'bluefire','bloodmoon-king':'redflame',mechwolf:'goldspark',
    bat:'violet',bee:'gold',dove:'holy',owl:'violet',crow:'silver',shiba:'gold',moonwolf:'moonlight',
    blackcat:'violet',lion:'amber',deer:'emerald',moonrabbit:'pink',panda:'mint',bear:'honey',penguin:'ice'};

  function petImgs(el){
    var imgs=el.querySelectorAll('img.hero-pet,img#homePetImg,.pet-hot>img,.petstage>img');
    if(!imgs.length)imgs=el.querySelectorAll('img');
    return Array.prototype.filter.call(imgs,function(im){return !im.classList.contains('hero-char')&&!im.classList.contains('petgpu-img');});
  }
  function clearOld(el){
    el.querySelectorAll('.petrig').forEach(function(x){if(x.__stop)x.__stop();x.remove();});
    /* 載入期間原圖即刻行同一組 GPU 整圖動態（唔靜止唔消失）；
       合成圖 ready 先同步隱藏，永遠只有一層可見。 */
    petImgs(el).forEach(function(im){
      im.style.opacity='';im.style.visibility='';im.style.animation='';
    });
  }
  function hideOld(el){
    petImgs(el).forEach(function(im){
      im.style.opacity='0';im.style.visibility='hidden';im.style.animation='none';
    });
    el.classList.remove('pet-loading-fallback');
  }
  function restoreOld(el){
    /* 載入失敗：原圖還原 + 同一組 GPU 整圖動態繼續郁，唔變靜止 */
    el.classList.add('pet-loading-fallback');
    petImgs(el).forEach(function(im){
      im.style.opacity='';im.style.visibility='';im.style.animation='';
    });
  }
  function loadImg(src){
    return new Promise(function(res,rej){
      var im=new Image();im.crossOrigin='anonymous';im.onload=function(){res(im);};im.onerror=rej;im.src=src;
    });
  }

  function build(el,srcUri,ar,slug,heightPx,gen){
    clearOld(el);
    var rig=document.createElement('span');
    /* 格仔舞台：rig 先 fit 入舞台再置中，寵物只佔中央76%，
       寬翼（bat ar1.51/unicorn ar1.09）按闊縮，永遠唔出舞台、唔踩下方名稱 */
    var stage=el.classList.contains('pet-card-stage')||el.hasAttribute('data-stage');
    rig.className='petrig'+(stage?' rigstage':(heightPx?' rigabs':''));
    rig.dataset.pet=slug;
    rig.dataset.group=(own60(GROUP,slug)?GROUP[slug]:null)||'gentle'; /* ninefix60-B */
    rig.dataset.motion=motionOf(slug);
    rig.dataset.particle=(own60(PARTICLE,slug)?PARTICLE[slug]:null)||'gold'; /* ninefix60-B */
    rig.setAttribute('aria-hidden','true');
    var visualH=heightPx||el.clientHeight||120;
    /* 視覺寵物同時 fit 入容器闊+高，鼻/角/尾/翼完整入框唔俾容器邊平切；
       rig 按 1/0.70 放大，溢出容器嘅只係15%透明安全邊距，腳底不變。 */
    if(!stage&&heightPx&&el.clientWidth&&el.clientHeight){
      visualH=Math.min(visualH,el.clientHeight-4,(el.clientWidth-4)/ar);
    }
    var rigH=Math.round(visualH/SCALE), rigW=Math.round(visualH*ar/SCALE);
    if(stage){
      var sw=el.clientWidth||120, sh=el.clientHeight||120;
      rigH=Math.floor(Math.min(sh,sw/ar)*(0.76/SCALE)); rigW=Math.floor(rigH*ar);
      rig.style.height=rigH+'px';rig.style.width=rigW+'px';
    }else if(heightPx){
      rig.style.height=rigH+'px';rig.style.width=rigW+'px';
      rig.style.bottom=(4-Math.round(rigH*INSET))+'px';
    }
    /* GPU 整圖層：盒正好係視覺寵物範圍（rig 中央70%），
       transform-origin 50% 95% 即腳底，整圖均勻變形唔扭五官 */
    var gpu=document.createElement('span');
    gpu.className='petgpu';
    var seed=0;for(var i=0;i<slug.length;i++)seed+=slug.charCodeAt(i)*(i+3);
    gpu.style.animationDelay=(-(seed%280)/100)+'s'; /* 每隻相位錯開，唔同步 */
    var img=document.createElement('img');
    img.className='petgpu-img';img.alt='';img.draggable=false;
    img.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;pointer-events:none;opacity:1!important;visibility:visible!important;animation:none!important';
    gpu.appendChild(img);
    rig.appendChild(gpu);
    /* 外圍專屬柔光粒子：只喺 rig 四周邊緣（寵物本體喺中央70%），唔覆蓋五官 */
    if(!REDUCED){
      [[4,22],[95,16],[7,76],[93,82],[50,3],[15,6],[88,50],[3,52]].forEach(function(pos,i){
        var sp=document.createElement('span');sp.className='pr-particle';
        sp.style.left=pos[0]+'%';sp.style.top=pos[1]+'%';
        sp.style.animationDelay=(i*0.47)+'s';
        sp.style.animationDuration=(2.6+(i%4)*0.55)+'s';
        rig.appendChild(sp);
      });
    }
    el.appendChild(rig);
    el.__rig=rig;
    rig.__stop=function(){};

    /* 點擊開心反應：整圖輕彈（transform 同 CSS scale/rotate 獨立屬性疊加，
       唔扭五官）+ 愛心星塵粒子 */
    if(!el.__rigClickBound){el.__rigClickBound=true;
      el.addEventListener('click',function(){
        var r=el.__rig;if(!r||!r.isConnected||!r.__happy)return;
        r.__happy();
        for(var i=0;i<6;i++){
          /* 純CSS形狀粒子(心/四角星),嚴禁Unicode符號字元,手機缺字會變☒方格 */
          var h=document.createElement('span');h.className='pr-heart '+(i%2?'pr-spark':'pr-love');h.setAttribute('aria-hidden','true');
          h.style.left=(38+Math.random()*24)+'%';h.style.top=(24+Math.random()*18)+'%';
          h.style.setProperty('--hx',(Math.random()*36-18)+'px');
          h.style.animationDelay=(i*0.07)+'s';r.appendChild(h);
          setTimeout(function(x){x.remove();},1300,h);
        }
      });}
    rig.__happy=function(){
      if(REDUCED||!gpu.animate)return;
      gpu.animate([
        {transform:'translateY(0) scale(1)'},
        {transform:'translateY(-5px) scale(1.03)'},
        {transform:'translateY(0) scale(1)'}
      ],{duration:460,easing:'ease-out'});
    };

    /* 完整透明原圖直出，零切割零合成，面/耳唔會有破裂接縫線 */
    img.onload=function(){
      if(el.__rigGen!==gen||!rig.isConnected)return;
      rig.classList.add('ready');
      hideOld(el);
    };
    img.onerror=function(){if(el.__rigGen===gen){rig.remove();restoreOld(el);}};
    img.src=srcUri;
    return true;
  }

  window.mountRig=function(el,kind,slug,heightPx){
    /* ninefix60-B: slug白名單,原型/路徑毒值唔載function slug/唔穿越 */
    if(!el||typeof slug!=='string'||!/^[a-z][a-z0-9-]{0,40}$/.test(slug))return false;
    heightPx=(typeof heightPx==='number'&&isFinite(heightPx)&&heightPx>0)?Math.min(600,heightPx):heightPx;
    if(kind==='char'){
      /* 人物一律 char-mesh 單一網格，唔再用舊部件 rig */
      if(window.mountCharMesh)return window.mountCharMesh(el,slug,heightPx);
      return false;
    }
    var gen=(el.__rigGen||0)+1;el.__rigGen=gen;
    el.dataset.petGroup=(own60(GROUP,slug)?GROUP[slug]:null)||'gentle'; /* ninefix60-B */
    el.dataset.petMotion=motionOf(slug);
    el.classList.add('pet-loading-fallback'); /* 載入未完成即刻整圖郁 */
    function go(uri){
      if(el.__rigGen!==gen)return;
      if(!uri){restoreOld(el);return;}
      loadImg(uri).then(function(im){
        if(el.__rigGen===gen)build(el,uri,im.naturalWidth/im.naturalHeight,slug,heightPx,gen);
      }).catch(function(){if(el.__rigGen===gen)restoreOld(el);});
    }
    if(window.HKPET&&own60(HKPET,slug)&&typeof HKPET[slug]==='string'){go(HKPET[slug]);return true;} /* ninefix60-B */
    if(window.hkPetArt){hkPetArt(slug,go);return false;}
    var key='petart/'+slug;
    if(loaded[key]){
      var tries=0,iv=setInterval(function(){tries++;
        if(window.HKPET&&own60(HKPET,slug)&&typeof HKPET[slug]==='string'){clearInterval(iv);go(HKPET[slug]);} /* ninefix60-B */
        else if(tries>60||el.__rigGen!==gen)clearInterval(iv);
      },100);
      return false;
    }
    loaded[key]=1;
    var s=document.createElement('script');
    s.src='assets/pet-transparent/'+slug+'.js';
    s.onload=function(){go(window.HKPET&&own60(HKPET,slug)&&typeof HKPET[slug]==='string'?HKPET[slug]:null);}; /* ninefix60-B */
    s.onerror=function(){loaded[key]=0;if(el.__rigGen===gen)restoreOld(el);};
    document.head.appendChild(s);return false;
  };
})();

/* 寵物 WebGL 單一連續網格動態（assets/mesh-gl.js，零接縫零碎塊）（2026-12-14 Leung 修復重疊/假眼皮/踩字切邊）
   - 徹底刪除硬編碼眼皮圓點/橢圓貼片、齒輪/鏡片/鼻尖等疊加貼片：0 假眼皮。
   - base+部件只喺離屏合成一次做單張源圖；畫面永遠只有一張 Canvas，
     所有呼吸/頭/尾/翼/耳/掌動作都係同一網格頂點以部件 alpha 權重
     smoothstep 平滑 falloff 變形，唔複製圖層、唔重影、唔撕裂。
   - 源圖映射入中央 70%（四邊 15% 安全邊距），角/翼/尾點擺都唔切邊；
     非舞台 rig 按 1/0.70 補償、舞台 rig 放大至寵物佔舞台約76%，視覺大小不變。
   - 格仔舞台模式（容器 .pet-card-stage 或 data-stage）：rig 盒先 fit 入
     舞台（保長寬比、置中），寵物佔 rig 76%（75–80% 內），名稱喺舞台
     下方獨立 24px 欄（.pet-card-name），點郁都唔踩字唔切翼。
   - 非舞台（主頁/小窩）：視覺寵物 fit 入容器闊+高（寬寵按闊縮），
     rig 盒按 1/0.70 放大補償，溢出嘅只係透明安全邊距，腳底不變，
     鼻/角/尾/翼完整露出唔俾容器邊平切。
   mountRig(container,"pet",slug,heightPx)；失敗還原原圖。 */
(function(){
  var loaded={};
  var REDUCED=false;
  try{REDUCED=matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(e){}
  var INSET=0.15, SCALE=1-INSET*2; /* 0.70：四邊15%安全邊距，角/翼/尾唔切 */
  /* 習性分組（保底節奏+文件對照）：飛行拍翼/犬狼貓狐獅/溫馴魔法，18隻全覆蓋 */
  var GROUP={bat:'fly',bee:'fly',dove:'fly',owl:'fly',crow:'fly',
    shiba:'beast',moonwolf:'beast','bloodmoon-king':'beast',mechwolf:'beast',blackcat:'beast',fox:'beast',lion:'beast',
    deer:'gentle',moonrabbit:'gentle',panda:'gentle',bear:'gentle',penguin:'gentle',unicorn:'gentle'};
  var SPARK={unicorn:1,fox:1,dove:1,mechwolf:1}; /* 純外圍微光粒子，唔覆蓋五官 */
  function clamp(v,a,b){return v<a?a:v>b?b:v;}
  var glQueue=null;
  function withMeshGL(cb){
    if(window.HKMeshGL){cb();return;}
    if(!glQueue){glQueue=[];var sc=document.createElement('script');sc.src='assets/mesh-gl.js';
      sc.onload=sc.onerror=function(){var q=glQueue;glQueue=null;q.forEach(function(f){f();});};
      document.head.appendChild(sc);}
    glQueue.push(cb);
  }
  function smooth(a,b,x){var t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);}
  function gauss(y,c,w){var d=(y-c)/w;return Math.exp(-d*d);}

  function petImgs(el){
    var imgs=el.querySelectorAll('img.hero-pet,img#homePetImg,.pet-hot>img,.petstage>img');
    if(!imgs.length)imgs=el.querySelectorAll('img');
    return Array.prototype.filter.call(imgs,function(im){return !im.classList.contains('hero-char');});
  }
  function clearOld(el){
    el.querySelectorAll('.petrig').forEach(function(x){if(x.__stop)x.__stop();x.remove();});
    /* 載入期間原圖即刻行 CSS 底部錨點呼吸保底（唔靜止唔消失）；
       第一幀 mesh 畫好先同步隱藏，永遠只有一層可見。 */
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
    /* 載入失敗：原圖還原 + CSS 保底呼吸繼續郁，唔變靜止 */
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

  function build(el,d,slug,heightPx,gen){
    clearOld(el);
    var rig=document.createElement('span');
    /* 格仔舞台：rig 先 fit 入舞台再置中，寵物只佔中央 76%，
       寬翼（bat ar1.51/unicorn ar1.09）按闊縮，永遠唔出舞台、唔踩下方名稱 */
    var stage=el.classList.contains('pet-card-stage')||el.hasAttribute('data-stage');
    rig.className='petrig'+(stage?' rigstage':(heightPx?' rigabs':''));
    rig.dataset.pet=slug;rig.dataset.group=GROUP[slug]||'gentle';rig.setAttribute('aria-hidden','true');
    var visualH=heightPx||el.clientHeight||120;
    /* 方形切邊根源修復（2026-12-14）：源圖 alpha 貼邊裁切（四邊約1px），
       heightPx 只係目標高，視覺寵物必須同時 fit 入容器闊+高，
       否則寬寵（unicorn ar1.09/bat ar1.51）視覺闊過容器，
       鼻/角/尾/翼俾容器邊同右掣欄平切。rig 本身按 1/0.76 放大，
       溢出容器嘅只係 12% 透明安全邊距，寵物本體完整入框。 */
    if(!stage&&heightPx&&el.clientWidth&&el.clientHeight){
      /* 再留 4px 安全邊：腳底本身離容器底 4px，頂部唔好突出；
         左右各留 2px，尾/翼擺動都唔貼容器邊同隔籬按鈕 */
      visualH=Math.min(visualH,el.clientHeight-4,(el.clientWidth-4)/d.ar);
    }
    var rigH=Math.round(visualH/SCALE), rigW=Math.round(visualH*d.ar/SCALE);
    if(stage){
      var sw=el.clientWidth||120, sh=el.clientHeight||120;
      /* rig 放大補償：寵物本體佔舞台約76%（75-80%），canvas 內四邊仍留15% */
      rigH=Math.floor(Math.min(sh,sw/d.ar)*(0.76/SCALE)); rigW=Math.floor(rigH*d.ar);
      rig.style.height=rigH+'px';rig.style.width=rigW+'px';
    }else if(heightPx){
      rig.style.height=rigH+'px';rig.style.width=rigW+'px';
      rig.style.bottom=(4-Math.round(rigH*INSET))+'px';
    }
    var canvas=document.createElement('canvas');
    canvas.className='petmesh';
    canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;opacity:1!important;visibility:visible!important';
    rig.appendChild(canvas);
    if(SPARK[slug]&&!REDUCED){
      [[3,18],[94,14],[6,72],[92,78],[50,2]].forEach(function(pos,i){
        var sp=document.createElement('span');sp.className='pr-spark';sp.textContent='✦';
        sp.style.left=pos[0]+'%';sp.style.top=pos[1]+'%';
        sp.style.animationDelay=(i*0.55)+'s';rig.appendChild(sp);
      });
    }
    el.appendChild(rig);
    el.__rig=rig;

    var seed=0;for(var i=0;i<slug.length;i++)seed+=slug.charCodeAt(i)*(i+3);
    var phase=(seed%628)/100;
    var COLS=24,ROWS=24; /* 24x24 連續網格頂點，零接縫 */
    var ctx=canvas.getContext('2d');
    var dpr=Math.min(2,window.devicePixelRatio||1);
    function sizeCanvas(){
      var w=rig.clientWidth||rigW,h=rig.clientHeight||rigH;
      canvas.width=Math.max(2,Math.round(w*dpr));
      canvas.height=Math.max(2,Math.round(h*dpr));
    }
    sizeCanvas();

    var src=null,weights=null,raf=0,running=false,visible=true,t0=performance.now(),happyT=-9;
    rig.__stop=function(){running=false;cancelAnimationFrame(raf);if(renderer)renderer.dispose();};

    /* 點擊開心反應：網格動作加速+壓縮彈跳+愛心星塵（粒子唔係貼片） */
    if(!el.__rigClickBound){el.__rigClickBound=true;
      el.addEventListener('click',function(){
        var r=el.__rig;if(!r||!r.isConnected||!r.__happy)return;
        r.__happy();
        for(var i=0;i<6;i++){
          var h=document.createElement('span');h.className='pr-heart';h.textContent=i%2?'✦':'♥';
          h.style.left=(38+Math.random()*24)+'%';h.style.top=(24+Math.random()*18)+'%';
          h.style.setProperty('--hx',(Math.random()*36-18)+'px');
          h.style.animationDelay=(i*0.07)+'s';r.appendChild(h);
          setTimeout(function(x){x.remove();},1300,h);
        }
      });}
    rig.__happy=function(){happyT=(performance.now()-t0)/1000;};

    function partAngle(a,t,happy){
      var amp=happy>0?1+happy*1.6:1;
      var s=Math.sin,speed=happy>0?2.1:1;
      if(a==='head'){
        if(slug==='owl')return Math.pow(s(t*1.05*speed+phase),3)*13*amp;
        if(slug==='crow')return Math.pow(s(t*1.35*speed+phase),3)*12*amp;
        if(slug==='mechwolf')return Math.tanh(s(t*1.3*speed+phase)*3)*5*amp;
        if(slug==='deer'||slug==='unicorn')return (s(t*0.95*speed+phase)*0.5+0.5)*7*amp-2; /* 收細:獨角鼻位唔再拉出模糊印 */
        if(slug==='dove')return Math.max(0,s(t*1.7*speed+phase))*7*amp;
        return Math.pow(s(t*1.15*speed+phase),3)*6*amp;
      }
      if(a==='tail'){
        if(slug==='fox'||slug==='unicorn')return s(t*1.9*speed+phase)*5*amp+s(t*3.1+phase)*1.6;
        if(slug==='blackcat')return s(t*2.2*speed+phase)*6*amp;
        if(slug==='mechwolf')return s(t*6.5*speed+phase)*4*amp;
        return s(t*4.0*speed+phase)*11*amp;
      }
      if(a==='wing'){
        if(slug==='bee')return s(t*105+phase)*9; /* 約16.7Hz振翅，幅度細 */
        if(slug==='dove')return -Math.pow(Math.max(0,s(t*2.5*speed+phase)),2)*9*amp;
        return -Math.pow(Math.max(0,s(t*3.2*speed+phase)),2)*14*amp;
      }
      if(a==='wingL')return -s(t*6.8*speed+phase)*10*amp;
      if(a==='wingR')return s(t*6.8*speed+phase)*10*amp;
      if(a==='ear'){
        var p=Math.pow(Math.max(0,s(t*1.4*speed+phase)),8);
        return s(t*16*speed+phase)*4*p*amp;
      }
      if(a==='paw'){
        if(slug==='shiba')return s(t*3.6*speed+phase)*14*amp;
        return Math.max(0,s(t*2.3*speed+phase))*9*amp;
      }
      if(a==='flipL')return -s(t*3.7*speed+phase)*11*amp;
      if(a==='flipR')return s(t*3.7*speed+phase)*11*amp;
      return 0;
    }

    function disp(x,y,vi,t){
      var happyAge=t-happyT;
      var happy=(happyAge>=0&&happyAge<0.95)?Math.sin(happyAge/0.95*Math.PI):0;
      /* 呼吸：腳底原點 scaleX 1↔1.02 / scaleY 1↔0.985，軀幹權重平滑 */
      var br=(Math.sin(t*Math.PI*2/3.4+phase)*0.5+0.5);
      var torso=gauss(y,0.62,0.34)*(1-smooth(0.88,1,y));
      var dx=(x-0.5)*0.034*br*torso;
      var dy=(1-y)*0.024*br*torso;
      /* 物種整體習性（同網格，唔係整圖平移） */
      if(slug==='penguin'){
        var ang=Math.sin(t*Math.PI*2/1.6+phase)*4*Math.PI/180;
        var px=0.5,py=0.98,cos=Math.cos(ang),sin=Math.sin(ang);
        var rx=px+(x-px)*cos-(y-py)*sin,ry=py+(x-px)*sin+(y-py)*cos;
        var pin=1-smooth(0.9,1,y);
        dx+=(rx-x)*pin;dy+=(ry-y)*pin;
      }
      if(slug==='moonrabbit'){
        var hop=Math.pow(Math.max(0,Math.sin(t*Math.PI*2/3.4+phase)),10);
        dx+=(x-0.5)*0.035*hop;dy+=(1-y)*-0.03*hop+(1-y)*0.045*Math.pow(Math.max(0,Math.sin(t*Math.PI*2/3.4+phase+0.7)),10);
      }
      if(happy>0){
        dx+=(x-0.5)*0.045*happy*torso;
        dy+=(1-y)*-0.035*happy*torso;
      }
      /* 部位：繞關節旋轉，alpha 權重 smoothstep falloff，連續過渡 */
      for(var i=0;i<d.parts.length;i++){
        var w=weights[i][vi];
        if(w<=0.001)continue;
        var p=d.parts[i];
        var deg=partAngle(p.a,t,happy);
        if(!deg)continue;
        var a=deg*Math.PI/180,px2=p.px/100,py2=p.py/100;
        var cos2=Math.cos(a),sin2=Math.sin(a);
        /* y 軸按長寬比校正，旋轉唔拉長 */
        var vx=(x-px2)*d.ar,vy=y-py2;
        var rx2=px2+(vx*cos2-vy*sin2)/d.ar;
        var ry2=py2+(vx*sin2+vy*cos2);
        dx+=(rx2-x)*w;dy+=(ry2-y)*w;
      }
      /* 腳底接地：最底漸減到0，唔浮唔切 */
      var ground=smooth(0.86,1,y);
      return [dx*(1-ground*0.85),dy*(1-ground)];
    }

    var renderer=null;
    function draw(t){
      if(!src||!weights||!renderer)return;
      renderer.draw(REDUCED?null:function(x,y,vi){return disp(x,y,vi,t);});
    }
    function frame(now){
      if(!running)return;
      if(!rig.isConnected){running=false;return;}
      if(visible&&!document.hidden)draw((now-t0)/1000);
      raf=requestAnimationFrame(frame);
    }
    if('IntersectionObserver' in window){
      new IntersectionObserver(function(en){visible=en[0].isIntersecting;}).observe(canvas);
    }

    /* 合成單張源圖 + 部件 alpha 權重（只做一次，畫面唔疊層） */
    var jobs=[loadImg(d.base)].concat(d.parts.map(function(p){return loadImg(p.src);}));
    Promise.all(jobs).then(function(imgs){
      if(el.__rigGen!==gen||!rig.isConnected)return;
      var base=imgs[0];
      src=document.createElement('canvas');
      src.width=base.naturalWidth;src.height=base.naturalHeight;
      var sctx=src.getContext('2d');
      imgs.forEach(function(im){sctx.drawImage(im,0,0,src.width,src.height);});
      weights=d.parts.map(function(p,i){
        var small=document.createElement('canvas');
        small.width=COLS+1;small.height=ROWS+1;
        var sc=small.getContext('2d',{willReadFrequently:true});
        sc.drawImage(imgs[i+1],0,0,COLS+1,ROWS+1);
        var data=sc.getImageData(0,0,COLS+1,ROWS+1).data;
        var w=[];
        for(var v=0;v<(COLS+1)*(ROWS+1);v++)w.push(data[v*4+3]/255);
        /* 兩次 3x3 平滑，權重連續 falloff 唔撕裂 */
        for(var pass=0;pass<2;pass++){
          var out=w.slice();
          for(var r=0;r<=ROWS;r++)for(var c=0;c<=COLS;c++){
            var sum=0,n=0;
            for(var dr=-1;dr<=1;dr++)for(var dc=-1;dc<=1;dc++){
              var rr=r+dr,cc=c+dc;
              if(rr<0||cc<0||rr>ROWS||cc>COLS)continue;
              sum+=w[rr*(COLS+1)+cc];n++;
            }
            out[r*(COLS+1)+c]=sum/n;
          }
          w=out;
        }
        var max=0;w.forEach(function(v){if(v>max)max=v;});
        if(max>0)w=w.map(function(v){return smooth(0.18,0.85,v/max);}); /* 收緊門檻:部件邊緣唔拉扯面部(兔額線) */
        return w;
      });
      sizeCanvas();
      withMeshGL(function(){
        if(el.__rigGen!==gen||!rig.isConnected)return;
        renderer=window.HKMeshGL?HKMeshGL.create(canvas,src,COLS,ROWS,INSET):null;
        if(!renderer){
          /* mesh-gl 載唔到：靜態源圖 + CSS 底部錨點呼吸保底，唔靜止 */
          var c2=canvas.getContext('2d');c2.clearRect(0,0,canvas.width,canvas.height);
          c2.drawImage(src,INSET*canvas.width,INSET*canvas.height,SCALE*canvas.width,SCALE*canvas.height);
          rig.classList.add('fallback','ready');hideOld(el);return;
        }
        draw(0.001);
        rig.classList.add('ready');
        if(!renderer.gl)rig.classList.add('fallback'); /* WebGL失敗:CSS保底接力 */
        hideOld(el);
        if(!REDUCED&&renderer.gl){running=true;raf=requestAnimationFrame(frame);}
      });
    }).catch(function(){
      if(el.__rigGen===gen){rig.remove();restoreOld(el);}
    });
    return true;
  }

  window.mountRig=function(el,kind,slug,heightPx){
    if(!el||!slug)return false;
    if(kind==='char'){
      /* 人物一律 char-mesh 單一網格，唔再用舊部件 rig */
      if(window.mountCharMesh)return window.mountCharMesh(el,slug,heightPx);
      return false;
    }
    var gen=(el.__rigGen||0)+1;el.__rigGen=gen;
    el.dataset.petGroup=GROUP[slug]||'gentle';
    el.classList.add('pet-loading-fallback'); /* 載入未完成即刻保底郁 */
    var store=window.HKPETRIG;
    if(store&&store[slug])return build(el,store[slug],slug,heightPx,gen);
    var key='pet/'+slug;
    if(loaded[key]){
      var tries=0,iv=setInterval(function(){tries++;
        var st=window.HKPETRIG;
        if(st&&st[slug]){clearInterval(iv);if(el.__rigGen===gen)build(el,st[slug],slug,heightPx,gen);}
        else if(tries>60||el.__rigGen!==gen)clearInterval(iv);
      },100);
      return false;
    }
    loaded[key]=1;
    var s=document.createElement('script');
    s.src='assets/pet-rig/'+slug+'.js';
    s.onload=function(){var st=window.HKPETRIG;
      if(el.__rigGen===gen&&st&&st[slug])build(el,st[slug],slug,heightPx,gen);};
    s.onerror=function(){loaded[key]=0;if(el.__rigGen===gen)restoreOld(el);};
    document.head.appendChild(s);return false;
  };
})();

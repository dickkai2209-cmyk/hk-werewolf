/* 寵物單一連續網格動態（2026-12-14 Leung 修復重疊/假眼皮/踩字切邊）
   - 徹底刪除硬編碼眼皮圓點/橢圓貼片、齒輪/鏡片/鼻尖等疊加貼片：0 假眼皮。
   - base+部件只喺離屏合成一次做單張源圖；畫面永遠只有一張 Canvas，
     所有呼吸/頭/尾/翼/耳/掌動作都係同一網格頂點以部件 alpha 權重
     smoothstep 平滑 falloff 變形，唔複製圖層、唔重影、唔撕裂。
   - 源圖映射入舞台中央 78%（四邊約 11% 安全邊距），展開雙翼都唔切邊；
     rig 盒按 1/0.78 放大補償，寵物視覺大小同腳底位置保持不變。
   mountRig(container,"pet",slug,heightPx)；失敗還原原圖。 */
(function(){
  var loaded={};
  var REDUCED=false;
  try{REDUCED=matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(e){}
  var INSET=0.11, SCALE=1-INSET*2; /* 0.78 */
  function clamp(v,a,b){return v<a?a:v>b?b:v;}
  function smooth(a,b,x){var t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);}
  function gauss(y,c,w){var d=(y-c)/w;return Math.exp(-d*d);}

  function clearOld(el){
    el.querySelectorAll('.petrig').forEach(function(x){if(x.__stop)x.__stop();x.remove();});
    var imgs=el.querySelectorAll('img.hero-pet,img#homePetImg,.pet-hot>img,.petstage>img');
    if(!imgs.length)imgs=el.querySelectorAll('img');
    imgs.forEach(function(im){
      if(im.classList.contains('hero-char'))return;
      im.style.opacity='0';im.style.visibility='hidden';im.style.animation='none';
    });
  }
  function restoreOld(el){
    el.querySelectorAll('img').forEach(function(im){
      if(im.classList.contains('hero-char'))return;
      im.style.opacity='';im.style.visibility='';im.style.animation='none';
    });
  }
  function loadImg(src){
    return new Promise(function(res,rej){
      var im=new Image();im.onload=function(){res(im);};im.onerror=rej;im.src=src;
    });
  }

  function build(el,d,slug,heightPx,gen){
    clearOld(el);
    var rig=document.createElement('span');
    rig.className='petrig'+(heightPx?' rigabs':'');
    rig.dataset.pet=slug;rig.setAttribute('aria-hidden','true');
    var visualH=heightPx||el.clientHeight||120;
    var rigH=Math.round(visualH/SCALE), rigW=Math.round(visualH*d.ar/SCALE);
    if(heightPx){
      rig.style.height=rigH+'px';rig.style.width=rigW+'px';
      rig.style.bottom=(4-Math.round(rigH*INSET))+'px';
    }
    var canvas=document.createElement('canvas');
    canvas.className='petmesh';
    canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;animation:none!important;opacity:1!important;visibility:visible!important';
    rig.appendChild(canvas);
    el.appendChild(rig);
    el.__rig=rig;

    var seed=0;for(var i=0;i<slug.length;i++)seed+=slug.charCodeAt(i)*(i+3);
    var phase=(seed%628)/100;
    var COLS=18,ROWS=18;
    var ctx=canvas.getContext('2d');
    var dpr=Math.min(2,window.devicePixelRatio||1);
    function sizeCanvas(){
      var w=rig.clientWidth||rigW,h=rig.clientHeight||rigH;
      canvas.width=Math.max(2,Math.round(w*dpr));
      canvas.height=Math.max(2,Math.round(h*dpr));
    }
    sizeCanvas();

    var src=null,weights=null,raf=0,running=false,visible=true,t0=performance.now(),happyT=-9;
    rig.__stop=function(){running=false;cancelAnimationFrame(raf);};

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
        if(slug==='deer'||slug==='unicorn')return (s(t*0.95*speed+phase)*0.5+0.5)*6*amp-2;
        if(slug==='dove')return Math.max(0,s(t*1.7*speed+phase))*7*amp;
        return Math.pow(s(t*1.15*speed+phase),3)*4.5*amp;
      }
      if(a==='tail'){
        if(slug==='fox'||slug==='unicorn')return s(t*1.9*speed+phase)*5*amp+s(t*3.1+phase)*1.6;
        if(slug==='blackcat')return s(t*2.2*speed+phase)*6*amp;
        if(slug==='mechwolf')return s(t*6.5*speed+phase)*4*amp;
        return s(t*4.0*speed+phase)*7*amp;
      }
      if(a==='wing'){
        if(slug==='bee')return s(t*105+phase)*9; /* 約16.7Hz振翅，幅度細 */
        if(slug==='dove')return -Math.pow(Math.max(0,s(t*2.5*speed+phase)),2)*14*amp;
        return -Math.pow(Math.max(0,s(t*3.2*speed+phase)),2)*12*amp;
      }
      if(a==='wingL')return -s(t*6.8*speed+phase)*14*amp;
      if(a==='wingR')return s(t*6.8*speed+phase)*14*amp;
      if(a==='ear'){
        var p=Math.pow(Math.max(0,s(t*1.4*speed+phase)),8);
        return s(t*16*speed+phase)*6*p*amp;
      }
      if(a==='paw'){
        if(slug==='shiba')return s(t*3.6*speed+phase)*13*amp;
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
      var dx=(x-0.5)*0.02*br*torso;
      var dy=(1-y)*0.015*br*torso;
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

    function tri(sx0,sy0,sx1,sy1,sx2,sy2,dx0,dy0,dx1,dy1,dx2,dy2){
      var den=(sy1-sy2)*(sx0-sx2)+(sx2-sx1)*(sy0-sy2);
      if(!den)return;
      var a=((sy1-sy2)*(dx0-dx2)+(sx2-sx1)*(dy0-dy2))/den;
      var b=((sy2-sy0)*(dx0-dx2)+(sx0-sx2)*(dy0-dy2))/den;
      var c=((sy1-sy2)*(dx1-dx2)+(sx2-sx1)*(dy1-dy2))/den;
      var e=((sy2-sy0)*(dx1-dx2)+(sx0-sx2)*(dy1-dy2))/den;
      var f=dx2-a*sx2-c*sy2,g=dy2-b*sx2-e*sy2;
      ctx.save();
      /* 三角形外擴0.8px重疊，消除抗鋸齒接縫線 */
      var gx=(dx0+dx1+dx2)/3,gy=(dy0+dy1+dy2)/3;
      function ex(px,py){var vx=px-gx,vy=py-gy,l=Math.hypot(vx,vy)||1;return [px+vx/l*0.8,py+vy/l*0.8];}
      var q0=ex(dx0,dy0),q1=ex(dx1,dy1),q2=ex(dx2,dy2);
      ctx.beginPath();ctx.moveTo(q0[0],q0[1]);ctx.lineTo(q1[0],q1[1]);ctx.lineTo(q2[0],q2[1]);ctx.closePath();ctx.clip();
      ctx.transform(a,b,c,e,f,g);
      var rx=Math.min(sx0,sx1,sx2)-2,ry=Math.min(sy0,sy1,sy2)-2;
      var rw=Math.max(sx0,sx1,sx2)-rx+2,rh=Math.max(sy0,sy1,sy2)-ry+2;
      ctx.drawImage(src,rx,ry,rw,rh,rx,ry,rw,rh);
      ctx.restore();
    }

    function draw(t){
      if(!src||!weights)return;
      var cw=canvas.width,ch=canvas.height;
      ctx.clearRect(0,0,cw,ch);
      var iw=src.width,ih=src.height;
      var pts=[],vi=0;
      for(var r=0;r<=ROWS;r++){pts.push([]);
        for(var c=0;c<=COLS;c++,vi++){
          var x=c/COLS,y=r/ROWS;
          var dd=REDUCED?[0,0]:disp(x,y,vi,t);
          /* 映射入中央78%安全區，四邊留約11% */
          pts[r].push([(INSET+(x+dd[0])*SCALE)*cw,(INSET+(y+dd[1])*SCALE)*ch]);
        }
      }
      for(var r2=0;r2<ROWS;r2++)for(var c2=0;c2<COLS;c2++){
        var sx0=c2/COLS*iw,sx1=(c2+1)/COLS*iw,sy0=r2/ROWS*ih,sy1=(r2+1)/ROWS*ih;
        var p00=pts[r2][c2],p10=pts[r2][c2+1],p01=pts[r2+1][c2],p11=pts[r2+1][c2+1];
        tri(sx0,sy0,sx1,sy0,sx0,sy1,p00[0],p00[1],p10[0],p10[1],p01[0],p01[1]);
        tri(sx1,sy0,sx1,sy1,sx0,sy1,p10[0],p10[1],p11[0],p11[1],p01[0],p01[1]);
      }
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
        if(max>0)w=w.map(function(v){return smooth(0.04,0.75,v/max);});
        return w;
      });
      sizeCanvas();
      draw(0.001);
      if(!REDUCED){running=true;raf=requestAnimationFrame(frame);}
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

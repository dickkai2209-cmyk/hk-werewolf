/* HK狼人殺快取 navfast 2026-12-14 (Leung: 每頁都慢有 delay)
   舊版問題:
   1) 每個 request 都 fetch 網絡重新驗證 + c.put,切一頁 = 幾十個 request
      將成頁幾 MB 重新下載一次,同新頁圖片搶頻寬/主線程。
   2) 快取名跟版本號,每次推新版 activate 就刪走成個快取,
      用戶每次更新後第一輪切頁全部冷載入。
   3) install 預載 roles-thumbs.js 1.2MB 等重檔,同首屏搶頻寬。
   新版:
   - 穩定快取名永不刪除;舊版快取內容遷移入嚟唔使重載圖片。
   - Cache-first:有快取即刻回,零網絡;冇快取先行網絡並存入。
   - 新版 SW install 時喺背景分批刷新底欄 5 頁 + 輕量 JS/CSS,其他頁用到先延遲驗證,
     唔阻導航;重數據檔 (roles-thumbs/pet-transparent/scene-bg/char-mesh 等)
     用到先背景延遲驗證一次,唔再每頁重驗。
   - 圖片 cache-first:同名換圖要改檔名或清快取先見新圖。 */
var V="hk-v20261214-commercial1-shopfx1-finalA1-charbreathfx1";
var CACHE="hk-cache-stable";
var CORE=["index.html", "roles.html", "boards.html", "friends.html", "profile.html", "assets/avatar-apply.js", "assets/bg-motion.css", "assets/bg-motion.js", "assets/char-mesh.js", "assets/char-solid.js", "assets/cloud-save.js", "assets/commercial.js", "manifest.json", "assets/fonts.css", "assets/game-dynamics.js", "assets/game-settings-overlay.js", "assets/game.js", "assets/hk-state.js", "assets/invite-presence.js", "assets/judge-lines.js", "assets/layout-guard.css", "assets/local-room.js", "assets/mesh-gl.js", "assets/mobile-375-430.css", "assets/motion.css", "assets/motion.js", "assets/pet-art.js", "assets/pet-rig.css", "assets/pet-rig.js", "assets/pet-state.js", "assets/real-room.js", "assets/result-history.js", "assets/scene-apply.js", "assets/scene-fx.js", "assets/server-client.js", "assets/skill-fx.css", "assets/skill-fx.js", "assets/tester.js", "assets/title-standard.css", "assets/voice.js", "assets/crops/nav-gold-castle.png", "assets/crops/nav-gold-wolf.png", "assets/crops/nav-gold-cards.png", "assets/crops/nav-gold-people.png", "assets/crops/nav-gold-shield.png", "assets/crops/nav-divider-gold.png", "assets/crops/ic-crystal.png", "assets/crops/ic-coin.png", "assets/crops/ic-chest.png", "assets/crops/ajie-avatar-256.webp", "assets/crops/qaB-cine-bg.webp"];
function refreshBatch(c,urls){
  var i=0;
  function next(){
    var batch=urls.slice(i,i+6); i+=6;
    if(!batch.length)return Promise.resolve();
    return Promise.all(batch.map(function(u){
      if(/\.(png|jpe?g|webp|gif|svg)$/i.test(u)){
        return c.match(u).then(function(hit){
          if(hit)return; /* 已快取圖片跳過,唔重下載 */
          return fetch(u).then(function(r){if(r&&r.ok)return c.put(u,r.clone());}).catch(function(){});
        });
      }
      return fetch(u,{cache:"no-cache"}).then(function(r){
        if(r&&r.ok)return c.put(u,r.clone());
      }).catch(function(){});
    })).then(next);
  }
  return next();
}
self.addEventListener("install",function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){return refreshBatch(c,CORE);})
    .then(function(){return self.skipWaiting();}));
});
self.addEventListener("activate",function(e){
  e.waitUntil(caches.open(CACHE).then(function(stable){
    return caches.keys().then(function(ks){
      return Promise.all(ks.filter(function(k){return k!==CACHE;}).map(function(k){
        /* 遷移舊快取 (主要係圖片) 入穩定快取,唔使重新下載 */
        return caches.open(k).then(function(old){
          return old.keys().then(function(reqs){
            return Promise.all(reqs.map(function(req){
              return stable.match(req).then(function(hit){
                if(hit)return;
                return old.match(req).then(function(r){if(r)return stable.put(req,r);});
              }).catch(function(){});
            }));
          });
        }).then(function(){return caches.delete(k);}).catch(function(){});
      }));
    });
  }).then(function(){return self.clients.claim();}));
});
var revalidated={};
function isHeavy(url){
  return /\/(roles-thumbs|pet-transparent|scene-art|scene-bg-[^/]+|judge-audio-yue|avatar-frames|role150-art)\.js$/.test(url.pathname)
    || /\/assets\/(char-mesh|pet-rig)\//.test(url.pathname);
}
self.addEventListener("fetch",function(e){
  var req=e.request; if(req.method!=="GET")return;
  var url=new URL(req.url);
  if(url.origin!==location.origin)return; /* 遠端原卡交瀏覽器 HTTP 快取 */
  var isPage=req.mode==="navigate"||/\.html$/.test(url.pathname);
  e.respondWith(caches.open(CACHE).then(function(c){
    return c.match(req,{ignoreSearch:isPage}).then(function(hit){
      if(hit){
        /* 頁面/重數據檔:每 SW 生命週期背景延遲驗證一次,唔阻顯示唔搶頻寬;
           今次即刻顯示快取版,下次入就係新版 */
        if((isPage||isHeavy(url))&&!revalidated[url.pathname]){
          revalidated[url.pathname]=1;
          e.waitUntil(new Promise(function(res){setTimeout(res,4000);}).then(function(){
            return fetch(req,{cache:"no-cache"}).then(function(r){
              if(r&&r.ok)return c.put(req,r.clone());
            }).catch(function(){});
          }));
        }
        return hit;
      }
      return fetch(req).then(function(r){
        if(r&&r.ok)c.put(req,r.clone());
        return r;
      });
    });
  }));
});

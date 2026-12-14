/* HK狼人殺快取 2026-12-13: 頁面stale-while-revalidate,圖/JS/CSS cache-first,撳頁即開 */
var V="hk-v20261214-roledetailfull1"; /* 2026-12-14 18寵GPU整圖停mesh+外圍粒子+10人物WebGL網格 */
var CORE=["index.html","roles.html","boards.html","friends.html","profile.html","assets/layout-guard.css","assets/motion.css","assets/motion.js","assets/fonts.css","assets/mobile-375-430.css","assets/title-standard.css","assets/avatar-apply.js","assets/tester.js","assets/mesh-gl.js","assets/pet-rig.js","assets/pet-rig.css","assets/char-mesh.js","assets/game-settings-overlay.js","assets/judge-lines.js","assets/scene-fx.js","assets/scene-apply.js","assets/roles-thumbs.js","assets/role150-art.js"];
self.addEventListener("install",function(e){e.waitUntil(caches.open(V).then(function(c){return Promise.all(CORE.map(function(u){return c.add(u).catch(function(){});}));}).then(function(){return self.skipWaiting();}));});
self.addEventListener("activate",function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==V;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));});
self.addEventListener("fetch",function(e){
 var req=e.request; if(req.method!=="GET")return;
 var url=new URL(req.url);
 if(url.origin!==location.origin){ return; } /* 遠端原卡交瀏覽器直載+HTTP快取,SW唔攔截避免opaque/失敗令原卡顯示唔到 */
 var isPage=req.mode==="navigate"||/\.html$/.test(url.pathname);
 e.respondWith(caches.open(V).then(function(c){return c.match(req,{ignoreSearch:isPage}).then(function(hit){
   var net=fetch(req).then(function(r){if(r&&r.ok)c.put(req,r.clone());return r;}).catch(function(){return hit;});
   return hit||net;
 });}));
});

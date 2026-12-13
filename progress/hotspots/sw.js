/* HK狼人殺快取 2026-12-13: 頁面stale-while-revalidate,圖/JS/CSS cache-first,撳頁即開 */
var V="hk-v20261213-1";
var CORE=["index.html","roles.html","boards.html","friends.html","profile.html","assets/layout-guard.css","assets/motion.css","assets/motion.js","assets/fonts.css","assets/mobile-375-430.css","assets/title-standard.css","assets/avatar-apply.js","assets/tester.js"];
self.addEventListener("install",function(e){e.waitUntil(caches.open(V).then(function(c){return Promise.all(CORE.map(function(u){return c.add(u).catch(function(){});}));}).then(function(){return self.skipWaiting();}));});
self.addEventListener("activate",function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==V;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));});
self.addEventListener("fetch",function(e){
 var req=e.request; if(req.method!=="GET")return;
 var url=new URL(req.url);
 if(url.origin!==location.origin){ /* 遠端角色卡:cache-first,第二次即出 */ e.respondWith(caches.open(V).then(function(c){return c.match(req).then(function(hit){var net=fetch(req).then(function(r){if(r&&r.ok)c.put(req,r.clone());return r;}).catch(function(){return hit;});return hit||net;});})); return; }
 var isPage=req.mode==="navigate"||/\.html$/.test(url.pathname);
 e.respondWith(caches.open(V).then(function(c){return c.match(req,{ignoreSearch:isPage}).then(function(hit){
   var net=fetch(req).then(function(r){if(r&&r.ok)c.put(req,r.clone());return r;}).catch(function(){return hit;});
   return hit||net;
 });}));
});

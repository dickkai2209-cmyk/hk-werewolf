/* 人物高清實色圖 2026-12-13:800px高清,按需只載當前人物一張,唔拖慢首頁 */
(function(){
window.HKCHARHD=window.HKCHARHD||{};var loading={};
function apply(key){document.querySelectorAll("img").forEach(function(img){var src=img.getAttribute("src")||"";var m=src.match(/char10-(\d\d)-(?:512|1024)\.webp/);if(m&&"char10-"+m[1]===key&&window.HKCHARHD[key])img.src=window.HKCHARHD[key];});}
window.__hkCharApply=apply;
function fix(img){var src=img.getAttribute("src")||"";var m=src.match(/char10-(\d\d)-(?:512|1024)\.webp/);if(!m)return;var key="char10-"+m[1];
 if(window.HKCHARHD[key]){if(src!==window.HKCHARHD[key])img.src=window.HKCHARHD[key];return;}
 if(loading[key])return;loading[key]=1;var s=document.createElement("script");s.src="assets/char-hd/"+key+".js";document.head.appendChild(s);}
function scan(){document.querySelectorAll("img").forEach(fix);}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",scan);else scan();
if(window.MutationObserver){new MutationObserver(function(muts){muts.forEach(function(mu){if(mu.type==="attributes"&&mu.target.tagName==="IMG")fix(mu.target);mu.addedNodes&&mu.addedNodes.forEach(function(n){if(n.tagName==="IMG")fix(n);else if(n.querySelectorAll)n.querySelectorAll("img").forEach(fix);});});}).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["src"]});}
})();

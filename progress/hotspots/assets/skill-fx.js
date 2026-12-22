/* ninefix62-D: skill-fx key 改名版，value file 保留原名（烘焙卡圖未換） */
/* HK狼人殺 — 技能發動動畫 + SFX（SKILL-ANIMATION-SFX-SPEC.md, Leung 2026-12-13）
視角權限：夜晚秘密技能僅發動者本人（狼隊刀人僅狼隊）可見；白天公開全場同步。
SFX：未有 wav 檔供應，暫用 WebAudio 合成，對應規格 audio/sfx/ 檔名映射；
真 wav 到位後將 SFX_FILES 指向檔案即可。受 hk-settings.sfx 開關控制。
用法：HKSkillFX.play({role,skill,module,targetSeat,visibility,actorSeat,mySeat,myRole})
      HKSkillFX.playRole(role,{targetSeat,actorSeat,mySeat,myRole,module,skill,visibility})
      playRole 自動查 ROLE_MODULE／ROLE_SKILL／ROLE_VISIBILITY／ROLE_FACTION／ART_FILE；
      未傳 mySeat／myRole 時當發動者本人視角（預覽／單機）；多人局必須傳 mySeat+myRole 先守到權限鐵律。
visibility: "secret"（僅本人）| "wolf-team"（僅狼隊）| "public"（全場）
回傳 Promise<boolean>（false = 權限唔俾睇，冇播）。 */
(function (root) {
"use strict";
/* ninefix60-B */ function own60(o,k){return !!o&&Object.prototype.hasOwnProperty.call(o,k);}function clean60(v,n){return typeof v==="string"?v.slice(0,n||40):(typeof v==="number"&&isFinite(v)?String(v).slice(0,n||40):"");}function esc60(v){return clean60(v,80).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}function artOk60(v){return typeof v==="string"&&v.length<=200000&&!/^\s*(javascript|vbscript|data\s*:\s*text)/i.test(v)?v:null;}
var FACTION_COLORS = {
good: { main: "#60A5FA", sub: "#D4AF37"},
wolf: { main: "#DC2626", sub: "#450A0A"},
third: { main: "#A855F7", sub: "#D4AF37"}
};
// 模組 → 目標回饋圖示 + 音效（規格 audio/sfx/ 檔名）
var MODULES = {
claw: { icon: "claw", sfx: "sfx_wolf_claw.wav", skill: "血月突襲"},
boom: { icon: "boom", sfx: "sfx_wolf_boom.wav", skill: "狼人自爆", shake: true},
crystal:{ icon: "crystal", sfx: "sfx_seer_crystal.wav", skill: "水晶查驗"},
heal: { icon: "heal", sfx: "sfx_witch_heal.wav", skill: "聖泉解救"},
poison: { icon: "poison", sfx: "sfx_witch_poison.wav", skill: "劇毒侵蝕"},
shield: { icon: "shield", sfx: "sfx_guard_shield.wav", skill: "聖盾守護"},
gun: { icon: "gun", sfx: "sfx_gun_shot.wav", skill: "開槍帶走"},
duel: { icon: "duel", sfx: "sfx_knight_duel.wav", skill: "榮耀決鬥"},
flip: { icon: "flip", sfx: "sfx_idiot_flip.wav", skill: "翻牌出局·可發言", flip: true},
market: { icon: "market", sfx: "sfx_black_market.wav", skill: "神秘交易"},
cupid: { icon: "heart", sfx: "sfx_cupid_arrow.wav", skill: "情侶連線"},
sheriff:{ icon: "sheriff", sfx: "sfx_magic_cast.wav", skill: "警長當選"},
dream: { icon: "dream", sfx: "sfx_dream_capture.wav", skill: "夢境攝取"},
charm: { icon: "charm", sfx: "sfx_wolf_charm.wav", skill: "魅惑之吻"},
learn: { icon: "learn", sfx: "sfx_mech_learn.wav", skill: "機械學習"},
swap: { icon: "swap", sfx: "sfx_magic_swap.wav", skill: "魔術交換"},
curse: { icon: "curse", sfx: "sfx_curse_mark.wav", skill: "詛咒印記"},
bite: { icon: "bite", sfx: "sfx_vampire_bite.wav", skill: "咬噬吸血"},
roar: { icon: "roar", sfx: "sfx_beast_roar.wav", skill: "野獸咆哮", shake: true},
bless: { icon: "bless", sfx: "sfx_holy_bless.wav", skill: "聖光祝福"},
bride: { icon: "bride", sfx: "sfx_ghost_bride.wav", skill: "鬼魅婚約"},
shadow:{ icon: "shadow", sfx: "sfx_shadow_strike.wav", skill: "影子襲擊"},
dance: { icon: "dance", sfx: "sfx_moon_dance.wav", skill: "月下舞步"},
freeze:{ icon: "freeze", sfx: "sfx_ice_freeze.wav", skill: "冰封封印"},
time: { icon: "time", sfx: "sfx_time_warp.wav", skill: "時空扭曲"},
grave: { icon: "grave", sfx: "sfx_grave_check.wav", skill: "守墓查驗"},
hunt: { icon: "hunt", sfx: "sfx_demon_hunt.wav", skill: "獵魔審判"},
phantom:{ icon: "phantom", sfx: "sfx_phantom_guard.wav", skill: "幻影守護"},
white: { icon: "white", sfx: "sfx_white_card.wav", skill: "白牌揭示", flip: true},
magic: { icon: "sparkle", sfx: "sfx_magic_cast.wav", skill: "發動技能"}
};
// 角色 → 預設模組（通用兜底：其餘角色依陣營法陣 + magic）
var ROLE_MODULE = {
// 狼隊落刀／咬人
"狼人": "claw", "狼王": "claw", "狼父": "claw", "狼女": "claw",
"白狼王": "boom",
// 查驗
"預言家": "crystal", "通靈師": "crystal", "石像鬼": "crystal",
// 女巫／守護／夢境／守墓
"女巫": "heal", "守衛": "shield", "守衞": "shield",
"攝夢人": "dream", "守墓人": "grave",
// 魅惑／詛咒
"狼美人": "charm", "狼妃": "charm",
"血月使徒": "curse", "夢魘": "curse", "夜魘": "curse", "假面": "curse",
// 白天公開：開槍／決鬥／翻牌
"獵人": "gun", "超級獵人": "gun", "騎士": "duel",
"白癡": "flip", "白痴": "flip",
// 獵魔／機械學習
"獵魔人": "hunt",
"機械狼": "learn", "大機": "learn", "小機": "learn", "覺醒機械狼": "learn",
// 祝福／情侶／冰封／咆哮／白牌／幻影
"王子": "bless", "聖僧": "bless", "聖徒": "bless", "神父": "bless",
"丘比特": "cupid", "邱比特": "cupid", "混血兒": "cupid", "混子": "cupid",
"白女巫": "freeze", "壞女巫": "freeze",
"獅子": "roar", "熊": "roar", "熊貓": "roar",
"旋風旅人": "white", "白牌": "white",
"幻影侍衞": "phantom", "幻影侍衛": "phantom",
// 交易／時空／交換
"黑市商人": "market", "超級黑商": "market",
"秦始皇": "time", "穿越劍客": "time",
"魔術師": "swap", "詭術師": "swap",
// 咬噬／舞步／新娘／影子／平民
"吸血鬼": "bite", "殭屍": "bite",
"舞者": "dance", "鬼魅新娘": "bride",
"影子": "shadow", "復仇者": "shadow",
"平民": "magic"
};
// 角色 → 技能名（橫幅用；傳 opts.module 覆寫時改用該模組技能名，除非同時傳 opts.skill）
var ROLE_SKILL = {
"狼人": "血月突襲", "狼王": "血月突襲", "狼父": "血月突襲", "狼女": "血月突襲",
"白狼王": "狼人自爆",
"預言家": "水晶查驗", "通靈師": "通靈查驗", "石像鬼": "石像查驗",
"女巫": "聖泉解救", "守衛": "聖盾守護", "守衞": "聖盾守護",
"攝夢人": "夢境攝取", "守墓人": "守墓查驗",
"狼美人": "魅惑之吻", "狼妃": "魅惑封印",
"血月使徒": "血月詛咒", "夢魘": "夢魘詛咒", "夜魘": "夜魘詛咒", "假面": "假面詛咒",
"獵人": "開槍帶走", "超級獵人": "開槍帶走", "騎士": "榮耀決鬥",
"白癡": "翻牌出局·可發言", "白痴": "翻牌出局·可發言",
"獵魔人": "獵魔審判",
"機械狼": "機械學習", "大機": "機械學習", "小機": "機械學習", "覺醒機械狼": "覺醒學習",
"王子": "王子祝福", "聖僧": "聖光祝福", "聖徒": "聖徒祝福", "神父": "神父祝福",
"丘比特": "情侶連線", "邱比特": "情侶連線", "混血兒": "混血認親", "混子": "混血認親",
"白女巫": "冰封祝福", "壞女巫": "冰封詛咒",
"獅子": "獅王咆哮", "熊": "巨熊咆哮", "熊貓": "熊貓咆哮",
"旋風旅人": "白牌揭示", "白牌": "白牌揭示",
"幻影侍衞": "幻影守護", "幻影侍衛": "幻影守護",
"黑市商人": "神秘交易", "超級黑商": "神秘交易",
"秦始皇": "時空扭曲", "穿越劍客": "時空穿梭",
"魔術師": "魔術交換", "詭術師": "詭術交換",
"吸血鬼": "吸血咬噬", "殭屍": "殭屍咬噬",
"舞者": "月下舞步", "鬼魅新娘": "鬼魅婚約",
"影子": "影子襲擊", "復仇者": "復仇影襲",
"平民": "發動技能"
};
// 權限鐵律：secret=夜晚秘密僅本人 / wolf-team=狼隊落刀僅狼隊 / public=白天公開全場
var ROLE_VISIBILITY = {
"狼人": "wolf-team", "狼王": "wolf-team", "狼父": "wolf-team", "狼女": "wolf-team",
"白狼王": "public",
"預言家": "secret", "通靈師": "secret", "石像鬼": "secret",
"女巫": "secret", "守衛": "secret", "守衞": "secret",
"攝夢人": "secret", "守墓人": "secret",
"狼美人": "secret", "狼妃": "secret",
"血月使徒": "secret", "夢魘": "secret", "夜魘": "secret", "假面": "secret",
"獵人": "public", "超級獵人": "public", "騎士": "public",
"白癡": "public", "白痴": "public",
"獵魔人": "secret",
"機械狼": "secret", "大機": "secret", "小機": "secret", "覺醒機械狼": "secret",
"王子": "public", "聖僧": "secret", "聖徒": "secret", "神父": "secret",
"丘比特": "secret", "邱比特": "secret", "混血兒": "secret", "混子": "secret",
"白女巫": "secret", "壞女巫": "secret",
"獅子": "public", "熊": "public", "熊貓": "public",
"旋風旅人": "public", "白牌": "public",
"幻影侍衞": "secret", "幻影侍衛": "secret",
"黑市商人": "secret", "超級黑商": "secret",
"秦始皇": "secret", "穿越劍客": "secret",
"魔術師": "secret", "詭術師": "secret",
"吸血鬼": "secret", "殭屍": "secret",
"舞者": "secret", "鬼魅新娘": "secret",
"影子": "secret", "復仇者": "secret",
"平民": "public"
};
// 模組覆寫時嘅權限（例：狼王傳 module:"gun" 開槍=public，女巫傳 module:"poison"=secret）
var MODULE_VISIBILITY = {
claw: "wolf-team", boom: "public", crystal: "secret", heal: "secret", poison: "secret",
shield: "secret", gun: "public", duel: "public", flip: "public", market: "secret",
cupid: "secret", sheriff: "public", dream: "secret", charm: "secret", learn: "secret",
swap: "secret", curse: "secret", bite: "secret", roar: "public", bless: "secret",
bride: "secret", shadow: "secret", dance: "secret", freeze: "secret", time: "secret",
grave: "secret", hunt: "secret", phantom: "secret", white: "public", magic: "public"
};
// 陣營（法陣顏色；HKGame.factionOf 有就用佢，冇就查呢張表）good=神職/平民 wolf=狼人 third=中立/第三方
var ROLE_FACTION = {
"狼人": "wolf", "狼王": "wolf", "狼父": "wolf", "狼女": "wolf", "白狼王": "wolf",
"石像鬼": "wolf", "狼美人": "wolf", "狼妃": "wolf", "血月使徒": "wolf",
"夢魘": "wolf", "夜魘": "wolf", "假面": "wolf",
"機械狼": "wolf", "大機": "wolf", "小機": "wolf", "覺醒機械狼": "wolf",
"白女巫": "wolf", "壞女巫": "wolf", "秦始皇": "wolf", "詭術師": "wolf",
"吸血鬼": "wolf",
"預言家": "good", "通靈師": "good", "女巫": "good", "守衛": "good", "守衞": "good",
"攝夢人": "good", "守墓人": "good", "獵人": "good", "超級獵人": "good",
"騎士": "good", "白癡": "good", "白痴": "good", "獵魔人": "good",
"王子": "good", "聖僧": "good", "聖徒": "good", "神父": "good",
"獅子": "good", "熊": "good", "熊貓": "good", "旋風旅人": "good",
"幻影侍衞": "good", "幻影侍衛": "good", "穿越劍客": "good", "魔術師": "good",
"舞者": "good", "平民": "good", "白牌": "good", "黑市商人": "good",
"丘比特": "third", "邱比特": "third", "混血兒": "third", "混子": "third",
"超級黑商": "third", "殭屍": "third", "鬼魅新娘": "third",
"影子": "third", "復仇者": "third"
};
/* 33特殊角色專屬卡片動畫（2026-12-15 Leung）：每角色獨立出場動態+圖騰+配色+技能名 */
var ROLE_ANIM33={
"血月使徒":{anim:"bloodmoon",motif:"moon",main:"#dc2626",sub:"#7f1d1d",skill:"血月封神"},
"獵魔人":{anim:"demonhunt",motif:"crossbow",main:"#f5d76e",sub:"#f97316",skill:"獵魔狩獵"},
"夢魘":{anim:"nightmare",motif:"eye",main:"#a855f7",sub:"#312e81",skill:"夢魘恐懼"},
"狼妃":{anim:"wolfconsort",motif:"lips",main:"#ec4899",sub:"#831843",skill:"魅惑封鎖"},
"王子":{anim:"prince",motif:"crown",main:"#fbbf24",sub:"#60a5fa",skill:"逆轉時空"},
"熊":{anim:"bear",motif:"paw",main:"#f97316",sub:"#78350f",skill:"巨熊咆哮"},
"殭屍":{anim:"zombie",motif:"virus",main:"#22c55e",sub:"#14532d",skill:"殭屍感染"},
"大機":{anim:"bigmech",motif:"chip",main:"#2dd4bf",sub:"#0f766e",skill:"機械模仿"},
"小機":{anim:"smallmech",motif:"chip",main:"#38bdf8",sub:"#155e75",skill:"機械模仿"},
"覺醒機械狼":{anim:"awakemech",motif:"awake",main:"#f43f5e",sub:"#2dd4bf",skill:"覺醒雙學"},
"幻影侍衞":{anim:"phantomguard",motif:"phantom",main:"#a5b4fc",sub:"#4338ca",skill:"幻影形態"},
"獅子":{anim:"lion",motif:"mane",main:"#f59e0b",sub:"#b45309",skill:"獅王派禮"},
"白女巫":{anim:"whitewitch",motif:"snow",main:"#a5f3fc",sub:"#e0f2fe",skill:"白巫派禮"},
"熊貓":{anim:"panda",motif:"bamboo",main:"#e7e5e4",sub:"#22c55e",skill:"熊貓禮物"},
"旋風旅人":{anim:"dorothy",motif:"rainbow",main:"#f472b6",sub:"#38bdf8",skill:"白牌轉化"},
"壞女巫":{anim:"badwitch",motif:"darkmoon",main:"#84cc16",sub:"#365314",skill:"白牌轉化"},
"白牌":{anim:"whitecard",motif:"blank",main:"#f8fafc",sub:"#d4af37",skill:"白牌揭示"},
"秦始皇":{anim:"qin",motif:"dragon",main:"#eab308",sub:"#991b1b",skill:"焚書坑儒"},
"穿越劍客":{anim:"xiang",motif:"clock",main:"#60a5fa",sub:"#a78bfa",skill:"穿越時空"},
"超級黑商":{anim:"supertrader",motif:"coin",main:"#d4af37",sub:"#713f12",skill:"黑商派道具"},
"狼父":{anim:"wolffather",motif:"gaze",main:"#ef4444",sub:"#f59e0b",skill:"狼父凝視",standee:true},
"狼女":{anim:"wolfdaughter",motif:"fang",main:"#f43f5e",sub:"#881337",skill:"狼女帶走"},
"聖僧":{anim:"saintmonk",motif:"lotus",main:"#fde68a",sub:"#f59e0b",skill:"聖盾守護"},
"聖徒":{anim:"saint",motif:"halo",main:"#fef3c7",sub:"#93c5fd",skill:"聖徒救贖"},
"夜魘":{anim:"nightfiend",motif:"possess",main:"#7c3aed",sub:"#1e1b4b",skill:"夜魔附身"},
"吸血鬼":{anim:"vampire",motif:"bat",main:"#dc2626",sub:"#450a0a",skill:"吸血命數"},
"神父":{anim:"priest",motif:"holy",main:"#f5d76e",sub:"#fef3c7",skill:"聖光照耀"},
"假面":{anim:"mask",motif:"mask",main:"#c084fc",sub:"#581c87",skill:"假面賜面"},
"舞者":{anim:"dancer",motif:"dance",main:"#f472b6",sub:"#a78bfa",skill:"月下舞池"},
"詭術師":{anim:"trickster",motif:"swap",main:"#38bdf8",sub:"#f472b6",skill:"詭術交換"},
"鬼魅新娘":{anim:"ghostbride",motif:"ring",main:"#e2e8f0",sub:"#f9a8d4",skill:"鬼魅婚約"},
"影子":{anim:"shadow",motif:"shadow",main:"#64748b",sub:"#0f172a",skill:"影子繼承"},
"復仇者":{anim:"avenger",motif:"dagger",main:"#ef4444",sub:"#7f1d1d",skill:"復仇刺殺"}
};

function motif33(kind,color){
var p={
moon:'<path d="M52 8 A30 30 0 1 0 52 66 A24 24 0 1 1 52 8Z" fill="'+color+'"/><circle cx="55" cy="24" r="4" fill="#450a0a"/>',
crossbow:'<path d="M12 20 Q37 44 62 20 M37 30 V64 M24 52 H50" stroke="'+color+'" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M37 8 L44 24 H30Z" fill="'+color+'"/>',
eye:'<path d="M6 37 Q37 8 68 37 Q37 66 6 37Z" fill="none" stroke="'+color+'" stroke-width="4"/><circle cx="37" cy="37" r="12" fill="'+color+'"/><circle cx="37" cy="37" r="5" fill="#0f0a1e"/>',
lips:'<path d="M10 36 C20 20 32 20 37 30 C42 20 54 20 64 36 C56 54 44 58 37 50 C30 58 18 54 10 36Z" fill="'+color+'"/>',
crown:'<path d="M10 56 L14 24 L28 40 L37 16 L46 40 L60 24 L64 56Z" fill="'+color+'" stroke="#fff7cc" stroke-width="2.5" stroke-linejoin="round"/><path d="M12 64 H62" stroke="'+color+'" stroke-width="5" stroke-linecap="round"/>',
paw:'<ellipse cx="37" cy="48" rx="17" ry="14" fill="'+color+'"/><circle cx="16" cy="34" r="7" fill="'+color+'"/><circle cx="28" cy="24" r="7" fill="'+color+'"/><circle cx="46" cy="24" r="7" fill="'+color+'"/><circle cx="58" cy="34" r="7" fill="'+color+'"/>',
virus:'<circle cx="37" cy="37" r="17" fill="'+color+'"/><path d="M37 8v12M37 54v12M8 37h12M54 37h12M17 17l8 8M49 49l8 8M57 17l-8 8M25 49l-8 8" stroke="'+color+'" stroke-width="5" stroke-linecap="round"/><circle cx="30" cy="33" r="3.5" fill="#052e16"/><circle cx="44" cy="42" r="3" fill="#052e16"/>',
chip:'<rect x="20" y="20" width="34" height="34" rx="6" fill="none" stroke="'+color+'" stroke-width="4"/><circle cx="37" cy="37" r="7" fill="'+color+'"/><path d="M28 20V8M37 20V8M46 20V8M28 66V54M37 66V54M46 66V54M20 28H8M20 37H8M20 46H8M66 28H54M66 37H54M66 46H54" stroke="'+color+'" stroke-width="4" stroke-linecap="round"/>',
awake:'<circle cx="37" cy="37" r="13" fill="'+color+'"/><path d="M37 4v14M37 56v14M4 37h14M56 37h14M14 14l10 10M50 50l10 10M60 14L50 24M24 50L14 60" stroke="'+color+'" stroke-width="5" stroke-linecap="round"/>',
phantom:'<path d="M18 66 V34 A19 19 0 0 1 56 34 V66 L46 56 L37 66 L28 56Z" fill="'+color+'" opacity=".85"/><circle cx="29" cy="34" r="4" fill="#111827"/><circle cx="45" cy="34" r="4" fill="#111827"/>',
mane:'<circle cx="37" cy="37" r="26" fill="none" stroke="'+color+'" stroke-width="7" stroke-dasharray="7 6"/><circle cx="37" cy="37" r="16" fill="'+color+'"/><circle cx="31" cy="34" r="2.6" fill="#451a03"/><circle cx="43" cy="34" r="2.6" fill="#451a03"/><path d="M31 44 Q37 48 43 44" stroke="#451a03" stroke-width="3" fill="none"/>',
snow:'<path d="M37 6v62M10 21l54 32M64 21L10 53M37 6l-9 10M37 6l9 10M37 68l-9-10M37 68l9-10" stroke="'+color+'" stroke-width="4.5" stroke-linecap="round"/>',
bamboo:'<path d="M28 68 V14 M46 68 V22" stroke="'+color+'" stroke-width="7" stroke-linecap="round"/><path d="M28 14 Q10 4 8 18 Q22 24 28 14 M46 22 Q62 8 66 22 Q52 30 46 22" fill="'+color+'"/><path d="M20 38h16M38 46h16" stroke="#14532d" stroke-width="3"/>',
rainbow:'<path d="M10 58 A28 28 0 0 1 64 58" fill="none" stroke="#f43f5e" stroke-width="6"/><path d="M18 58 A20 20 0 0 1 56 58" fill="none" stroke="#fbbf24" stroke-width="6"/><path d="M26 58 A12 12 0 0 1 48 58" fill="none" stroke="#38bdf8" stroke-width="6"/>',
darkmoon:'<path d="M50 8 A30 30 0 1 0 50 66 A23 23 0 1 1 50 8Z" fill="'+color+'"/><path d="M56 14l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#ecfccb"/>',
blank:'<rect x="18" y="8" width="38" height="58" rx="6" fill="#f8fafc" stroke="'+color+'" stroke-width="3"/><path d="M37 26 L47 37 L37 48 L27 37Z" fill="none" stroke="#94a3b8" stroke-width="3"/>',
dragon:'<path d="M14 52 Q10 28 34 22 L48 8 L46 24 Q64 30 58 48 Q50 66 28 60 Q16 58 14 52Z" fill="'+color+'"/><circle cx="42" cy="30" r="4" fill="#450a0a"/><path d="M20 58 L12 68 M34 62 L30 70" stroke="'+color+'" stroke-width="5" stroke-linecap="round"/>',
clock:'<circle cx="37" cy="40" r="26" fill="none" stroke="'+color+'" stroke-width="5"/><path d="M37 40 V24 M37 40 L50 48 M24 8 H50" stroke="'+color+'" stroke-width="5" stroke-linecap="round"/>',
coin:'<circle cx="37" cy="37" r="27" fill="'+color+'"/><circle cx="37" cy="37" r="20" fill="none" stroke="#fff7cc" stroke-width="3"/><path d="M37 22v30M27 30h16a6 6 0 0 1 0 12H29a6 6 0 0 0 0 12h18" stroke="#713f12" stroke-width="4" fill="none" stroke-linecap="round"/>',
gaze:'<path d="M4 37 Q22 12 37 37 Q52 12 70 37 Q52 62 37 37 Q22 62 4 37Z" fill="none" stroke="'+color+'" stroke-width="4"/><circle cx="37" cy="37" r="8" fill="'+color+'"/>',
fang:'<path d="M14 14 Q37 28 60 14 L52 52 L40 28 L32 46 L22 52Z" fill="#f8fafc" stroke="'+color+'" stroke-width="3" stroke-linejoin="round"/><path d="M37 52 C32 60 33 66 37 69 C41 66 42 60 37 52Z" fill="'+color+'"/>',
lotus:'<path d="M37 12 Q48 30 37 48 Q26 30 37 12Z" fill="'+color+'"/><path d="M12 30 Q30 34 35 52 Q16 50 12 30Z M62 30 Q44 34 39 52 Q58 50 62 30Z" fill="'+color+'" opacity=".75"/><path d="M14 60 Q37 70 60 60" stroke="'+color+'" stroke-width="4" fill="none"/>',
halo:'<ellipse cx="37" cy="20" rx="24" ry="8" fill="none" stroke="'+color+'" stroke-width="5"/><path d="M37 36v30M24 48h26" stroke="'+color+'" stroke-width="6" stroke-linecap="round"/>',
possess:'<path d="M37 6 Q62 22 56 50 Q50 70 37 62 Q24 70 18 50 Q12 22 37 6Z" fill="'+color+'" opacity=".9"/><circle cx="28" cy="34" r="4" fill="#ede9fe"/><circle cx="46" cy="34" r="4" fill="#ede9fe"/><path d="M28 52 Q37 44 46 52" stroke="#ede9fe" stroke-width="3.5" fill="none"/>',
bat:'<path d="M37 28 L46 16 L48 30 Q64 18 70 30 Q58 34 60 48 Q48 40 37 50 Q26 40 14 48 Q16 34 4 30 Q10 18 26 30 L28 16Z" fill="'+color+'"/><circle cx="32" cy="34" r="2.4" fill="#fee2e2"/><circle cx="42" cy="34" r="2.4" fill="#fee2e2"/>',
holy:'<path d="M37 8v56M18 28h38" stroke="'+color+'" stroke-width="8" stroke-linecap="round"/><path d="M12 52 Q22 44 30 52 M62 52 Q52 44 44 52" stroke="#93c5fd" stroke-width="4" fill="none"/>',
mask:'<path d="M10 22 Q37 10 64 22 Q62 52 37 64 Q12 52 10 22Z" fill="'+color+'"/><ellipse cx="26" cy="34" rx="7" ry="4.5" fill="#1e1b4b"/><ellipse cx="48" cy="34" rx="7" ry="4.5" fill="#1e1b4b"/><path d="M28 52 Q37 46 46 52" stroke="#1e1b4b" stroke-width="3.5" fill="none"/>',
dance:'<path d="M30 54 V18 L56 12 V46" stroke="'+color+'" stroke-width="5" fill="none"/><ellipse cx="21" cy="56" rx="10" ry="7" fill="'+color+'"/><ellipse cx="47" cy="48" rx="10" ry="7" fill="#f5d76e"/>',
swap:'<path d="M12 24 H54 M54 12 L66 24 L54 36" stroke="'+color+'" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M62 52 H20 M20 40 L8 52 L20 64" stroke="#f472b6" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
ring:'<circle cx="37" cy="46" r="20" fill="none" stroke="'+color+'" stroke-width="6"/><path d="M37 6 L50 22 L37 34 L24 22Z" fill="#a5f3fc" stroke="'+color+'" stroke-width="2.5"/>',
shadow:'<circle cx="45" cy="24" r="11" fill="#94a3b8" opacity=".55"/><path d="M26 68 C26 48 34 40 45 40 C56 40 64 48 64 68Z" fill="#94a3b8" opacity=".55"/><circle cx="29" cy="24" r="11" fill="#020617" stroke="'+color+'" stroke-width="2.5"/><path d="M10 68 C10 48 18 40 29 40 C40 40 48 48 48 68Z" fill="#020617" stroke="'+color+'" stroke-width="2.5"/><circle cx="25" cy="23" r="2" fill="#ef4444"/><circle cx="33" cy="23" r="2" fill="#ef4444"/>',
dagger:'<path d="M52 6 L62 16 L34 48 L24 38Z" fill="#e2e8f0" stroke="'+color+'" stroke-width="2.5"/><path d="M24 38 L12 56 M18 44 L30 56" stroke="'+color+'" stroke-width="6" stroke-linecap="round"/><path d="M14 60 C10 66 12 70 15 71 C18 70 19 65 14 60Z" fill="#dc2626"/>'
};
return '<svg viewBox="0 0 74 74" aria-hidden="true">'+(own60(p,kind)?p[kind]:p.moon)+'</svg>'; /* ninefix60-B */ 
}

function factionOf(role) {
var f = null;
if (root.HKGame && root.HKGame.factionOf) { try { f = root.HKGame.factionOf(role); } catch (e) {} }
if (!f) f = own60(ROLE_FACTION,role)?ROLE_FACTION[role]:null; /* ninefix60-B */ 
if (f === "wolf") return "wolf";
if (f === "third" || f === "neutral") return "third";
return "good"; // god / civ / good / 未知
}
// 全部 150 角色編號（roles.html 鎖定編號；檔名守衞6/白痴9/邱比特31/鳥鴉51）+ 別名
var ART_FILE = {
"狼人":[1,"狼人"], "平民":[2,"平民"], "預言家":[3,"預言家"], "女巫":[4,"女巫"], "獵人":[5,"獵人"], "守衛":[6,"守衞"],
"狼王":[7,"狼王"], "騎士":[8,"騎士"], "白癡":[9,"白痴"], "魔術師":[10,"魔術師"], "惡靈騎士":[11,"惡靈騎士"], "獵魔人":[12,"獵魔人"],
"通靈師":[13,"通靈師"], "狼美人":[14,"狼美人"], "血月使徒":[15,"血月使徒"], "雪狼":[16,"雪狼"], "機械狼":[17,"機械狼"], "白狼王":[18,"白狼王"],
"夢魘":[19,"夢魘"], "石像鬼":[20,"石像鬼"], "守墓人":[21,"守墓人"], "攝夢人":[22,"攝夢人"], "九天聖人":[23,"九天聖人"], "帝尊魔皇":[24,"帝尊魔皇"],
"狼兄":[25,"狼兄"], "狼弟":[26,"狼弟"], "混沌之魔":[27,"混沌之魔"], "靈鹿":[28,"靈鹿"], "審判官":[29,"審判官"], "盜賊":[30,"盜賊"],
"丘比特":[31,"邱比特"], "熊":[32,"熊"], "占卜師":[33,"占卜師"], "大灰狼":[34,"大灰狼"], "緋紅信使":[35,"小紅帽"], "假面狼婆":[36,"狼外婆"],
"靈猴守護者":[37,"孫悟空"], "骨魅":[38,"白骨精"], "隱狼":[39,"隱狼"], "影子":[40,"影子"], "復仇者":[41,"復仇者"], "鬼魅新娘":[42,"鬼魅新娘"],
"邪惡商人":[43,"邪惡商人"], "黑蝙蝠":[44,"黑蝙蝠"], "南瓜鬼":[45,"南瓜鬼"], "超級守墓人":[46,"超級守墓人"], "奇蹟商人":[47,"奇蹟商人"], "超級黑商":[48,"超級黑商"],
"聖誕老人":[49,"聖誕老人"], "聖誕惡靈":[50,"聖誕惡靈"], "烏鴉":[51,"鳥鴉"], "雪絨少女":[52,"美羊羊"], "緋紅狼后":[53,"紅太狼"], "狼術師":[54,"狼術師"],
"臥底":[55,"臥底"], "幕後黑手":[56,"幕後黑手"], "綫人":[57,"綫人"], "假面":[58,"假面"], "舞者":[59,"舞者"], "弧仙":[60,"弧仙"],
"陰陽使者":[61,"陰陽使者"], "紅娘":[62,"紅娘"], "毒蛛夫人":[63,"黑寡婦"], "雙生狼":[64,"雙生狼"], "雙生兒":[65,"雙生兒"], "種狼":[66,"種狼"],
"炸彈人":[67,"炸彈人"], "鋼爪孤狼":[68,"金剛狼"], "吹燈鬼":[69,"吹燈鬼"], "點燈人":[70,"點燈人"], "聖女":[71,"聖女"], "魔女":[72,"魔女"],
"黑夜使者":[73,"黑夜使者"], "白夜使者":[74,"白夜使者"], "國王":[75,"國王"], "刺客":[76,"刺客"], "夢境少女":[77,"愛麗絲"], "心紋女王":[78,"紅心女王"],
"災厄使徒":[79,"災厄使徒"], "奇蹟使徒":[80,"奇蹟使徒"], "灰燼舞者":[81,"灰姑娘"], "狼繼母":[82,"狼繼母"], "詭術師":[83,"詭術師"], "賭鬼":[84,"賭鬼"],
"蠱惑師":[85,"蠱惑師"], "神父":[86,"神父"], "夜魘":[87,"夜魘"], "吸血鬼":[88,"吸血鬼"], "屍王":[89,"屍王"], "博士":[90,"博士"],
"禁言長老":[91,"禁言長老"], "潛行者":[92,"潛行者"], "混子":[93,"混子"], "黑無常":[94,"黑無常"], "白無常":[95,"白無常"], "野孩子":[96,"野孩子"],
"大盜":[97,"大盜"], "小盜":[98,"小盜"], "狼父":[99,"狼父"], "狼女":[100,"狼女"], "聖徒":[101,"聖徒"], "聖僧":[102,"聖僧"],
"旋風旅人":[103,"桃樂斯"], "壞女巫":[104,"壞女巫"], "白牌":[105,"白牌"], "殭屍":[106,"殭屍"], "諸葛狼":[107,"諸葛狼"], "趙子狼":[108,"趙子狼"],
"守將":[109,"守將"], "王子":[110,"王子"], "狼妃":[111,"狼妃"], "大機":[112,"大機"], "小機":[113,"小機"], "覺醒機械狼":[114,"覺醒機械狼"],
"幻影侍衞":[115,"幻影侍衞"], "緋紅狼王":[116,"緋紅狼王"], "蜜蜂":[117,"蜜蜂"], "超級狼王":[118,"超級狼王"], "超級預言家":[119,"超級預言家"], "超級女巫":[120,"超級女巫"],
"超級守衛":[121,"超級守衛"], "超級獵人":[122,"超級獵人"], "超級騎士":[123,"超級騎士"], "超級白狼王":[124,"超級白狼王"], "超級狼美人":[125,"超級狼美人"], "超級混子":[126,"超級混子"],
"超級白癡":[127,"超級白癡"], "超級攝夢人":[128,"超級攝夢人"], "超級石像鬼":[129,"超級石像鬼"], "魅影":[130,"魅影"], "九尾狐":[131,"九尾狐"], "秦始皇":[132,"秦始皇"],
"穿越劍客":[133,"項少龍"], "獅子":[134,"獅子"], "熊貓":[135,"熊貓"], "白女巫":[136,"白女巫"], "魔法學徒":[137,"魔法學徒"], "魔法偵探":[138,"魔法偵探"],
"老鷹":[139,"老鷹"], "白鴿":[140,"白鴿"], "白貓":[141,"白貓"], "河豚":[142,"河豚"], "雪冕傳承者":[143,"白雪公主"], "皇后":[144,"皇后"],
"狼女孩":[145,"狼女孩"], "毒師":[146,"毒師"], "覓心少女":[147,"覓心少女"], "瘋狂黑商":[148,"瘋狂黑商"], "典獄長":[149,"典獄長"], "黑市商人":[150,"黑市商人"],
"守衞":[6,"守衞"], "白痴":[9,"白痴"], "邱比特":[31,"邱比特"], "鳥鴉":[51,"鳥鴉"], "幻影侍衛":[115,"幻影侍衞"], "混血兒":[93,"混子"]
};
var REMOTE_ART = "https://dickkai2209-cmyk.github.io/hk-werewolf/progress/assets/assets/layers/roles/official/";
/* 本地實有圖清單（2026-12-18 ninefix10 逐檔核實存在先入表，唔引用唔存在嘅檔）：
   set-art 47 張、role-standee 54 張、roles 原卡 001-007 + 150 jpg、cardback-original。
   25 張 binary 圖未批准推新圖，呢度只用已存在嘅本地檔做 fallback。 */
var SET_ART_OK = [1,2,3,4,5,6,7,8,9,10,12,13,14,15,17,19,20,21,22,31,32,40,41,42,48,58,59,83,86,87,88,93,103,104,105,106,110,111,112,113,114,115,132,133,134,135,136];
var STANDEE_OK = [1,2,3,4,5,6,7,8,9,10,12,13,14,15,17,18,19,20,21,22,31,32,40,41,42,48,58,59,83,86,87,88,93,99,100,101,102,103,104,105,106,110,111,112,113,114,115,122,132,133,134,135,136,150];
var FINAL_ART = "assets/crops/cardback-original.webp";
function roleArt(role) {
var a = own60(ART_FILE,role)?ART_FILE[role]:null; /* ninefix60-B */ 
if (a && a[0] !== 150) return REMOTE_ART + encodeURIComponent(String(a[0]).padStart(3, "0") + "_" + a[1] + ".webp");
if (a && a[0] === 150) return "assets/roles/150_黑市商人.jpg"; /* 遠端無 150 原卡，本地實有 */
if (root.HKGame && root.HKGame.roleArt) return root.HKGame.roleArt(role);
return REMOTE_ART + "001_%E7%8B%BC%E4%BA%BA.webp";
}
function standeeArt(role) {
var a = own60(ART_FILE,role)?ART_FILE[role]:null; /* ninefix60-B */ 
if (a && STANDEE_OK.indexOf(a[0]) !== -1) return "assets/role-standee/" + String(a[0]).padStart(3, "0") + ".webp";
return null; /* 本地冇呢張立繪就唔好引用，免白等 404 先 fallback */
}
function setArt(role) {
var a = own60(ART_FILE,role)?ART_FILE[role]:null; /* ninefix60-B */ 
if (a && SET_ART_OK.indexOf(a[0]) !== -1) return "assets/crops/set-art-" + String(a[0]).padStart(3, "0") + ".webp";
return null;
}
function localCardArt(role) {
var a = own60(ART_FILE,role)?ART_FILE[role]:null; /* ninefix60-B */ 
if (!a) return null;
if (a[0] >= 1 && a[0] <= 7) return "assets/roles/" + String(a[0]).padStart(3, "0") + ".webp";
if (a[0] === 150) return "assets/roles/150_黑市商人.jpg";
return null;
}
/* fallback 候選鏈（{src, kind}；kind: standee=透明立繪 contain／card=原卡 cover+feather）。
   first 係原本首選（正常時畫面不變），之後逐層本地圖，最後卡背兜底。 */
/* ninefix30 B standee fallback:主圖/後備全失敗先按需載已上線 roles-hd-*.js
   原卡 data URI(288x432,同圖鑑/boards 第28批同一份),再唔得先卡背/舊行為。
   chunk 每段約300KB,只喺失敗時載;queue 防同 chunk 重複載入。 */
var _hkHdQ30 = {};
function hkRoleHdArt30(no, cb) {
  no = parseInt(no, 10);
  if (!(no >= 1 && no <= 150)) { cb(null); return; }
  var chunk = Math.floor((no - 1) / 9), k = (no - 1) % 9;
  var hit = window.HK_ROLE_HD && window.HK_ROLE_HD[chunk] && window.HK_ROLE_HD[chunk][k];
  if (hit) { cb(hit); return; }
  if (_hkHdQ30[chunk]) { _hkHdQ30[chunk].push({ k: k, cb: cb }); return; }
  _hkHdQ30[chunk] = [{ k: k, cb: cb }];
  var done = function () {
    var q = _hkHdQ30[chunk] || []; delete _hkHdQ30[chunk];
    var arr = window.HK_ROLE_HD && window.HK_ROLE_HD[chunk];
    q.forEach(function (it) { it.cb((arr && arr[it.k]) || null); });
  };
  var sc = document.createElement("script");
  sc.src = "assets/roles-hd-" + chunk + ".js";
  sc.onload = done; sc.onerror = done;
  document.head.appendChild(sc);
}
function artCandidates(role, first, extra) {
var list = [], seen = {};
function add(src, kind) {
if (!src || seen[src]) return;
seen[src] = 1;
list.push({src: src, kind: kind || "card"});
}
if (first) add(first.src, first.kind);
(extra || []).forEach(function (c) { if (c) add(c.src, c.kind); });
add(standeeArt(role), "standee");
add(setArt(role), "card");
add(localCardArt(role), "card");
add(roleArt(role), "card");
var _a30 = own60(ART_FILE,role)?ART_FILE[role]:null; /* ninefix60-B */ 
if (_a30) list.push({hd: _a30[0], kind: "card"}); /* ninefix30: roles-hd 原卡,卡背之前 */
add(FINAL_ART, "card");
return list;
}
/* 逐個候選載入：onerror 或超時（遠端 700ms／本地 900ms，FX 得 1.8s 唔可以等）
   即轉下一個；全部失敗就收起 img，留橫幅／圖騰／粒子，唔出破圖 icon、唔空白。
   applyKind(src,kind) 由呼叫方設定 object-fit／feather 等顯示方式。 */
function loadArtChain(img, candidates, applyKind) {
var idx = 0, timer = null, dead = false;
function clearTimer() { if (timer) { clearTimeout(timer); timer = null; } }
function next() {
clearTimer();
if (dead) return;
idx += 1;
if (idx < candidates.length) show();
else { img.onerror = null; img.onload = null; img.style.visibility = "hidden"; }
}
function show() {
var cand = candidates[idx];
img.style.visibility = "";
if (applyKind) applyKind(cand);
if (cand.hd) {
var myIdx = idx;
if (idx < candidates.length - 1) timer = setTimeout(next, 900);
hkRoleHdArt30(cand.hd, function (uri) {
if (dead || idx !== myIdx) return;
if (!uri) { next(); return; }
img.onload = function () { clearTimer(); if (!(img.naturalWidth > 0)) next(); };
img.onerror = function () { next(); };
img.src = uri;
if (img.complete && img.naturalWidth > 0) clearTimer();
});
return;
}
img.onload = function () { clearTimer(); if (!(img.naturalWidth > 0)) next(); };
img.onerror = function () { next(); };
img.src = cand.src;
if (img.complete && img.naturalWidth > 0) { clearTimer(); return; }
if (idx < candidates.length - 1) {
timer = setTimeout(next, /^https?:/.test(cand.src) ? 700 : 900);
}
}
show();
return function () { dead = true; clearTimer(); };
}
function sfxOn() {
try { var s = JSON.parse(localStorage.getItem("hk-settings") || "{}"); if(!s||typeof s!=="object"||Array.isArray(s))s={}; return !(s.sfx===false||s.sfx==="false"||s.sfx===0);} /* ninefix60-B */ /* 字串"false"跟hk-state當熄 */
catch (e) { return true;}
}

/* ---------- WebAudio 合成 SFX（暫代 wav，檔名映射見 MODULES） ---------- */
var actx = null;
function ctx() {
if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)();} catch (e) { return null;}}
if (actx.state === "suspended") actx.resume();
return actx;
}
function tone(c, type, f0, f1, t0, dur, gain) {
var o = c.createOscillator(), g = c.createGain();
o.type = type; o.frequency.setValueAtTime(f0, t0);
o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
g.gain.setValueAtTime(gain, t0);
g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(c, t0, dur, gain, filterType, freq) {
var len = Math.max(1, c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate);
var d = buf.getChannelData(0);
for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
var src = c.createBufferSource(); src.buffer = buf;
var f = c.createBiquadFilter(); f.type = filterType; f.frequency.value = freq;
var g = c.createGain(); g.gain.setValueAtTime(gain, t0);
g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
src.connect(f).connect(g).connect(c.destination); src.start(t0);
}
var SYNTH = {
"sfx_wolf_claw.wav": function (c, t) { // 低沉狼嚎 + 撕裂
tone(c, "sawtooth", 320, 140, t, 0.55, 0.10); tone(c, "sawtooth", 480, 210, t + 0.05, 0.5, 0.05);
noise(c, t + 0.28, 0.3, 0.20, "highpass", 1400);},
"sfx_wolf_boom.wav": function (c, t) { // 轟鳴衝擊波
tone(c, "sine", 130, 34, t, 0.9, 0.34); noise(c, t, 0.7, 0.26, "lowpass", 420);},
"sfx_seer_crystal.wav": function (c, t) { // 清脆水晶共鳴
[1318, 1760, 2637].forEach(function (f, i) { tone(c, "sine", f, f, t + i * 0.11, 0.55, 0.10);});},
"sfx_witch_heal.wav": function (c, t) { // 豎琴聖泉治癒
[523, 659, 784, 1046].forEach(function (f, i) { tone(c, "triangle", f, f, t + i * 0.1, 0.6, 0.11);});},
"sfx_witch_poison.wav": function (c, t) { // 藥水冒泡 + 玻璃碎裂
for (var i = 0; i < 7; i++) tone(c, "sine", 180 + Math.random() * 320, 90, t + i * 0.07, 0.12, 0.08);
noise(c, t + 0.45, 0.25, 0.16, "highpass", 3200);},
"sfx_guard_shield.wav": function (c, t) { // 厚重金屬護盾展開
tone(c, "square", 196, 196, t, 0.5, 0.07); tone(c, "square", 294, 294, t + 0.06, 0.5, 0.05);
noise(c, t, 0.18, 0.10, "bandpass", 900);},
"sfx_gun_shot.wav": function (c, t) { // 古董火槍鳴響
noise(c, t, 0.16, 0.34, "highpass", 700); tone(c, "sine", 220, 55, t, 0.3, 0.22);},
"sfx_knight_duel.wav": function (c, t) { // 拔劍金屬鏗鏘
noise(c, t, 0.22, 0.12, "bandpass", 3800); tone(c, "square", 1568, 1568, t + 0.16, 0.4, 0.05);
tone(c, "square", 2093, 2093, t + 0.16, 0.32, 0.04);},
"sfx_idiot_flip.wav": function (c, t) { // 翻牌清響 + 鐘聲
noise(c, t, 0.1, 0.14, "bandpass", 2400); tone(c, "sine", 880, 880, t + 0.12, 0.8, 0.11);
tone(c, "sine", 1320, 1320, t + 0.12, 0.55, 0.05);},
"sfx_black_market.wav": function (c, t) { // 金幣袋 + 魔法閃光
for (var i = 0; i < 6; i++) tone(c, "square", 1900 + Math.random() * 900, 1900, t + i * 0.05, 0.09, 0.045);
tone(c, "sine", 1568, 2637, t + 0.3, 0.45, 0.07);},
"sfx_cupid_arrow.wav": function (c, t) { // 弓弦射箭 + 鈴音
tone(c, "triangle", 740, 1480, t, 0.22, 0.09); tone(c, "sine", 2093, 2093, t + 0.24, 0.5, 0.08);},
"sfx_dream_capture.wav": function (c, t) { // 夢境：緩慢下滑 + 星塵泛音
tone(c, "sine", 880, 440, t, 0.9, 0.08); tone(c, "sine", 1320, 660, t + 0.18, 0.8, 0.05);
[1568, 1175, 880].forEach(function (f, i) { tone(c, "sine", f, f, t + 0.3 + i * 0.16, 0.5, 0.045);});
noise(c, t, 0.8, 0.035, "lowpass", 900);},
"sfx_wolf_charm.wav": function (c, t) { // 魅惑：心跳 + 妖媚滑音
tone(c, "sine", 90, 55, t, 0.18, 0.22); tone(c, "sine", 90, 55, t + 0.28, 0.18, 0.18);
tone(c, "triangle", 660, 990, t + 0.1, 0.35, 0.08); tone(c, "triangle", 990, 740, t + 0.45, 0.4, 0.07);},
"sfx_mech_learn.wav": function (c, t) { // 機械學習：伺服掃描 + 二進制嗶聲
noise(c, t, 0.45, 0.06, "bandpass", 2400);
[880, 880, 1320, 880, 1760, 1320].forEach(function (f, i) { tone(c, "square", f, f, t + 0.08 + i * 0.09, 0.07, 0.05);});
tone(c, "sawtooth", 220, 660, t + 0.55, 0.3, 0.04);},
"sfx_magic_swap.wav": function (c, t) { // 交換：兩道滑音交叉 + 嗖聲
tone(c, "sine", 520, 1240, t, 0.45, 0.09); tone(c, "sine", 1240, 520, t + 0.05, 0.45, 0.09);
noise(c, t + 0.12, 0.35, 0.07, "bandpass", 1800);},
"sfx_curse_mark.wav": function (c, t) { // 詛咒：低沉不協和 + 喪鐘
tone(c, "sawtooth", 110, 104, t, 0.95, 0.09); tone(c, "sawtooth", 116, 110, t, 0.95, 0.07);
tone(c, "sine", 392, 388, t + 0.15, 0.9, 0.10); tone(c, "sine", 587, 580, t + 0.15, 0.6, 0.04);},
"sfx_vampire_bite.wav": function (c, t) { // 咬噬：獠牙咬合 + 吸血滑音
noise(c, t, 0.14, 0.24, "lowpass", 1100); tone(c, "sawtooth", 340, 120, t, 0.28, 0.12);
tone(c, "sine", 300, 720, t + 0.32, 0.5, 0.07); noise(c, t + 0.3, 0.4, 0.04, "bandpass", 700);},
"sfx_beast_roar.wav": function (c, t) { // 咆哮：低吼 + 胸腔噪音
tone(c, "sawtooth", 98, 62, t, 0.85, 0.20); tone(c, "sawtooth", 147, 93, t + 0.04, 0.8, 0.11);
tone(c, "square", 65, 49, t, 0.9, 0.10); noise(c, t, 0.8, 0.14, "lowpass", 520);},
"sfx_holy_bless.wav": function (c, t) { // 祝福：大三和弦長鳴 + 天使鈴（同治癒琶音分開）
[523, 659, 784].forEach(function (f) { tone(c, "triangle", f, f, t, 1.0, 0.075);});
tone(c, "sine", 2093, 2093, t + 0.35, 0.7, 0.055); tone(c, "sine", 2637, 2637, t + 0.55, 0.6, 0.04);},
"sfx_ghost_bride.wav": function (c, t) { // 鬼魅新娘：八音盒小調華爾茲 + 幽靈滑音
[659, 784, 988, 784, 659].forEach(function (f, i) { tone(c, "sine", f, f, t + i * 0.17, 0.42, 0.075);});
tone(c, "sine", 1175, 587, t + 0.7, 0.55, 0.045);},
"sfx_shadow_strike.wav": function (c, t) { // 影子：暗影掠過 + 低語下滑
noise(c, t, 0.55, 0.11, "highpass", 2600); tone(c, "sine", 440, 165, t + 0.08, 0.6, 0.08);
tone(c, "triangle", 220, 110, t + 0.3, 0.45, 0.06);},
"sfx_moon_dance.wav": function (c, t) { // 舞步：3/4 華爾茲 + 沙鈴步點
[587, 880, 880, 698, 1046, 1046].forEach(function (f, i) { tone(c, "triangle", f, f, t + i * 0.15, 0.3, 0.08);});
for (var i = 0; i < 6; i++) noise(c, t + i * 0.15, 0.05, 0.05, "highpass", 5000);},
"sfx_ice_freeze.wav": function (c, t) { // 冰封：冰晶碎裂 + 寒氣下滑
for (var i = 0; i < 5; i++) noise(c, t + i * 0.09, 0.09, 0.10, "highpass", 4200);
[2637, 2093, 1568, 1046].forEach(function (f, i) { tone(c, "sine", f, f * 0.94, t + 0.1 + i * 0.13, 0.45, 0.06);});
noise(c, t + 0.2, 0.6, 0.045, "lowpass", 1400);},
"sfx_time_warp.wav": function (c, t) { // 時空：鐘擺滴答 + 倒帶滑音 + 深鐘
for (var i = 0; i < 4; i++) tone(c, "square", i % 2 ? 1568 : 2093, i % 2 ? 1568 : 2093, t + i * 0.14, 0.05, 0.06);
tone(c, "sawtooth", 180, 1440, t + 0.2, 0.55, 0.05); tone(c, "sine", 196, 196, t + 0.62, 0.7, 0.13);},
"sfx_grave_check.wav": function (c, t) { // 守墓：墓園喪鐘 + 泥土低鳴
tone(c, "sine", 262, 258, t, 1.0, 0.13); tone(c, "sine", 523, 517, t, 0.55, 0.05);
noise(c, t + 0.1, 0.7, 0.07, "lowpass", 300); tone(c, "triangle", 98, 73, t + 0.15, 0.7, 0.09);},
"sfx_demon_hunt.wav": function (c, t) { // 獵魔：弩弦彈射 + 聖光重擊
tone(c, "triangle", 880, 220, t, 0.22, 0.13); noise(c, t + 0.05, 0.3, 0.09, "bandpass", 2000);
[392, 587, 784].forEach(function (f) { tone(c, "square", f, f, t + 0.34, 0.45, 0.045);});},
"sfx_phantom_guard.wav": function (c, t) { // 幻影：失諧雙音滑動 + 回聲
tone(c, "sine", 740, 1108, t, 0.7, 0.07); tone(c, "sine", 745, 1115, t, 0.7, 0.05);
tone(c, "sine", 1108, 740, t + 0.45, 0.6, 0.045); tone(c, "sine", 554, 831, t + 0.7, 0.5, 0.03);},
"sfx_white_card.wav": function (c, t) { // 白牌：紙牌翻面 + 乾淨雙鈴（同翻牌出局·可發言分開）
noise(c, t, 0.12, 0.13, "bandpass", 3000); noise(c, t + 0.16, 0.1, 0.09, "bandpass", 2200);
tone(c, "sine", 1046, 1046, t + 0.3, 0.6, 0.09); tone(c, "sine", 1568, 1568, t + 0.42, 0.55, 0.06);},
"sfx_magic_cast.wav": function (c, t) { // 通用哥德魔法詠唱
tone(c, "sawtooth", 220, 440, t, 0.6, 0.05); tone(c, "sine", 660, 990, t + 0.15, 0.55, 0.07);
noise(c, t + 0.1, 0.5, 0.05, "bandpass", 1600);}
};
function playSfx(file) {
if (!sfxOn() ||!own60(SYNTH,file)) return; /* ninefix60-B */ 
var c = ctx(); if (!c) return;
try { SYNTH[file](c, c.currentTime + 0.02);} catch (e) {}
}

/* ---------- 目標回饋圖示（SVG，唔用 emoji） ---------- */
function iconSvg(kind, color) {
var s = 'stroke="' + color + '" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"';
var paths = {
claw: '<path d="M14 8 L34 56 M32 6 L50 56 M50 8 L66 52" stroke="#ff2d2d" stroke-width="6" fill="none" stroke-linecap="round"/>',
boom: '<path d="M37 22 L52 37 L37 52 L22 37Z" fill="#ff2d2d"/><path d="M37 4v14M37 56v14M4 37h14M56 37h14M14 14l10 10M50 50l10 10M60 14L50 24M24 50L14 60" ' + s + '/>',
crystal: '<path d="M37 14 L60 37 L37 60 L14 37Z" ' + s + '/><path d="M37 8v10M37 56v10M8 37h10M56 37h10M17 17l7 7M50 50l7 7M57 17l-7 7M24 50l-7 7" ' + s + '/>',
heal: '<path d="M37 12v50M16 31h42" stroke="#4ade80" stroke-width="9" stroke-linecap="round"/>',
poison: '<path d="M37 14 L54 24 V42 L37 52 L20 42 V24Z" fill="rgba(168,85,247,.5)" stroke="#a855f7" stroke-width="3" stroke-linejoin="round"/><circle cx="30" cy="31" r="4" fill="#1a0b2e"/><circle cx="44" cy="31" r="4" fill="#1a0b2e"/><path d="M28 50h18M31 50v9M37 50v9M43 50v9" stroke="#a855f7" stroke-width="3.4" stroke-linecap="round"/>',
shield: '<path d="M37 6 L62 20 V40 L37 68 L12 40 V20 Z" fill="rgba(212,175,55,.22)" stroke="#d4af37" stroke-width="3.6" stroke-linejoin="round"/><path d="M37 16 L53 25 V39 L37 57 L21 39 V25 Z" fill="none" stroke="#f5d76e" stroke-width="2.2"/>',
gun: '<path d="M37 29 L45 37 L37 45 L29 37Z" fill="#ff5a3c"/><path d="M37 3v20M37 51v20M3 37h20M51 37h20" stroke="#f5d76e" stroke-width="3.4" stroke-linecap="round"/>',
duel: '<path d="M14 12 L56 54 M60 12 L18 54" stroke="#f5d76e" stroke-width="5" stroke-linecap="round"/><path d="M10 22l8-8M64 22l-8-8" stroke="#d4af37" stroke-width="4" stroke-linecap="round"/>',
flip: '<rect x="17" y="10" width="40" height="54" rx="6" fill="rgba(245,215,110,.18)" stroke="#f5d76e" stroke-width="3.6"/><path d="M37 22l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z" fill="#f5d76e"/>',
market: '<path d="M37 10v40M16 22h42" stroke="#d4af37" stroke-width="3.6" stroke-linecap="round"/><path d="M16 22 L7 40 a10 6 0 0 0 18 0 Z M58 22 L49 40 a10 6 0 0 0 18 0 Z" fill="rgba(212,175,55,.3)" stroke="#d4af37" stroke-width="2.6"/><path d="M26 64h22" stroke="#d4af37" stroke-width="4" stroke-linecap="round"/>',
heart: '<path d="M37 62 C14 44 10 28 20 18 C28 11 37 16 37 24 C37 16 46 11 54 18 C64 28 60 44 37 62Z" fill="rgba(244,114,182,.4)" stroke="#f472b6" stroke-width="3.4"/><path d="M12 14 L60 56" stroke="#f5d76e" stroke-width="3.4" stroke-linecap="round"/>',
sheriff: '<path d="M37 6 L45 27 L67 28 L50 42 L56 64 L37 51 L18 64 L24 42 L7 28 L29 27 Z" fill="rgba(245,215,110,.35)" stroke="#f5d76e" stroke-width="3.2" stroke-linejoin="round"/>',
dream: '<path d="M50 10 A27 27 0 1 0 50 64 A21 21 0 1 1 50 10Z" fill="rgba(129,140,248,.45)" stroke="#a5b4fc" stroke-width="3.2" stroke-linejoin="round"/><path d="M52 16l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#f5d76e"/><circle cx="60" cy="46" r="2.6" fill="#e0e7ff"/><circle cx="50" cy="58" r="2" fill="#e0e7ff"/>',
charm: '<path d="M14 34 C20 22 32 20 37 28 C42 20 54 22 60 34 C54 48 44 52 37 46 C30 52 20 48 14 34Z" fill="rgba(244,114,182,.55)" stroke="#ec4899" stroke-width="3.2" stroke-linejoin="round"/><path d="M22 36 C28 42 46 42 52 36" stroke="#831843" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M56 10l1.6 4 4 1.6-4 1.6L56 21l-1.6-3.8-4-1.6 4-1.6z" fill="#f9a8d4"/>',
learn: '<rect x="22" y="22" width="30" height="30" rx="5" fill="rgba(45,212,191,.22)" stroke="#2dd4bf" stroke-width="3.4"/><rect x="31" y="31" width="12" height="12" rx="2" fill="none" stroke="#99f6e4" stroke-width="2.6"/><path d="M29 22V10M37 22V10M45 22V10M29 64V52M37 64V52M45 64V52M22 29H10M22 37H10M22 45H10M64 29H52M64 37H52M64 45H52" stroke="#2dd4bf" stroke-width="3" stroke-linecap="round"/><circle cx="37" cy="37" r="2.6" fill="#f5d76e"/>',
swap: '<path d="M14 24 H54" stroke="#60a5fa" stroke-width="4.4" fill="none" stroke-linecap="round"/><path d="M62 24 L50 15 V33Z" fill="#60a5fa"/><path d="M60 50 H20" stroke="#f472b6" stroke-width="4.4" fill="none" stroke-linecap="round"/><path d="M12 50 L24 41 V59Z" fill="#f472b6"/>',
curse: '<path d="M37 8 L62 22 V52 L37 66 L12 52 V22Z" fill="rgba(88,28,135,.45)" stroke="#a855f7" stroke-width="3.2" stroke-linejoin="round"/><path d="M37 16 L55 50 L19 50Z" fill="none" stroke="#e9d5ff" stroke-width="2.8" stroke-linejoin="round"/><path d="M37 32 L44 39 L37 46 L30 39Z" fill="#dc2626"/><path d="M14 14 L24 24M60 14 L50 24" stroke="#dc2626" stroke-width="3.4" stroke-linecap="round"/>',
bite: '<path d="M12 16 C24 24 50 24 62 16 L56 44 L46 26 L37 40 L28 26 L18 44Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2.6" stroke-linejoin="round"/><path d="M37 48 C32 56 32 62 37 65 C42 62 42 56 37 48Z" fill="#dc2626"/>',
roar: '<path d="M24 26 L35 37 L24 48 L13 37Z" fill="rgba(249,115,22,.5)" stroke="#f97316" stroke-width="3.2" stroke-linejoin="round"/><path d="M42 24 L54 37 L42 50M54 16 L68 37 L54 58" stroke="#fbbf24" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
bless: '<path d="M21 18 L37 8 L53 18 L37 24Z" fill="none" stroke="#f5d76e" stroke-width="3.6" stroke-linejoin="round"/><path d="M37 30v34M25 42h24" stroke="#fef3c7" stroke-width="5.4" stroke-linecap="round"/><path d="M12 34 C18 28 24 28 28 34 M62 34 C56 28 50 28 46 34 M14 50 C20 45 25 45 29 50 M60 50 C54 45 49 45 45 50" stroke="#93c5fd" stroke-width="3.2" fill="none" stroke-linecap="round"/>',
bride: '<path d="M37 6 C52 10 60 26 58 52 L48 44 L37 54 L26 44 L16 52 C14 26 22 10 37 6Z" fill="rgba(226,232,240,.32)" stroke="#e2e8f0" stroke-width="3" stroke-linejoin="round"/><circle cx="37" cy="28" r="9" fill="rgba(15,10,30,.75)" stroke="#f9a8d4" stroke-width="2.6"/><path d="M37 55 L44 62 L37 69 L30 62Z" fill="none" stroke="#f5d76e" stroke-width="3.2" stroke-linejoin="round"/><path d="M37 52l3.4 4.4h-6.8z" fill="#a5f3fc"/>',
shadow: '<circle cx="43" cy="24" r="11" fill="rgba(148,163,184,.35)"/><path d="M24 66 C24 48 32 40 43 40 C54 40 62 48 62 66Z" fill="rgba(148,163,184,.35)"/><circle cx="31" cy="24" r="11" fill="#0f0a1e" stroke="#64748b" stroke-width="2.8"/><path d="M12 66 C12 48 20 40 31 40 C42 40 50 48 50 66Z" fill="#0f0a1e" stroke="#64748b" stroke-width="2.8"/><circle cx="27" cy="23" r="2" fill="#dc2626"/><circle cx="35" cy="23" r="2" fill="#dc2626"/>',
dance: '<path d="M30 52 V18 L54 12 V44" stroke="#f472b6" stroke-width="4" fill="none" stroke-linejoin="round"/><ellipse cx="22" cy="54" rx="9" ry="7" fill="#f9a8d4" transform="rotate(-18 22 54)"/><ellipse cx="46" cy="46" rx="9" ry="7" fill="#f5d76e" transform="rotate(-18 46 46)"/><path d="M12 66 C24 60 50 60 62 66" stroke="#a78bfa" stroke-width="3" fill="none" stroke-linecap="round" stroke-dasharray="2 6"/>',
freeze: '<path d="M37 6v62M12 21l50 32M62 21L12 53" stroke="#a5f3fc" stroke-width="4.2" stroke-linecap="round"/><path d="M37 6l-8 9M37 6l8 9M37 68l-8-9M37 68l8-9M12 21l12 1M12 21l5 11M62 53l-12-1M62 53l-5-11M62 21l-12 1M62 21l-5 11M12 53l12-1M12 53l5-11" stroke="#67e8f9" stroke-width="3" stroke-linecap="round"/><path d="M37 29 L45 37 L37 45 L29 37Z" fill="rgba(165,243,252,.5)" stroke="#e0f2fe" stroke-width="2.4" stroke-linejoin="round"/>',
time: '<rect x="15" y="18" width="44" height="44" rx="6" fill="rgba(96,165,250,.18)" stroke="#93c5fd" stroke-width="3.6"/><path d="M37 40V27M37 40l10 7" stroke="#f5d76e" stroke-width="4" stroke-linecap="round"/><path d="M12 12 L52 6" stroke="#a78bfa" stroke-width="4" stroke-linecap="round"/><path d="M54 2 L53 14 L42 10Z" fill="#a78bfa"/>',
grave: '<path d="M20 68 V30 A17 17 0 0 1 54 30 V68Z" fill="rgba(100,116,139,.45)" stroke="#94a3b8" stroke-width="3.4" stroke-linejoin="round"/><path d="M37 26v22M28 35h18" stroke="#e2e8f0" stroke-width="3.6" stroke-linecap="round"/><path d="M8 68h58" stroke="#475569" stroke-width="4.4" stroke-linecap="round"/><path d="M58 8 A9 9 0 1 0 58 26 A7 7 0 1 1 58 8Z" fill="#f5d76e"/>',
hunt: '<path d="M37 8 L45 34 L37 66 L29 34Z" fill="rgba(245,215,110,.4)" stroke="#f5d76e" stroke-width="3" stroke-linejoin="round"/><path d="M14 26 L29 34 L14 42 M60 26 L45 34 L60 42" stroke="#f97316" stroke-width="3.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M37 27 L44 34 L37 41 L30 34Z" fill="#dc2626"/>',
phantom: '<path d="M20 64 V34 A17 17 0 0 1 54 34 V64 L45 55 L37 64 L29 55Z" fill="rgba(165,180,252,.38)" stroke="#a5b4fc" stroke-width="3.2" stroke-linejoin="round"/><circle cx="30" cy="34" r="3.4" fill="#1e1b4b"/><circle cx="44" cy="34" r="3.4" fill="#1e1b4b"/><ellipse cx="37" cy="45" rx="4" ry="6" fill="#1e1b4b"/>',
white: '<rect x="18" y="8" width="38" height="58" rx="6" fill="#f8fafc" stroke="#d4af37" stroke-width="3.6"/><rect x="25" y="15" width="24" height="44" rx="4" fill="none" stroke="#cbd5e1" stroke-width="2.4"/><path d="M37 27 L47 37 L37 47 L27 37Z" fill="none" stroke="#94a3b8" stroke-width="2.8" stroke-linejoin="round"/>',
sparkle: '<path d="M37 6 L43 31 L68 37 L43 43 L37 68 L31 43 L6 37 L31 31 Z" fill="' + color + '" opacity=".9"/>'
};
return '<svg viewBox="0 0 74 74" aria-hidden="true">' + (own60(paths,kind)?paths[kind]:paths.sparkle) + "</svg>"; /* ninefix60-B */ 
}
/* ---------- 播放（排隊，一次一招） ---------- */
var queue = Promise.resolve();
function canSee(o) {
var vis = o.visibility || "public";
if (vis === "public") return true;
if (vis === "secret") return o.actorSeat!= null && o.mySeat!= null && o.actorSeat === o.mySeat;
if (vis === "wolf-team") return factionOf(o.myRole || "") === "wolf";
return false; /* ninefix60-B */ /* 未知visibility fail-closed,唔當public洩漏 */
}
function seatCenter(seat) {
var els = document.querySelectorAll(".seat");
for (var i = 0; i < els.length; i++) {
var b = els[i].querySelector(".badge b,.no");
if (b && parseInt(b.textContent, 10) === seat) {
var r = els[i].getBoundingClientRect();
return { x: r.left + r.width / 2, y: r.top + r.height / 2};
}
}
return null;
}
function playOnce(o) {
return new Promise(function (resolve) {
var modKey = own60(MODULES,o.module) ? o.module : ((own60(ROLE_MODULE,o.role)&&own60(MODULES,ROLE_MODULE[o.role])) ? ROLE_MODULE[o.role] : "magic"); /* ninefix60-B */ 
var mod = MODULES[modKey];
var faction = o.faction || factionOf(o.role || "");
var colors = (own60(FACTION_COLORS,faction)?FACTION_COLORS[faction]:null) || FACTION_COLORS.good; /* ninefix60-B */ 
var a33pre = own60(ROLE_ANIM33,o.role||"")?ROLE_ANIM33[o.role||""]:null; /* ninefix60-B */  if (a33pre) colors = { main: a33pre.main, sub: a33pre.sub };
var skill = clean60(o.skill,40) || mod.skill;
var banner = esc60(o.banner) || ("\u3010" + esc60(o.role) + "\u3011發動技能：" + esc60(skill)); /* ninefix60-B */ /* banner入innerHTML先escape+封長 */
var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var dur = reduced? 450: 1800;

var rootEl = document.createElement("div");
rootEl.id = "hkSkillFx";
rootEl.className = "mod-" + modKey + (mod.flip ? " flip" : "");
rootEl.style.setProperty("--fxc", colors.main);
var particles = "";
for (var i = 0; i < 18; i++) {
var ang = Math.random() * Math.PI * 2, dist = 90 + Math.random() * 130;
particles += '<span class="fx-particle" style="left:50%;top:46%;--dx:' +
(Math.cos(ang) * dist).toFixed(0) + "px;--dy:" + (Math.sin(ang) * dist).toFixed(0) +
'px;background:' + (i % 2? colors.main: colors.sub) + '"></span>';
}
var standee = artOk60(o.standee) || standeeArt(o.role || "");
var a33 = a33pre; /* ninefix60-B */ 
var stopArtChain = null;
if (a33) {
rootEl.classList.add("fx33", "anim-" + a33.anim);
rootEl.style.setProperty("--fxc", a33.main);
rootEl.style.setProperty("--fxc2", a33.sub);
rootEl.innerHTML =
particles +
'<div class="fx-card33"><img alt="">' +
'<div class="fx-card33-frame"></div><div class="shine"></div>' +
'<div class="fx-motif33">' + motif33(a33.motif, a33.main) + "</div></div>" +
'<div class="fx-banner">' + banner + "</div>";
var cardImg = rootEl.querySelector(".fx-card33 img");
if (cardImg) {
/* 首選照舊（狼父立繪／其餘遠端原卡）；失敗或超時逐層轉本地立繪→set-art→本地原卡→卡背 */
var first33 = (a33.standee && standee) ? {src: standee, kind: "standee"}
: {src: roleArt(o.role || ""), kind: "card"};
stopArtChain = loadArtChain(cardImg,
artCandidates(o.role || "", first33, [
artOk60(o.art) ? {src: artOk60(o.art), kind: "card"} : null,
artOk60(o.standee) ? {src: artOk60(o.standee), kind: "standee"} : null /* ninefix60-B */ 
]),
function (cand) {
if (cand.kind === "standee") {
cardImg.style.objectFit = "contain";
cardImg.style.background = "radial-gradient(circle at 50% 35%,#3d2366,#170d30 78%)";
} else {
cardImg.style.objectFit = "cover";
cardImg.style.background = "";
}
});
}
} else {
rootEl.innerHTML =
particles +
'<div class="fx-standee"><img alt=""><div class="shine"></div></div>' +
'<div class="fx-banner">' + banner + "</div>";
var standeeImg = rootEl.querySelector(".fx-standee img");
if (standeeImg) {
/* 首選照舊（本地立繪／自訂 art／遠端原卡）；失敗或超時逐層轉本地圖→卡背，
   原卡類加 feather，立繪唔加，同原本顯示方式一致 */
var firstFx = standee ? {src: standee, kind: "standee"}
: {src: artOk60(o.art) || roleArt(o.role || ""), kind: "plain"}; /* ninefix60-B */ 
stopArtChain = loadArtChain(standeeImg,
artCandidates(o.role || "", firstFx, [
artOk60(o.art) ? {src: artOk60(o.art), kind: "card"} : null /* ninefix60-B */ 
]),
function (cand) {
standeeImg.classList.toggle("feather", cand.kind === "card");
});
}
}
document.body.appendChild(rootEl); var _bn60=rootEl.querySelector(".fx-banner"); if(_bn60)_bn60.style.overflowWrap="anywhere"; /* ninefix60-B: 長banner唔撐爆 */
requestAnimationFrame(function () { rootEl.classList.add("on");});
playSfx(mod.sfx);
if (mod.shake &&!reduced) rootEl.classList.add("shake");

// 1.4s：光束射向目標頭像 + 目標圖示回饋
var beamAt = reduced? 150: 1400;
setTimeout(function () {
var targets33 = (Array.isArray(o.targetSeats) && o.targetSeats.length) ? o.targetSeats.slice(0,24) : (o.targetSeat ? [o.targetSeat] : []); /* ninefix60-B */ /* 巨量target封頂 */
targets33.forEach(function (ts) {
var c = seatCenter(ts);
if (c) {
var sx = window.innerWidth / 2, sy = window.innerHeight * 0.46;
var dx = c.x - sx, dy = c.y - sy, len = Math.hypot(dx, dy);
var beam = document.createElement("div");
beam.className = "fx-beam";
beam.style.left = sx + "px"; beam.style.top = sy + "px";
beam.style.width = len + "px";
beam.style.transform = "rotate(" + Math.atan2(dy, dx) + "rad)";
rootEl.appendChild(beam);
requestAnimationFrame(function () { beam.classList.add("go");});
var tg = document.createElement("div");
tg.className = "fx-target";
tg.style.left = c.x + "px"; tg.style.top = c.y + "px";
tg.innerHTML = iconSvg(mod.icon, colors.main);
rootEl.appendChild(tg);
setTimeout(function () { tg.classList.add("go");}, reduced? 60: 260);
}
});
}, beamAt);
setTimeout(function () { if (stopArtChain) stopArtChain(); rootEl.remove(); resolve(true);}, dur + 120);
});
}
function play(o) {
if(!o||typeof o!=="object"||Array.isArray(o))o={}; /* ninefix60-B */ 
if (!canSee(o)) return Promise.resolve(false); // 防洩密：權限外完全唔播
queue = queue.catch(function(){}).then(function () { return playOnce(o);}); /* ninefix60-B */ /* 一次失敗唔好毒化成條queue */
return queue;
}
/* playRole(role, opts)：查表補齊 module／skill／visibility／faction／原卡，先至交 play()。
   opts 可覆寫 module（例女巫 "poison"、狼王 "gun"）、skill、visibility、targetSeat、art、banner。
   未傳 actorSeat／mySeat／myRole = 發動者本人視角（預覽／單機，secret 都播）；
   多人局必須傳 mySeat + myRole，權限外（secret 非本人、wolf-team 非狼隊）完全唔播、回傳 false。
   未知角色預設 secret（防洩密）+ magic 兜底。回傳 Promise<boolean>。 */
function playRole(role, opts) {
if(!opts||typeof opts!=="object"||Array.isArray(opts))opts={}; /* ninefix60-B */ 
var o = {};
for (var k in opts) o[k] = opts[k];
o.role = role;
o.module = own60(MODULES,opts.module) ? opts.module : ((own60(ROLE_MODULE,role)&&own60(MODULES,ROLE_MODULE[role])) ? ROLE_MODULE[role] : "magic"); /* ninefix60-B */ 
var overridden = opts.module && own60(MODULES,opts.module) && opts.module !== (own60(ROLE_MODULE,role)?ROLE_MODULE[role]:null);
if (!o.skill) o.skill = overridden ? MODULES[o.module].skill : (((own60(ROLE_ANIM33,role)&&ROLE_ANIM33[role].skill)) || (own60(ROLE_SKILL,role)?ROLE_SKILL[role]:null) || MODULES[o.module].skill); /* ninefix60-B */ 
if (!o.visibility) o.visibility = overridden ? ((own60(MODULE_VISIBILITY,o.module)?MODULE_VISIBILITY[o.module]:null) || "secret")
: ((own60(ROLE_VISIBILITY,role)?ROLE_VISIBILITY[role]:null) || "secret"); /* ninefix60-B */ 
if (!o.faction) o.faction = factionOf(role);
if (o.actorSeat == null && o.mySeat == null) { o.actorSeat = 0; o.mySeat = 0; }
else if (o.actorSeat == null) o.actorSeat = o.mySeat;
if (!o.myRole) o.myRole = role;
return play(o);
}
root.HKSkillFX = { play: play, playRole: playRole, canSee: canSee, MODULES: MODULES,
ROLE_MODULE: ROLE_MODULE, ROLE_SKILL: ROLE_SKILL, ROLE_VISIBILITY: ROLE_VISIBILITY,
MODULE_VISIBILITY: MODULE_VISIBILITY, ROLE_FACTION: ROLE_FACTION, ART_FILE: ART_FILE,
roleArt: roleArt, standeeArt: standeeArt, setArt: setArt, artCandidates: artCandidates, factionOf: factionOf, playSfx: playSfx, ROLE_ANIM33: ROLE_ANIM33, motif33: motif33};
})(typeof window!== "undefined"? window: globalThis);

/* HK狼人殺 — Bot 單人局共用遊戲邏輯 (assets/game.js)
   用途：night.html / day.html / settlement.html / 大堂座位 共用。
   狀態只放 sessionStorage（key: hk-game-v1 / hk-game-result）。
   純邏輯部分唔依賴 DOM，可畀 Node 直接 require 做模擬測試
   （見 ../simulate-balance.js）。
   規格：phase1-pack/02_工程與錄音規格書/HK狼人殺_20角色技能引擎與Bot平衡及教學局規格書.md
   夜晚順序：邱比特/混子(首夜) → 魔術師 → 守衛 → 狼人(+石像鬼查驗/狼美人魅惑)
             → 女巫 → 預言家/通靈師 → 攝夢人 → 烏鴉 → 黑市商人
   結算：同守同救奶穿、夢遊免疫+連夢死+攝夢殉情、惡靈騎士免疫+反傷一次、
         毒無視守護、魔術師交換轉嫁當晚所有夜行動目標。
   白天觸發：獵人/狼王開槍條件、白狼王自爆帶人、白癡翻牌、騎士決鬥、
             守墓人資訊、狼美人殉情、機械狼學習、情侶殉情、烏鴉+1票。
   Bot 平衡：suspicionScore/trustScore、預言家跳身信任鎖定、警長歸票、
             女巫首夜90%救/毒最高懷疑、守衛首夜空守後守跳神唔連守、
             好人80%跟歸票/最高懷疑、狼刀優先跳神+15%變招、1狼悍跳預言家。
   勝負：屠邊（狼贏：神職全滅或平民全滅，唔係好人≤狼嘅屠城）；
         第八批定案（2026-12-18，64 條）：好人贏要狼死晒＋第三方清晒
         （C2/B1/Z4），丘比特跟情侶（C1/C4）、情侶死後單獨屠城有刀
         （C3/C7），計坑見 skills33.js pitOf，先達成先贏（G1C）。
   其他板子角色（獵魔人/王子/神父/舞者/熊/獅子/熊貓/桃樂斯/項少龍/超級黑商/
   幻影侍衞/血月使徒/夢魘/狼妃/白女巫/壞女巫/大機/小機/覺醒機械狼/詭術師/
   秦始皇/夜魘/吸血鬼/假面/狼父/狼女/聖僧/聖徒/鬼魅新娘/影子/復仇者/殭屍/白牌）夜晚當白板，
   只發言+投票（v1 限制，陣營照計屠邊）。
*/
(function (root) {
  "use strict";
  var WOLF = ["狼人", "狼王", "白狼王", "惡靈騎士", "石像鬼", "狼美人", "血月使徒", "夢魘", "機械狼", "狼妃",
    "白女巫", "壞女巫", "大機", "小機", "覺醒機械狼", "詭術師", "秦始皇", "夜魘", "吸血鬼", "假面",
    "狼父", "狼女", "冰狼王", "火狼王"]; /* ninefix62-D 狼靈幻境 */
  var THIRD = ["鬼魅新娘", "影子", "復仇者", "殭屍", "白牌"];
  // 20 角色引擎 id 對照（規格書英文 id → 部署實名）
  var ROLE_IDS = { magician: "魔術師", nightmare_knight: "惡靈騎士", guard: "守衛",
    werewolf: "狼人", wolf_king: "狼王", white_wolf_king: "白狼王", wolf_beauty: "狼美人",
    mechanical_wolf: "機械狼", gargoyle: "石像鬼", witch: "女巫", seer: "預言家",
    psychic: "通靈師", dream_catcher: "攝夢人", crow: "烏鴉", black_market: "黑市商人",
    cupid: "丘比特", hybrid: "混子", hunter: "獵人", idiot: "白癡", knight: "騎士",
    gravekeeper: "守墓人", villager: "平民" };
  var NIGHT_ORDER = ["cupid", "hybrid", "magician", "guard", "wolves", "gargoyle",
    "wolf_beauty", "witch", "seer", "psychic", "dream_catcher", "crow", "black_market"];
  var NIGHT_ROLES = ["丘比特", "混子", "魔術師", "守衛", "狼人", "石像鬼", "狼美人",
    "女巫", "預言家", "通靈師", "攝夢人", "烏鴉", "黑市商人", "機械狼", "毒師"]; /* ninefix62-D */
  var GOD_ROLES = ["預言家", "女巫", "獵人", "守衛", "騎士", "白癡", "魔術師", "通靈師",
    "攝夢人", "守墓人", "烏鴉", "黑市商人", "丘比特", "獵魔人", "王子", "神父", "舞者",
    "熊", "獅子", "熊貓", "桃樂斯", "項少龍", "幻影侍衞", "聖僧", "聖徒", "超級黑商", "毒師"]; /* ninefix62-D */
  function isWolf(r) { return WOLF.indexOf(r) !== -1; }
  function isThird(r) { return THIRD.indexOf(r) !== -1; }
  function isGod(r) { return GOD_ROLES.indexOf(r) !== -1; }
  function factionOf(r) { return isWolf(r) ? "wolf" : (isThird(r) ? "third" : "good"); }
  function hasNightAction(r) { return NIGHT_ROLES.indexOf(r) !== -1 || isWolf(r) || ["獵魔人","王子","熊","殭屍","獅子","熊貓","桃樂斯","項少龍","超級黑商","幻影侍衞","聖僧","聖徒","神父","舞者","鬼魅新娘","影子","復仇者","白牌"].indexOf(r) !== -1; }

  // Bot 平衡參數（規格書數字唔郁：信任+60/金水+40/查殺+85/歸票+40/
  // 女巫首夜90%救/好人80%跟票/狼刀15%變招；其餘係調校位）
  var TUNING = {
    seerClaimTrust: 60, goldTrust: 40, checkSuspicion: 85, sheriffTargetSuspicion: 40,
    /* 雙跳調校（2026-12-17 Bot平衡）：舊值令兩位跳預言家淨懷疑最高，
       好人第一日亂PK出真預言家（模擬D1放逐好人67%、預言家半數首日出局）。
       改為查殺位先係集火點，跳身者本身只留中等嫌疑，靠發言可信度分高下。 */
    doubleClaimTrust: 25, doubleClaimSuspicion: 30, doubleGoldTrust: 25, doubleCheckSuspicion: 50,
    claimSpeechReal: 14, claimSpeechNoise: 22, focusFollowProb: 0.92,
    witchSaveNight1: 0.9, witchSaveLater: 0.85, witchSavePlain: 0.65,
    witchPoisonThreshold: 80, witchPoisonProb: 0.9,
    goodFollowProb: 0.8, wolfKnifeVariation: 0.15,
    seerClaimProb: 1.0, fakeClaimProb: 1.0, fakeCheckProb: 0.6,
    knightDuelCheckProb: 0.38, knightDuelMidProb: 0.08,
    whiteBoomProb: 0.12, claimDay: 3, claimTrustGood: 22, claimTrustWolf: 15, wolfClaimProb: 0.5, seerCheckNoise: 28, abstainProb: 0.02, sheriffVoteFollowProb: 0.9,
    /* 偏低板第二輪（2026-12-18）：保護型神職唔再完美保預言家、
       狼隊悍跳遲跳神職、狼刀繞開被保護嘅跳預言家。全部按角色觸發，
       標準/黑市/白狼王/血月/新手板無守衛+攝夢+魔術師+熊+王子組合，
       唔受影響（騎士決鬥率除外，白狼王板有餘量）。 */
    guardClaimProtectProb: 0.4, dreamClaimProb: 0.2, magicianClaimSwapProb: 0.35,
    fakeGodClaimProb: 0.95, fakeGodTrust: 54, fakeGodTrustActive: 45, fakeGodClaimDay3Prob: 0.85, knifeBypassProtectProb: 0.45,
    dayBoomProb: 0.4, villagerHuntProb: 0.85,
    /* 10標準/8標準平衡（2026-12-18 第七批）：改前 2000 局 seed=1
       10標準狼勝 43.35%、8標準 35.3%。人少板無保護神職，預言家
       查驗線太完整（8人放逐狼:好人 ≈1.32:0.71/局）、真預言家發言
       可信度優勢太大，好人推理過準。只限「預女齊、無守衛/攝夢/
       騎士/魔術師、狼全普通狼」嘅 8/10 人板（見 smallSeerWitchHunter）：
       預言家有時苟一晚先跳、發言可信度差距收窄、悍跳更敢報查殺、
       強集火跟票率略降、查驗目標噪聲加大。12 人守護板同 6 人新手
       板唔入範圍，組成/鎖定規則唔郁。8 人強度高過 10 人。 */
    small8SeerClaimProb: 0.74, small10SeerClaimProb: 0.95,
    small8ClaimSpeechReal: 6, small10ClaimSpeechReal: 11,
    small8FakeCheckProb: 0.65, small10FakeCheckProb: 0.75,
    small8FocusFollowProb: 0.84, small10FocusFollowProb: 0.88,
    small8SeerCheckNoise: 30, small10SeerCheckNoise: 24,
    /* 第九批 B 路（2026-12-18）平衡 seed 穩定：第八批 2000 局單 seed
       納尼亞狼 57.5/綠野 57.85 貼 58 上限（3 seed×2000 實測
       57.3–58.55/57.05–57.75，換 seed 已超上限），影子第三方
       0.4–0.6% 太弱，殭屍真人最優感染（晚晚滿
       2 人+揀易生存位）強過 Bot 現傾向。只調 Bot 傾向，唔改組成/
       鎖定規則/64 條定案；全部按該板專有角色 gate，其他板（含守護
       板）RNG 流唔受影響。納尼亞：獅子禮物多數派可信池、白女巫
       有時留手一晚先派；綠野：桃樂斯查驗避開跳神/可信池（白牌
       多數喺外置位）、壞女巫轉化再留手；影子：首夜主人較常揀
       復仇者（共刀第三方出現率↑，同混子認好人榜樣同一類傾向）、
       共刀有時刀最高淨懷疑外人（先清狼刀威脅）；殭屍：感染接近
       最優（首夜起多數滿 2、揀低懷疑易生存位），同時狼隊有時
       轉刀未表水外置位獵殭屍（殭屍計民坑、屠民要殺埋，狼隊
       理性獵殺），令最優感染下三方仍入區。 */
    narniaLionSmartProb: 0.45, narniaWhiteWitchHoldProb: 0.18,
    ozDorothySmartProb: 0.45, ozBadWitchHoldProb: 0.18,
    shadowMasterAvengerProb: 0.45, shadowCoKnifeSuspectProb: 0.5,
    zombieInfectFullNight1: 0.45, zombieInfectFullLater: 0.8,
    zombieInfectSmartProb: 0.7, zombieHuntKnifeProb: 0.45,
    zombieWitchPoisonBar: 50, zombieSeerHuntBonus: 30,
    rookieFollowBonus: 0.15, rookieFakeClaimFactor: 0.04,
    /* 第十批 A 路（2026-12-18）餘下板平衡：第九批 39 板 500 局
       樣本偏離 5 板，2000 局×3 seed（1/500001/1234567）實測
       狼勝 10混血 57.65–60.45、12混子 59.45–62.2、狼王攝夢
       57.55–59.05、真黑夜 38.7–40.35、假面 44.95–47.05。
       只調 Bot 傾向，唔改組成/鎖定規則/64 條定案；全部按該板
       專有角色/組合 gate，其他板（含守護板）RNG 流唔受影響。
       混子板（10/12 人、無影子）：混子多數認好人榜樣（同影子板
       同一類傾向，12 人偏離較大故機率較高）；狼王攝夢（狼王+
       獵人+攝夢、無熊）：攝夢人較常夢跳預言家保查驗線；真黑夜
       （夜魘/神父專有）：神父聖光唔再全知直指夜魘/吸血鬼，改跟
       公開懷疑度+有時留手（同舞者/假面去全知修正同一類），狼
       可悍跳神父、夜魘有時附身跳預言家位、守衛守跳預率降、狼
       刀變招降、女巫毒門檻升、悍跳查殺率升、好人跟票降、普通
       狼自爆率升；假面（專有）：
       假面先查探最高信任位、查中入池先翻轉佢（順序資訊，唔全知
       舞池），悍跳較敢報查殺。改後同 seed 狼勝：10混血
       53.55–55、12混子 51.1–51.45、狼王攝夢 54–55.65、真黑夜
       48.85–49.4、假面 48.25–50.35，全部入 45–58%；守護板
       逐 seed 同第九批完全一致。 */
    /* 第卅九批 A 路（2026-12-21）丘比特 watch＋邊界 8 板全新
       seed（11351236789/11551236789/11751236789）2000 局x3
       再掃：丘比特新合併 52.35/調校集 52.42 入帶，watch
       解除；烏鴉 52.63/52.69 貼邊 watch 零改；只有 10混血
       新合併 53.18、調校集（seed=1+3 新 seed，8000 局）
       53.15 同方向高過 53，先微調。只調 Bot 傾向，唔改
       組成/鎖定規則/64 條定案；fool10 參數只中 10 人混子
       無影子板（專有 gate，程式逐板驗證見 REPORT），只改
       機率值唔加 RNG，其他板數字不變。按第十七批同參數
       效應插值（0.45->0.62 效應 -1.78）：混子認好人榜樣
       0.62->0.73，預期約 -1.15 個百分點入帶近中心，
       一版定案唔追噪聲。改後數字見 REPORT-balance.md。 */
    fool10GoodModelProb: 0.73, fool12GoodModelProb: 0.65,
    wolfkingDreamClaimProb: 0.6,
    priestHoldProb: 0.5, demonPossessClaimProb: 0.5,
    darknightFakeCheckProb: 0.85, darknightFollowPenalty: 0.12,
    masqueradeFakeCheckProb: 0.72,
    /* 第十一批 A 路（2026-12-18）全 39 板掃尾：第十批 500 局樣本
       狼美人 44.0/單機械 44.2 輕微低於 45，2000 局×3 seed
       （1/500001/1234567）實測狼美人 48.0/47.1/48.7 全入區
       唔郁；單機械 45.35/45.8/44.7 貼下限一 seed 出區。全 39 板
       seed=1×2000 全入 45–58，邊界板（<47 或 >55.5）加跑另外
       2 seed，另發現 8混血 45.75/44.75/46.35 一 seed 出區，
       其餘邊界板三 seed 全入區。只調 Bot 傾向，唔改組成/鎖定
       規則/64 條定案；全部按專有角色/組合 gate（機械狼只喺
       單機械板、8 人混子只喺 8混血板），其他板 RNG 流不變。
       單機械：悍跳較敢報查殺、守衛守跳通靈率降、好人跟票較
       散、機械狼學通靈後查驗跟公開信任/跳神位（唔全知）；
       8混血：混子較常認狼榜樣（同 10/12 混子認好人榜樣同一
       類傾向，方向按該板偏離）。改後同 seed 狼勝：單機械
       47.65/47.35/46.8、8混血 49.7/47.05/49.05，狼美人逐
       seed 不變；全 39 板 seed=1 改後全入區，非目標板除
       納尼亞/綠野（HK33 exile hook 用 Math.random、本身同
       seed 重跑唔一致，改前改後同重跑都入區）外逐板同改前
       完全一致。 */
    mechFakeCheckProb: 0.92, mechFollowPenalty: 0.14,
    mechGuardClaimProtectProb: 0.08, mechPsychicCheckNoise: 44,
    fool8WolfModelProb: 0.12,
    /* 第十二批 A 路（2026-12-18）exile/禮物 seed 可重現 +
       熊/雙機械/詭術師覆核：2000 局×3 seed（1/500001/
       1234567）改前狼勝百變狼王（熊）47.25/47.45/47.8、
       雙機械 47.4/47.9/48.75 貼下限，詭術師 56.05/57.5/
       56.4 貼上限，全部入 45–58% 但貼邊。只調 Bot 傾向，
       唔改組成/鎖定規則/64 條定案；全部按專有角色 gate
       （熊只喺百變狼王、大機+小機只喺雙機械、詭術師只喺
       詭術師板），只改機率值唔加 RNG，其他板數字不變。
       熊/雙機械：悍跳較敢報查殺（熊板好人跟票較散、雙
       機械守衛守跳通靈率降+好人跟票較散，同單機械同一類）；詭術師：
       悍跳較少報查殺、好人跟票較齊。納尼亞/綠野 seed 化
       後 50.2/53.15/51.7 同 54.45/53/53.6 全入區，唔調
       傾向。改後同 seed 狼勝：百變狼王 50.45/49.4/49.85、
       雙機械 49.45/50.5/49、詭術師 54.15/54.65/55.9，
       全部入區兼離邊界遠咗；納尼亞/綠野同 seed 重跑兩次
       逐數一致。詳報告 REPORT-balance.md。 */
    bearFakeCheckProb: 0.70, bearFollowPenalty: 0.03,
    /* 第四十八批 A 路（2026-12-22）雙機械邊界再掃：全新 seed
       1715/1735/17551236789 新合併6000狼勝48.50、調校集8000
       48.74，同方向出49-53低邊，觸發判準最小調校一版：只改
       大機+小機專有 gate 悍跳報查殺率0.72->0.80（按第十二批
       三參數合併效應+1.63及歷批 fakeCheck 敏感度插值，預期
       約+0.8至+1.2），唔加 RNG、唔改組成/鎖定規則/64定案，
       其他板數字不變。改後數字見 REPORT-balance.md。 */
    doubleMechFakeCheckProb: 0.80,
    doubleMechGuardClaimProtectProb: 0.22,
    /* 第五十批 A 路（2026-12-22）雙機械第一優先覆核：全新 seed
       1875/1895/19151236789 新合併6000狼勝47.62、調校集8000
       48.16，同方向出49-53低邊，觸發判準最小調校一版。第48批
       fakeCheck 0.72->0.80 實測效應只+0.28，今批改用第十二批
       已建立嘅另一專有 lever：大機+小機專有 gate 好人跟票
       penalty 0.04->0.08（同原引入幅度+0.04，仍低過單機械
       0.14/幻影0.09），唔加 RNG、唔改組成/鎖定規則/64定案，
       其他板數字不變。改後用未見對1835/18551236789驗證，
       唔回頭再調。改後數字見 REPORT-balance.md。 */
    doubleMechFollowPenalty: 0.08,
    /* 第五十九批 A 路（2026-12-22）邊界8板全新 seed
       24951236789/25151236789/25351236789 覆核：詭術師
       53.85/53.35/53.95 新合併 53.72、調校集 53.62 同方向
       出 49-53 高邊，觸發判準；其餘7板新合併 49.70-52.32
       全入帶唔貼邊零改。只調詭術師專有 gate Bot 傾向最小
       一版：tricksterFollowBonus 0.09->0.11（好人跟票較齊；
       第50-58批新合併約 51.3-52.5、累計約 51.8，故只加
       +0.02 半步唔追噪聲，唔加 RNG，其他板數字不變）。
       一版定案，改後用保留未見對驗證，唔回頭再調。
       唔改組成/鎖定/64定案。 */
    tricksterFakeCheckProb: 0.32, tricksterFollowBonus: 0.11,
    /* 第六十三批 A 路（2026-12-23）狼靈幻境 Bot 偏狼專有 gate：
       live ninefix62 全新 seed 2855/2875/28951236789 各2000局狼勝
       73.65/72.85/73.75（合併6000 73.42%），遠超45-58大帶。
       只調 Bot 傾向、只中 12-wolf-spirit 一板，唔改組成/附身/
       冰封/火刀/屠邊等鎖定規則，唔加 RNG（毒師首夜出手只影響
       本板 RNG 流）。四 lever 均為歷批同類：悍跳少報查殺
       （0.60->0.20）、好人跟票較齊（+0.15）、毒師門檻降+首夜
       可毒（70->45）、真預言家發言可信度升（14->26，附身查唔到
       令真預言家資訊更珍貴）。篩選實測（seed2855…2000局）：
       單 lever -5.15/-3.55/-1.55/-6.85(speech30)，三合一60.10，
       加 speech26 57.45。目標只拉返入45-58大帶，49-53帶要
       扭曲 Bot（狼刀變招0.45單 lever -12.85）先到，唔採用；
       四 lever 版跨 seed 合併仍58.53出大帶，故加第五 lever
       狼刀變招0.15->0.20（歷批同類、幅度細）。定案五 lever
       實測：調校6000狼勝56.37、未見對2915/29351236789
       4000局56.35，五 seed 54.80-57.90全入45-58大帶，
       仍高過49-53帶。本板仍標進階偏狼，真人平衡另行內測，
       唔當已平衡。 */
    wolfSpiritFakeCheckProb: 0.20, wolfSpiritFollowBonus: 0.15,
    wolfSpiritPoisonThreshold: 45, wolfSpiritClaimSpeechReal: 26,
    wolfSpiritKnifeVariation: 0.20,
    /* 第十三批 A 路（2026-12-18）雙重幻影/血月覆核：2000 局×
       3 seed（1/500001/1234567）改前狼勝雙重幻影 45.75/
       45.9/48.5（合併 46.72）貼下限，血月 56.35/54.45/
       55.7（合併 55.50）貼上限，全部入 45–58% 但貼邊。
       只調 Bot 傾向，唔改組成/鎖定規則/64 條定案；全部按
       專有角色 gate（幻影侍衞只喺雙重幻影、血月使徒只喺
       血月），只改機率值唔加 RNG，其他板數字不變。幻影：
       悍跳較敢報查殺、好人跟票較散（同單機械同一類）；
       血月：悍跳較少報查殺、好人跟票較齊（同詭術師同一
       類）。改後數字見 REPORT-balance.md。 */
    phantomFakeCheckProb: 0.81, phantomFollowPenalty: 0.09,
    bloodmoonFakeCheckProb: 0.45, bloodmoonFollowBonus: 0.05,
    /* 第十四批 A 路（2026-12-18）8標準/狼父狼女覆核：2000 局×
       3 seed（1/500001/1234567）改前狼勝 8標準 46.9/46.95/
       48.45（合併 47.43）貼下限，狼父狼女 56.15/54.05/53.65
       （合併 54.62）貼上限，全部入 45–58% 但貼邊。只調 Bot
       傾向，唔改組成/鎖定規則/64 條定案；專有 gate（8標準=
       8人預女獵+3民全普通狼組合，39板中唯一；狼父+狼女只喺
       狼父狼女板），只改機率值唔加 RNG，其他板數字不變。
       8標準：悍跳較敢報查殺、好人跟票較散（同單機械同一類）；
       狼父狼女：悍跳較少報查殺、好人跟票較齊（同詭術師同一
       類）。改後數字見 REPORT-balance.md。 */
    std8FakeCheckProb: 1.00, std8FollowPenalty: 0.22,
    wolffamilyFakeCheckProb: 0.50, wolffamilyFollowBonus: 0.04,
    /* 第十五批 A 路（2026-12-18）8白癡/狼王攝夢覆核：2000 局×
       3 seed（1/500001/1234567）改前狼勝 8白癡 47.6/46.35/
       47.85（合併 47.27）貼下限，狼王攝夢 55.65/54.0/54.85
       （合併 54.83）貼上限，全部入 45–58% 但貼邊。只調 Bot
       傾向，唔改組成/鎖定規則/64 條定案；專有 gate（兩板都係
       全組成 exact-count，39 板中各唯一，見 isIdiot8Board /
       isWolfkingDreamerBoard），只改機率值唔加 RNG，其他板
       數字不變。8白癡：悍跳較敢報查殺、好人跟票較散（同
       8標準同一類）；狼王攝夢：悍跳較少報查殺、好人跟票較齊
       （同狼父狼女同一類）。改後數字見 REPORT-balance.md。 */
    idiot8FakeCheckProb: 1.00, idiot8FollowPenalty: 0.20,
    wkDreamerFakeCheckProb: 0.36, wkDreamerFollowBonus: 0.07,
    /* 第十六批 A 路（2026-12-18）單機械/殭屍/白狼王覆核：2000 局×
       3 seed（1/500001/1234567）改前狼勝單機械 47.65/47.35/46.8
       （合併 47.27）、殭屍 47.65/46.45/48.3（合併 47.47，第三方
       合併 33.88）、白狼王 55.5/55.3/54.05（合併 54.95），全入
       45–58% 但貼邊。只調 Bot 傾向，唔改組成/鎖定規則/64 條定案；
       全部按專有角色 gate（機械狼/殭屍/白狼王各只喺一板），只改
       機率值唔加 RNG，其他板數字不變。單機械：悍跳更敢報查殺、
       好人跟票更散、守衛守跳通靈率再降、通靈查驗噪聲加大（機械
       狼偽裝混淆）；殭屍：悍跳較敢報查殺、好人跟票較散、狼隊獵
       殭屍刀率升、感染滿員率微降；白狼王：悍跳較少報查殺、好人
       跟票較齊、白狼王自爆率降。改後數字見 REPORT-balance.md。 */
    whiteFakeCheckProb: 0.35, whiteFollowBonus: 0.08,
    zombieFakeCheckProb: 0.85, zombieFollowPenalty: 0.12,
    /* 第十七批 A 路（2026-12-18）白狼王新 seed 覆核 + 全 39 板
       邊界再掃：白狼王全新 seed（271828/1414213/8675309）2000
       局×3 狼勝 52.95/53.15/50.65 合併 52.25 入 49–53 帶，
       零改。邊界 12 板（seed=1 <49 或 >54）同 3 新 seed 覆核，
       新 seed 合併兼 seed=1 同方向出 49–53 帶嘅 7 板先微調：
       狼美人 47.30/48.0、尋秦 48.65/48.75 貼下限；10混血
       53.68/55.0、夢魘攝夢 55.27/54.25、綠野 54.57/54.45、
       超級黑商 53.63/54.55、詭術師 54.27/54.15 貼上限。
       8標準/8白癡/真黑夜/丘比特/黑市商人新 seed 合併入帶，
       唔郁避免過度調校。只調 Bot 傾向，唔改組成/鎖定規則/
       64 條定案；全部專有 gate（狼美人/秦始皇/桃樂斯/超級
       黑商/詭術師各只喺一板、10混血 fool10 參數只中 10 人
       混子板、夢魘攝夢全組成 exact-count 唯一，見
       isNightmareBoard），只改機率值唔加 RNG，其他板數字
       不變。低板：悍跳較敢報查殺、好人跟票較散（同單機械
       同一類）；高板：悍跳較少報查殺、好人跟票較齊（同
       詭術師/白狼王同一類），10混血另混子更常認好人榜樣
       （fool10GoodModelProb 0.45→0.62）、詭術師沿用既有
       參數再收（0.45→0.32、跟票 +0.05→+0.09）。改後數字
       見 REPORT-balance.md。 */
    wolfbeautyFakeCheckProb: 0.85, wolfbeautyFollowPenalty: 0.08,
    qinFakeCheckProb: 0.66, qinFollowPenalty: 0.02,
    nightmareFakeCheckProb: 0.42, nightmareFollowBonus: 0.06,
    ozFakeCheckProb: 0.38, ozFollowBonus: 0.07,
    supertraderFakeCheckProb: 0.45, supertraderFollowBonus: 0.05,
    /* 第十八批 A 路（2026-12-18）8標準/8白癡新 seed 覆核 +
       全 39 板邊界再掃：全新 seed（1618033/424243/777001）
       2000 局×3 狼勝 8標準 50.1/49.4/48.25 合併 49.25、
       8白癡 49.8/49.05/49.0 合併 49.28，兩板入 49–53 帶
       零改。邊界 5 板（seed=1 <49 或 >54）同 3 新 seed：
       真黑夜合併 50.18 入帶唔郁；丘比特 54.45/53.55/53.1
       合併 53.70、黑市商人 54.7/52.65/52.4 合併 53.25，
       新 seed 合併兼 seed=1（55.15/54.1）同方向出帶，
       只調專有 gate Bot 傾向。唔改組成/鎖定規則/64 條
       定案（59A+例外 S4B/Q2bB/O6C/B3B/G1C）；丘比特/
       黑市商人各只喺一板，只改機率值唔加 RNG，其他板
       數字不變。高板：悍跳較少報查殺、好人跟票較齊
       （同詭術師/白狼王同一類；丘比特另有第三方板通用
       跟票 +0.07）。改後數字見 REPORT-balance.md。 */
    /* 第五十七批 A 路（2026-12-22）邊界8板全新 seed
       23351236789/23551236789/23751236789 覆核：丘比特
       53.35/54.90/52.30 新合併 53.52、調校集 53.30 同方向
       出 49-53 高邊，觸發判準；其餘7板新合併 50.22-52.47
       全入帶零改。只調丘比特專有 gate Bot 傾向最小一版：
       cupidFollowBonus 0.04->0.06（好人跟票較齊；第51-56批
       新合併累計約 52.3 貼高邊，故只加半步唔追噪聲，
       唔加 RNG，其他板數字不變）。一版定案，改後用保留
       未見對驗證，唔回頭再調。唔改組成/鎖定/64定案。 */
    cupidFakeCheckProb: 0.58, cupidFollowBonus: 0.06,
    blackmarketFakeCheckProb: 0.48, blackmarketFollowBonus: 0.04,
    /* 第十九批 A 路（2026-12-18）8標準/8白癡邊界優先全新
       seed 覆核 + 全 39 板邊界再掃：全新 seed（1123581/
       2468101/987123）2000 局×3 狼勝 8標準 51.25/48.95/
       47.2 合併 49.13 入 49–53 帶零改；8白癡 50.75/47.7/
       47.65 合併 48.70、真黑夜 47.55/49.2/46.9 合併
       47.88，兼 seed=1（48.5/48.85）同方向低過 49；
       watch 魔術師 55.05/54.75/51.75 合併 53.85，兼
       seed=1 53.65 同方向高過 53（12標準/狼父狼女新合併
       52.73/51.13 入帶唔郁）。只調專有 gate Bot 傾向，
       唔改組成/鎖定規則/64 條定案；8白癡/魔術師全組成
       exact-count 各唯一（見 isIdiot8Board/isMagicianBoard，
       魔術師角色本身另喺詭術師板、唔用單角色 gate）、
       真黑夜夜魘只喺一板，只改機率值唔加 RNG，其他板
       數字不變。低板：悍跳更敢報查殺、好人跟票更散
       （8白癡 0.90→0.96/跟票罰 0.08→0.13、真黑夜
       0.72→0.85/0.07→0.12）；高板魔術師：悍跳較少報
       查殺（通用 0.60→0.42）、好人跟票較齊 +0.06
       （同夢魘攝夢同一類）。改後數字見 REPORT-balance.md。 */
    magicianFakeCheckProb: 0.42, magicianFollowBonus: 0.06,
    /* 第二十批 A 路（2026-12-19）8標準/12標準/10混血/詭術師
       邊界覆核：全新 seed（7301441/31415927/60221423）2000
       局×3 狼勝 8標準 48.45/47.8/49.5 合併 48.58 低過 49、
       12標準 54.65/53.2/52.9 合併 53.58 高過 53，兼 seed=1
       （47.95/53.95）同方向出帶；10混血合併 52.00、詭術師
       合併 52.92 入帶零改。只調專有 gate Bot 傾向，唔改組成/
       鎖定規則/64 條定案；8標準沿用 isStd8Board exact-count
       gate（0.85→0.96、跟票罰 0.08→0.15，悍跳更敢報查殺、
       好人跟票更散，同 8白癡同一類）；12標準新增
       isStd12Board exact-count gate（39 板中唯一，見下），
       悍跳較少報查殺（通用 0.60→0.45）、好人跟票較齊
       +0.05（同魔術師同一類）。只改機率值唔加 RNG，其他板
       數字不變。改後數字見 REPORT-balance.md。 */
    std12FakeCheckProb: 0.45, std12FollowBonus: 0.05,
    /* 第二十一批 A 路（2026-12-19）狼父狼女覆核 + 全 39 板
       邊界再掃：seed=1 入 49–53 帶 36 板，出帶 3 板
       （10混血/詭術師/狼父狼女）加貼邊 12 板（seed=1
       <=49.5 或 >=52.5）共 15 板全新 seed（161803398/
       271828182/314159265）2000 局×3。狼父狼女新合併
       52.05、10混血 51.10、詭術師 52.15 入帶零改；新合併
       兼調校集（seed=1+3 新 seed，8000 局）同方向出帶
       4 板先微調：雙重幻影 48.23/48.42、惡靈騎士
       48.22/48.45、影子 48.32/48.59 貼下限，6新手
       54.28/53.86 貼上限。只調 Bot 傾向，唔改組成/鎖定
       規則/64 條定案；全部專有 gate（幻影侍衞/惡靈騎士/
       影子各只喺一板、6 人板只得新手局，程式逐板驗證
       見 REPORT-balance.md），只改機率值唔加 RNG，其他
       板數字不變。低板：悍跳更敢報查殺、好人跟票更散
       （雙重幻影沿用既有參數 0.72→0.88/跟票罰
       0.05→0.12；惡靈騎士/影子新增參數，通用 0.60→
       0.76、跟票罰 0.07，影子另抵銷第三方板通用
       +0.07）；高板 6新手：悍跳更少（rookieFakeClaim
       Factor 0.10→0.04）、悍跳較少報查殺（新增
       rookieFakeCheckProb，6 人通用 0.45→0.25）、好人
       跟票更齊（rookieFollowBonus 0.05→0.15，上限
       0.97→0.99）。改後數字見 REPORT-balance.md。 */
    nightmareKnightFakeCheckProb: 0.76, nightmareKnightFollowPenalty: 0.07,
    shadowFakeCheckProb: 0.76, shadowFollowPenalty: 0.07,
    rookieFakeCheckProb: 0.25,
    /* 第二十二批 A 路（2026-12-19）雙重幻影優先覆核收窄 +
       全 39 板邊界再掃：21 批改後 seed=1 貼邊/出帶 14 板
       （<=49.5 或 >=52.5）全新 seed（577215664/693147180/
       866025403）2000 局×3。雙重幻影新合併 53.15、調校集
       （seed=1+3 新 seed，8000 局）53.09 同方向高過 53
       （連 21 批調校集 53.24/未見 54.52，現參數合併
       18000 局約 53.49），21 批加力過衝（0.72→0.88/
       跟票罰 0.05→0.12 效應 +4.82）按插值收窄約一半：
       phantomFakeCheckProb 0.88→0.81、phantomFollowPenalty
       0.12→0.09（見上第十三批參數行）；10狼王守衛新合併
       48.80、調校集 48.86 同方向低過 49（21 批 watch
       49.15-49.18 再跌），新增專有組合 gate
       isWkGuard10Board（10人2狼+狼王+預女獵守+3民，
       39 板中唯一），悍跳較敢報查殺（通用 0.60→0.76）、
       好人跟票較散（罰 0.07，同 21 批惡靈騎士/影子同一類
       量級）。其餘 12 板新合併入 49-53 帶零改（10混血
       52.53 貼邊 watch）。只調 Bot 傾向，唔改組成/鎖定
       規則/64 條定案；全部專有 gate（幻影侍衞只喺雙重
       幻影、10狼王守衛全組成 exact-count 唯一，程式逐板
       驗證見 REPORT-balance.md），只改機率值唔加 RNG，
       其他板數字不變。改後數字見 REPORT-balance.md。 */
    wkGuard10FakeCheckProb: 0.76, wkGuard10FollowPenalty: 0.07,
    /* 第二十三批 A 路（2026-12-19）10混血邊界覆核 + 全 39 板
       邊界再掃：22 批改後 seed=1 貼邊/出帶 12 板（<=49.5 或
       >=52.5）全新 seed（141421356/173205080/316227766）2000
       局x3。10混血新合併 51.95、調校集（seed=1+3 新 seed，
       8000 局）52.23 入 49-53 帶零改（22 批新合併 52.53/
       未見 52.05，貼邊解除）；狼王攝夢新合併 53.10 出帶但
       調校集 52.99 入帶，watch 零改避免追噪聲；只有鬼魅新娘
       新合併 53.53、調校集 53.31 同方向高過 53，先微調。只調
       Bot 傾向，唔改組成/鎖定規則/64 條定案；鬼魅新娘只喺
       鬼魅板（專有 gate，程式逐板驗證見 REPORT-balance.md），
       只改機率值唔加 RNG，其他板數字不變。高板：悍跳較少報
       查殺（通用 0.60->0.48）、好人跟票較齊（鬼魅板既有分票
       罰 0.12->0.06，同狼父狼女/黑市商人同一類量級）。改後
       數字見 REPORT-balance.md。 */
    /* 第卅四批 A 路（2026-12-20）watch 3 板全新 seed
       （7951236789/8151236789/8351236789）2000 局x3 覆核：
       烏鴉新合併 52.23/調校集 52.39、10混血 50.85/51.40
       入 49-53 帶零改；只有鬼魅新娘新合併 48.52、調校集
       （seed=1+3 新 seed，8000 局）48.67 同方向低過 49，
       先微調。只調 Bot 傾向，唔改組成/鎖定規則/64 條
       定案；鬼魅新娘只喺鬼魅板（專有 gate，程式逐板
       驗證見 REPORT-balance.md），只改機率值唔加 RNG，
       其他板數字不變。低板按第廿三批同板效應反向插值
       （假查殺 -0.12/跟票罰 -0.06 效應 -2.82）：假查殺
       0.48->0.55、跟票罰 0.06->0.10，約反向六成，
       預期約 +1.8 個百分點入帶近中心，一版定案唔追
       噪聲。改後數字見 REPORT-balance.md。 */
    brideFakeCheckProb: 0.55, brideFollowPenalty: 0.10,
    /* 第九十三批 A 路（2026-12-26）邊界8板全新 seed
       283/285/287/289/29151236789 每板10000局覆核：烏鴉
       53.18%（5318/10000）過53調參線0.18pp，其餘7板
       50.40-52.35%全入49-53帶零改（詭術師52.35%輕watch
       維持、空換0.22唔郁），狼靈56.34%入45-58帶唔調。
       只調烏鴉專有 gate Bot 傾向最小一版（烏鴉只喺
       12-crow一板，DECKS逐板驗證），唔加 RNG、唔改組成/
       鎖定規則/真人規則，其他板數字不變。改後同seed+
       未見seed證明見 REPORT.md。 */
    crowFollowBonus: 0.02
    /* 第二十七批 A 路（2026-12-19）邊界 10 板全新 seed
       （3551236789/3751236789/3951236789）2000 局x3 再掃：
       9 板新合併入 49-53 帶零改（鬼魅 49.22/丘比特 52.78
       貼邊 watch）；只有狼王攝夢新合併 53.45、調校集
       （seed=1+3 新 seed，8000 局）53.25 同方向高過 53，
       先微調。只調 Bot 傾向，唔改組成/鎖定規則/64 條定案；
       狼王攝夢全組成 exact-count 專有 gate
       （isWolfkingDreamerBoard，程式逐板驗證見
       REPORT-balance.md），只改機率值唔加 RNG，其他板數字
       不變。高板按第十五批效應插值（假查殺 -0.05/跟票
       +0.01 效應 -0.68）：悍跳報查殺率 0.45->0.36、好人
       跟票獎 0.05->0.07，預期約 -1.2 個百分點入帶近上沿
       中心，一版定案唔追噪聲。改後數字見 REPORT-balance.md。 */
    /* 第二十四批 A 路（2026-12-19）狼王攝夢 watch 覆核 + 全 39 板
       邊界再掃：23 批改後 seed=1 貼邊/出帶 12 板（<=49.5 或
       >=52.5）全新 seed（541236789/751236789/951236789）2000
       局x3。狼王攝夢新合併 52.60、調校集（seed=1+3 新 seed，
       8000 局）52.61 入 49-53 帶，watch 解除零改（23 批新合併
       53.10/調校集 52.99/未見 52.67）；只有 8標準新合併 48.77/
       調校集 48.91、8白癡新合併 48.72/調校集 48.91 同方向低過
       49，先微調。其餘 9 板新合併入帶零改（鬼魅新娘 49.23/
       烏鴉 52.77 貼邊 watch）。只調 Bot 傾向，唔改組成/鎖定
       規則/64 條定案；8標準/8白癡全組成 exact-count 專有 gate
       （isStd8Board/isIdiot8Board，程式逐板驗證見
       REPORT-balance.md），只改機率值唔加 RNG，其他板數字
       不變。低板按第 19/20 批效應插值（8白癡假查殺+0.06/跟票
       罰+0.05 效應 +1.08、8標準 +0.11/+0.07 效應 +1.69）：悍跳
       報查殺率 0.96->1.00、好人跟票罰 8標準 0.15->0.22、8白癡
       0.13->0.20，預期約 +1.2 個百分點入帶近中心。改後數字見
       REPORT-balance.md。 */
  };
  /* 第七批小板範圍：8/10 人、預女齊、無保護/決鬥神職、無混子、狼全普通狼。
     中招板：8標準/8白癡、10標準/10丘比特；
     8狼王守衛、10狼王守衛、10騎士攝夢、全部 12 人板、6 新手唔中。 */
  function smallSeerWitchHunter(g) {
    if (!g || (g.playerCount !== 8 && g.playerCount !== 10)) return false;
    var roles = g.players.map(function (p) { return p.role; });
    var has = function (r) { return roles.indexOf(r) !== -1; };
    if (!has("預言家") || !has("女巫")) return false;
    /* 混子板本身已入/近區間（8混血47.4%、10混血58.3%，1000局），唔加力 */
    if (has("混子")) return false;
    if (has("守衛") || has("攝夢人") || has("騎士") || has("魔術師") || has("通靈師")) return false;
    return g.players.every(function (p) {
      return p.faction !== "wolf" || p.role === "狼人"; });
  }
  function smallTuning(g, key8, key10, fallback) {
    if (!smallSeerWitchHunter(g)) return fallback;
    return g.playerCount === 8 ? TUNING[key8] : TUNING[key10];
  }
  /* 第十四批 A 路專有組合 gate：8人預女獵+3平民+全普通狼，
     39 板中只有 8-standard 中（8混血得2民+混子、8白癡無獵人、
     8狼王守衛有狼王/守衛無女巫，全部唔中）。唔加 RNG。 */
  function isStd8Board(g) {
    if (!g || g.playerCount !== 8) return false;
    var roles = g.players.map(function (p) { return p.role; });
    var count = function (r) {
      return roles.filter(function (x) { return x === r; }).length; };
    return count("預言家") === 1 && count("女巫") === 1 &&
      count("獵人") === 1 && count("平民") === 3 && count("狼人") === 2;
  }
  /* 第十五批 A 路專有組合 gate（全組成 exact-count，唔加 RNG）：
     8白癡 = 8人預女白癡+3平民+2普通狼（8標準有獵人無白癡、
     8混血有獵人+混子得2民、8狼王守衛有狼王/守衛無女巫/白癡，
     全部唔中）；狼王攝夢 = 12人3狼+狼王+預女獵攝夢+4平民
     （百變狼王得2狼+熊+3民、10騎士攝夢10人無獵人、夢魘攝夢
     無狼王、尋秦無狼王/獵人，全部唔中）。39 板中各唯一，
     程式逐板驗證見 REPORT-balance.md。 */
  function isIdiot8Board(g) {
    if (!g || g.playerCount !== 8) return false;
    var roles = g.players.map(function (p) { return p.role; });
    var count = function (r) {
      return roles.filter(function (x) { return x === r; }).length; };
    return count("預言家") === 1 && count("女巫") === 1 &&
      count("白癡") === 1 && count("平民") === 3 && count("狼人") === 2;
  }
  function isWolfkingDreamerBoard(g) {
    if (!g || g.playerCount !== 12) return false;
    var roles = g.players.map(function (p) { return p.role; });
    var count = function (r) {
      return roles.filter(function (x) { return x === r; }).length; };
    return count("狼人") === 3 && count("狼王") === 1 &&
      count("預言家") === 1 && count("女巫") === 1 &&
      count("獵人") === 1 && count("攝夢人") === 1 && count("平民") === 4;
  }
  /* 第十七批 A 路專有組合 gate（全組成 exact-count，唔加 RNG）：
     夢魘攝夢 = 12人3狼+夢魘+預女獵攝夢+4平民（尋秦有夢魘但
     得2狼+秦始皇/項少龍無獵人、狼王攝夢有狼王無夢魘，全部
     唔中）。39 板中唯一，程式逐板驗證見 REPORT-balance.md。 */
  function isNightmareBoard(g) {
    if (!g || g.playerCount !== 12) return false;
    var roles = g.players.map(function (p) { return p.role; });
    var count = function (r) {
      return roles.filter(function (x) { return x === r; }).length; };
    return count("狼人") === 3 && count("夢魘") === 1 &&
      count("預言家") === 1 && count("女巫") === 1 &&
      count("獵人") === 1 && count("攝夢人") === 1 && count("平民") === 4;
  }

  /* 第十九批 A 路專有組合 gate（全組成 exact-count，唔加 RNG）：
     魔術師板 = 12人3狼+狼王+預女魔術師守衛+4平民（詭術師
     有魔術師但有詭術師/王子無狼王/守衛、狼王守衛無魔術師，
     全部唔中）。39 板中唯一，程式逐板驗證見 REPORT-balance.md。 */
  function isMagicianBoard(g) {
    if (!g || g.playerCount !== 12) return false;
    var roles = g.players.map(function (p) { return p.role; });
    var count = function (r) {
      return roles.filter(function (x) { return x === r; }).length; };
    return count("狼人") === 3 && count("狼王") === 1 &&
      count("預言家") === 1 && count("女巫") === 1 &&
      count("魔術師") === 1 && count("守衛") === 1 && count("平民") === 4;
  }

  /* 第二十批 A 路專有組合 gate（全組成 exact-count，唔加 RNG）：
     12標準 = 12人4普通狼+預女獵白癡+4平民（12混子得3民+混子、
     狼王守衛有狼王/守衛無白癡、8標準8人，全部唔中）。
     39 板中唯一，程式逐板驗證見 REPORT-balance.md。 */
  function isStd12Board(g) {
    if (!g || g.playerCount !== 12) return false;
    var roles = g.players.map(function (p) { return p.role; });
    var count = function (r) {
      return roles.filter(function (x) { return x === r; }).length; };
    return count("狼人") === 4 && count("預言家") === 1 &&
      count("女巫") === 1 && count("獵人") === 1 &&
      count("白癡") === 1 && count("平民") === 4;
  }

  /* 第二十二批 A 路專有組合 gate（全組成 exact-count，唔加 RNG）：
     10狼王守衛 = 10人2狼+狼王+預女獵守+3平民（8狼王守衛8人
     無女巫/獵人、12狼王守衛12人3狼+4民、10騎士攝夢無狼王/
     守衛，全部唔中）。39 板中唯一，程式逐板驗證見
     REPORT-balance.md。 */
  function isWkGuard10Board(g) {
    if (!g || g.playerCount !== 10) return false;
    var roles = g.players.map(function (p) { return p.role; });
    var count = function (r) {
      return roles.filter(function (x) { return x === r; }).length; };
    return count("狼人") === 2 && count("狼王") === 1 &&
      count("預言家") === 1 && count("女巫") === 1 &&
      count("獵人") === 1 && count("守衛") === 1 && count("平民") === 3;
  }

  var DECKS = {
    "6-rookie": ["狼人", "狼人", "預言家", "獵人", "平民", "平民"],
    "8-standard": ["狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "平民"],
    "8-wolfking-guard": ["狼人", "狼王", "預言家", "獵人", "守衛", "平民", "平民", "平民"],
    "8-fool": ["狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "混子"],
    "8-idiot-fun": ["狼人", "狼人", "預言家", "女巫", "白癡", "平民", "平民", "平民"],
    "10-standard": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民"],
    "10-wolfking-guard": ["狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民"],
    "10-knight-dreamer": ["狼人", "狼人", "狼王", "預言家", "女巫", "騎士", "攝夢人", "平民", "平民", "平民"],
    "10-cupids": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "丘比特", "平民", "平民", "平民"],
    "10-fool": ["狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "平民", "平民", "平民", "混子"],
    "12-standard": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民", "平民"],
    "12-fool": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "白癡", "平民", "平民", "平民", "混子"],
    "12-wolfking-guard": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民", "平民"],
    "12-wolfking-dreamer": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "攝夢人", "平民", "平民", "平民", "平民"],
    "12-gargoyle": ["狼人", "狼人", "狼人", "石像鬼", "預言家", "女巫", "獵人", "守墓人", "平民", "平民", "平民", "平民"],
    "12-wolfbeauty": ["狼人", "狼人", "狼人", "狼美人", "預言家", "女巫", "騎士", "守衛", "平民", "平民", "平民", "平民"],
    "12-bloodmoon": ["狼人", "狼人", "狼人", "血月使徒", "預言家", "女巫", "獵魔人", "白癡", "平民", "平民", "平民", "平民"],
    "12-nightmare": ["狼人", "狼人", "狼人", "夢魘", "預言家", "女巫", "獵人", "攝夢人", "平民", "平民", "平民", "平民"],
    "12-mechwolf": ["狼人", "狼人", "狼人", "機械狼", "守衛", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
    "12-wolflady": ["狼人", "狼人", "狼人", "狼妃", "預言家", "女巫", "守衛", "王子", "平民", "平民", "平民", "平民"],
    "12-narnia": ["狼人", "狼人", "狼人", "白女巫", "預言家", "女巫", "獅子", "熊貓", "平民", "平民", "平民", "平民"],
    "12-oz": ["狼人", "狼人", "壞女巫", "預言家", "女巫", "桃樂斯", "平民", "平民", "平民", "白牌", "白牌", "白牌"],
    "12-doublemech": ["狼人", "狼人", "大機", "小機", "守衛", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
    "12-phantom": ["狼人", "狼人", "覺醒機械狼", "石像鬼", "幻影侍衞", "女巫", "獵人", "通靈師", "平民", "平民", "平民", "平民"],
    "12-supertrader": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "超級黑商", "平民", "平民", "平民", "平民"],
    "12-qin": ["狼人", "狼人", "夢魘", "秦始皇", "預言家", "女巫", "攝夢人", "項少龍", "平民", "平民", "平民", "平民"],
    "12-bearking": ["狼人", "狼人", "狼王", "預言家", "女巫", "獵人", "攝夢人", "熊", "平民", "平民", "平民", "平民"],
    "12-trickster": ["狼人", "狼人", "狼人", "詭術師", "預言家", "女巫", "魔術師", "王子", "平民", "平民", "平民", "平民"],
    "12-darknight": ["狼人", "狼人", "夜魘", "吸血鬼", "預言家", "女巫", "守衛", "神父", "平民", "平民", "平民", "平民"],
    "12-masquerade": ["狼人", "狼人", "狼人", "假面", "預言家", "女巫", "白癡", "舞者", "平民", "平民", "平民", "平民"],
    "12-wolffamily": ["狼人", "狼人", "狼父", "狼女", "預言家", "女巫", "聖僧", "聖徒", "平民", "平民", "平民", "平民"],
    "12-bride": ["狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "獵人", "平民", "平民", "平民", "平民", "鬼魅新娘"],
    "12-shadow": ["狼人", "狼人", "狼人", "預言家", "女巫", "守衛", "平民", "平民", "平民", "影子", "復仇者", "混子"],
    "12-zombie": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "守衛", "獵人", "平民", "平民", "平民", "殭屍"],
    // 20 角色引擎補板（boards.html 未上架，引擎先行，createGame 可直接開）
    "12-nightmare-knight": ["狼人", "狼人", "狼人", "惡靈騎士", "預言家", "女巫", "獵人", "守衛", "平民", "平民", "平民", "平民"],
    "12-white-wolf-king": ["狼人", "狼人", "狼人", "白狼王", "預言家", "女巫", "獵人", "騎士", "平民", "平民", "平民", "平民"],
    "12-crow": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "烏鴉", "平民", "平民", "平民", "平民"],
    "12-black-market": ["狼人", "狼人", "狼人", "狼人", "預言家", "女巫", "獵人", "黑市商人", "平民", "平民", "平民", "平民"],
    "12-magician": ["狼人", "狼人", "狼人", "狼王", "預言家", "女巫", "魔術師", "守衛", "平民", "平民", "平民", "平民"],
    /* ninefix62-D 第40板 狼靈幻境平衡版：冰/火狼王+2小狼｜預/毒師/騎/攝/白癡｜3民，首夜狼唔刀，隨機1神附身（本人+狼隊唔知），屠邊，被附身計神坑 */
    "12-wolf-spirit": ["冰狼王", "火狼王", "狼人", "狼人", "預言家", "毒師", "騎士", "攝夢人", "白癡", "平民", "平民", "平民"]
  };
  var BOARD_NAMES = {
    "6-rookie": "新手局", "8-standard": "8人 · 預女獵（標準）", "8-wolfking-guard": "8人 · 狼王守衛",
    "8-fool": "8人 · 混血兒娛樂", "8-idiot-fun": "8人 · 白痴歡樂局",
    "10-standard": "10人 · 預女獵白（標準）", "10-wolfking-guard": "10人 · 狼王守衛",
    "10-knight-dreamer": "10人 · 騎士攝夢人", "10-cupids": "10人 · 丘比特情侶", "10-fool": "10人 · 混血兒局",
    "12-standard": "標準場", "12-fool": "混子", "12-wolfking-guard": "狼王守衛", "12-wolfking-dreamer": "狼王攝夢人",
    "12-gargoyle": "石像鬼守墓人", "12-wolfbeauty": "狼美人騎士", "12-bloodmoon": "血月獵魔人",
    "12-nightmare": "夢魘攝夢", "12-mechwolf": "單機械狼", "12-wolflady": "狼妃王子",
    "12-narnia": "納尼亞傳奇", "12-oz": "綠野仙蹤", "12-doublemech": "雙機械狼", "12-phantom": "雙重幻影",
    "12-supertrader": "超級黑商", "12-qin": "尋秦記", "12-bearking": "百變狼王", "12-trickster": "詭術師",
    "12-darknight": "真黑夜傳說", "12-masquerade": "假面舞會", "12-wolffamily": "狼父狼女", "12-bride": "鬼魅新娘",
    "12-shadow": "影子復仇者", "12-zombie": "殭屍",
    "12-nightmare-knight": "惡靈騎士", "12-white-wolf-king": "白狼王", "12-crow": "烏鴉",
    "12-black-market": "黑市商人", "12-magician": "魔術師", "12-wolf-spirit": "狼靈幻境" /* ninefix62-D */
  };
  function playerCount(boardId) {
    var d = DECKS[boardId];
    if (d) return d.length;
    var m = /^(\d+)-/.exec(boardId || "");
    return m ? parseInt(m[1], 10) : 0;
  }
  /* 警長規則：房間參數 sheriff=none/off 明確關、on/optional 明確開；
     無參數跟人數——6/8 人不設警長，10/12 人開警長流程。 */
  function sheriffEnabled(boardId, sheriffRule) {
    if (sheriffRule === "none" || sheriffRule === "off") return false;
    if (sheriffRule === "on" || sheriffRule === "optional") return true;
    if (boardId === "12-wolf-spirit") return false; /* ninefix62-D 狼靈幻境無警長，騎士照決鬥 */
    return playerCount(boardId) >= 10;
  }
  /* 吞警徽判定（2026-12-15 核對）：板子設定只有牌堆／板名／警長開關，
     無任何一板另設一爆吞徽；Leung 狼人原文為雙爆吞警徽，故所有開警長
     板子統一：第一爆唔吞徽、入夜，翌日退水環節續選；第二爆先吞徽入夜。 */
  function sheriffBoomRule(boardId) {
    return sheriffEnabled(boardId) ? "double" : "none";
  }
  var NO_SHERIFF_BOOM = ["大機", "小機", "覺醒機械狼", "機械狼", "白女巫", "狼父", "狼女",
    "夜魘", "吸血鬼", "假面", "秦始皇", "石像鬼", "狼美人", "惡靈騎士"];
  /* 動態座位圈：按人數 n 排橢圓（seat 由 1 起，回傳 [x%, y%]）。
     kind="night" 用夜晚舞台橢圓、"day" 用白天舞台橢圓；6 人六角形上三下三。
     12 人夜晚設計圖 POS213 位置由 night.html 覆寫，唔經呢度。 */
  function seatPos(n, seat, kind) {
    var i = seat - 1, ang, cx, cy, rx, ry;
    if (kind === "day") { cx = 50; cy = 53.75; rx = 40.4; ry = 37.7;
      ang = (n === 6 ? -150 + i * 60 : -75 + i * 360 / n) * Math.PI / 180;
    } else { cx = 50; cy = 49.1; rx = 39.5; ry = 24.1;
      ang = (n === 6 ? -150 + i * 60 : -90 + (i + 0.5) * 360 / n) * Math.PI / 180;
    }
    return [cx + rx * Math.cos(ang), cy + ry * Math.sin(ang)];
  }
  /* 角色技能掣標籤（按身份）：夜晚行動 / 白天觸發分開 */
  var SKILL_LABELS = {
    "狼人": ["落刀", "狼隊"], "狼王": ["落刀", "開槍"], "白狼王": ["落刀", "自爆"],
    "石像鬼": ["查驗", "狼隊"], "狼美人": ["魅惑", "狼隊"], "機械狼": ["學習", "狼隊"],
    "惡靈騎士": ["反傷", "狼隊"], "夢魘": ["詛咒", "狼隊"], "狼妃": ["封印", "狼隊"],
    "血月使徒": ["詛咒", "狼隊"], "白女巫": ["冰封", "狼隊"], "壞女巫": ["冰封", "狼隊"],
    "大機": ["學習", "狼隊"], "小機": ["學習", "狼隊"], "覺醒機械狼": ["學習", "狼隊"],
    "詭術師": ["交換", "狼隊"], "秦始皇": ["扭曲", "狼隊"], "夜魘": ["詛咒", "狼隊"],
    "吸血鬼": ["咬噬", "狼隊"], "假面": ["詛咒", "狼隊"], "狼父": ["突襲", "狼隊"],
    "狼女": ["突襲", "狼隊"],
    "預言家": ["查驗", "報查驗"], "通靈師": ["查驗", "報查驗"], "女巫": ["救／毒", "藥水"],
    "守衛": ["守護", "守護"], "獵人": ["開槍", "開槍"], "騎士": ["決鬥", "決鬥"],
    "白癡": ["翻牌", "翻牌"], "魔術師": ["交換", "交換"], "攝夢人": ["夢遊", "夢遊"],
    "守墓人": ["守墓", "守墓"], "烏鴉": ["誹謗", "誹謗"], "黑市商人": ["贈道具", "交易"],
    "丘比特": ["連情侶", "情侶"], "混子": ["認榜樣", "榜樣"], "獵魔人": ["獵魔", "獵魔"],
    "王子": ["祝福", "祝福"], "神父": ["祝福", "祝福"], "舞者": ["舞步", "舞步"],
    "熊": ["咆哮", "咆哮"], "獅子": ["咆哮", "咆哮"], "熊貓": ["咆哮", "咆哮"],
    "桃樂斯": ["揭示", "揭示"], "項少龍": ["穿梭", "穿梭"], "超級黑商": ["交易", "交易"],
    "幻影侍衞": ["守護", "守護"], "聖僧": ["祝福", "祝福"], "聖徒": ["祝福", "祝福"],
    "鬼魅新娘": ["婚約", "婚約"], "影子": ["襲擊", "襲擊"], "復仇者": ["影襲", "影襲"],
    "殭屍": ["咬噬", "咬噬"], "白牌": ["揭示", "揭示"], "平民": ["無技能", "表水"]
  };
  function skillLabel(role, phase) {
    var l = SKILL_LABELS[role];
    if (!l) return "技能";
    return phase === "day" ? l[1] : l[0];
  }
  var BOT_NAMES = ["小琳", "阿軒", "Kiki", "大雄", "Shadow", "小夜", "夜神K", "小希", "阿明", "悠悠", "阿誠", "阿海", "小風", "菜菜", "月影", "阿飛"];
  var BOT_AVATARS = ["assets/crops/avatar10-01.webp", "assets/crops/avatar10-02.webp", "assets/crops/avatar10-03.webp", "assets/crops/avatar10-04.webp", "assets/crops/avatar10-05.webp", "assets/crops/avatar10-06.webp", "assets/crops/avatar10-07.webp", "assets/crops/avatar10-08.webp", "assets/crops/avatar10-09.webp", "assets/crops/avatar10-10.webp", "assets/crops/ajie-avatar-256.webp", "assets/crops/avatar10-01.webp"]; /* fix-audit-2026-12-14-b 12人11bot唔重複頭像 */
  var ROLE_ART_NO = { "狼人": 1, "平民": 2, "預言家": 3, "女巫": 4, "獵人": 5, "守衛": 6, "狼王": 7, "騎士": 8,
    "白癡": 9, "魔術師": 10, "惡靈騎士": 11, "獵魔人": 12, "通靈師": 13, "狼美人": 14, "血月使徒": 15,
    "機械狼": 17, "白狼王": 18, "夢魘": 19, "石像鬼": 20, "守墓人": 21, "攝夢人": 22, "丘比特": 31,
    "熊": 32, "影子": 40, "復仇者": 41, "鬼魅新娘": 42, "超級黑商": 48, "烏鴉": 51, "假面": 58,
    "舞者": 59, "詭術師": 83, "神父": 86, "夜魘": 87, "吸血鬼": 88, "混子": 93, "狼父": 99,
    "狼女": 100, "聖徒": 101, "聖僧": 102, "桃樂斯": 103,
    "壞女巫": 104, "白牌": 105, "殭屍": 106, "王子": 110, "狼妃": 111, "大機": 112, "小機": 113,
    "覺醒機械狼": 114, "幻影侍衞": 115, "秦始皇": 132, "項少龍": 133, "獅子": 134, "熊貓": 135,
    "白女巫": 136, "黑市商人": 150 };
  function roleArt(role) {
    if (role === "黑市商人") return "assets/crops/cardback-original.webp";
    return "assets/crops/cardback-original.webp"; /* online: local role art not on GitHub */
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rnd) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function pick(arr, rnd) { return arr[Math.floor(rnd() * arr.length)]; }

  function selfAvatar() {
    try {
      var v = localStorage.getItem("hk-avatar");
      if (v && /^a(0[1-9]|10)$/.test(v)) return "assets/crops/avatar10-" + v.slice(1) + ".webp";
    } catch (e) {}
    return "assets/crops/ajie-avatar-256.webp";
  }
  function createGame(boardId, room, myRole, opts) {
    opts = opts || {};
    var rnd = opts.rnd || Math.random;
    /* ninefix55-B: 原型名（toString/__proto__/constructor）唔當真板；錯型 deck 回落預設板 */
    if (!Object.prototype.hasOwnProperty.call(DECKS, boardId) || !Array.isArray(DECKS[boardId])) boardId = "12-wolfking-guard";
    var deck = (Array.isArray(opts.deck) && opts.deck.length ? opts.deck : DECKS[boardId]).slice();
    var n = deck.length;
    var mySeat = opts.mySeat || 4;
    if (opts.roster) { var _me = opts.roster.filter(function (p) { return p && p.isMe; })[0];
      if (_me && _me.seat >= 1 && _me.seat <= n) mySeat = _me.seat; }
    if (mySeat > n) mySeat = n;
    var roles = new Array(n + 1);
    if (myRole) {
      /* 抽牌身份權威：myRole 唔喺牌堆都唔可以靜靜隨機換走（覆盤變另一陣營根因之一）；
         將牌堆一張同陣營牌換成抽到嘅角色，總人數不變。 */
      var _di = deck.indexOf(myRole);
      if (_di === -1) {
        _di = deck.findIndex(function (r) { return factionOf(r) === factionOf(myRole); });
        if (_di === -1) _di = 0;
        deck[_di] = myRole;
      }
      deck.splice(_di, 1);
      roles[mySeat] = myRole;
    } else {
      var di = Math.floor(rnd() * deck.length);
      roles[mySeat] = deck.splice(di, 1)[0];
    }
    var rest = shuffle(deck, rnd);
    var ri = 0;
    for (var s = 1; s <= n; s++) { if (s === mySeat) continue; roles[s] = rest[ri++]; }
    /* 座位名冊一致（2026-12-15）：大廳定落嘅座位號／名字／頭像經
       opts.roster 帶入嚟，夜晚／白天照用，唔再入局重新洗牌換人。
       無名冊（直接入夜晚）就用座位號決定嘅固定名／頭像，唔隨機。 */
    var roster = (opts.roster && opts.roster.length === n) ? opts.roster : null;
    var players = [];
    for (var seat = 1; seat <= n; seat++) {
      var me = seat === mySeat;
      var r = roster ? roster[seat - 1] : null;
      var botAv = "assets/crops/avatar10-" + String(((seat - 1) % 10) + 1).padStart(2, "0") + ".webp";
      if (!me && botAv === selfAvatar())
        botAv = "assets/crops/avatar10-" + String(((seat + 2) % 10) + 1).padStart(2, "0") + ".webp";
      players.push({ seat: seat,
        /* ninefix55-B: 名冊名/頭像消毒——名剝 <> -/bidi，頭像只收 assets/ 相對路徑 */
        name: cleanPlayerName(r && r.name) || (me ? "阿傑" : BOT_NAMES[(seat - 1) % BOT_NAMES.length]),
        avatar: cleanAvatar(r && r.avatar) || (me ? selfAvatar() : botAv),
        role: roles[seat], faction: factionOf(roles[seat]), alive: true, isMe: me,
        deathReason: "", idiotFlipped: false, likes: 0, score: 0 });
    }
    var g = { v: 2, room: room || "", roomId: room || "", board: boardId, boardName: BOARD_NAMES[boardId] || boardId,
      playerCount: n, sheriffRule: opts.sheriff || "", sheriffOn: sheriffEnabled(boardId, opts.sheriff),
      freshToken: opts.fresh || "", day: 1, phase: "night",
      players: players, mySeat: mySeat, myRole: roles[mySeat],
      sheriffSeat: 0, election: null, knightUsed: false,
      sheriffBoom: { count: 0, boomSeats: [], swallowed: false, pendingWithdraw: false },
      witchSaveUsed: false, witchPoisonUsed: false,
      seerChecks: [], seerKnown: {},
      log: [], lastNight: null, lastExile: null, lastTally: null,
      dayPhase: "", speakIdx: 0, speakLines: [], winner: "", result: null };
    /* ninefix62-D 狼靈附身：隨機1神，本人/狼隊唔知（唔入 log/公開欄位） */
    if (boardId === "12-wolf-spirit") {
      var _gods = players.filter(function (p) { return ["預言家","毒師","騎士","攝夢人","白癡"].indexOf(p.role) !== -1; });
      g.wolfSpirit = { possessedSeat: _gods[Math.floor(rnd() * _gods.length)].seat,
        iceSealNight: 0, fireExtraNight: 0, poisonHint: false };
    }
    ensureState(g, rnd);
    return g;
  }
  /* ninefix55-B: 玩家名/頭像消毒（名冊、舊存檔、錯型 server 行共用） */
  function cleanPlayerName(v) {
    if (typeof v !== "string") return "";
    return v.replace(/[<> -؜‎‏‪-‮⁦-⁩]/g, "").trim().slice(0, 24);
  }
  function cleanAvatar(v) {
    return (typeof v === "string" && /^assets\/[A-Za-z0-9._\/-]+$/.test(v)) ? v : "";
  }
  // 舊 session（v1）補齊引擎欄位；新局亦經呢度初始化
  function ensureState(g, rnd) {
    /* ninefix55-B: 錯型存檔唔死頁——非物件直接回傳俾頁面判 invalid；
       players 非陣列/null 行過濾，名/頭像/座位號消毒 */
    if (!g || typeof g !== "object" || Array.isArray(g)) return g;
    if (!Array.isArray(g.players)) g.players = [];
    g.players = g.players.filter(function (p) { return p && typeof p === "object" && !Array.isArray(p); });
    var _seenSeat56 = {};
    g.players.forEach(function (p, i) {
      /* ninefix56-B: 座位號重複/超範圍（99999）重編，唔整爆 seats 陣列/座位圈 */
      var _s56 = Math.floor(+p.seat);
      if (!(_s56 >= 1 && _s56 <= 24) || _seenSeat56[_s56]) {
        _s56 = i + 1;
        while (_seenSeat56[_s56]) _s56++;
      }
      p.seat = _s56; _seenSeat56[_s56] = 1;
      if (typeof p.role !== "string" || !p.role) p.role = "平民"; /* ninefix56-B */
      p.name = cleanPlayerName(p.name) || ("玩家" + p.seat);
      p.avatar = cleanAvatar(p.avatar) || "assets/crops/avatar10-01.webp";
    });
    /* ninefix56-B: 深層錯型存檔正規化（字串/陣列冒充物件會令 ensureState 同
       之後每個入口 throw 死頁；正常局欄位型別啱，完全唔受影響） */
    var _obj56 = function (v) { return v && typeof v === "object" && !Array.isArray(v); };
    var _arr56 = function (v) { return Array.isArray(v) ? v : null; };
    if (g.election && !_obj56(g.election)) g.election = {}; /* null 係正常未競選，唔變 {} */
    if (g.election && !_arr56(g.election.boomSeats)) delete g.election.boomSeats;
    if (g.election && _arr56(g.election.candidates))
      g.election.candidates = g.election.candidates.filter(function (x) { return +x >= 1; });
    if (!_obj56(g.sheriffBoom)) {
      var _sw56 = !!(g.election && g.election.swallowed);
      g.sheriffBoom = { count: _sw56 ? 2 : 0,
        boomSeats: (g.election && _arr56(g.election.boomSeats)) ? g.election.boomSeats.slice()
          : ((g.election && g.election.boomSeat) ? [g.election.boomSeat] : []),
        swallowed: _sw56, pendingWithdraw: false };
    }
    if (!_arr56(g.sheriffBoom.boomSeats)) g.sheriffBoom.boomSeats = [];
    if (!(+g.sheriffBoom.count >= 0)) g.sheriffBoom.count = g.sheriffBoom.boomSeats.length;
    if (!_obj56(g.claimSpeech)) g.claimSpeech = {};
    if (!_arr56(g.silverWater)) g.silverWater = [];
    if (!_obj56(g._flipLearned)) g._flipLearned = {};
    if (!_obj56(g.suspicionScore)) g.suspicionScore = {};
    if (!_obj56(g.trustScore)) g.trustScore = {};
    Object.keys(g.suspicionScore).forEach(function (k) {
      if (!isFinite(+g.suspicionScore[k])) g.suspicionScore[k] = 0; });
    Object.keys(g.trustScore).forEach(function (k) {
      if (!isFinite(+g.trustScore[k])) g.trustScore[k] = 0; });
    if (!_arr56(g.claims)) g.claims = [];
    g.claims = g.claims.filter(function (c) { return _obj56(c) && +c.seat >= 1; });
    if (!_arr56(g.timeline)) g.timeline = [];
    g.timeline = g.timeline.filter(function (x) { return _obj56(x); });
    if (!_arr56(g.events)) g.events = [];
    if (!_arr56(g.lovers)) g.lovers = [];
    g.lovers = g.lovers.filter(function (x) { return +x >= 1; }).slice(0, 2);
    if (!_arr56(g.mechChecks)) g.mechChecks = [];
    if (!_arr56(g.gargoyleChecks)) g.gargoyleChecks = [];
    if (!_arr56(g.psychicChecks)) g.psychicChecks = [];
    if (!_obj56(g.psychicKnown)) g.psychicKnown = {};
    if (!_arr56(g.gravekeeperInfo)) g.gravekeeperInfo = [];
    if (!_arr56(g.magicianSwapped)) g.magicianSwapped = [];
    if (!_obj56(g.wolfKnownGods)) g.wolfKnownGods = {};
    if (!_obj56(g.reportedChecks)) g.reportedChecks = {};
    if (!_obj56(g.godClaims)) g.godClaims = {};
    if (g.blackMarketGift !== null && g.blackMarketGift !== undefined &&
        !_obj56(g.blackMarketGift)) g.blackMarketGift = null;
    if (!(+g.day >= 1)) g.day = 1; else g.day = Math.min(99, Math.floor(+g.day));
    /* ninefix56-B: 缺欄/錯型補預設（seerKnown 缺失令 botNightChoices throw） */
    if (!_obj56(g.seerKnown)) g.seerKnown = {};
    if (!_arr56(g.seerChecks)) g.seerChecks = [];
    if (!_arr56(g.log)) g.log = [];
    if (!_arr56(g.speakLines)) g.speakLines = [];
    if (!(+g.playerCount >= 1)) g.playerCount = g.players.length;
    if (!(+g.sheriffSeat >= 0)) g.sheriffSeat = 0;
    ["knightUsed", "witchSaveUsed", "witchPoisonUsed"].forEach(function (k) {
      if (typeof g[k] !== "boolean") g[k] = !!g[k] && g[k] !== "false";
    });
    if (g.lastTally !== null && g.lastTally !== undefined && !_obj56(g.lastTally))
      g.lastTally = null;
    if (_obj56(g.lastTally)) {
      if (!_obj56(g.lastTally.tally)) g.lastTally.tally = {};
      if (!_obj56(g.lastTally.voters)) g.lastTally.voters = {};
      if (!_arr56(g.lastTally.ranked)) g.lastTally.ranked = [];
      if (!_arr56(g.lastTally.abstain)) g.lastTally.abstain = [];
    }
    if (g.lastNight !== null && g.lastNight !== undefined && !_obj56(g.lastNight))
      g.lastNight = null;
    if (_obj56(g.lastNight) && !_arr56(g.lastNight.deaths)) g.lastNight.deaths = [];
    if (g._ensured && (!g.claims || !g.suspicionScore)) g._ensured = 0;
    /* 單一對局狀態：roomId 唯一 key；seats[1..n] 同 players 同一份物件
       （getter，唔入 JSON，唔會序列化出第二份分叉） */
    if (g && g.players) {
      /* 單一身份來源：players 按 seat 排序，myRole/faction 一律由 seats[].role 推導，
         唔俾第二份欄位分叉（抽平民覆盤變狼人）。白牌改身份時 role 已同步改。 */
      g.players.sort(function (a, b) { return a.seat - b.seat; });
      g.players.forEach(function (p) {
        /* 白牌轉化/超級黑商/混子陣營係動態狀態，唔可以由 role 重置 */
        if (!isThird(p.role) && p.role !== "超級黑商" && p.role !== "混子")
          p.faction = factionOf(p.role);
      });
      var _meSeat = g.players.filter(function (p) { return p.isMe; })[0];
      if (_meSeat) { g.mySeat = _meSeat.seat; g.myRole = _meSeat.role; }
      else if (g.mySeat && g.players[g.mySeat - 1]) g.myRole = g.players[g.mySeat - 1].role;
      if (!g.roomId) g.roomId = g.room || "";
      if (!Object.getOwnPropertyDescriptor(g, "seats")) {
        Object.defineProperty(g, "seats", { enumerable: false, configurable: true,
          get: function () { var a = [null]; g.players.forEach(function (p) { a[p.seat] = p; }); return a; } });
      }
    }
    /* 舊局全身圖頭像即時換返1:1大頭像，唔再圓框黑洞 */
    if (g.players) g.players.forEach(function (p) { if (p.avatar === "assets/crops/char10-01-512.webp") p.avatar = "assets/crops/avatar10-01.webp"; else if (p.avatar === "assets/crops/char10-06-512.webp") p.avatar = "assets/crops/avatar10-06.webp"; });
    /* 白癡定案（Leung 2026-12-17）：翻牌即出局（當死亡計，屠邊唔再計
       存活神職），失去投票權，但之後每輪發言階段仍可發言。舊存檔
       翻牌仲 alive 嘅即時遷移做已出局，唔再免死。 */
    if (g.players) g.players.forEach(function (p) {
      if (p.idiotFlipped && p.alive) { p.alive = false;
        if (!p.deathReason) p.deathReason = "放逐（白癡翻牌）"; } });
    if (!g.sheriffBoom) {
      var _legacySwallowed = !!(g.election && g.election.swallowed);
      g.sheriffBoom = { count: _legacySwallowed ? 2 : 0,
        boomSeats: (g.election && Array.isArray(g.election.boomSeats)) ? g.election.boomSeats.slice() /* ninefix56-B */
          : ((g.election && g.election.boomSeat) ? [g.election.boomSeat] : []),
        swallowed: _legacySwallowed, pendingWithdraw: false };
    }
    if (!g.sheriffBoom.boomSeats) g.sheriffBoom.boomSeats = [];
    if (!g.claimSpeech) g.claimSpeech = {};   // 跳預言家發言可信度（公開訊號）
    if (!g.silverWater) g.silverWater = [];   // 女巫救起嘅銀水位（公開）
    if (!g._flipLearned) g._flipLearned = {}; // 跳身者翻牌學習只做一次
    if (g._ensured && g.suspicionScore && g.claims) return g;
    rnd = rnd || Math.random;
    if (!g.suspicionScore) g.suspicionScore = {};
    if (!g.trustScore) g.trustScore = {};
    g.players.forEach(function (p) {
      if (g.suspicionScore[p.seat] === undefined) g.suspicionScore[p.seat] = 0;
      if (g.trustScore[p.seat] === undefined) g.trustScore[p.seat] = 0;
    });
    if (!g.claims) g.claims = [];            // 公開跳身 {day,seat,kind:"seer"|"psychic",check,gold}
    if (g.claimsDay === undefined) g.claimsDay = 0;
    if (g.fakeSeerSeat === undefined) {
      // 4 狼固定 1 隻悍跳：優先普通狼，唔派狼王/白狼王/惡靈騎士/狼美人
      var plain = g.players.filter(function (p) { return p.role === "狼人"; });
      var cand = plain.length ? plain : g.players.filter(function (p) {
        return p.faction === "wolf" && ["狼王", "白狼王", "惡靈騎士", "狼美人"].indexOf(p.role) === -1; });
      g.fakeSeerSeat = cand.length ? pick(cand, rnd).seat : 0;
    }
    if (g.sheriffTarget === undefined) g.sheriffTarget = 0;
    if (g.guardLastProtect === undefined) g.guardLastProtect = 0;
    if (g.wolfBeautyLastCharm === undefined) g.wolfBeautyLastCharm = 0;
    if (g.wolfBeautyCharm === undefined) g.wolfBeautyCharm = 0;
    if (g.crowLastTarget === undefined) g.crowLastTarget = 0;
    if (g.crowVoteTarget === undefined) g.crowVoteTarget = 0;
    if (g.dreamLastTarget === undefined) g.dreamLastTarget = 0;
    if (g.dreamTarget === undefined) g.dreamTarget = 0;
    if (!g.lovers) g.lovers = [];
    if (g.loverThird === undefined) g.loverThird = false;
    if (g.hybridModel === undefined) g.hybridModel = 0;
    if (g.mechLearnedRole === undefined) g.mechLearnedRole = "";
    if (g.mechLearnedSeat === undefined) g.mechLearnedSeat = 0;
    if (!g.mechChecks) g.mechChecks = [];
    if (!g.gargoyleChecks) g.gargoyleChecks = [];
    if (!g.psychicChecks) g.psychicChecks = [];
    if (!g.psychicKnown) g.psychicKnown = {};
    if (!g.gravekeeperInfo) g.gravekeeperInfo = [];
    if (g.blackMarketGift === undefined) g.blackMarketGift = null; // {seat,item,used,day}
    if (g.nightmareReflectUsed === undefined) g.nightmareReflectUsed = false;
    if (!g.magicianSwapped) g.magicianSwapped = [];
    if (!g.wolfKnownGods) g.wolfKnownGods = {}; // 石像鬼/機械狼查到嘅神職 seat->role
    if (!g.events) g.events = [];
    if (!g.timeline) g.timeline = [];
    if (g.whiteWolfUsed === undefined) g.whiteWolfUsed = false;
    if (!g.reportedChecks) g.reportedChecks = {};
    if (!g.godClaims) g.godClaims = {}; // seat->role 公開跳神
    g._ensured = 1;
    return g;
  }
  function alivePlayers(g) { return g.players.filter(function (p) { return p.alive; }); }
  function aliveSeats(g) { return alivePlayers(g).map(function (p) { return p.seat; }); }
  /* 可發言：存活玩家 + 已翻牌出局嘅白癡（每輪發言階段照發言；
     投票/夜晚目標/勝負一律用 alive，翻牌白癡唔包）。 */
  function canSpeak(g, seat) { var p = player(g, seat);
    return !!(p && (p.alive || p.idiotFlipped)); }
  function speechSeats(g) { return g.players.filter(function (p) {
    return p.alive || p.idiotFlipped; }).map(function (p) { return p.seat; }); }
  function player(g, seat) {
    var p = g.players[seat - 1];
    if (p && p.seat === seat) return p;
    return g.players.filter(function (x) { return x.seat === seat; })[0] || null;
  }
  function byRole(g, role) { return alivePlayers(g).find(function (p) { return p.role === role; }) || null; }
  function loversFaction(g) {
    if (!g.lovers || g.lovers.length !== 2) return "";
    var a = player(g, g.lovers[0]), b = player(g, g.lovers[1]);
    if (!a || !b) return "";
    var fa = a.faction === "wolf", fb = b.faction === "wolf";
    return fa && fb ? "wolf" : (!fa && !fb ? "good" : "third");
  }
  /* 第三方隊伍座位（投票協調/計分用）：情侶+丘比特、鬼魅三人組、
     影子復仇者共刀組、殭屍單人。 */
  function thirdTeam(g, seat) {
    var b4 = g.s33 && g.s33.b4, p = player(g, seat);
    if (!p) return [];
    if (p.role === "殭屍") return [seat];
    var bride = g.players.filter(function (x) { return x.role === "鬼魅新娘"; })[0];
    if (bride && b4 && b4.bride && b4.bride.groom) {
      var trio = [bride.seat, b4.bride.groom];
      if (b4.bride.witness) trio.push(b4.bride.witness);
      if (trio.indexOf(seat) !== -1) return trio;
    }
    var sh = g.players.filter(function (x) { return x.role === "影子"; })[0];
    var rv = g.players.filter(function (x) { return x.role === "復仇者"; })[0];
    if (sh && rv && b4 && b4.shadow && b4.shadow.master === rv.seat &&
        (seat === sh.seat || seat === rv.seat)) return [sh.seat, rv.seat];
    var cup = g.players.filter(function (x) { return x.role === "丘比特"; })[0];
    if (cup && loversFaction(g) === "third" &&
        (seat === cup.seat || (g.lovers || []).indexOf(seat) !== -1))
      return (g.lovers || []).concat([cup.seat]);
    return [];
  }
  // 有效陣營：混子跟榜樣；人狼戀情侶第三方；丘比特跟情侶 C1
  function effectiveFaction(g, p) {
    ensureState(g);
    if (root.HK33 && root.HK33.faction) { var _f = root.HK33.faction(g, p); if (_f) return _f; }
    if (p.role === "丘比特") {
      if (g.cupidSolo) return "third";
      var lf = loversFaction(g);
      if (lf) return lf;
      return "good";
    }
    if (g.loverThird && g.lovers.indexOf(p.seat) !== -1) return "third";
    if (p.role === "混子" && g.hybridModel) {
      var m = player(g, g.hybridModel);
      if (m) return m.faction === "wolf" ? "wolf" : "good";
    }
    return p.faction === "wolf" ? "wolf" : "good";
  }
  function wolfCount(g) { return alivePlayers(g).filter(function (p) { return effectiveFaction(g, p) === "wolf"; }).length; }
  function goodCount(g) { return alivePlayers(g).filter(function (p) { return effectiveFaction(g, p) === "good"; }).length; }
  function winCheck(g) {
    ensureState(g);
    if (root.HK33 && root.HK33.win) return root.HK33.win(g);
    /* 無 skills33 時嘅後備判定（同 core pitOf 口徑簡化版）：
       第三方屠城、狼屠邊、好人要狼＋第三方清晒。 */
    if (g._winLocked) return g._winLocked;
    var cup = g.players.filter(function (x) { return x.role === "丘比特"; })[0];
    var w = "";
    if (cup && loversFaction(g) === "third") {
      var team = (g.lovers || []).concat([cup.seat]);
      if (team.some(function (x) { return player(g, x).alive; }) &&
          !alivePlayers(g).some(function (x) { return team.indexOf(x.seat) === -1; }))
        w = "third";
    } else if (g.loverThird && g.lovers.length === 2) {
      var la = g.lovers.filter(function (x) { return player(g, x).alive; }).length;
      var oa = alivePlayers(g).filter(function (x) { return g.lovers.indexOf(x.seat) === -1; }).length;
      if (la > 0 && oa === 0) w = "third";
    }
    if (!w) {
      var godsAlive = 0, villsAlive = 0, godsTotal = 0, villsTotal = 0;
      g.players.forEach(function (p) {
        if (p.role === "殭屍" || p.role === "白牌") {
          villsTotal++; if (p.alive) villsAlive++; return; }
        if (p.role === "超級黑商") { godsTotal++; if (p.alive) godsAlive++; return; }
        if (effectiveFaction(g, p) !== "good") return;
        if (isGod(p.role)) { godsTotal++; if (p.alive) godsAlive++; }
        else if (!isThird(p.role)) { villsTotal++; if (p.alive) villsAlive++; }
      });
      var blockers = alivePlayers(g).filter(function (p) {
        return p.role === "殭屍" || p.role === "鬼魅新娘" ||
          (cup && loversFaction(g) === "third" &&
           (p.seat === cup.seat || (g.lovers || []).indexOf(p.seat) !== -1));
      }).length;
      if (wolfCount(g) > 0 &&
          ((godsTotal && godsAlive === 0) || (villsTotal && villsAlive === 0))) w = "wolf";
      else if (wolfCount(g) === 0 && !blockers) w = "good";
    }
    if (w) g._winLocked = w;
    return w;
  }
  function addSuspicion(g, seat, delta) {
    if (!seat || !player(g, seat)) return;
    g.suspicionScore[seat] = (g.suspicionScore[seat] || 0) + delta;
  }
  function addTrust(g, seat, delta) {
    if (!seat || !player(g, seat)) return;
    g.trustScore[seat] = (g.trustScore[seat] || 0) + delta;
    if (delta > 0) addSuspicion(g, seat, -Math.round(delta / 2));
  }
  function highestSuspicion(g, excludeSeat, rnd, excludeTrusted) {
    var alive = aliveSeats(g).filter(function (s) { return s !== excludeSeat; });
    if (excludeTrusted && alive.length > 1) {
      var trusted = trustedSeats(g);
      var pool = alive.filter(function (s) { return !trusted[s]; });
      if (pool.length) alive = pool;
    }
    if (!alive.length) return 0;
    var net = function (s) { return (g.suspicionScore[s] || 0) - (g.trustScore[s] || 0); };
    var best = Math.max.apply(null, alive.map(net));
    var top = alive.filter(function (s) { return net(s) >= best - 4; });
    return rnd ? pick(top, rnd) : top[0];
  }
  function highestTrust(g, excludeSeat, rnd) {
    var alive = aliveSeats(g).filter(function (s) { return s !== excludeSeat; });
    if (!alive.length) return 0;
    var best = Math.max.apply(null, alive.map(function (s) { return g.trustScore[s] || 0; }));
    var top = alive.filter(function (s) { return (g.trustScore[s] || 0) >= best - 4; });
    return rnd ? pick(top, rnd) : top[0];
  }
  function claimedSeers(g) {
    var seen = {}, out = [];
    g.claims.forEach(function (c) {
      if ((c.kind === "seer" || c.kind === "psychic") && !seen[c.seat] && player(g, c.seat).alive) { seen[c.seat] = 1; out.push(c.seat); }
    });
    return out;
  }
  /* ---- 公開資訊推理（Bot平衡 2026-12-17）----
     好人決策只用公開資訊：跳身/查驗/金水/跳神/銀水/警長/票型學習，
     加自己身份已知資訊（預言家自己查驗）。唔讀其他人隱藏陣營。
     claimSpeech：真預言家有真查驗視角、發言邏輯較完整，悍跳要即場編，
     抽象做帶噪聲嘅發言可信度訊號（唔係確定判斷，兩邊分佈重疊）。 */
  function netSuspicion(g, s) { return (g.suspicionScore[s] || 0) - (g.trustScore[s] || 0); }
  function claimCredibility(g, seat) {
    /* 警徽唔計入可信度：狼隊可以衝票搶徽，攞徽唔代表係真預言家。
       報金水略可信、報查殺略可疑（悍跳報查殺率較高，真預言家首驗
       多數係金水）——只係弱訊號。 */
    var latest = latestClaim(g, seat);
    return (g.trustScore[seat] || 0) - 0.6 * (g.suspicionScore[seat] || 0) +
      ((g.claimSpeech && g.claimSpeech[seat]) || 0) +
      (latest && latest.gold ? 6 : 0) - (latest && latest.check ? 4 : 0);
  }
  function latestClaim(g, seat) {
    var out = null;
    g.claims.forEach(function (c) {
      if (c.seat === seat && (c.kind === "seer" || c.kind === "psychic")) out = c;
    });
    return out;
  }
  /* 可信池：好人唔應該投嘅位（單跳預言家+佢金水、唯一跳神、銀水、
     高信任警長）。雙跳時兩位跳身者唔入池（要PK），佢哋嘅金水只降權。 */
  function trustedSeats(g) {
    var trusted = {}, claimants = claimedSeers(g);
    if (claimants.length === 1 && !(g._boomExposed && g._boomExposed[claimants[0]])) {
      /* 白狼王爆走真預言家＝狼隊公開認證邊位係真，另一位跳身者必係
         悍跳，唔入可信池，佢報嘅金水亦唔入。 */
      trusted[claimants[0]] = 1;
      g.claims.forEach(function (c) {
        if (c.seat === claimants[0] && c.gold && player(g, c.gold).alive) trusted[c.gold] = 1;
      });
    }
    var godCount = {};
    Object.keys(g.godClaims || {}).forEach(function (s) {
      if (player(g, +s).alive) godCount[g.godClaims[s]] = (godCount[g.godClaims[s]] || 0) + 1;
    });
    Object.keys(g.godClaims || {}).forEach(function (s) {
      var seat = +s;
      if (!player(g, seat).alive) return;
      /* 唯一跳神先可信；重複跳同一神職至少一假，兩個都唔入池。
         平民表水唔入池（狼都識表水），只靠信任分降權。 */
      /* 跳嘅神職必須真係喺呢副牌入面得一張、且未有同身份死者翻牌：
         無獵人嘅板（假面/血月）狼悍跳獵人唔可以入可信池。 */
      var deckCount = g.players.filter(function (p) {
        return p.role === g.godClaims[s]; }).length;
      var deadSameRole = g.players.some(function (p) {
        return p.role === g.godClaims[s] && !p.alive && p.seat !== seat; });
      if (g.godClaims[s] !== "平民" && godCount[g.godClaims[s]] === 1 &&
          deckCount === 1 && !deadSameRole &&
          netSuspicion(g, seat) < 10) trusted[seat] = 1;
    });
    (g.silverWater || []).forEach(function (s) {
      if (player(g, s) && player(g, s).alive) trusted[s] = 1;
    });
    if (g.sheriffSeat && player(g, g.sheriffSeat).alive &&
        claimants.length <= 1 && netSuspicion(g, g.sheriffSeat) < 0)
      trusted[g.sheriffSeat] = 1;
    return trusted;
  }
  /* 集火目標（雙跳唔可以盲集火查殺：悍跳報查殺率50%高過真預言家
     首驗查殺率，盲跟查殺多數出好人）：
     單跳查殺 > 警長線（警長係跳身者跟佢查殺、警長唔係跳身者跟歸票）>
     可信度差距大跟高可信一方查殺 > PK低可信跳身者 > 最高淨懷疑。
     strong=有把握集火（女巫毒/跟票率用），其餘係一般歸票。 */
  function focusTarget(g, excludeSeat, rnd) {
    rnd = rnd || Math.random;
    var claimants = claimedSeers(g).filter(function (s) { return s !== excludeSeat; });
    var trusted = trustedSeats(g);
    function checkOf(seat) {
      var c = latestClaim(g, seat);
      if (c && c.check && c.check !== excludeSeat && player(g, c.check).alive) return c.check;
      var hist = g.claims.filter(function (x) {
        return x.seat === seat && x.check && x.check !== excludeSeat &&
          player(g, x.check).alive; }).pop();
      return hist ? hist.check : 0;
    }
    if (claimants.length === 1) {
      /* 被白狼王爆走真預言家公開暴露嘅悍跳者：集火佢本人，
         唔跟佢假查殺出好人。 */
      if (g._boomExposed && g._boomExposed[claimants[0]])
        return { seat: claimants[0], strong: true };
      var singleCheck = checkOf(claimants[0]);
      if (singleCheck) return { seat: singleCheck, strong: true };
    }
    if (claimants.length > 1) {
      /* 可信度判斷全場共用同一公開訊號，唔加每人噪聲：票分開會平票
         無人出局，狼隊白賺一晚（6人局尤其致命），集火先有價值 */
      var ranked = claimants.map(function (s) {
        return { seat: s, cred: claimCredibility(g, s) };
      }).sort(function (a, b) { return b.cred - a.cred; });
      var hi = ranked[0], lo = ranked[ranked.length - 1];
      var gap = hi.cred - lo.cred;
      var sheriffClaimant = claimants.indexOf(g.sheriffSeat) !== -1 ? g.sheriffSeat : 0;
      if (sheriffClaimant && sheriffClaimant !== excludeSeat) {
        var sheriffCheck = checkOf(sheriffClaimant);
        var sheriffCred = ranked.filter(function (r) { return r.seat === sheriffClaimant; })[0].cred;
        if (sheriffCheck && sheriffCred >= hi.cred - 10)
          return { seat: sheriffCheck, strong: sheriffCred >= hi.cred - 2 && gap >= 12 };
        if (sheriffCheck && gap < 22)
          return { seat: sheriffCheck, strong: false };
        /* 警長線明顯唔可信：轉跟高可信一方查殺，無查殺就PK低可信者 */
        var hiCheck = checkOf(hi.seat);
        if (hiCheck && !trusted[hiCheck]) return { seat: hiCheck, strong: gap >= 15 };
        return { seat: lo.seat, strong: gap >= 15 };
      }
      if (g.sheriffTarget && g.sheriffTarget !== excludeSeat &&
          player(g, g.sheriffTarget).alive && !trusted[g.sheriffTarget] &&
          g.sheriffSeat && player(g, g.sheriffSeat).alive)
        return { seat: g.sheriffTarget, strong: false };
      var hiCheck2 = checkOf(hi.seat);
      if (gap >= 14 && hiCheck2 && !trusted[hiCheck2])
        return { seat: hiCheck2, strong: true };
      if (gap >= 20) return { seat: lo.seat, strong: true };
      /* 可信度接近：PK低可信跳身者（出錯都暴露另一邊），唔出查殺位 */
      return { seat: lo.seat, strong: false };
    }
    if (g.sheriffTarget && g.sheriffTarget !== excludeSeat &&
        player(g, g.sheriffTarget).alive && !trusted[g.sheriffTarget])
      return { seat: g.sheriffTarget, strong: false };
    /* 無查驗線時歸票最高淨懷疑；同分用日期決定同一目標全場集火，
       唔好每人隨機揀一個分票平票 */
    var pool = aliveSeats(g).filter(function (s) {
      return s !== excludeSeat && !trusted[s]; });
    if (!pool.length) pool = aliveSeats(g).filter(function (s) { return s !== excludeSeat; });
    if (!pool.length) return { seat: 0, strong: false };
    var bestNet = Math.max.apply(null, pool.map(function (s) { return netSuspicion(g, s); }));
    var tops = pool.filter(function (s) { return netSuspicion(g, s) >= bestNet - 4; });
    tops.sort(function (a, b) {
      return ((g.day * 31 + a * 17) % 13) - ((g.day * 31 + b * 17) % 13) || a - b; });
    return { seat: tops[0], strong: false };
  }
  /* 跳身者翻牌學習：金水/查殺/警長票型一次過結算（公開資訊）。
     悍跳翻狼 → 佢金水多數係狼隊友、查殺係好人、投佢做警長嘅可疑；
     真預言家翻好人 → 金水可信、查殺係狼、投佢嘅偏好人。 */
  function learnFromClaimantFlip(g, seat) {
    if (!g._flipLearned) g._flipLearned = {};
    if (g._flipLearned[seat]) return;
    var mine = g.claims.filter(function (c) {
      return c.seat === seat && (c.kind === "seer" || c.kind === "psychic"); });
    if (!mine.length) return;
    g._flipLearned[seat] = 1;
    var isWolfFlip = player(g, seat).faction === "wolf";
    mine.forEach(function (c) {
      if (c.gold && player(g, c.gold).alive) {
        if (isWolfFlip) addSuspicion(g, c.gold, 35); else addTrust(g, c.gold, 40);
      }
      if (c.check && player(g, c.check).alive) {
        if (isWolfFlip) addTrust(g, c.check, 35); else addSuspicion(g, c.check, 60);
      }
    });
    if (g.election && g.election.votes) {
      Object.keys(g.election.votes).forEach(function (v) {
        if (g.election.votes[v] === seat && player(g, +v) && player(g, +v).alive) {
          if (isWolfFlip) addSuspicion(g, +v, 18); else addTrust(g, +v, 10);
        }
      });
    }
  }

  /* 白天公開死亡翻牌學習（白狼王自爆帶人/騎士決鬥）：同放逐/夜死一樣，
     跳身者翻狼→其餘跳身者可信+、翻好人→其餘跳身者嫌疑大增，
     並結算佢嘅金水/查殺/警長票型。之前爆/決鬥死唔學習，真預言家
     被爆走後悍跳狼反而變唯一可信跳身者帶票出好人。 */
  function learnFromPublicDeaths(g, deaths) {
    (deaths || []).forEach(function (ds) {
      if (!g.claims.some(function (c) { return c.seat === ds; })) return;
      var wolfFlip = player(g, ds).faction === "wolf";
      claimedSeers(g).forEach(function (cs) {
        if (wolfFlip) addTrust(g, cs, 50); else addSuspicion(g, cs, 45);
      });
      learnFromClaimantFlip(g, ds);
    });
  }

  // ---- 死亡結算（連鎖觸發）----
  function kill(g, seat, reason) {
    var p = player(g, seat);
    if (!p || !p.alive) return null;
    if (root.HK33 && root.HK33.kill && root.HK33.kill(g, seat, reason) === false) return null;
    p.alive = false; p.deathReason = reason || "";
    g.events.push({ day: g.day, seat: seat, reason: reason || "" });
    return p;
  }
  function shotTargetFor(g, shooter, rnd) {
    ensureState(g);
    var alive = aliveSeats(g).filter(function (s) { return s !== shooter.seat; });
    if (!alive.length) return 0;
    if (effectiveFaction(g, shooter) === "wolf") {
      // 狼王槍：優先跳預言家/高信任好人
      var goods = alive.filter(function (s) { return effectiveFaction(g, player(g, s)) !== "wolf"; });
      if (!goods.length) return pick(alive, rnd);
      var claimants = claimedSeers(g).filter(function (s) { return goods.indexOf(s) !== -1 && s !== g.fakeSeerSeat; });
      if (claimants.length) return claimants[0];
      return highestTrust(g, shooter.seat, rnd) && goods.indexOf(highestTrust(g, shooter.seat)) !== -1
        ? highestTrust(g, shooter.seat, rnd) : pick(goods, rnd);
    }
    // 獵人槍：跟查驗集火／最高淨懷疑，唔槍金水/單跳預言家/唯一跳神
    var focus = focusTarget(g, shooter.seat, rnd);
    if (focus.seat) return focus.seat;
    return highestSuspicion(g, shooter.seat, rnd, true);
  }
  // 處理一個死亡嘅連鎖：情侶殉情、狼美人殉情、攝夢殉情、獵人/狼王開槍、警徽傳遞
  // opts: {shotTarget} 指定開槍目標（玩家操作時用）；回傳今次連鎖全部死者座位
  function resolveDeath(g, seat, reason, rnd, opts) {
    ensureState(g);
    rnd = rnd || Math.random; opts = opts || {};
    var deaths = [];
    var queue = [{ seat: seat, reason: reason }];
    var guard = 0;
    var sheriffDied = null;
    while (queue.length && guard++ < 40) {
      var cur = queue.shift();
      var p = player(g, cur.seat);
      if (!p || !p.alive) continue;
      if (!kill(g, cur.seat, cur.reason)) continue;
      deaths.push(cur.seat);
      if (root.HK33 && root.HK33.afterDeath) root.HK33.afterDeath(g, cur.seat, cur.reason, queue, rnd);
      // 警徽傳遞：等成條死亡連鎖（開槍/殉情）結算完先傳，唔傳俾跟住會死嘅人
      if (g.sheriffSeat === cur.seat) sheriffDied = { seat: cur.seat, reason: cur.reason };
      // 情侶殉情（C6A：被放逐者先開槍後殉情由 queue 次序保證；
      // 殉情者 reason 情侶殉情唔喺開槍名單，唔開槍）
      if (g.lovers.length === 2 && g.lovers.indexOf(cur.seat) !== -1) {
        var partner = g.lovers[0] === cur.seat ? g.lovers[1] : g.lovers[0];
        if (player(g, partner).alive) queue.push({ seat: partner, reason: "情侶殉情" });
      }
      /* C3A 第三方情侶死晒、丘比特仲生還（且唔係情侶本人）→ 單獨屠城 */
      var _cup = g.players.filter(function (x) { return x.role === "丘比特"; })[0];
      if (_cup && _cup.alive && g.lovers.indexOf(_cup.seat) === -1 &&
          loversFaction(g) === "third" &&
          g.lovers.every(function (x) { return !player(g, x).alive; }))
        g.cupidSolo = true;
      // 狼美人殉情：放逐/毒殺/獵人槍殺（規格書）
      if (p.role === "狼美人" && ["放逐", "毒殺", "獵人槍殺"].indexOf(cur.reason) !== -1 && g.wolfBeautyCharm) {
        if (player(g, g.wolfBeautyCharm).alive) queue.push({ seat: g.wolfBeautyCharm, reason: "魅惑殉情" });
      }
      // 攝夢人死亡 → 當晚夢遊者殉情
      if (p.role === "攝夢人" && g.dreamTarget && player(g, g.dreamTarget).alive) {
        queue.push({ seat: g.dreamTarget, reason: "夢遊殉情" });
      }
      // 開槍（遊戲未分勝負先開）
      if (!winCheck(g)) {
        var canShoot = false, shotReason = "";
        var learned = (p.role === "機械狼") ? g.mechLearnedRole : "";
        if ((p.role === "獵人" || learned === "獵人") && ["夜殺", "放逐"].indexOf(cur.reason) !== -1 &&
            !(g.s33 && g.s33.b3 && g.s33.b3.skillLost && g.s33.b3.skillLost[cur.seat])) { /* Q1 焚書失技 */
          canShoot = true; shotReason = "獵人槍殺";
        }
        if ((p.role === "狼王" || learned === "狼王") && ["夜殺", "放逐"].indexOf(cur.reason) !== -1) {
          canShoot = true; shotReason = "狼王槍殺";
        }
        /* 夢魘恐懼當晚技能失效：被恐懼嘅獵人/狼王當晚夜死唔可開槍
           （毒殺/夢死/夢遊殉情等 reason 本來就唔喺開槍名單） */
        if (canShoot && cur.reason === "夜殺" && g.s33 && g.s33.b1 &&
            g.s33.b1.fearedSeat === cur.seat && g.s33.b1.fearedDay === g.day) canShoot = false;
        if (canShoot && opts.noShot && p.isMe) {
          /* 玩家揀唔開槍 */
        } else if (canShoot && opts.deferPlayerShot && p.isMe && !opts.shotTarget) {
          /* Group D：玩家獵人/狼王夜死，唔自動開槍，留 pendingShot
             畀白天公佈死訊時揀目標（applyPendingShot）。模擬局唔傳
             deferPlayerShot，行為不變。 */
          g.pendingShot = { seat: p.seat, role: p.role, reason: cur.reason, shotReason: shotReason, day: g.day };
        } else if (canShoot) {
          var t = (opts.shotTarget && player(g, opts.shotTarget) && player(g, opts.shotTarget).alive)
            ? opts.shotTarget : shotTargetFor(g, p, rnd);
          // 惡靈騎士夜晚唔死於槍（夜槍），日槍（放逐後）可以帶走
          if (t && player(g, t).role === "惡靈騎士" && cur.reason === "夜殺") t = 0;
          if (t) { g.timeline.push({ kind: "shot", day: g.day, shooter: p.seat, role: p.role, target: t, reason: cur.reason }); queue.push({ seat: t, reason: shotReason }); }
        }
      }
    }
    if (sheriffDied && g.sheriffSeat === sheriffDied.seat) {
      if (sheriffDied.reason === "自爆") {
        /* 警長自己自爆：警徽撕毀落地，唔可以移交 */
        g.sheriffSeat = 0; g.sheriffPassPending = null;
        g.sheriffPass = { from: sheriffDied.seat, to: 0, day: g.day, announced: false, reason: "自爆" };
        g.timeline.push({ kind: "sheriff-pass", day: g.day, from: sheriffDied.seat, to: 0 });
      } else if (g.sheriffPassChoice && sheriffDied.seat === g.mySeat) {
        /* 真人警長出局：留待白天流程俾玩家親自揀移交對象/撕毀 */
        g.sheriffPassPending = { from: sheriffDied.seat, day: g.day, reason: sheriffDied.reason };
      } else {
        passSheriff(g);
      }
    }
    return deaths;
  }
  // 玩家 pendingShot 落實：target=0 即唔開槍。回傳今次槍殺連鎖死者。
  function applyPendingShot(g, target, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    var ps = g.pendingShot;
    g.pendingShot = null;
    if (!ps || !target || !player(g, target) || !player(g, target).alive) return [];
    if (player(g, target).role === "惡靈騎士" && ps.reason === "夜殺") return [];
    g.timeline.push({ kind: "shot", day: g.day, shooter: ps.seat, role: ps.role, target: target, reason: ps.reason });
    return resolveDeath(g, target, ps.shotReason, rnd, {});
  }
  function afterDeath(g, seat, rnd) {
    // 相容舊 API：seat 已死，補連鎖（舊呼叫點已改用 resolveDeath，呢度保留畀外部）
    var p = player(g, seat);
    if (!p || p.alive) return null;
    return null;
  }

  // ---- 跳身 / 懷疑度（白天開始）----
  // 真預言家報查驗、悍跳狼報假查驗/金水、通靈師報狼；更新 suspicion/trust
  function dayStartClaims(g, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    if (g.claimsDay === g.day) return g.claims.filter(function (c) { return c.day === g.day; });
    g.claimsDay = g.day;
    var todays = [];
    var seer = byRole(g, "預言家");
    var fake = g.fakeSeerSeat ? player(g, g.fakeSeerSeat) : null;
    if (fake && !fake.alive) {
      // 悍跳狼已死，唔再派新悍跳（避免全隊暴露）
      fake = null;
    }
    var seerClaimP = smallTuning(g, "small8SeerClaimProb", "small10SeerClaimProb", TUNING.seerClaimProb);
    var seerLost = !!(seer && g.s33 && g.s33.b3 && g.s33.b3.skillLost &&
      g.s33.b3.skillLost[seer.seat]);
    var seerClaims = !!seer && !seerLost && (g.day > 1 ? claimedSeers(g).indexOf(seer.seat) !== -1 || rnd() < seerClaimP
      : rnd() < seerClaimP);
    var deckHasSeer = g.players.some(function (p) { return p.role === "預言家"; });
    var deckHasPsychic = g.players.some(function (p) { return p.role === "通靈師"; });
    var wolfTotal = g.players.filter(function (p) { return p.faction === "wolf"; }).length;
    /* 悍跳率按人數：6/8人隊友少、悍跳穿煲代價高，少悍跳；
       10人多數悍跳，12人4狼必有1隻悍跳 */
    var fakeProb = TUNING.fakeClaimProb * (g.playerCount >= 12 ? 1 :
      (g.playerCount >= 10 ? 0.75 : (g.playerCount >= 8 ? 0.35 :
        TUNING.rookieFakeClaimFactor)));
    var fakeClaims = !!fake && fake.alive && (deckHasSeer || deckHasPsychic) && rnd() < fakeProb;
    var claimCount = (seerClaims ? 1 : 0) + (fakeClaims ? 1 : 0);
    var everClaimants = {};
    g.claims.forEach(function (c) { everClaimants[c.seat] = 1; });
    if (seerClaims) everClaimants[seer.seat] = 1;
    if (fakeClaims) everClaimants[fake.seat] = 1;
    var doubleClaim = Object.keys(everClaimants).length > 1;
    function applyClaim(seat, checkSeat, goldSeat, isReal) {
      var c = { day: g.day, seat: seat, kind: (player(g, seat).role === "通靈師" || (!deckHasSeer && deckHasPsychic)) ? "psychic" : "seer", check: checkSeat || 0, gold: goldSeat || 0 };
      var firstClaim = !g.claims.some(function (x) { return x.seat === seat; });
      g.claims.push(c); todays.push(c);
      if (firstClaim && g.claimSpeech[seat] === undefined) {
        /* 發言可信度：真查驗視角令邏輯較完整，悍跳要編；帶噪聲重疊，
           好人只可以概率判斷，唔係一眼睇穿。 */
        g.claimSpeech[seat] = (isReal ? (g.board === "12-wolf-spirit" ? TUNING.wolfSpiritClaimSpeechReal : smallTuning(g, "small8ClaimSpeechReal", "small10ClaimSpeechReal", TUNING.claimSpeechReal)) : 0) +
          (rnd() - 0.5) * TUNING.claimSpeechNoise;
      }
      if (doubleClaim) {
        if (firstClaim) { addTrust(g, seat, TUNING.doubleClaimTrust); addSuspicion(g, seat, TUNING.doubleClaimSuspicion); }
        else addSuspicion(g, seat, 12); // 未解決雙跳，嫌疑日增（唔好蓋過查殺位）
        if (checkSeat) addSuspicion(g, checkSeat, TUNING.doubleCheckSuspicion);
        if (goldSeat) addTrust(g, goldSeat, TUNING.doubleGoldTrust);
      } else {
        if (firstClaim) addTrust(g, seat, TUNING.seerClaimTrust);
        if (checkSeat) addSuspicion(g, checkSeat, TUNING.checkSuspicion);
        if (goldSeat) addTrust(g, goldSeat, TUNING.goldTrust);
      }
      return c;
    }
    if (seerClaims) {
      var unreported = g.seerChecks.filter(function (c) { return !g.reportedChecks[c.day + ":" + c.seat]; });
      if (unreported.length) {
        /* 報齊所有未報查驗（唔只最新一晚），好人先有完整查驗線 */
        unreported.forEach(function (latest) {
          g.reportedChecks[latest.day + ":" + latest.seat] = 1;
          if (latest.result === "查殺") applyClaim(seer.seat, latest.seat, 0, true);
          else applyClaim(seer.seat, 0, latest.seat, true);
        });
      } else if (g.day === 1) {
        applyClaim(seer.seat, 0, 0, true);
      }
    }
    if (fakeClaims) {
      var alive = aliveSeats(g).filter(function (s) { return s !== fake.seat; });
      var goods = alive.filter(function (s) { return effectiveFaction(g, player(g, s)) !== "wolf"; });
      var mates = alive.filter(function (s) { return player(g, s).faction === "wolf"; });
      /* 悍跳一致性：唔查殺自己報過嘅金水、唔金水自己查殺過嘅位、
         唔重複報同一人（前後矛盾會即刻穿煲，正常悍跳唔會咁做） */
      var myGold = {}, myCheck = {};
      g.claims.forEach(function (c) {
        if (c.seat !== fake.seat) return;
        if (c.gold) myGold[c.gold] = 1;
        if (c.check) myCheck[c.check] = 1;
      });
      var checkPool = goods.filter(function (s) { return !myGold[s] && !myCheck[s]; });
      /* 人少板狼少，假查殺穿煲代價高，悍跳多數報金水保身份 */
      var fakeCheckP = smallTuning(g, "small8FakeCheckProb", "small10FakeCheckProb",
        g.playerCount >= 10 ? TUNING.fakeCheckProb : 0.45);
      /* 第十批 A 路：假面板（假面專有）狼勝偏低，悍跳較敢報查殺
         推高信任好人出局。只改機率值唔加 RNG，其他板不變。 */
      if (g.players.some(function (x) { return x.role === "假面"; }))
        fakeCheckP = TUNING.masqueradeFakeCheckProb;
      /* 第十批 A 路：真黑夜板（夜魘專有）狼勝偏低，悍跳同樣
         較敢報查殺。只改機率值唔加 RNG，其他板不變。 */
      if (g.players.some(function (x) { return x.role === "夜魘"; }))
        fakeCheckP = TUNING.darknightFakeCheckProb;
      /* 第十一批 A 路：單機械板（機械狼專有）狼勝貼下限，悍跳
         較敢報查殺。只改機率值唔加 RNG，其他板不變。 */
      if (g.players.some(function (x) { return x.role === "機械狼"; }))
        fakeCheckP = TUNING.mechFakeCheckProb;
      /* 第十二批 A 路：百變狼王（熊專有）/雙機械（大機+小機
         專有）狼勝貼下限，悍跳較敢報查殺；詭術師（專有）
         狼勝貼上限，悍跳較少報查殺。只改機率值唔加 RNG。 */
      if (g.players.some(function (x) { return x.role === "熊"; }))
        fakeCheckP = TUNING.bearFakeCheckProb;
      if (g.players.some(function (x) { return x.role === "大機"; }) &&
          g.players.some(function (x) { return x.role === "小機"; }))
        fakeCheckP = TUNING.doubleMechFakeCheckProb;
      if (g.players.some(function (x) { return x.role === "詭術師"; }))
        fakeCheckP = TUNING.tricksterFakeCheckProb;
      /* 第十三批 A 路：雙重幻影（幻影侍衞專有）狼勝貼下限，
         悍跳較敢報查殺；血月（血月使徒專有）狼勝貼上限，
         悍跳較少報查殺。只改機率值唔加 RNG，其他板不變。 */
      if (g.players.some(function (x) { return x.role === "幻影侍衞"; }))
        fakeCheckP = TUNING.phantomFakeCheckProb;
      if (g.players.some(function (x) { return x.role === "血月使徒"; }))
        fakeCheckP = TUNING.bloodmoonFakeCheckProb;
      /* 第十四批 A 路：8標準（專有組合）狼勝貼下限，悍跳較敢
         報查殺；狼父狼女（狼父+狼女專有）狼勝貼上限，悍跳
         較少報查殺。只改機率值唔加 RNG，其他板不變。 */
      if (isStd8Board(g))
        fakeCheckP = TUNING.std8FakeCheckProb;
      if (g.players.some(function (x) { return x.role === "狼父"; }) &&
          g.players.some(function (x) { return x.role === "狼女"; }))
        fakeCheckP = TUNING.wolffamilyFakeCheckProb;
      /* 第十五批 A 路：8白癡（專有組合）狼勝貼下限，悍跳較敢
         報查殺；狼王攝夢（專有組合）狼勝貼上限，悍跳較少報
         查殺。只改機率值唔加 RNG，其他板不變。 */
      if (isIdiot8Board(g))
        fakeCheckP = TUNING.idiot8FakeCheckProb;
      if (isWolfkingDreamerBoard(g))
        fakeCheckP = TUNING.wkDreamerFakeCheckProb;
      /* 第十六批 A 路：白狼王板（白狼王專有）狼勝貼上限，悍跳較少報查殺。 */
      if (g.players.some(function (x) { return x.role === "白狼王"; }))
        fakeCheckP = TUNING.whiteFakeCheckProb;
      /* 第十六批 A 路：殭屍板（殭屍專有）狼勝貼下限，悍跳較敢報查殺。 */
      if (g.players.some(function (x) { return x.role === "殭屍"; }))
        fakeCheckP = TUNING.zombieFakeCheckProb;
      /* 第十七批 A 路：狼美人/尋秦（狼美人/秦始皇專有）狼勝貼
         下限，悍跳較敢報查殺；夢魘攝夢（專有組合）/綠野
         （桃樂斯專有）/超級黑商（專有）狼勝貼上限，悍跳較少
         報查殺。只改機率值唔加 RNG，其他板不變。 */
      if (g.players.some(function (x) { return x.role === "狼美人"; }))
        fakeCheckP = TUNING.wolfbeautyFakeCheckProb;
      if (g.players.some(function (x) { return x.role === "秦始皇"; }))
        fakeCheckP = TUNING.qinFakeCheckProb;
      if (isNightmareBoard(g))
        fakeCheckP = TUNING.nightmareFakeCheckProb;
      if (g.players.some(function (x) { return x.role === "桃樂斯"; }))
        fakeCheckP = TUNING.ozFakeCheckProb;
      if (g.players.some(function (x) { return x.role === "超級黑商"; }))
        fakeCheckP = TUNING.supertraderFakeCheckProb;
      /* 第十八批 A 路：丘比特/黑市商人（專有）狼勝貼上限，
         悍跳較少報查殺。只改機率值唔加 RNG，其他板不變。 */
      if (g.players.some(function (x) { return x.role === "丘比特"; }))
        fakeCheckP = TUNING.cupidFakeCheckProb;
      if (g.players.some(function (x) { return x.role === "黑市商人"; }))
        fakeCheckP = TUNING.blackmarketFakeCheckProb;
      /* 第十九批 A 路：魔術師板（專有組合）狼勝貼上限，悍跳
         較少報查殺。只改機率值唔加 RNG，其他板不變。 */
      if (isMagicianBoard(g))
        fakeCheckP = TUNING.magicianFakeCheckProb;
      /* 第二十批 A 路：12標準板（專有組合）狼勝貼上限，悍跳
         較少報查殺。只改機率值唔加 RNG，其他板不變。 */
      if (isStd12Board(g))
        fakeCheckP = TUNING.std12FakeCheckProb;
      /* 第二十一批 A 路：惡靈騎士/影子（專有）狼勝貼下限，
         悍跳較敢報查殺；6新手（唯一 6 人板）狼勝貼上限，
         悍跳較少報查殺。只改機率值唔加 RNG。 */
      if (g.players.some(function (x) { return x.role === "惡靈騎士"; }))
        fakeCheckP = TUNING.nightmareKnightFakeCheckProb;
      if (g.players.some(function (x) { return x.role === "影子"; }))
        fakeCheckP = TUNING.shadowFakeCheckProb;
      if (g.playerCount === 6)
        fakeCheckP = TUNING.rookieFakeCheckProb;
      /* 第二十二批 A 路：10狼王守衛（專有組合）狼勝貼下限，
         悍跳較敢報查殺。只改機率值唔加 RNG。 */
      if (isWkGuard10Board(g))
        fakeCheckP = TUNING.wkGuard10FakeCheckProb;
      /* 第二十三批 A 路：鬼魅新娘（專有）狼勝貼上限，悍跳較少
         報查殺。只改機率值唔加 RNG。 */
      if (g.players.some(function (x) { return x.role === "鬼魅新娘"; }))
        fakeCheckP = TUNING.brideFakeCheckProb;
      /* 第六十三批 A 路：狼靈幻境（專有 gate）悍跳少報查殺。 */
      if (g.board === "12-wolf-spirit") fakeCheckP = TUNING.wolfSpiritFakeCheckProb;
      if (checkPool.length && rnd() < fakeCheckP) {
        /* 假查殺優先推高信任/跳神好人出局，唔係完全隨機 */
        checkPool.sort(function (a, b) {
          return ((g.trustScore[b] || 0) + rnd() * 35) - ((g.trustScore[a] || 0) + rnd() * 35);
        });
        applyClaim(fake.seat, checkPool[0], 0, false);
      } else if (mates.length || goods.length) {
        /* 狼少嘅板金水隊友翻牌連坐代價大，悍跳多數金水好人保身份 */
        var goldMateProb = (wolfTotal <= 3 && g.playerCount >= 10) ? 0.25 : 0.6;
        var goldPool = (mates.length && rnd() < goldMateProb ? mates : (goods.length ? goods : alive))
          .filter(function (s) { return !myCheck[s] && !myGold[s]; });
        if (!goldPool.length) goldPool = alive.filter(function (s) { return !myCheck[s]; });
        if (goldPool.length) applyClaim(fake.seat, 0, pick(goldPool, rnd), false);
      }
    }
    // 通靈師：查到狼先跳
    var psychic = byRole(g, "通靈師");
    if (psychic) {
      var unrep = g.psychicChecks.filter(function (c) { return !g.reportedChecks["psy:" + c.day + ":" + c.seat]; });
      var pw = unrep[unrep.length - 1];
      if (pw && (g.day === 1 || pw.faction === "wolf" || claimedSeers(g).indexOf(psychic.seat) !== -1)) {
        unrep.forEach(function (c) {
          g.reportedChecks["psy:" + c.day + ":" + c.seat] = 1;
          if (c.faction === "wolf") applyClaim(psychic.seat, c.seat, 0, true);
          else applyClaim(psychic.seat, 0, c.seat, true);
        });
      }
    }
    // 神職跳身份表水（第2日起）：女巫/獵人/白癡跳，信任+50，收窄嫌疑池
    if (g.day >= 2) {
      /* 無查驗/自保技能嘅神職（舞者/獵魔人/黑市商人）同女巫白癡一樣
         第2日跳表水收窄嫌疑池，唔好等到第3日全場表水先報，
         期間被當外置位放逐（假面/血月/黑市板好人本來就少一個獵人）。 */
      /* 狼悍跳神職（第2日搶跳、第3日可第二隻狼再跳）：熊/攝夢人/
         魔術師/王子/舞者/守衛/騎士真身第3日先跳、唔主動跳、或者
         同日先跳，狼隊知板子組成（公開資訊），搶先跳一個未有人跳、
         未有同身份死者翻牌嘅神職入可信池；真身之後對跳兩邊嫌疑
         齊升。標準/黑市/血月/新手/10標準板無呢啲角色，唔受影響；
         白狼王板得騎士、狼王守衛板得守衛，兩板都有餘量。 */
      var fakeGodProb = g.day === 2 ? TUNING.fakeGodClaimProb :
        (g.day === 3 ? TUNING.fakeGodClaimDay3Prob : 0);
      /* 狼隊火力本身足嘅板唔組織悍跳神職：詭術師已有交換、狼王槍+
         獵人槍+攝夢殉情嘅板（狼王攝夢人）槍火互換已平衡，再悍跳
         會推到狼勝率離群；神多民少（百變狼王5神）除外，照悍跳。 */
      var deckHas = function (role) {
        return g.players.some(function (p) { return p.role === role; }); };
      var godDeckCount = g.players.filter(function (p) { return isGod(p.role); }).length;
      var villDeckCount = g.players.filter(function (p) { return p.role === "平民"; }).length;
      if (deckHas("詭術師") ||
          (deckHas("狼王") && deckHas("獵人") && deckHas("攝夢人") &&
           godDeckCount <= villDeckCount)) fakeGodProb = 0;
      if (fakeGodProb && rnd() < fakeGodProb) {
        /* 神父入悍跳池（第十批 A 路）：只有真黑夜板有神父，
           其他板 fakeRoles 不變、RNG 不變。 */
        var fakeRoles = ["熊", "攝夢人", "魔術師", "王子", "舞者", "守衛", "騎士", "神父"].filter(function (role) {
          return g.players.some(function (p) { return p.role === role; }) &&
            !Object.keys(g.godClaims).some(function (s) { return g.godClaims[s] === role; }) &&
            !g.players.some(function (p) { return p.role === role && !p.alive; });
        });
        var fakeGodWolves = alivePlayers(g).filter(function (pp) {
          return pp.faction === "wolf" && pp.seat !== g.fakeSeerSeat && !g.godClaims[pp.seat];
        }).sort(function (a, b) { return netSuspicion(g, a.seat) - netSuspicion(g, b.seat); });
        if (fakeRoles.length && fakeGodWolves.length) {
          var fg = fakeGodWolves[0], fgRole = pick(fakeRoles, rnd);
          g.godClaims[fg.seat] = fgRole;
          /* 被動/遲跳神職（熊咆哮/攝夢/王子逆轉/舞池）悍跳較難即場
             驗證，信任較高；守衛/魔術師/騎士係主動技，跳咗要交
             守護/交換/決鬥證明，信任較低。 */
          addTrust(g, fg.seat, ["熊", "攝夢人", "王子", "舞者", "神父"].indexOf(fgRole) !== -1 ?
            TUNING.fakeGodTrust : TUNING.fakeGodTrustActive);
          todays.push({ day: g.day, seat: fg.seat, kind: "god", role: fgRole, check: 0, gold: 0 });
        }
      }
      [["女巫", 2], ["白癡", 2], ["獵人", 3], ["守衛", 3], ["騎士", 2], ["攝夢人", 3],
       ["舞者", 2], ["獵魔人", 2], ["黑市商人", 2]].forEach(function (pair) {
        var gp = byRole(g, pair[0]);
        if (gp && g.day >= pair[1] && !g.godClaims[gp.seat]) {
          /* 同一神職已有人跳：至少一假，兩邊嫌疑都升（悍跳神職被真神對跳） */
          Object.keys(g.godClaims).forEach(function (s) {
            if (g.godClaims[s] === pair[0] && player(g, +s).alive) {
              addSuspicion(g, +s, 35); addSuspicion(g, gp.seat, 35);
            }
          });
          g.godClaims[gp.seat] = pair[0];
          addTrust(g, gp.seat, 50);
          todays.push({ day: g.day, seat: gp.seat, kind: "god", role: pair[0], check: 0, gold: 0 });
        }
      });
      // 第3日起全場表水：好人報身份信任+35，狼假報信任較低，嫌疑池收窄
      if (g.day >= TUNING.claimDay) {
        alivePlayers(g).forEach(function (pp) {
          if (g.godClaims[pp.seat] || claimedSeers(g).indexOf(pp.seat) !== -1) return;
          if (effectiveFaction(g, pp) === "third" || pp.role === "殭屍") {
            /* 第三方唔會表水報真身份：扮平民，信任較低 */
            if (rnd() < 0.6) { g.godClaims[pp.seat] = "平民";
              addTrust(g, pp.seat, TUNING.claimTrustWolf); }
          } else if (pp.faction !== "wolf") {
            /* 只限神職對跳（平民表水多人跳係正常，唔加嫌疑） */
            if (isGod(pp.role)) Object.keys(g.godClaims).forEach(function (s) {
              if (g.godClaims[s] === pp.role && +s !== pp.seat && player(g, +s).alive) {
                addSuspicion(g, +s, 35); addSuspicion(g, pp.seat, 35);
              }
            });
            g.godClaims[pp.seat] = pp.role; addTrust(g, pp.seat, TUNING.claimTrustGood); }
          else if (rnd() < TUNING.wolfClaimProb) { g.godClaims[pp.seat] = "平民"; addTrust(g, pp.seat, TUNING.claimTrustWolf); }
        });
      }
      // 狼偶爾悍跳神職（第3日起，信任較低）
      if (g.day >= 3 && rnd() < 0.3) {
        var fakeGod = alivePlayers(g).find(function (pp) {
          return pp.faction === "wolf" && pp.seat !== g.fakeSeerSeat && !g.godClaims[pp.seat]; });
        if (fakeGod) {
          g.godClaims[fakeGod.seat] = "獵人";
          addTrust(g, fakeGod.seat, 30);
          /* 重複跳同一神職：公開邏輯至少一假，兩邊嫌疑都升（PK池） */
          Object.keys(g.godClaims).forEach(function (s) {
            if (g.godClaims[s] === "獵人" && player(g, +s).alive) addSuspicion(g, +s, 30);
          });
        }
      }
    }
    return todays;
  }
  // 警長歸票：警長係跳預言家 → 歸佢查殺；否則歸最高懷疑。歸票目標懷疑 +40
  function setSheriffTarget(g, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    if (g.sheriffTargetDay === g.day) return g.sheriffTarget;
    g.sheriffTargetDay = g.day;
    g.sheriffTarget = 0;
    if (!g.sheriffSeat || !player(g, g.sheriffSeat).alive) return 0;
    var sheriff = player(g, g.sheriffSeat);
    var myClaims = g.claims.filter(function (c) { return c.seat === g.sheriffSeat && c.check && player(g, c.check).alive; });
    var target = 0;
    if (myClaims.length) target = myClaims[myClaims.length - 1].check;
    else if (effectiveFaction(g, sheriff) === "wolf") {
      var fakeClaim = g.claims.filter(function (c) {
        return c.seat === g.fakeSeerSeat && c.check && player(g, c.check).alive; }).pop();
      var goods = aliveSeats(g).filter(function (s) { return s !== g.sheriffSeat && effectiveFaction(g, player(g, s)) !== "wolf"; });
      if (fakeClaim) target = fakeClaim.check;
      else {
        target = goods.length ? highestTrust(g, g.sheriffSeat, rnd) : 0;
        if (target && effectiveFaction(g, player(g, target)) === "wolf") target = pick(goods, rnd);
      }
    } else {
      /* 好人警長歸票跟查驗線，唔歸金水/跳神位 */
      target = focusTarget(g, g.sheriffSeat, rnd).seat ||
        highestSuspicion(g, g.sheriffSeat, rnd, true);
    }
    if (target && player(g, target).alive) {
      g.sheriffTarget = target;
      addSuspicion(g, target, TUNING.sheriffTargetSuspicion);
      /* 警長攞徽唔加可信分：狼隊衝票都可以搶徽，唔可以當真預言家證據 */
    }
    return g.sheriffTarget;
  }

  // ---- 夜晚 Bot 選擇 ----
  function botNightChoices(g, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    /* 第十二批 A 路：HK33 首次 ensure 要用傳入 rnd——之前
       effectiveFaction 觸發 ensure(g) 無 rnd，納尼亞禮物洗牌
       （b3 init）用 Math.random，同 seed 重跑唔一致。先喺度
       ensure(g, rnd)，init 只跑一次；其他板 handler init
       唔食 rnd，RNG 流/數字不變。真人局傳 Math.random，
       分佈不變。 */
    if (root.HK33 && root.HK33.ensure) root.HK33.ensure(g, rnd);
    var c = {};
    var alive = aliveSeats(g);
    // 首夜：邱比特連情侶、混子認榜樣、機械狼學習
    if (g.day === 1) {
      var cupid = byRole(g, "丘比特");
      if (cupid && alive.length >= 2) c.cupidLovers = shuffle(alive, rnd).slice(0, 2);
      var hybrid = byRole(g, "混子");
      if (hybrid) {
        var hPool = alive.filter(function (s) { return s !== hybrid.seat; });
        /* 影子板 Bot 傾向：混子多數認好人榜樣（平衡） */
        if (g.players.some(function (x) { return x.role === "影子"; }) && rnd() < 0.7) {
          var hGood = hPool.filter(function (x) {
            return effectiveFaction(g, player(g, x)) !== "wolf"; });
          if (hGood.length) hPool = hGood;
        } else if (g.playerCount >= 10 &&
            !g.players.some(function (x) { return x.role === "影子"; }) &&
            rnd() < (g.playerCount >= 12 ? TUNING.fool12GoodModelProb :
              TUNING.fool10GoodModelProb)) {
          /* 第十批 A 路：10混血/12混子狼勝偏高，混子多數認好人
             榜樣。8混血（人數<10）同影子板唔入 gate，RNG 不變。 */
          var hGood2 = hPool.filter(function (x) {
            return effectiveFaction(g, player(g, x)) !== "wolf"; });
          if (hGood2.length) hPool = hGood2;
        } else if (g.playerCount === 8 &&
            !g.players.some(function (x) { return x.role === "影子"; }) &&
            rnd() < TUNING.fool8WolfModelProb) {
          /* 第十一批 A 路：8混血狼勝貼下限，混子較常認狼榜樣。
             只限 8 人混子板（10/12 混子、影子板唔入 gate）。 */
          var hWolf = hPool.filter(function (x) {
            return player(g, x).faction === "wolf"; });
          if (hWolf.length) hPool = hWolf;
        }
        c.hybridModel = pick(hPool, rnd);
      }
      var mech = byRole(g, "機械狼");
      if (mech) {
        var learnPool = alive.filter(function (s) { return s !== mech.seat && player(g, s).faction !== "wolf"; });
        if (learnPool.length) c.mechLearnTarget = pick(learnPool, rnd);
      }
    }
    // 魔術師：交換兩個未被換過嘅玩家（優先換跳預言家同隨機位，博轉刀）
    var magician = byRole(g, "魔術師");
    if (magician) {
      var pool = alive.filter(function (s) { return g.magicianSwapped.indexOf(s) === -1; });
      if (pool.length >= 2) {
        var claimants = claimedSeers(g).filter(function (s) { return pool.indexOf(s) !== -1; });
        /* 魔術師唔係晚晚準確換跳預言家：有時換自己/嫌疑位博轉刀轉驗 */
        var a = (claimants.length && rnd() < TUNING.magicianClaimSwapProb) ? claimants[0] : pick(pool, rnd);
        var restPool = pool.filter(function (s) { return s !== a; });
        c.magicianSwap = [a, pick(restPool, rnd)];
      }
    }
    // 守衛：首夜空守；之後守跳神（最高信任跳預言家）唔連守
    var guard = byRole(g, "守衛");
    if (guard && g.day > 1) {
      var protectPool = alive.filter(function (s) { return s !== g.guardLastProtect; });
      var godClaimants = claimedSeers(g).filter(function (s) { return protectPool.indexOf(s) !== -1; });
      var _zombieBoard = g.players.some(function (x) { return x.role === "殭屍"; });
      var _brideBoard = g.players.some(function (x) { return x.role === "鬼魅新娘"; });
      var _shadowBoard = g.players.some(function (x) { return x.role === "影子"; });
      /* 第十批 A 路：真黑夜板（夜魘專有）守衛守跳預言家率降，
         附身反噬風險下守衛唔敢晚晚守跳身位。 */
      var _darknightBoard = g.players.some(function (x) { return x.role === "夜魘"; });
      /* 第十一批 A 路：單機械板（機械狼專有）守衛守跳通靈率降，
         通靈查驗線唔再晚晚有人保。只改機率值唔加 RNG。 */
      var _mechBoard = g.players.some(function (x) { return x.role === "機械狼"; });
      /* 第十二批 A 路：雙機械板（大機+小機專有）守衛守跳
         通靈率降，同單機械同一類。只改機率值唔加 RNG。 */
      var _doubleMechBoard = g.players.some(function (x) { return x.role === "大機"; }) &&
        g.players.some(function (x) { return x.role === "小機"; });
      if (godClaimants.length && rnd() < (_zombieBoard || _shadowBoard ? 0.65 :
          (_brideBoard || _darknightBoard ? 0.22 :
            (_mechBoard ? TUNING.mechGuardClaimProtectProb :
              (_doubleMechBoard ? TUNING.doubleMechGuardClaimProtectProb :
                TUNING.guardClaimProtectProb))))) {
        /* 雙跳守可信度高嗰位，唔好靠 claims 順序估邊個係真預言家。
           守衛唔係晚晚守跳預言家（怕同守同救/被狼繞刀），其餘晚守
           金水/跳神/自己，預言家唔再有完美保護。 */
        godClaimants.sort(function (x, y) { return claimCredibility(g, y) - claimCredibility(g, x); });
        c.guardProtect = godClaimants[0];
      } else if (protectPool.length) {
        /* 預言家上晚守過（唔連守）/已死：守金水/跳神/警長等可信神位，
           守衛自己跳咗身份又無預言家可守時守自己 */
        var trustedPool = protectPool.filter(function (s) {
          return trustedSeats(g)[s] && godClaimants.indexOf(s) === -1; });
        if (trustedPool.length) {
          trustedPool.sort(function (x, y) { return (g.trustScore[y] || 0) - (g.trustScore[x] || 0); });
          c.guardProtect = trustedPool[0];
        } else if (g.godClaims[guard.seat] && protectPool.indexOf(guard.seat) !== -1 && rnd() < 0.6) {
          c.guardProtect = guard.seat;
        } else {
          c.guardProtect = highestTrust(g, 0, rnd);
          if (c.guardProtect === g.guardLastProtect) c.guardProtect = pick(protectPool, rnd);
        }
      }
    } else if (guard) {
      c.guardProtect = 0; // 首夜空守防奶穿
    }
    // 狼刀：石像鬼唔參與（除非只剩佢）；優先跳神/高信任好人，15% 變招
    var knifeWolves = alivePlayers(g).filter(function (p) {
      return p.faction === "wolf" && p.role !== "石像鬼";
    });
    if (!knifeWolves.length) knifeWolves = alivePlayers(g).filter(function (p) { return p.role === "石像鬼"; });
    var nonWolf = alive.filter(function (s) { return effectiveFaction(g, player(g, s)) !== "wolf"; });
    if (knifeWolves.length && nonWolf.length) {
      var _knifeVar = g.players.some(function (x) { return x.role === "鬼魅新娘"; })
        ? 0.06 : (g.players.some(function (x) {
            return x.role === "獅子" || x.role === "桃樂斯"; })
          ? 0.22 : (g.players.some(function (x) { return x.role === "夜魘"; })
            ? 0.07 : (g.board === "12-wolf-spirit" ? TUNING.wolfSpiritKnifeVariation : TUNING.wolfKnifeVariation)));
      if (rnd() < _knifeVar) {
        // 變招：轉刀外置位或自刀騙解藥（自刀只揀普通狼；有守衛/
        // 攝夢/魔術師嘅板預言家有人保，自刀騙藥+銀水身份更值）
        var plainWolves = knifeWolves.filter(function (p) { return p.role === "狼人"; });
        var protectorDeck = ["守衛", "攝夢人", "魔術師"].some(function (role) {
          return g.players.some(function (p) { return p.role === role && p.alive; }); });
        if (plainWolves.length && rnd() < (protectorDeck ? 0.6 : 0.15))
          c.wolfVictim = pick(plainWolves, rnd).seat;
        else c.wolfVictim = pick(nonWolf, rnd);
      } else {
        var knownGods = Object.keys(g.wolfKnownGods).map(Number).filter(function (s) {
          return player(g, s).alive && nonWolf.indexOf(s) !== -1; });
        var seerClaimants = claimedSeers(g).filter(function (s) {
          return s !== g.fakeSeerSeat && nonWolf.indexOf(s) !== -1; });
        var claimedGods = Object.keys(g.godClaims).map(Number).filter(function (s) {
          return player(g, s).alive && nonWolf.indexOf(s) !== -1 && g.godClaims[s] !== "平民"; });
        /* 狼刀優先神職但唔好過強：跳預言家最優先，其次已知神職/跳神
           （獵人排後，刀獵人會食槍；女巫/守衛排前） */
        var godPriority = { "女巫": 6, "守衛": 5, "攝夢人": 4, "騎士": 3, "通靈師": 6,
          "魔術師": 4, "白癡": 2, "獵人": 1 };
        claimedGods.sort(function (a, b) {
          return ((godPriority[g.godClaims[b]] || 2) + rnd() * 1.5) -
                 ((godPriority[g.godClaims[a]] || 2) + rnd() * 1.5);
        });
        knownGods.sort(function (a, b) {
          return (godPriority[g.wolfKnownGods[b]] || 2) - (godPriority[g.wolfKnownGods[a]] || 2);
        });
        /* 女巫解藥未交時刀跳預言家多數被救：有時繞刀跳神/金水位，
           逼女巫喺救神同留藥之間揀，唔好每晚直刀預言家送銀水 */
        var witchAlive = byRole(g, "女巫");
        /* 板子有守衛/攝夢人/魔術師（公開組成）且未翻牌死亡：跳預言家
           多數有人保，狼隊繞刀跳神/金水位，唔好直刀送平安夜。 */
        var protectorInDeck = ["守衛", "攝夢人", "魔術師"].some(function (role) {
          return g.players.some(function (p) { return p.role === role && p.alive; });
        });
        var bypassSeer = seerClaimants.length && g.day >= 2 &&
          ((witchAlive && !g.witchSaveUsed && g.day === 2 && rnd() < 0.45) ||
           (protectorInDeck && rnd() < TUNING.knifeBypassProtectProb));
        /* 屠民戰術：板子神職多過平民（百變狼王5神4民，屠神要殺5隻
           仲有獵人槍/攝夢殉情，屠民只需4隻）狼隊轉刀未跳神嘅高信任
           位（金水/銀水多數係民），唔同已跳神職硬碰。 */
        var godTotalDeck = g.players.filter(function (p) { return isGod(p.role); }).length;
        var villTotalDeck = g.players.filter(function (p) { return p.role === "平民"; }).length;
        var villHuntPool = [];
        if (godTotalDeck > villTotalDeck && g.day >= 3 && rnd() < TUNING.villagerHuntProb) {
          /* 第3日全場表水後，跳平民嘅非狼位就係民邊，刀佢哋收尾屠民 */
          villHuntPool = nonWolf.filter(function (s) {
            return g.godClaims[s] === "平民";
          }).sort(function (a, b) {
            return ((g.trustScore[b] || 0) + rnd() * 20) - ((g.trustScore[a] || 0) + rnd() * 20); });
        }
        /* 殭屍板狼隊獵殭屍（第九批 B 路）：殭屍計民坑、唔跳神，
           多數匿喺未表水外置位；狼隊有時唔刀跳神、轉刀外置位
           獵殭屍，制衡最優感染。只限有殭屍嘅板。 */
        var zombieHuntPool = [];
        if (g.day >= 2 && g.players.some(function (x) { return x.role === "殭屍"; }) &&
            rnd() < TUNING.zombieHuntKnifeProb) {
          var _zhTrusted = trustedSeats(g);
          zombieHuntPool = nonWolf.filter(function (s) {
            return !g.godClaims[s] && !_zhTrusted[s] &&
              claimedSeers(g).indexOf(s) === -1;
          });
          if (zombieHuntPool.length) zombieHuntPool = [pick(zombieHuntPool, rnd)];
        }
        if (zombieHuntPool.length) c.wolfVictim = zombieHuntPool[0];
        else if (villHuntPool.length) c.wolfVictim = villHuntPool[0];
        else if (seerClaimants.length && !bypassSeer) c.wolfVictim = seerClaimants[0];
        else if (knownGods.length) c.wolfVictim = knownGods[0];
        else if (claimedGods.length) c.wolfVictim = claimedGods[0];
        else if (bypassSeer) {
          var bypassPool = nonWolf.filter(function (s) {
            return seerClaimants.indexOf(s) === -1; });
          bypassPool.sort(function (a, b) {
            return (g.trustScore[b] || 0) - (g.trustScore[a] || 0) || a - b; });
          c.wolfVictim = bypassPool.length ? bypassPool[0] : seerClaimants[0];
        }
        else if (seerClaimants.length) c.wolfVictim = seerClaimants[0];
        else {
          // 高信任好人優先（發言可信），加少少隨機
          var scored = nonWolf.map(function (s) {
            return { s: s, v: (g.trustScore[s] || 0) + rnd() * 30 }; })
            .sort(function (x, y) { return y.v - x.v; });
          c.wolfVictim = scored[0].s;
        }
      }
    }
    // 石像鬼查驗具體身份
    var gargoyle = byRole(g, "石像鬼");
    if (gargoyle) {
      var gPool = alive.filter(function (s) {
        return s !== gargoyle.seat && !g.gargoyleChecks.some(function (x) { return x.seat === s; }); });
      if (gPool.length) c.gargoyleTarget = pick(gPool, rnd);
    }
    // 狼美人魅惑：高信任好人，唔連魅同一人，唔魅刀口
    var beauty = byRole(g, "狼美人");
    if (beauty) {
      var bPool = nonWolf.filter(function (s) { return s !== g.wolfBeautyLastCharm && s !== c.wolfVictim; });
      if (bPool.length) c.wolfBeautyCharm = highestTrust(g, beauty.seat, rnd);
      if (!c.wolfBeautyCharm || bPool.indexOf(c.wolfBeautyCharm) === -1) {
        c.wolfBeautyCharm = bPool.length ? pick(bPool, rnd) : 0;
      }
    }
    /* 女巫：首夜90%救（唔自救，規格）；之後按公開身份救——跳預言家/
       跳神/金水/警長優先救，高懷疑刀口疑自刀騙藥少救。
       守衛局第二夜守衛多數守預言家，女巫再救會同守同救奶穿，降救率。 */
    var witch = byRole(g, "女巫");
    if (witch && !g.witchSaveUsed && c.wolfVictim) {
      var guardAlive = !!byRole(g, "守衛");
      if (g.day === 1) c.witchSave = c.wolfVictim !== witch.seat && rnd() < TUNING.witchSaveNight1;
      else if (c.wolfVictim === witch.seat) c.witchSave = rnd() < 0.9;
      else if (claimedSeers(g).indexOf(c.wolfVictim) !== -1) {
        var _saveP = g.players.some(function (x) {
            return x.role === "殭屍" || x.role === "影子"; }) ? 0.96 :
          (g.players.some(function (x) { return x.role === "鬼魅新娘"; }) ? 0.68 :
           TUNING.witchSaveLater);
        c.witchSave = rnd() < (guardAlive && g.day === 2 ? 0.3 : _saveP);
      }
      else if (trustedSeats(g)[c.wolfVictim]) c.witchSave = rnd() < 0.85;
      else if (netSuspicion(g, c.wolfVictim) >= 45) c.witchSave = rnd() < 0.35;
      else c.witchSave = rnd() < TUNING.witchSavePlain;
    }
    if (witch && !g.witchPoisonUsed && g.day > 1 && !c.witchSave) {
      /* 毒跟查驗線：單跳/可信雙跳查殺優先毒；否則淨懷疑夠高先毒，
         唔毒金水/單跳預言家/唯一跳神 */
      var wFocus = focusTarget(g, witch.seat, rnd);
      var top = wFocus.seat || highestSuspicion(g, witch.seat, rnd, true);
      var _zombieWitch = g.players.some(function (x) { return x.role === "殭屍"; });
      var _shadowWitch = g.players.some(function (x) { return x.role === "影子"; });
      var _brideWitch = g.players.some(function (x) { return x.role === "鬼魅新娘"; });
      var _narniaOzWitch = g.players.some(function (x) {
        return x.role === "獅子" || x.role === "桃樂斯"; });
      var _darknightWitch = g.players.some(function (x) { return x.role === "夜魘"; });
      var poisonBar = wFocus.strong ? 35 :
        (_zombieWitch ? TUNING.zombieWitchPoisonBar :
          (_shadowWitch ? 62 : (_brideWitch || _darknightWitch ? 92 :
          (_narniaOzWitch ? 68 : TUNING.witchPoisonThreshold))));
      if (top && netSuspicion(g, top) >= poisonBar && rnd() < TUNING.witchPoisonProb) {
        c.witchPoison = top;
      }
    }
    /* 預言家查驗：驗未表水/未跳神嘅嫌疑池，唔浪費查驗喺已跳神/金水位；
       重複跳神嘅PK位優先驗。淨懷疑高優先，加少少隨機。 */
    var seer = byRole(g, "預言家");
    if (seer) {
      var unknown = alive.filter(function (s) { return s !== seer.seat && !(g.seerKnown[s]) && claimedSeers(g).indexOf(s) === -1; });
      if (unknown.length) {
        var trustedNow = trustedSeats(g);
        /* 殭屍板預言家獵殭屍：殭屍唔跳神、懷疑低，優先驗未表水
           外置位（同時都係狼匿藏位），唔好俾殭屍全程隱形感染 */
        var _zombieSeer = g.players.some(function (x) { return x.role === "殭屍"; });
        unknown.sort(function (x, y) {
          var score = function (s) {
            return netSuspicion(g, s) - (trustedNow[s] ? 60 : 0) -
              (g.godClaims[s] && g.godClaims[s] !== "平民" ? 25 : 0) +
              (_zombieSeer && !g.godClaims[s] ? TUNING.zombieSeerHuntBonus : 0) + rnd() * smallTuning(g, "small8SeerCheckNoise", "small10SeerCheckNoise", g.playerCount >= 12 ? TUNING.seerCheckNoise : 18);
          };
          return score(y) - score(x);
        });
        c.seerTarget = unknown[0];
      }
    }
    // 通靈師查驗具體身份（同預言家邏輯：唔驗已跳神/可信位）
    var psychic = byRole(g, "通靈師");
    if (psychic) {
      var pPool = alive.filter(function (s) { return s !== psychic.seat && !g.psychicKnown[s] && claimedSeers(g).indexOf(s) === -1; });
      if (pPool.length) {
        var pTrusted = trustedSeats(g);
        /* 第十六批 A 路：單機械板通靈查驗噪聲加大（機械狼專有 gate）。 */
        var _mechPsychic = g.players.some(function (x) { return x.role === "機械狼"; });
        pPool.sort(function (x, y) {
          var score = function (s) {
            return netSuspicion(g, s) - (pTrusted[s] ? 60 : 0) -
              (g.godClaims[s] && g.godClaims[s] !== "平民" ? 25 : 0) + rnd() * (_mechPsychic ? TUNING.mechPsychicCheckNoise : (g.playerCount >= 12 ? TUNING.seerCheckNoise : 18));
          };
          return score(y) - score(x);
        });
        c.psychicTarget = pPool[0];
      }
    }
    // 機械狼學到預言家/通靈師 → 每晚查驗
    var mech2 = byRole(g, "機械狼");
    if (mech2 && g.day > 1 && (g.mechLearnedRole === "預言家" || g.mechLearnedRole === "通靈師")) {
      var mPool = alive.filter(function (s) {
        return s !== mech2.seat && player(g, s).faction !== "wolf" &&
          !g.mechChecks.some(function (x) { return x.seat === s; }); });
      /* 第十一批 A 路：機械狼查驗跟公開資訊——優先驗跳神/高信任
         位搵神職畀狼隊刀，唔再完全隨機（唔讀隱藏身份）。 */
      if (mPool.length) {
        mPool.sort(function (a, b) {
          var score = function (s) {
            return (g.trustScore[s] || 0) +
              (g.godClaims[s] && g.godClaims[s] !== "平民" ? 30 : 0);
          };
          return score(b) - score(a) || a - b;
        });
        c.mechCheckTarget = mPool[0];
      }
    }
    // 攝夢人：夢跳神/高信任，唔連夢同一人（連夢會夢死）
    var dreamer = byRole(g, "攝夢人");
    if (dreamer) {
      var dPool = alive.filter(function (s) { return s !== dreamer.seat && s !== g.dreamLastTarget; });
      var dClaim = claimedSeers(g).filter(function (s) { return dPool.indexOf(s) !== -1; });
      /* 第十批 A 路：狼王攝夢板（狼王+獵人+攝夢、無熊，百變狼王
         有熊唔入）狼勝偏高，攝夢人較常夢跳預言家保查驗線。
         只改機率值唔加 RNG，其他攝夢板不變。 */
      var _wkDreamBoard = ["狼王", "獵人"].every(function (role) {
          return g.players.some(function (x) { return x.role === role; }); }) &&
        !g.players.some(function (x) { return x.role === "熊"; });
      if (dClaim.length && rnd() < (_wkDreamBoard ?
          TUNING.wolfkingDreamClaimProb : TUNING.dreamClaimProb)) {
        dClaim.sort(function (x, y) { return claimCredibility(g, y) - claimCredibility(g, x); });
        c.dreamTarget = dClaim[0];
      }
      else if (dPool.length) {
        /* 攝夢人唔係晚晚夢跳預言家：其餘晚夢高信任金水/跳神位，
           預言家唔再晚晚免疫狼刀。 */
        /* 唔夢跳神位：跳神可能係悍跳，夢佢殉情風險大又保錯人 */
        var dRest = dPool.filter(function (s) {
          return dClaim.indexOf(s) === -1 && !g.godClaims[s]; });
        var dUse = dRest.length ? dRest : dPool;
        dUse.sort(function (x, y) {
          return ((g.trustScore[y] || 0) + rnd() * 20) - ((g.trustScore[x] || 0) + rnd() * 20); });
        c.dreamTarget = dUse[0];
      }
    }
    // 烏鴉誹謗最高懷疑，唔連誹同一人
    var crow = byRole(g, "烏鴉");
    if (crow) {
      var cPool = alive.filter(function (s) { return s !== crow.seat && s !== g.crowLastTarget; });
      if (cPool.length) {
        var crowFocus = focusTarget(g, crow.seat, rnd).seat;
        c.crowTarget = (crowFocus && cPool.indexOf(crowFocus) !== -1) ? crowFocus :
          highestSuspicion(g, crow.seat, rnd, true);
        if (cPool.indexOf(c.crowTarget) === -1) c.crowTarget = cPool[0];
      }
    }
    /* 黑市商人贈道具：首夜全場零資訊盲贈有 4/11 贈中狼、商人即死，
       係黑市板狼勝率離群主因。改為等公開資訊：只贈可信池（銀水/
       單跳金水/唯一跳神）或第3日起高信任位，避開雙跳跳身者同
       高淨懷疑位；無合適人選就留道具下一晚，唔盲贈。 */
    var merchant = byRole(g, "黑市商人");
    if (merchant && !g.blackMarketGift && g.day >= 2) {
      var claimantsNow = claimedSeers(g);
      var giftPool = alive.filter(function (s) {
        return s !== merchant.seat && netSuspicion(g, s) < 20 &&
          !(claimantsNow.length > 1 && claimantsNow.indexOf(s) !== -1);
      });
      var trustedNow2 = trustedSeats(g);
      var giftTrusted = giftPool.filter(function (s) { return trustedNow2[s]; });
      var giftTarget = 0;
      if (giftTrusted.length) {
        giftTrusted.sort(function (a, b) {
          return (g.trustScore[b] || 0) - (g.trustScore[a] || 0) || a - b; });
        giftTarget = giftTrusted[0];
      } else if (g.day >= 3 && giftPool.length) {
        giftPool.sort(function (a, b) {
          return (g.trustScore[b] || 0) - (g.trustScore[a] || 0) || a - b; });
        if ((g.trustScore[giftPool[0]] || 0) >= 30) giftTarget = giftPool[0];
      }
      if (giftTarget) {
        c.blackMarketTarget = giftTarget;
        var itemRoll = rnd();
        c.blackMarketItem = itemRoll < 0.55 ? "查驗" : (itemRoll < 0.85 ? "毒藥" : "免放逐");
      }
    }
    /* C7A 丘比特單獨屠城夜刀：刀高信任非自己位 */
    var cupSolo = byRole(g, "丘比特");
    if (cupSolo && g.cupidSolo) {
      var cupPool = alive.filter(function (x) { return x !== cupSolo.seat; });
      if (cupPool.length) {
        cupPool.sort(function (a, b) {
          return ((g.trustScore[b] || 0) + rnd() * 20) - ((g.trustScore[a] || 0) + rnd() * 20); });
        c.cupidKnife = cupPool[0];
      }
    }
    if (root.HK33 && root.HK33.bot) root.HK33.bot(g, c, rnd);
    /* 舞者 bot 揀池修正：skills33-b4 揀池直接讀隱藏陣營（專揀狼入池），
       好人 bot 唔應該有全知視角。改跟公開資訊：自己有時入池保全池，
       其餘揀最高淨懷疑嘅嫌疑位 + 一位可信位，少數陣營死亡靠判斷。 */
    var dancerBot = byRole(g, "舞者");
    if (dancerBot && g.day >= 2 && c.s33 && c.s33["舞者"] && c.s33["舞者"].pool) {
      var danceUsed = (g.s33 && g.s33.b4 && g.s33.b4.danceUsed) || {};
      var dancePool = alive.filter(function (s) { return !danceUsed[s]; });
      if (dancePool.length >= 3) {
        var suspects = dancePool.filter(function (s) { return s !== dancerBot.seat; })
          .sort(function (x, y) {
            return (netSuspicion(g, y) + rnd() * 25) - (netSuspicion(g, x) + rnd() * 25); });
        var trustedDance = dancePool.filter(function (s) {
          return s !== dancerBot.seat && suspects.indexOf(s) >= 2; })
          .sort(function (x, y) { return netSuspicion(g, x) - netSuspicion(g, y); });
        var chosenDance = [];
        if (rnd() < 0.4 && dancePool.indexOf(dancerBot.seat) !== -1) chosenDance.push(dancerBot.seat);
        var suspectWant = chosenDance.length ? 1 : 2;
        suspects.slice(0, suspectWant).forEach(function (s) { chosenDance.push(s); });
        trustedDance.forEach(function (s) {
          if (chosenDance.length < 3 && chosenDance.indexOf(s) === -1) chosenDance.push(s); });
        suspects.forEach(function (s) {
          if (chosenDance.length < 3 && chosenDance.indexOf(s) === -1) chosenDance.push(s); });
        if (chosenDance.length === 3) c.s33["舞者"].pool = chosenDance;
      }
    }
    /* 假面 bot 翻轉修正：skills33-b4 直接讀舞者今晚舞池揀翻轉目標，
       假面只查探到一人入唔入池，唔應該全知舞池。改估舞者會放入池
       嘅可信位（金水/跳神/高信任好人）翻轉佢嘅池內陣營。 */
    var maskBot = byRole(g, "假面");
    if (maskBot && g.day >= 2 && c.s33 && c.s33["假面"]) {
      var maskGiveLast = (g.s33 && g.s33.b4 && g.s33.b4.maskGiveLast) || 0;
      var maskCheckLast = (g.s33 && g.s33.b4 && g.s33.b4.maskCheckLast) || 0;
      var maskPool = alive.filter(function (s) {
        return s !== maskGiveLast && effectiveFaction(g, player(g, s)) !== "wolf";
      }).sort(function (x, y) {
        return ((g.trustScore[y] || 0) + rnd() * 15) - ((g.trustScore[x] || 0) + rnd() * 15); });
      if (maskPool.length) {
        /* 第十批 A 路：假面先查探最高信任位（舞者多數放入池嘅
           可信位），查中入池就翻轉佢；查唔中先翻轉次高信任位。
           只用查探嗰一位嘅入池結果（順序資訊），唔全知成個舞池。 */
        var maskCheckSeat = maskPool.filter(function (s) {
          return s !== maskCheckLast; })[0] || maskPool[0];
        c.s33["假面"].check = maskCheckSeat;
        var dancePoolNow = (c.s33["舞者"] && c.s33["舞者"].pool) || [];
        c.s33["假面"].mask = dancePoolNow.indexOf(maskCheckSeat) !== -1 ?
          maskCheckSeat : (maskPool[1] || maskPool[0]);
      }
    }
    /* 神父 bot 聖光修正（第十批 A 路，真黑夜板神父專有）：
       skills33-b4 神父 60% 直接揀夜魘/吸血鬼（全知），真黑夜
       狼勝得 38.7–40.35%。改跟公開資訊：有時留手，其餘揀
       淨懷疑加噪聲、非可信池嘅嫌疑位照（夜魘/吸血鬼匿喺
       外置位，靠懷疑度搵）。唔可以連照同一人。 */
    var priestBot = byRole(g, "神父");
    if (priestBot && g.day >= 2 && c.s33 && c.s33["神父"] &&
        c.s33["神父"].holy) {
      if (rnd() < TUNING.priestHoldProb) {
        /* 神父謹慎：懷疑未夠實有時留手一晚，唔晚晚亂照
           （照唔中唔消耗，但 bot 傾向唔係最優打法） */
        delete c.s33["神父"].holy;
      } else {
        var priestLast = (g.s33 && g.s33.b4 && g.s33.b4.priestLast) || 0;
        var priestTrusted = trustedSeats(g);
        var priestPool = alive.filter(function (s) {
          return s !== priestBot.seat && s !== priestLast && !priestTrusted[s];
        }).sort(function (x, y) {
          return (netSuspicion(g, y) + rnd() * 60) -
            (netSuspicion(g, x) + rnd() * 60); });
        if (priestPool.length) c.s33["神父"].holy = priestPool[0];
      }
    }
    /* 夜魘 bot 附身修正（第十批 A 路，真黑夜板夜魘專有）：
       skills33-b4 附身隨機揀神職；改有時附身跳預言家位——
       守衛守佢會反噬、女巫毒佢會反噬，係附身嘅公開戰術。 */
    var demonBot = byRole(g, "夜魘");
    if (demonBot && g.day >= 2 && c.s33 && c.s33["夜魘"] &&
        c.s33["夜魘"].possess && rnd() < TUNING.demonPossessClaimProb) {
      var possessUsed = (g.s33 && g.s33.b4 && g.s33.b4.possessedUsed) || {};
      var possessClaim = claimedSeers(g).filter(function (s) {
        return s !== g.fakeSeerSeat && !possessUsed[s]; });
      if (possessClaim.length) {
        possessClaim.sort(function (x, y) {
          return claimCredibility(g, y) - claimCredibility(g, x); });
        c.s33["夜魘"].possess = possessClaim[0];
      }
    }
    /* 第九批 B 路 Bot 傾向修正（2026-12-18，見 TUNING 註解）：只改
       Bot 已揀好嘅技能選擇（真人座位 bot 唔會 set choice，唔受
       影響），全部按該板專有角色 gate。 */
    if (c.s33) {
      var _lion = byRole(g, "獅子");
      if (_lion && c.s33["獅子"] && rnd() < TUNING.narniaLionSmartProb) {
        /* 獅子禮物派可信池（金水/銀水/唯一跳神）最高信任、未派過
           嘅位，唔好派畀雙跳跳身者（可能係悍跳狼） */
        var _lgTrusted = trustedSeats(g);
        var _lgGiven = (g.s33 && g.s33.b3 && g.s33.b3.gifts.lionGiven) || {};
        var _lgPool = alive.filter(function (s) {
          return s !== _lion.seat && !_lgGiven[s] && _lgTrusted[s]; });
        if (_lgPool.length) {
          _lgPool.sort(function (a, b) {
            return (g.trustScore[b] || 0) - (g.trustScore[a] || 0) || a - b; });
          c.s33["獅子"].target = _lgPool[0];
          c.s33["seat" + _lion.seat] = c.s33["獅子"];
        }
      }
      var _ww = byRole(g, "白女巫");
      if (_ww && c.s33["白女巫"] && rnd() < TUNING.narniaWhiteWitchHoldProb) {
        /* 白女巫有時留手一晚先派禮物（唔係晚晚即派畀小狼） */
        delete c.s33["白女巫"];
        delete c.s33["seat" + _ww.seat];
      }
      var _dorothy = byRole(g, "桃樂斯");
      if (_dorothy && c.s33["桃樂斯"] && !c.s33["桃樂斯"].convert &&
          rnd() < TUNING.ozDorothySmartProb) {
        /* 桃樂斯查驗避開可信池/跳神/跳預言家位（白牌未表水，
           多數喺外置位），查中白牌照轉化 */
        var _dChecked = {};
        ((g.s33 && g.s33.b3 && g.s33.b3.dorothy.checks) || []).forEach(function (x) {
          x.seats.forEach(function (s) { _dChecked[s] = 1; }); });
        var _dTrusted = trustedSeats(g);
        var _dPool = alive.filter(function (s) {
          return s !== _dorothy.seat && !_dChecked[s] && !_dTrusted[s] &&
            !g.godClaims[s] && claimedSeers(g).indexOf(s) === -1; });
        if (_dPool.length >= 3) {
          var _dChecks = shuffle(_dPool, rnd).slice(0, 3);
          var _dWhite = _dChecks.filter(function (s) {
            var _w = g.s33 && g.s33.b3 && g.s33.b3.white[s];
            return player(g, s).role === "白牌" && !(_w && _w.faction); });
          c.s33["桃樂斯"] = { check: _dChecks, convert: _dWhite.length ? _dWhite[0] : 0 };
          c.s33["seat" + _dorothy.seat] = c.s33["桃樂斯"];
        }
      }
      var _badWitch = byRole(g, "壞女巫");
      if (_badWitch && c.s33["壞女巫"] && c.s33["壞女巫"].convert &&
          rnd() < TUNING.ozBadWitchHoldProb) {
        /* 壞女巫轉化再留手（skills33-b3 已有留手率，呢度疊加） */
        c.s33["壞女巫"].convert = 0;
        c.s33["seat" + _badWitch.seat] = c.s33["壞女巫"];
      }
      var _shadow = byRole(g, "影子");
      if (_shadow && c.s33["影子"]) {
        var _avenger = g.players.filter(function (x) {
          return x.role === "復仇者"; })[0];
        if (g.day === 1 && c.s33["影子"].master && _avenger && _avenger.alive &&
            rnd() < TUNING.shadowMasterAvengerProb) {
          /* 影子首夜主人較常揀復仇者：共刀第三方唔再係 1/11 稀有
             事件（同混子認好人榜樣同一類 Bot 平衡傾向） */
          c.s33["影子"].master = _avenger.seat;
        } else if (c.s33["影子"].coKnife && _avenger &&
            rnd() < TUNING.shadowCoKnifeSuspectProb) {
          /* 共刀有時刀最高淨懷疑外人（多數係狼，先清狼刀威脅同
             拖慢屠邊），其餘跟原本高信任目標 */
          var _ckPool = alive.filter(function (s) {
            return s !== _shadow.seat && s !== _avenger.seat; });
          if (_ckPool.length) {
            _ckPool.sort(function (a, b) {
              return netSuspicion(g, b) - netSuspicion(g, a) || a - b; });
            c.s33["影子"].coKnife = _ckPool[0];
          }
        }
      }
      var _zom = byRole(g, "殭屍");
      if (_zom && c.s33["殭屍"]) {
        /* 殭屍感染接近真人最優：首夜起多數滿 2 人，目標揀低懷疑
           易生存位（避開跳神/跳預言家呢啲易被刀位），唔再隨機。
           制衡靠狼隊獵殭屍刀+好人跟票/毒門檻（見上）。 */
        var _infected = (g.s33 && g.s33.b1 && g.s33.b1.infected) || {};
        var _zPool = alive.filter(function (s) {
          return s !== _zom.seat && !_infected[s]; });
        var _zFullP = g.day >= 2 ? TUNING.zombieInfectFullLater :
          TUNING.zombieInfectFullNight1;
        var _zRoll = rnd();
        var _zN = _zRoll < _zFullP ? 2 : (_zRoll < _zFullP + 0.05 ? 0 : 1);
        if (_zPool.length && rnd() < TUNING.zombieInfectSmartProb) {
          var _zClaimants = claimedSeers(g);
          _zPool.sort(function (a, b) {
            var _score = function (s) {
              return (g.trustScore[s] || 0) - netSuspicion(g, s) -
                (_zClaimants.indexOf(s) !== -1 ? 30 : 0) -
                (g.godClaims[s] && g.godClaims[s] !== "平民" ? 20 : 0) +
                rnd() * 20; };
            return _score(b) - _score(a); });
        } else if (_zPool.length) {
          _zPool = shuffle(_zPool, rnd);
        }
        c.s33["殭屍"] = { targets: _zPool.slice(0, Math.min(_zN, _zPool.length)) };
      }
    }
        /* ninefix62-D Bot毒師（1瓶毒）+火狼王第二刀揀平民 */
    var _poisoner = byRole(g, "毒師");
    if (_poisoner && _poisoner.alive && !g.witchPoisonUsed && (g.day > 1 || g.board === "12-wolf-spirit") && !c.witchPoison) { /* 第六十三批 A 路：狼靈毒師首夜可毒 */
      var _pf = focusTarget(g, _poisoner.seat, rnd);
      var _pt = _pf.seat || highestSuspicion(g, _poisoner.seat, rnd, true);
      if (_pt && netSuspicion(g, _pt) >= (g.board === "12-wolf-spirit" ? TUNING.wolfSpiritPoisonThreshold : 70) && rnd() < 0.9) c.witchPoison = _pt;
    }
    if (g.board === "12-wolf-spirit" && g.wolfSpirit && g.wolfSpirit.fireExtraNight === g.day) {
      var _civs = alive.filter(function (s) { var q = player(g, s); return q && q.role === "平民" && s !== c.wolfVictim; });
      if (_civs.length) c.fireExtraTarget = _civs[Math.floor(rnd() * _civs.length)];
    }
    return c;
  }

  // ---- 夜晚結算 ----
  function nightResolve(g, choices, rnd) {
    ensureState(g);
    /* Idempotent：同一夜重入（reload/雙擊/轉場重跑）唔再結算第二次，
       唔會救咗又死、死者翌日再宣布倒牌。 */
    if (g._nightResolvedDay === g.day && g.lastNight) return g.lastNight;
    g._nightResolvedDay = g.day;
    rnd = rnd || Math.random;
    choices = choices || {};
    /* ninefix62-D 狼靈幻境平衡版夜晚前置：首夜狼唔刀；附身攝夢守唔到、毒師毒唔死+暗示、預言家查唔到（seer block 處理）；冰封預+毒一晚 */
    var _ws = (g.board === "12-wolf-spirit" && g.wolfSpirit) ? g.wolfSpirit : null;
    if (_ws) {
      if (g.day === 1) choices.wolfVictim = 0;
      var _poss = player(g, _ws.possessedSeat);
      if (_poss && _poss.role === "攝夢人") choices.dreamTarget = 0;
      if (_poss && _poss.role === "毒師" && choices.witchPoison) { choices.witchPoison = 0; _ws.poisonHint = true; g.witchPoisonUsed = true; }
      if (_ws.iceSealNight === g.day) { choices.seerTarget = 0; choices.witchPoison = 0; }
    }
    if (root.HK33 && root.HK33.pre) root.HK33.pre(g, choices, rnd);
    var deaths = [];
    var notes = [];
    function die(seat, reason) {
      if (!seat || !player(g, seat).alive) return;
      resolveDeath(g, seat, reason, rnd, choices).forEach(function (s) {
        if (deaths.indexOf(s) === -1) deaths.push(s);
      });
    }
    // 首夜：邱比特 / 混子 / 機械狼學習
    if (g.day === 1 && choices.cupidLovers && choices.cupidLovers.length === 2 && !g.lovers.length) {
      var l = choices.cupidLovers.filter(function (s) { return player(g, s) && player(g, s).alive; });
      if (l.length === 2 && l[0] !== l[1]) {
        g.lovers = l.slice();
        var f0 = player(g, l[0]).faction === "wolf", f1 = player(g, l[1]).faction === "wolf";
        g.loverThird = f0 !== f1;
        notes.push("情侶：" + l[0] + "號 ♥ " + l[1] + "號" + (g.loverThird ? "（人狼戀，第三方）" : ""));
      }
    }
    if (g.day === 1 && choices.hybridModel && !g.hybridModel) {
      g.hybridModel = choices.hybridModel;
      notes.push("混子榜樣：" + g.hybridModel + "號");
    }
    var mech = byRole(g, "機械狼");
    if (g.day === 1 && mech && choices.mechLearnTarget && !g.mechLearnedRole) {
      var lt = player(g, choices.mechLearnTarget);
      if (lt) {
        g.mechLearnedRole = lt.role;
        g.mechLearnedSeat = lt.seat;
        if (isGod(lt.role)) g.wolfKnownGods[lt.seat] = lt.role;
        notes.push("機械狼學習：" + lt.seat + "號（" + lt.role + "）");
      }
    }
    // 魔術師交換（每人每局最多被換一次）
    var swap = null;
    if (choices.magicianSwap && choices.magicianSwap.length === 2) {
      var sa = choices.magicianSwap[0], sb = choices.magicianSwap[1];
      if (sa !== sb && player(g, sa) && player(g, sb) &&
          g.magicianSwapped.indexOf(sa) === -1 && g.magicianSwapped.indexOf(sb) === -1) {
        swap = [sa, sb];
        g.magicianSwapped.push(sa, sb);
        notes.push("魔術師交換：" + sa + "號 ↔ " + sb + "號");
      }
    }
    function redir(seat) {
      if (!seat || !swap) return seat || 0;
      if (seat === swap[0]) return swap[1];
      if (seat === swap[1]) return swap[0];
      return seat;
    }
    var guardProtect = redir(choices.guardProtect || 0);
    var guard = byRole(g, "守衛");
    if (guard && guardProtect === g.guardLastProtect && g.day > 1) guardProtect = 0; // 唔連守
    var victim = redir(choices.wolfVictim || 0);
    var gargoyleTarget = redir(choices.gargoyleTarget || 0);
    var charm = redir(choices.wolfBeautyCharm || 0);
    if (charm && charm === g.wolfBeautyLastCharm) charm = 0;
    g.wolfBeautyCharm = charm || 0;
    if (charm) g.wolfBeautyLastCharm = charm;
    var poisoned = redir(choices.witchPoison || 0);
    var seerTarget = redir(choices.seerTarget || 0);
    var psychicTarget = redir(choices.psychicTarget || 0);
    var dreamTarget = redir(choices.dreamTarget || 0);
    var crowTarget = redir(choices.crowTarget || 0);
    if (crowTarget && crowTarget === g.crowLastTarget) crowTarget = 0;
    var giftTarget = redir(choices.blackMarketTarget || 0);
    g.dreamTarget = dreamTarget || 0;
    g.crowVoteTarget = crowTarget || 0;
    if (crowTarget) g.crowLastTarget = crowTarget;

    // 石像鬼查驗（具體身份，狼隊共享神職情報）
    if (gargoyleTarget && player(g, gargoyleTarget)) {
      var gt = player(g, gargoyleTarget);
      g.gargoyleChecks.push({ day: g.day, seat: gargoyleTarget, role: gt.role });
      if (isGod(gt.role)) g.wolfKnownGods[gargoyleTarget] = gt.role;
    }
    // 機械狼查驗（學到預/通靈）
    if (choices.mechCheckTarget) {
      var mt = player(g, redir(choices.mechCheckTarget));
      if (mt) {
        g.mechChecks.push({ day: g.day, seat: mt.seat, role: mt.role });
        if (isGod(mt.role)) g.wolfKnownGods[mt.seat] = mt.role;
      }
    }
    // 女巫禁同夜雙藥（引擎層兜底：UI/Bot 已互斥，呢度再擋一次，
    // 救藥優先，毒藥取消且唔消耗）
    if (choices.witchSave && choices.witchPoison) {
      choices.witchPoison = 0; poisoned = 0;
      notes.push("女巫同夜唔可以雙藥，毒藥取消（唔消耗）");
    }
    // 女巫救藥判定（首夜唔自救）
    var witch = byRole(g, "女巫");
    var witchSave = !!(choices.witchSave && victim && !g.witchSaveUsed);
    if (witchSave && witch && victim === witch.seat && g.day === 1) witchSave = false;
    var saved = false, milkThrough = false, knifeImmune = "";
    if (victim && player(g, victim).alive) {
      var vp = player(g, victim);
      if (vp.role === "惡靈騎士") knifeImmune = "惡靈騎士免疫狼刀";
      else if (dreamTarget === victim) knifeImmune = "夢遊免疫狼刀";
      else if (guardProtect === victim && witchSave) milkThrough = true; // 同守同救奶穿
      else if (guardProtect === victim) knifeImmune = "守衛守護成功";
      else if (witchSave) saved = true;
      if (witchSave) g.witchSaveUsed = true; // 用咗就消耗（包括奶穿/夢遊白救）
      if (milkThrough) notes.push("同守同救，奶穿！");
      if (knifeImmune) notes.push(knifeImmune);
      if (!knifeImmune && !saved) die(victim, "夜殺");
      else victim = 0;
    } else {
      victim = 0;
    }
    // 女巫毒藥（無視守護/夢遊；惡靈騎士反傷一次）
    var poisonDeath = 0;
    if (poisoned && !g.witchPoisonUsed && player(g, poisoned).alive) {
      g.witchPoisonUsed = true;
      if (player(g, poisoned).role === "惡靈騎士" && !g.nightmareReflectUsed) {
        g.nightmareReflectUsed = true;
        notes.push("惡靈騎士反傷女巫！");
        if (witch) { poisonDeath = witch.seat; die(witch.seat, "反傷"); }
      } else {
        poisonDeath = poisoned;
        die(poisoned, "毒殺");
      }
    }
    /* ninefix62-D 火狼王死後下一晚第二刀：唔可以刀神職（平衡版），只刀平民 */
    if (_ws && _ws.fireExtraNight === g.day && choices.fireExtraTarget) {
      var _ft = player(g, choices.fireExtraTarget);
      if (_ft && _ft.alive && !isGod(_ft.role) && _ft.faction !== "wolf") die(_ft.seat, "火狼王第二刀");
      else notes.push("火狼王第二刀唔可以刀神職，失效");
    }
    if (_ws && _ws.poisonHint) notes.push("昨晚有人中毒，但毒藥似乎失效了。");
    /* 丘比特單獨刀（普通夜刀：守衛守到；女巫救藥未用且無狼刀口先救） */
    if (choices.cupidKnife && player(g, choices.cupidKnife) &&
        player(g, choices.cupidKnife).alive) {
      var ck = redir(choices.cupidKnife);
      if (guardProtect === ck) notes.push("守衛守護成功（丘比特刀）");
      else if (witch && !g.witchSaveUsed && !choices.wolfVictim &&
               !(g.day === 1 && ck === witch.seat) && rnd() < 0.85) {
        g.witchSaveUsed = true; notes.push("女巫救起 " + ck + "號（丘比特刀）");
        if (g.silverWater.indexOf(ck) === -1) g.silverWater.push(ck);
      } else die(ck, "丘比特刀");
    }
    // 黑市商人贈道具（贈狼 → 商人出局）
    var merchant = byRole(g, "黑市商人");
    if (merchant && giftTarget && !g.blackMarketGift && player(g, giftTarget).alive) {
      if (player(g, giftTarget).faction === "wolf") {
        notes.push("黑市商人交易失敗，出局");
        die(merchant.seat, "黑市反噬");
      } else {
        g.blackMarketGift = { seat: giftTarget, item: choices.blackMarketItem || "查驗", used: false, day: g.day };
        notes.push("黑市商人贈「" + g.blackMarketGift.item + "」畀 " + giftTarget + "號");
      }
    }
    // 幸運兒用道具（bot 自動：查驗最高懷疑 / 毒最高懷疑；免放逐喺投票結算）
    if (g.blackMarketGift && !g.blackMarketGift.used && g.blackMarketGift.day < g.day) {
      var holder = player(g, g.blackMarketGift.seat);
      if (holder && holder.alive && g.blackMarketGift.item !== "免放逐") {
        var giftTop = focusTarget(g, holder.seat, rnd).seat ||
          highestSuspicion(g, holder.seat, rnd, true);
        if (giftTop && g.blackMarketGift.item === "查驗") {
          g.blackMarketGift.used = true;
          if (player(g, giftTop).faction === "wolf") addSuspicion(g, giftTop, TUNING.checkSuspicion);
          else addTrust(g, giftTop, TUNING.goldTrust);
          notes.push("幸運兒查驗 " + giftTop + "號");
        } else if (giftTop && g.blackMarketGift.item === "毒藥" &&
                   netSuspicion(g, giftTop) >= 55) {
          g.blackMarketGift.used = true;
          notes.push("幸運兒毒殺 " + giftTop + "號");
          die(giftTop, "毒殺");
        }
      }
    }
    // 連續兩晚夢同一人 → 夢死（獵人唔開槍）
    var dreamDeath = 0;
    if (dreamTarget && dreamTarget === g.dreamLastTarget && player(g, dreamTarget).alive) {
      dreamDeath = dreamTarget;
      notes.push(dreamTarget + "號連續夢遊，夢死");
      die(dreamTarget, "夢死");
    }
    if (dreamTarget) g.dreamLastTarget = dreamTarget;
    // 預言家查驗（驗惡靈騎士 → 反傷一次）
    var seer = byRole(g, "預言家");
    if (seerTarget && player(g, seerTarget)) {
      var st = player(g, seerTarget);
      /* H1A 復仇者幫狼查驗都係金水；第三方/影子未變身/白牌/殭屍金水 */
      var res = (effectiveFaction(g, st) === "wolf" && st.role !== "復仇者") ? "查殺" : "金水";
      /* ninefix62-D 平衡版附身預言家：查唔到，唔畀相反資訊 */
      if (_ws && player(g, _ws.possessedSeat) && player(g, _ws.possessedSeat).role === "預言家") res = "查唔到";
      g.seerChecks.push({ day: g.day, seat: seerTarget, result: res, by: seer ? seer.seat : 0 });
      if (res !== "查唔到") g.seerKnown[seerTarget] = res; /* ninefix62-D */
      if (st.role === "惡靈騎士" && !g.nightmareReflectUsed && seer && seer.alive) {
        g.nightmareReflectUsed = true;
        notes.push("惡靈騎士反傷預言家！");
        die(seer.seat, "反傷");
      }
    }
    // 通靈師查驗（具體身份；驗惡靈騎士同樣反傷一次）
    var psychic = byRole(g, "通靈師");
    if (psychicTarget && player(g, psychicTarget)) {
      var pt = player(g, psychicTarget);
      g.psychicChecks.push({ day: g.day, seat: psychicTarget, role: (pt.role === "機械狼" && g.mechLearnedRole) ? g.mechLearnedRole : pt.role, faction: effectiveFaction(g, pt) });
      g.psychicKnown[psychicTarget] = pt.role;
      if (pt.role === "惡靈騎士" && !g.nightmareReflectUsed && psychic && psychic.alive) {
        g.nightmareReflectUsed = true;
        notes.push("惡靈騎士反傷通靈師！");
        die(psychic.seat, "反傷");
      }
    }
    if (guard) g.guardLastProtect = guardProtect || 0;
    // 跳預言家夜晚被刀 → 另一位跳預言家嫌疑大增（刀邊邏輯）
    deaths.forEach(function (ds) {
      var wasClaimant = g.claims.some(function (c) { return c.seat === ds; });
      if (wasClaimant) claimedSeers(g).forEach(function (cs) { addSuspicion(g, cs, 45); });
      if (wasClaimant) learnFromClaimantFlip(g, ds);
      // 預言家夜死：警徽流透露最後查驗
      if (player(g, ds).role === "預言家") {
        g.seerChecks.forEach(function (c) {
          if (!g.reportedChecks[c.day + ":" + c.seat] && player(g, c.seat).alive) {
            g.reportedChecks[c.day + ":" + c.seat] = 1;
            if (c.result === "查殺") addSuspicion(g, c.seat, 60);
            else addTrust(g, c.seat, 40);
          }
        });
      }
    });
    if (saved && choices.wolfVictim) {
      addTrust(g, redir(choices.wolfVictim), 25); // 銀水
      if (!g.silverWater) g.silverWater = [];
      if (g.silverWater.indexOf(redir(choices.wolfVictim)) === -1)
        g.silverWater.push(redir(choices.wolfVictim));
    }
    deaths.forEach(function (ds) { exposeFakeGodClaim(g, ds); });
    // 守墓人資訊：昨晚之前嘅放逐結果已喺 applyExile 記錄；呢度唔重複
    g.timeline.push({ kind: "night", day: g.day, wolfVictim: choices.wolfVictim || 0,
      witchSave: !!witchSave, saved: saved, witchPoison: choices.witchPoison || 0,
      seerTarget: seerTarget, psychicTarget: psychicTarget, guardProtect: guardProtect,
      dreamTarget: dreamTarget, deaths: deaths.slice(), notes: notes.slice() });
    g.lastNight = { day: g.day, victim: victim, saved: saved, poisoned: poisonDeath, deaths: deaths,
      guardProtect: guardProtect, seerTarget: seerTarget, psychicTarget: psychicTarget,
      dreamTarget: dreamTarget, crowTarget: crowTarget, charm: charm,
      magicianSwap: swap, milkThrough: milkThrough, notes: notes };
    if (root.HK33 && root.HK33.post) root.HK33.post(g, choices, g.lastNight, rnd);
    return g.lastNight;
  }

  function exposeFakeGodClaim(g, deadSeat) {
    var role = player(g, deadSeat).role;
    Object.keys(g.godClaims).forEach(function (s) {
      if (+s !== deadSeat && g.godClaims[s] === role && player(g, +s).alive) addSuspicion(g, +s, 80);
    });
  }
  // ---- 警長 ----
  function botRaise(g, seat, rnd) {
    ensureState(g);
    var p = player(g, seat);
    if (p.role === "預言家" || p.role === "通靈師") return rnd() < 0.9;
    if (seat === g.fakeSeerSeat) return rnd() < 0.95;
    if (p.faction === "wolf") return rnd() < 0.2;
    if (isGod(p.role)) return rnd() < 0.3;
    return rnd() < 0.15;
  }
  function botSheriffVote(g, voterSeat, cands, rnd) {
    ensureState(g);
    var voter = player(g, voterSeat);
    if (!cands.length) return 0;
    if (voter.faction === "wolf" && cands.indexOf(g.fakeSeerSeat) !== -1) {
      /* 一隻狼倒鉤投真跳預言家保身份，唔好全隊票型綁死悍跳狼 */
      var wolfVoters = alivePlayers(g).filter(function (p) {
        return p.faction === "wolf" && p.seat !== g.fakeSeerSeat &&
          cands.indexOf(p.seat) === -1; }).map(function (p) { return p.seat; });
      var realCand = cands.filter(function (s) {
        return s !== g.fakeSeerSeat && g.claims.some(function (c) { return c.seat === s; }); });
      if (realCand.length && wolfVoters.length > 1 &&
          voterSeat === wolfVoters[wolfVoters.length - 1] && rnd() < 0.5)
        return realCand[0];
      return g.fakeSeerSeat;
    }
    /* 金水跟票：被邊位跳預言家報金水，多數投返嗰位（真金水係好人跟真
       預言家；被悍跳金水騙嘅好人亦會跟假，符合真人行為） */
    var goldFrom = g.claims.filter(function (c) {
      return c.gold === voterSeat && cands.indexOf(c.seat) !== -1; }).pop();
    if (goldFrom && rnd() < 0.75) return goldFrom.seat;
    /* 被查殺者唔會投查殺自己嘅跳身者（除非佢係狼要倒鉤保身份） */
    var checkedBy = {};
    g.claims.forEach(function (c) { if (c.check === voterSeat) checkedBy[c.seat] = 1; });
    if (rnd() < TUNING.sheriffVoteFollowProb) {
      var jitter = {};
      cands.forEach(function (s) { jitter[s] = rnd() * 6; });
      var score = function (s) {
        return (g.trustScore[s] || 0) - 0.3 * (g.suspicionScore[s] || 0) +
          ((g.claimSpeech && g.claimSpeech[s]) || 0) +
          (checkedBy[s] ? -30 : 0) + jitter[s];
      };
      var best = cands.slice().sort(function (a, b) { return score(b) - score(a); })[0];
      return best;
    }
    return pick(cands, rnd);
  }
  /* 警長選舉結算。opts.allowDead（第一天先上警後死訊）：首夜死者仍可做
     候選人同警下投票者，死訊未公布前唔排除；opts.voterSeats 限定有票權
     座位（警下＝未上警＋退水，含首夜死者）；opts.withdrawn/pkRound 只作
     紀錄。回傳 election 含 tied（最高票平票名單，畀 PK 用）。 */
  function sheriffElection(g, raiseMap, votes, opts) {
    ensureState(g);
    opts = opts || {};
    var cands = Object.keys(raiseMap).map(Number).filter(function (s) {
      return raiseMap[s] && player(g, s) && (player(g, s).alive || opts.allowDead); });
    var voterSet = null;
    if (opts.voterSeats) { voterSet = {}; opts.voterSeats.forEach(function (s) { voterSet[s] = 1; }); }
    var tally = {};
    cands.forEach(function (s) { tally[s] = 0; });
    Object.keys(votes || {}).forEach(function (v) {
      if (voterSet && !voterSet[v]) return;
      if (!opts.allowDead && (!player(g, +v) || !player(g, +v).alive)) return;
      if (cands.indexOf(+v) !== -1) return; /* 候選人無票權 */
      var t = votes[v];
      if (t && tally[t] !== undefined) tally[t] += 1;
    });
    var ranked = cands.slice().sort(function (a, b) { return tally[b] - tally[a] || a - b; });
    var winner = 0, tied = [];
    if (ranked.length === 1) winner = ranked[0];
    else if (ranked.length > 1) {
      tied = ranked.filter(function (s) { return tally[s] === tally[ranked[0]]; });
      if (tied.length === 1) { winner = tied[0]; tied = []; }
    }
    g.election = { candidates: cands, tally: tally, ranked: ranked, winner: winner,
      tied: tied, withdrawn: (opts.withdrawn || []).slice(), pkRound: opts.pkRound || 0,
      votes: Object.assign({}, votes || {}),
      boomCount: g.sheriffBoom ? g.sheriffBoom.count : 0,
      boomSeats: g.sheriffBoom ? g.sheriffBoom.boomSeats.slice() : [],
      pendingWithdraw: false, swallowed: false };
    g.timeline.push({ kind: "sheriff", day: g.day, candidates: cands.slice(), tally: tally,
      votes: Object.assign({}, votes || {}), winner: winner });
    g.sheriffSeat = winner;
    return g.election;
  }
  /* 警徽移交。opts.to 指定對象（0＝撕毀/落地；須存活且唔係本人，否則落地）；
     無 opts 就跟舊邏輯：預言家警長傳金水，否則傳選舉排名最高存活者，
     無合適人選即警徽落地（唔隨機亂傳）。 */
  function passSheriff(g, opts) {
    var from = g.sheriffSeat || 0;
    var deadSheriff = from ? player(g, from) : null;
    var to = 0;
    if (opts && Object.prototype.hasOwnProperty.call(opts, "to")) {
      to = (opts.to && opts.to !== from && player(g, opts.to) && player(g, opts.to).alive) ? opts.to : 0;
    } else {
      if (deadSheriff && deadSheriff.role === "預言家") {
        var golds = g.seerChecks.filter(function (c) {
          return c.result === "金水" && player(g, c.seat).alive; });
        if (golds.length) to = golds[golds.length - 1].seat;
      }
      if (!to && g.election && g.election.ranked) {
        for (var i = 0; i < g.election.ranked.length; i++) {
          var s = g.election.ranked[i];
          if (s !== from && player(g, s).alive) { to = s; break; }
        }
      }
      if (!to) {
        /* Bot 警長出局必移交俾存活玩家（狼警長傳狼隊友，其餘傳最高信任）；
           只有無存活玩家先警徽落地 */
        var aliveOthers = aliveSeats(g).filter(function (x) { return x !== from; });
        if (aliveOthers.length) {
          var mates = (deadSheriff && effectiveFaction(g, deadSheriff) === "wolf")
            ? aliveOthers.filter(function (x) { return effectiveFaction(g, player(g, x)) === "wolf"; }) : [];
          var pool = mates.length ? mates : aliveOthers;
          pool.sort(function (a, b) { return (g.trustScore[b] || 0) - (g.trustScore[a] || 0) || a - b; });
          to = pool[0];
        }
      }
    }
    g.sheriffSeat = to;
    g.sheriffPassPending = null;
    /* 警徽傳遞紀錄：白天流程宣佈（to=0 即警徽落地，無警長） */
    if (from) {
      g.sheriffPass = { from: from, to: to, day: g.day, announced: false };
      g.timeline.push({ kind: "sheriff-pass", day: g.day, from: from, to: to });
    }
    return to;
  }
  /* 警上發言退水（Bot）：真/悍跳預言家極少退；神職多數退水留警下投票；
     平民上警多數係表水，退水率高；狼（非悍跳）退水保身份。
     只剩 ≤2 位候選人時退水率減半，唔好成場退到無警長。 */
  function botSheriffWithdraw(g, seat, activeCount, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    var p = player(g, seat);
    if (!p) return false;
    var prob;
    if (p.role === "預言家" || p.role === "通靈師" || seat === g.fakeSeerSeat) prob = 0.04;
    else if (p.faction === "wolf") prob = 0.45;
    else if (isGod(p.role)) prob = 0.5;
    else prob = 0.65;
    if (activeCount <= 2) prob *= 0.5;
    return rnd() < prob;
  }
  /* 狼人警上自爆：雙爆吞警徽（Leung 狼人原文；板子無另設一爆吞徽）。
     第一爆：唔吞徽，公布死訊後入夜，翌日天亮先進行退水環節續選警長。
     第二爆（退水／續選期間）：先至警徽流失，公布死訊後直接入夜。
     白狼王警上自爆唔帶人；原文列明不可自爆嘅狼角色唔可爆。
     死訊未公布嘅已死狼候選人仍可自爆，唔重複結算死亡。 */
  function sheriffBoomEligible(g, seat) {
    ensureState(g);
    var p = player(g, seat);
    return !!(p && g.sheriffOn && effectiveFaction(g, p) === "wolf" &&
      (NO_SHERIFF_BOOM.indexOf(p.role) === -1 ||
       (p.role === "壞女巫" && g.s33 && g.s33.knifeUnlocked &&
        g.s33.knifeUnlocked[p.seat])) && /* O7 帶刀後可自爆 */
      !(g.sheriffBoom && (g.sheriffBoom.swallowed || g.sheriffBoom.boomSeats.indexOf(seat) !== -1)));
  }
  function wolfBoom(g, seat, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    var p = player(g, seat);
    if (!sheriffBoomEligible(g, seat)) return null;
    if (g.wolfBoom && g.wolfBoom.day === g.day) return null;
    var deaths = p.alive ? resolveDeath(g, seat, "自爆", rnd) : [];
    var sb = g.sheriffBoom;
    sb.boomSeats.push(seat);
    sb.count = sb.boomSeats.length;
    sb.swallowed = sb.count >= 2;
    sb.pendingWithdraw = sb.count === 1;
    g.sheriffSeat = 0;
    g.wolfBoom = { seat: seat, day: g.day, count: sb.count };
    if (!g.election) g.election = { candidates: [], tally: {}, ranked: [], winner: 0,
      tied: [], withdrawn: [], votes: {} };
    g.election.winner = 0;
    g.election.swallowed = sb.swallowed;
    g.election.pendingWithdraw = sb.pendingWithdraw;
    g.election.boomSeat = seat;
    g.election.boomSeats = sb.boomSeats.slice();
    g.election.boomCount = sb.count;
    g.timeline.push({ kind: "wolf-boom", day: g.day, seat: seat,
      boomCount: sb.count, sheriffSwallowed: sb.swallowed,
      pendingWithdraw: sb.pendingWithdraw });
    return { seat: seat, deaths: deaths, boomCount: sb.count,
      sheriffSwallowed: sb.swallowed, pendingWithdraw: sb.pendingWithdraw, goNight: true };
  }
  /* Bot 狼警上自爆：第一爆低概率（2%），唔好令測試必爆；退水環節第二爆
     係狼隊完成雙爆吞徽嘅戰術窗口，概率提高。悍跳狼唔爆（要搶警徽）。 */
  function botWolfBoomSheriff(g, seat, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    if (!sheriffBoomEligible(g, seat) || seat === g.fakeSeerSeat) return false;
    var prob = (g.sheriffBoom && g.sheriffBoom.count === 1) ? 0.35 : 0.02;
    return rnd() < prob;
  }
  function onSheriffDeath(g) {
    // resolveDeath 已處理傳徽；呢度只係相容舊呼叫（警長已死先傳）
    if (g.sheriffSeat && !player(g, g.sheriffSeat).alive) {
      if (g.sheriffPassChoice && g.sheriffSeat === g.mySeat) {
        g.sheriffPassPending = { from: g.sheriffSeat, day: g.day, reason: "" };
        return 0;
      }
      return passSheriff(g);
    }
    return g.sheriffSeat || 0;
  }

  // ---- 白天投票 ----
  function botVoteTarget(g, voterSeat, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    var voter = player(g, voterSeat);
    if (!voter.alive || voter.idiotFlipped) return 0; // 已出局／白癡翻牌無投票權
    /* Q2bB 焚中狼翌日可發言唔投票 */
    var _burn = g.s33 && g.s33.b3 && g.s33.b3.qin && g.s33.b3.qin.burnWolfDeath;
    if (_burn && _burn.seat === voterSeat && _burn.day === g.day) return 0;
    var alive = aliveSeats(g).filter(function (s) { return s !== voterSeat; });
    if (!alive.length) return 0;
    /* 第三方投票協調：隊伍一齊投高信任外人；殭屍投最高懷疑拖局 */
    if (effectiveFaction(g, voter) === "third" || voter.role === "殭屍") {
      var team = thirdTeam(g, voterSeat);
      var outsiders = alive.filter(function (s) { return team.indexOf(s) === -1; });
      if (!outsiders.length) return alive[0];
      if (voter.role === "殭屍") {
        outsiders.sort(function (a, b) {
          return ((g.trustScore[b] || 0) + rnd() * 30) -
                 ((g.trustScore[a] || 0) + rnd() * 30); });
        return outsiders[0];
      }
      /* 鬼魅三人組投票唔係晚晚全隊夾票（Bot 傾向，平衡第三方） */
      if (team.length === 3 && rnd() >= 0.6) {
        outsiders.sort(function (a, b) { return netSuspicion(g, b) - netSuspicion(g, a); });
        return outsiders[0];
      }
      var tFocus = focusTarget(g, voterSeat, rnd);
      if (tFocus.seat && outsiders.indexOf(tFocus.seat) !== -1 && rnd() < 0.7)
        return tFocus.seat;
      outsiders.sort(function (a, b) {
        return ((g.trustScore[b] || 0) - netSuspicion(g, b) * 0.3) -
               ((g.trustScore[a] || 0) - netSuspicion(g, a) * 0.3); });
      return outsiders[0];
    }
    if (effectiveFaction(g, voter) === "wolf") {
      /* 狼投票：悍跳投自己假查殺；隊友分工——一部分跟假查殺/警長歸票
         衝票，一部分倒鉤（真查殺打中隊友時倒鉤投隊友保身份）；
         唔亂投狼隊友，唔投自己金水位扮好人嗰陣除外。 */
      var myClaim = g.claims.filter(function (c) {
        return c.seat === voterSeat && c.check && player(g, c.check).alive; }).pop();
      if (myClaim) return myClaim.check;
      var wolvesAlive = alivePlayers(g).filter(function (p) { return p.faction === "wolf"; })
        .map(function (p) { return p.seat; });
      var others = wolvesAlive.filter(function (s) { return s !== g.fakeSeerSeat; });
      var idx = others.indexOf(voterSeat);
      var fakeClaim = g.claims.filter(function (c) {
        return c.seat === g.fakeSeerSeat && c.check && player(g, c.check).alive; }).pop();
      var realCheckOnMate = g.claims.filter(function (c) {
        return c.seat !== g.fakeSeerSeat && c.check && player(g, c.check).alive &&
          player(g, c.check).faction === "wolf" && c.check !== voterSeat; }).pop();
      if (realCheckOnMate && idx >= 1 && rnd() < 0.55) return realCheckOnMate.check; // 倒鉤
      /* 集火線已打中隊友：一隻狼倒鉤跟集火保身份，唔好全隊衝票暴露票型 */
      var voteFocus = focusTarget(g, voterSeat, rnd);
      if (voteFocus.strong && voteFocus.seat && voteFocus.seat !== voterSeat &&
          player(g, voteFocus.seat).faction === "wolf" && idx >= 1 && rnd() < 0.6)
        return voteFocus.seat;
      if (fakeClaim && idx <= 1) return fakeClaim.check; // 衝票（悍跳+最多2隊友）
      if (g.sheriffTarget && player(g, g.sheriffTarget).alive &&
          effectiveFaction(g, player(g, g.sheriffTarget)) !== "wolf" && idx <= 1)
        return g.sheriffTarget;
      var goods = alive.filter(function (s) { return effectiveFaction(g, player(g, s)) !== "wolf"; });
      if (!goods.length) return alive[0];
      if (idx >= 2 && rnd() < 0.6) {
        /* 深倒鉤：投最高淨懷疑嘅好人（跟大隊，唔暴露） */
        var goodPool = goods.slice().sort(function (a, b) {
          return netSuspicion(g, b) - netSuspicion(g, a); });
        return goodPool[0];
      }
      /* 神多民少板屠民：全場表水後集中票跳平民嘅好人收尾民邊 */
      var godDeckN = g.players.filter(function (p) { return isGod(p.role); }).length;
      var villDeckN = g.players.filter(function (p) { return p.role === "平民"; }).length;
      if (godDeckN > villDeckN) {
        var villClaimGoods = goods.filter(function (s) { return g.godClaims[s] === "平民"; });
        if (villClaimGoods.length) return villClaimGoods.sort(function (a, b) {
          return (g.trustScore[b] || 0) - (g.trustScore[a] || 0); })[0];
      }
      /* 狼隊夜晚已夾好票：投同一位高信任好人，唔好各投各分票 */
      var trustPool = goods.slice().sort(function (a, b) {
        return ((g.trustScore[b] || 0) - netSuspicion(g, b) * 0.3) -
               ((g.trustScore[a] || 0) - netSuspicion(g, a) * 0.3) || a - b; });
      return trustPool[0];
    }
    /* 第三方殘局獵殺：狼死晒但局未完＝第三方仲生還（殭屍/三人組/
       人狼戀），好人系統性投未跳神、未表水嘅外置位（第三方查驗
       金水、唔跳神，多數喺呢個池），唔好俾第三方拖到屠城/全感染。 */
    var _wolvesAlive = alivePlayers(g).some(function (x) {
      return effectiveFaction(g, x) === "wolf"; });
    var _thirdDeck = g.players.some(function (x) {
      return x.role === "殭屍" || x.role === "鬼魅新娘" || x.role === "丘比特"; });
    if (!_wolvesAlive && _thirdDeck && g.day >= 2) {
      var huntPool = alive.filter(function (x) {
        return (!g.godClaims[x] || g.godClaims[x] === "平民") &&
          !g.claims.some(function (c) { return c.seat === x; });
      });
      if (huntPool.length) {
        huntPool.sort(function (a, b) {
          return (netSuspicion(g, b) + rnd() * 15) - (netSuspicion(g, a) + rnd() * 15); });
        return huntPool[0];
      }
    }
    /* 殘局防僵局：第 9 日起好人統一投最高淨懷疑位，唔好無限平票 */
    if (g.day >= 9) {
      var endPool = alive.slice().sort(function (a, b) {
        return netSuspicion(g, b) - netSuspicion(g, a) || a - b; });
      if (endPool.length) return endPool[0];
    }
    /* 好人自己已知資訊：預言家/通靈師投自己查殺，唔投自己金水 */
    var ownGold = {};
    if (voter.role === "預言家") {
      var k = Object.keys(g.seerKnown).filter(function (s) {
        return g.seerKnown[s] === "查殺" && player(g, +s).alive; });
      if (k.length) return +k[k.length - 1];
      Object.keys(g.seerKnown).forEach(function (s) {
        if (g.seerKnown[s] === "金水") ownGold[s] = 1; });
    }
    if (voter.role === "通靈師") {
      var pk = g.psychicChecks.filter(function (c) {
        return c.faction === "wolf" && player(g, c.seat).alive; });
      if (pk.length) return pk[pk.length - 1].seat;
      g.psychicChecks.forEach(function (c) {
        if (c.faction !== "wolf") ownGold[c.seat] = 1; });
    }
    /* 好人跟公開資訊集火：單跳查殺/可信雙跳查殺最強跟票；
       警長歸票/最高淨懷疑跟規格80%。其餘按淨懷疑加權，
       可信池（金水/單跳預言家/唯一跳神/銀水）唔投。 */
    var trusted = trustedSeats(g);
    var focus = focusTarget(g, voterSeat, rnd);
    /* 人少局分票平票代價大（無人出局狼白賺一晚），歸票跟隨率提高 */
    var followProb = (focus.strong || alive.length <= 5)
      ? smallTuning(g, "small8FocusFollowProb", "small10FocusFollowProb", TUNING.focusFollowProb)
      : TUNING.goodFollowProb;
    /* 第三方板 Bot 推理傾向：殭屍板好人跟票更齊、鬼魅板更易分票 */
    if (g.players.some(function (x) {
          return x.role === "殭屍" || x.role === "影子" || x.role === "獅子" ||
            x.role === "桃樂斯" || x.role === "超級黑商" || x.role === "丘比特"; }))
      followProb = Math.min(0.97, followProb + 0.07);
    /* 6 人新手板狼勝貼上限（3 seed 56.15–58.05）：人少分票代價大，
       好人跟集火再齊少少。只限 6 人板。 */
    if (g.playerCount === 6)
      followProb = Math.min(0.99, followProb + TUNING.rookieFollowBonus);
    /* 第二十三批 A 路：鬼魅板分票罰收窄（0.12->0.06），好人
       跟票較齊。只改機率值唔加 RNG。 */
    if (g.players.some(function (x) { return x.role === "鬼魅新娘"; }))
      followProb = Math.max(0.5, followProb - TUNING.brideFollowPenalty);
    /* 第十批 A 路：真黑夜板（夜魘專有）隱狼多、好人跟票較散。 */
    if (g.players.some(function (x) { return x.role === "夜魘"; }))
      followProb = Math.max(0.5, followProb - TUNING.darknightFollowPenalty);
    /* 第十一批 A 路：單機械板（機械狼專有）好人跟票較散。 */
    if (g.players.some(function (x) { return x.role === "機械狼"; }))
      followProb = Math.max(0.5, followProb - TUNING.mechFollowPenalty);
    /* 第十二批 A 路：百變狼王（熊專有）好人跟票較散；
       詭術師（專有）好人跟票較齊。只改機率值唔加 RNG。 */
    if (g.players.some(function (x) { return x.role === "熊"; }))
      followProb = Math.max(0.5, followProb - TUNING.bearFollowPenalty);
    if (g.players.some(function (x) { return x.role === "大機"; }) &&
        g.players.some(function (x) { return x.role === "小機"; }))
      followProb = Math.max(0.5, followProb - TUNING.doubleMechFollowPenalty);
    if (g.players.some(function (x) { return x.role === "詭術師"; }))
      followProb = Math.min(0.97, followProb + TUNING.tricksterFollowBonus);
    /* 第六十三批 A 路：狼靈幻境好人跟票較齊。 */
    if (g.board === "12-wolf-spirit")
      followProb = Math.min(0.97, followProb + TUNING.wolfSpiritFollowBonus);
    /* 第十三批 A 路：雙重幻影（幻影侍衞專有）好人跟票較散；
       血月（血月使徒專有）好人跟票較齊。只改機率值唔加 RNG。 */
    if (g.players.some(function (x) { return x.role === "幻影侍衞"; }))
      followProb = Math.max(0.5, followProb - TUNING.phantomFollowPenalty);
    if (g.players.some(function (x) { return x.role === "血月使徒"; }))
      followProb = Math.min(0.97, followProb + TUNING.bloodmoonFollowBonus);
    /* 第十四批 A 路：8標準（專有組合）好人跟票較散；狼父狼女
       （狼父+狼女專有）好人跟票較齊。只改機率值唔加 RNG。 */
    if (isStd8Board(g))
      followProb = Math.max(0.5, followProb - TUNING.std8FollowPenalty);
    if (g.players.some(function (x) { return x.role === "狼父"; }) &&
        g.players.some(function (x) { return x.role === "狼女"; }))
      followProb = Math.min(0.97, followProb + TUNING.wolffamilyFollowBonus);
    /* 第十五批 A 路：8白癡（專有組合）好人跟票較散；狼王攝夢
       （專有組合）好人跟票較齊。只改機率值唔加 RNG。 */
    if (isIdiot8Board(g))
      followProb = Math.max(0.5, followProb - TUNING.idiot8FollowPenalty);
    if (isWolfkingDreamerBoard(g))
      followProb = Math.min(0.97, followProb + TUNING.wkDreamerFollowBonus);
    /* 第十六批 A 路：白狼王板（白狼王專有）好人跟票較齊。 */
    if (g.players.some(function (x) { return x.role === "白狼王"; }))
      followProb = Math.min(0.97, followProb + TUNING.whiteFollowBonus);
    /* 第十六批 A 路：殭屍板（殭屍專有）三方混戰好人跟票較散，
       抵銷上面第三方板通用 +0.07。 */
    if (g.players.some(function (x) { return x.role === "殭屍"; }))
      followProb = Math.max(0.5, followProb - TUNING.zombieFollowPenalty);
    /* 第十七批 A 路：狼美人/尋秦好人跟票較散；夢魘攝夢/綠野/
       超級黑商好人跟票較齊（綠野/超級黑商另有第三方板通用
       +0.07）。只改機率值唔加 RNG，其他板不變。 */
    if (g.players.some(function (x) { return x.role === "狼美人"; }))
      followProb = Math.max(0.5, followProb - TUNING.wolfbeautyFollowPenalty);
    if (g.players.some(function (x) { return x.role === "秦始皇"; }))
      followProb = Math.max(0.5, followProb - TUNING.qinFollowPenalty);
    if (isNightmareBoard(g))
      followProb = Math.min(0.97, followProb + TUNING.nightmareFollowBonus);
    if (g.players.some(function (x) { return x.role === "桃樂斯"; }))
      followProb = Math.min(0.97, followProb + TUNING.ozFollowBonus);
    if (g.players.some(function (x) { return x.role === "超級黑商"; }))
      followProb = Math.min(0.97, followProb + TUNING.supertraderFollowBonus);
    /* 第十八批 A 路：丘比特/黑市商人好人跟票較齊。只改
       機率值唔加 RNG，其他板不變。 */
    if (g.players.some(function (x) { return x.role === "丘比特"; }))
      followProb = Math.min(0.97, followProb + TUNING.cupidFollowBonus);
    if (g.players.some(function (x) { return x.role === "黑市商人"; }))
      followProb = Math.min(0.97, followProb + TUNING.blackmarketFollowBonus);
    /* 第十九批 A 路：魔術師板（專有組合）好人跟票較齊。
       只改機率值唔加 RNG，其他板不變。 */
    if (isMagicianBoard(g))
      followProb = Math.min(0.97, followProb + TUNING.magicianFollowBonus);
    /* 第二十批 A 路：12標準板（專有組合）好人跟票較齊。
       只改機率值唔加 RNG，其他板不變。 */
    if (isStd12Board(g))
      followProb = Math.min(0.97, followProb + TUNING.std12FollowBonus);
    /* 第二十一批 A 路：惡靈騎士/影子（專有）好人跟票較散
       （影子抵銷上面第三方板通用 +0.07）。只改機率值。 */
    if (g.players.some(function (x) { return x.role === "惡靈騎士"; }))
      followProb = Math.max(0.5, followProb - TUNING.nightmareKnightFollowPenalty);
    if (g.players.some(function (x) { return x.role === "影子"; }))
      followProb = Math.max(0.5, followProb - TUNING.shadowFollowPenalty);
    /* 第九十三批 A 路：烏鴉（專有）好人跟票較齊。只改機率值。 */
    if (g.players.some(function (x) { return x.role === "烏鴉"; }))
      followProb = Math.min(0.97, followProb + TUNING.crowFollowBonus);
    /* 第二十二批 A 路：10狼王守衛（專有組合）好人跟票較散。
       只改機率值。 */
    if (isWkGuard10Board(g))
      followProb = Math.max(0.5, followProb - TUNING.wkGuard10FollowPenalty);
    if (focus.seat && !ownGold[focus.seat] && rnd() < followProb) return focus.seat;
    var pool = alive.filter(function (s) { return !trusted[s] && !ownGold[s]; });
    if (!pool.length) pool = alive.filter(function (s) { return !ownGold[s]; });
    if (!pool.length) pool = alive;
    var weights = pool.map(function (s) {
      var w = Math.max(2, 14 + netSuspicion(g, s));
      if (focus.seat === s) w *= focus.strong ? 4 : 2;
      if (g.sheriffTarget === s) w *= 1.8;
      return w;
    });
    var total = weights.reduce(function (a, b) { return a + b; }, 0);
    var r = rnd() * total;
    for (var i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return pool[i]; }
    return pool[pool.length - 1];
  }
  /* 第十二批 A 路：exile hook 改用傳入 rnd（模擬傳 seed RNG，
     納尼亞白貓延遲死/綠野機械人引爆同 seed 可重現；真人局
     day.html 唔傳 rnd，預設 Math.random 行為不變）。唔加新
     RNG 呼叫，hook 唔用 rnd 嘅板 RNG 流同數字不變。 */
  function exileTally(g, votes, rnd) {
    ensureState(g);
    /* ninefix56-B: votes 錯型（null/字串/陣列）當全員棄票，唔 throw */
    if (!votes || typeof votes !== "object" || Array.isArray(votes)) votes = {};
    rnd = rnd || Math.random;
    /* Idempotent：同一日已開票唔重算（王子逆轉重投會先清 lastTally）。 */
    if (g._tallyDay === g.day && g.lastTally) return g.lastTally;
    /* Q2A/Q2bB 焚中狼翌日白天死：發言後、投票前結算，唔投票 */
    var _bw = g.s33 && g.s33.b3 && g.s33.b3.qin && g.s33.b3.qin.burnWolfDeath;
    if (_bw && _bw.day === g.day && player(g, _bw.seat) && player(g, _bw.seat).alive) {
      resolveDeath(g, _bw.seat, "焚書坑儒", rnd, {});
      if (winCheck(g)) {
        g.lastTally = { tally: {}, voters: {}, ranked: [], exiled: 0,
          idiotSaved: false, idiotFlipped: 0, giftSaved: false, abstain: [] };
        g._tallyDay = g.day;
        return g.lastTally;
      }
    }
    if (root.HK33 && root.HK33.exile) root.HK33.exile(g, votes, rnd);
    var tally = {}, voters = {};
    Object.keys(votes).forEach(function (v) {
      var vs = +v, t = Math.floor(+votes[v]) || 0; /* ninefix56-B: 目標只認數字座位，原型名當棄票 */
      /* 死者唔投票、唔做放逐目標；白癡翻牌無投票權 */
      var vp = player(g, vs);
      if (!vp || !vp.alive || vp.idiotFlipped) return;
      if (t && (!player(g, t) || !player(g, t).alive)) t = 0;
      if (!t) { (voters[0] = voters[0] || []).push(vs); return; }
      var w = (vs === g.sheriffSeat) ? 1.5 : 1;
      tally[t] = (tally[t] || 0) + w;
      (voters[t] = voters[t] || []).push(vs);
    });
    // 烏鴉誹謗：次日放逐投票額外 +1 票
    if (g.crowVoteTarget && player(g, g.crowVoteTarget) && player(g, g.crowVoteTarget).alive) { /* ninefix56-B */
      tally[g.crowVoteTarget] = (tally[g.crowVoteTarget] || 0) + 1;
      (voters[g.crowVoteTarget] = voters[g.crowVoteTarget] || []).push("烏鴉");
    }
    var ranked = Object.keys(tally).map(Number).sort(function (a, b) { return tally[b] - tally[a] || a - b; });
    var exiled = 0;
    if (ranked.length === 1) exiled = ranked[0];
    else if (ranked.length > 1 && tally[ranked[0]] > tally[ranked[1]]) exiled = ranked[0];
    /* 殘局平票 PK 防僵局：第 9 日起平票投最高淨懷疑位 */
    else if (ranked.length > 1 && g.day >= 9) {
      var tiedTop = ranked.filter(function (x) { return tally[x] === tally[ranked[0]]; });
      tiedTop.sort(function (a, b) { return netSuspicion(g, b) - netSuspicion(g, a) || a - b; });
      exiled = tiedTop[0];
    }
    if (root.HK33 && root.HK33.exileResult) {
      var _ex = root.HK33.exileResult(g, { tally: tally, voters: voters, ranked: ranked, exiled: exiled, votes: votes }, rnd);
      if (_ex !== undefined && _ex !== null) exiled = _ex;
    }
    var idiotSaved = false, giftSaved = false, idiotFlippedSeat = 0;
    if (exiled && player(g, exiled)) {
      var p = player(g, exiled);
      /* 白癡定案：翻牌唔免死——照樣放逐出局（applyExile 殺），
         只係之後每輪可發言、無投票權。idiotSaved 保留 false 相容舊讀者。 */
      if (p.role === "白癡" && !p.idiotFlipped && !(g.board === "12-wolf-spirit" && g.wolfSpirit && g.wolfSpirit.possessedSeat === p.seat)) { p.idiotFlipped = true; /* ninefix62-D 附身白癡唔翻牌 */
        idiotFlippedSeat = p.seat; addTrust(g, p.seat, 60); }
      else if (g.blackMarketGift && !g.blackMarketGift.used &&
               g.blackMarketGift.item === "免放逐" && g.blackMarketGift.seat === exiled) {
        g.blackMarketGift.used = true; giftSaved = true; exiled = 0;
      }
    }
    g.timeline.push({ kind: "exile", day: g.day, tally: tally, voters: voters, exiled: exiled,
      idiotSaved: idiotSaved, idiotFlipped: idiotFlippedSeat });
    g.lastTally = { tally: tally, voters: voters, ranked: ranked, exiled: exiled,
      idiotSaved: idiotSaved, idiotFlipped: idiotFlippedSeat,
      giftSaved: giftSaved, abstain: voters[0] || [] };
    g._tallyDay = g.day;
    return g.lastTally;
  }
  function applyExile(g, rnd, opts) {
    ensureState(g);
    rnd = rnd || Math.random;
    var t = g.lastTally;
    if (!t || !t.exiled) return null;
    if (g._exileAppliedDay === g.day) return t.exiled; /* 已結算，唔重複死亡/學習 */
    if (!player(g, t.exiled) || !player(g, t.exiled).alive) return null;
    g._exileAppliedDay = g.day;
    var seat = t.exiled;
    var p = player(g, seat);
    // 守墓人資訊：被放逐者陣營（僅守墓人知；bot 抽象為懷疑調整）
    g.gravekeeperInfo.push({ day: g.day, seat: seat, faction: p.faction === "wolf" ? "wolf" : "good" });
    var deaths = resolveDeath(g, seat, "放逐", rnd, opts || {});
    /* ninefix62-D 冰/火狼王被投出局觸發（最後一狼唔觸發） */
    if (g.board === "12-wolf-spirit" && g.wolfSpirit && (p.role === "冰狼王" || p.role === "火狼王")) {
      var _wolvesLeft = g.players.filter(function (x) { return x.alive && isWolf(x.role); }).length;
      if (_wolvesLeft > 0) {
        if (p.role === "冰狼王") g.wolfSpirit.iceSealNight = g.day + 1;
        else g.wolfSpirit.fireExtraNight = g.day + 1;
      }
    }
    g.lastExile = { seat: seat, deaths: deaths,
      shot: deaths.filter(function (s) { return s !== seat; })[0] || 0 };
    // 票型學習：放逐到好人 → 投佢嘅人懷疑+10；放逐到狼 → 投佢嘅人信任+10
    var votersFor = (t.voters[seat] || []).filter(function (v) { return typeof v === "number"; });
    votersFor.forEach(function (v) {
      if (p.faction === "wolf") addTrust(g, v, 20);
      else addSuspicion(g, v, 20);
    });
    // 查驗紀錄學習：邊個跳預言家嘅查殺中/唔中、被放逐嘅跳預言家真假
    g.claims.forEach(function (c) {
      if (c.check === seat && player(g, c.seat).alive) {
        if (p.faction === "wolf") addTrust(g, c.seat, 50);
        else addSuspicion(g, c.seat, 50);
      }
    });
    if (g.claims.some(function (c) { return c.seat === seat; })) {
      claimedSeers(g).forEach(function (cs) {
        if (p.faction === "wolf") addTrust(g, cs, 50);
        else addSuspicion(g, cs, 70);
      });
    }
    deaths.forEach(function (ds) { exposeFakeGodClaim(g, ds); });
    learnFromClaimantFlip(g, seat);
    g.crowVoteTarget = 0;
    return seat;
  }
  // 騎士決鬥：目標係狼 → 狼死並立刻入夜；目標係好人 → 騎士死，繼續發言
  function knightDuel(g, knightSeat, targetSeat, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    var t = player(g, targetSeat);
    var k = player(g, knightSeat);
    if (!t || !t.alive || !k || !k.alive || g.knightUsed) return null;
    g.knightUsed = true;
    /* ninefix62-D 附身騎士撞任何人都死；無警長照可決鬥（Bot 本來無警長門檻，每局一次） */
    var _knightPossessed = g.board === "12-wolf-spirit" && g.wolfSpirit && g.wolfSpirit.possessedSeat === knightSeat;
    if (t.faction === "wolf" && !_knightPossessed) {
      var deaths = resolveDeath(g, targetSeat, "決鬥", rnd);
      learnFromPublicDeaths(g, deaths);
      return { success: true, dead: targetSeat, deaths: deaths, goNight: true };
    }
    var d2 = resolveDeath(g, knightSeat, "決鬥", rnd);
    /* 騎士決鬥死＝目標公開證實唔係狼，好人唔好再投佢 */
    addTrust(g, targetSeat, 70);
    learnFromPublicDeaths(g, d2);
    return { success: false, dead: knightSeat, deaths: d2, goNight: false };
  }
  function botKnightDuel(g, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    var k = byRole(g, "騎士");
    if (!k || g.knightUsed) return null;
    var kFocus = focusTarget(g, k.seat, rnd);
    var top = kFocus.seat || highestSuspicion(g, k.seat, rnd, true);
    if (!top) return null;
    var score = netSuspicion(g, top) + (kFocus.strong ? 30 : 0);
    var prob = score >= 80 ? TUNING.knightDuelCheckProb : (score >= 55 ? TUNING.knightDuelMidProb : 0);
    if (rnd() >= prob) return null;
    return knightDuel(g, k.seat, top, rnd);
  }
  // 白狼王自爆帶人：立即入夜；狼美人唔可以自爆
  function whiteWolfBoom(g, seat, targetSeat, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    var p = player(g, seat);
    if (!p || p.role !== "白狼王" || !p.alive || g.whiteWolfUsed) return null;
    g.whiteWolfUsed = true;
    var deaths = resolveDeath(g, seat, "自爆", rnd);
    if (targetSeat && player(g, targetSeat).alive) {
      resolveDeath(g, targetSeat, "爆死", rnd).forEach(function (s) {
        if (deaths.indexOf(s) === -1) deaths.push(s);
      });
    }
    learnFromPublicDeaths(g, deaths);
    /* 爆走跳身者且翻好人：狼隊唔會爆自己悍跳隊友，公開認證佢係真
       預言家，餘下跳身者即暴露係悍跳（好人之後集火佢）。 */
    if (targetSeat && player(g, targetSeat).faction !== "wolf" &&
        g.claims.some(function (c) { return c.seat === targetSeat; })) {
      if (!g._boomExposed) g._boomExposed = {};
      claimedSeers(g).forEach(function (cs) { g._boomExposed[cs] = 1; });
    }
    return { seat: seat, target: targetSeat || 0, deaths: deaths, goNight: true };
  }
  function botWhiteWolfBoom(g, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    var w = byRole(g, "白狼王");
    if (!w || g.whiteWolfUsed) return null;
    var claimants = claimedSeers(g).filter(function (s) { return s !== g.fakeSeerSeat; });
    var target = claimants.length ? claimants[0] : highestTrust(g, w.seat, rnd);
    if (!target || effectiveFaction(g, player(g, target)) === "wolf") return null;
    // 有跳預言家先值得爆；無目標唔亂爆
    var prob = claimants.length ? TUNING.whiteBoomProb : 0.08;
    if (rnd() >= prob) return null;
    return whiteWolfBoom(g, w.seat, target, rnd);
  }

  /* 狼隊白天自爆（普通狼）：集火線已打中狼隊友（查殺/可信雙跳線），
     普通狼自爆跳過投票直接入夜刀神，保住悍跳/狼王/特殊狼多一晚，
     亦唔俾好人票型學習。之前模擬完全無普通狼自爆，狼隊少咗一個
     基本戰術，3狼5神板（百變狼王）尤其吃虧。狼剩≤2唔爆（爆完
     只剩1狼唔值得），悍跳狼/已悍跳神職嘅狼唔爆。 */
  function botDayBoom(g, rnd) {
    ensureState(g);
    rnd = rnd || Math.random;
    if (g.day < 2) return null;
    var wolvesAlive = alivePlayers(g).filter(function (p) {
      return effectiveFaction(g, p) === "wolf"; });
    if (wolvesAlive.length < 3) return null;
    var focus = focusTarget(g, 0, rnd);
    if (!focus.seat || !focus.strong) return null;
    if (effectiveFaction(g, player(g, focus.seat)) !== "wolf") return null;
    var cands = wolvesAlive.filter(function (p) {
      return p.role === "狼人" && p.seat !== g.fakeSeerSeat && !g.godClaims[p.seat];
    });
    if (!cands.length) return null;
    /* 優先爆非集火位嘅普通狼保隊友；無先爆集火位本身跳過投票 */
    var cand = cands.filter(function (p) { return p.seat !== focus.seat; })[0] || cands[0];
    var _boomProb = g.players.some(function (x) { return x.role === "鬼魅新娘"; })
    ? 0.6 : (g.players.some(function (x) { return x.role === "夜魘"; })
      ? 0.55 : TUNING.dayBoomProb);
  if (rnd() >= _boomProb) return null;
    var deaths;
    if (root.HK33 && root.HK33.dayBoom) {
      var r = root.HK33.dayBoom(g, cand.seat, rnd);
      if (!r) return null;
      deaths = r.deaths || [cand.seat];
    } else {
      deaths = resolveDeath(g, cand.seat, "自爆", rnd);
    }
    learnFromPublicDeaths(g, deaths);
    return { seat: cand.seat, deaths: deaths, goNight: true };
  }

  var SPEAK_LINES = [
    "我係好人，昨晚咩都冇發生，聽落大家發言先。",
    "我覺得要留意吓尋晚嘅票型，唔好亂跟票。",
    "我冇咩視角，過麥先，聽多兩個人講。",
    "呢輪我會跟大隊，唔想亂帶節奏。",
    "我昨晚瞓得好冧，咩都唔知，信大家判斷。",
    "我覺得發言最可疑嗰個未必係狼，冷靜啲先。",
    "我係好人，大家唔好投我，留返票投真狼。",
    "呢局節奏好快，我仲消化緊上一輪嘅發言。"
  ];
  /* 台詞上下文過濾（2026-12-13 修復第2項）：
     第1天未有任何投票，唔可以講昨夜／尋晚票型（連「上一輪」都未有）；
     昨夜有人倒牌，唔可以講「昨晚咩都冇發生」；
     無警長（6人新手場／8人場／警長已出局未移交）唔可以講跟警長。 */
  function speakCtx(g) {
    if (!g || typeof g !== "object") return { day: 99, deaths: [], hasSheriff: true };
    var sh = g.sheriffSeat ? player(g, g.sheriffSeat) : null;
    return {
      day: g.day || 1,
      deaths: (g.lastNight && g.lastNight.deaths) || [],
      hasSheriff: !!(sh && sh.alive)
    };
  }
  function lineAllowed(line, ctx) {
    if (ctx.day <= 1 && /票型|跟票|上一輪/.test(line)) return false;
    if (ctx.deaths.length && /咩都冇發生|乜都冇發生|冇發生|平安夜|無人倒牌/.test(line)) return false;
    if (!ctx.hasSheriff && /警長/.test(line)) return false;
    return true;
  }
  /* Bot 發言台詞：跟場上公開資訊推理（報查驗/金水/表水/點票），
     唔再得一句「開咪講嘢」乾等；無警長唔講警長（lineAllowed 兜底）。 */
  function botSpeakLine(g, rnd, seat) {
    if (typeof g === "function") { rnd = g; g = null; }
    rnd = rnd || Math.random;
    var ctx = speakCtx(g);
    if (g && seat && player(g, seat)) {
      ensureState(g);
      var mine = g.claims.filter(function (c) { return c.day === g.day && c.seat === seat; })[0];
      if (mine && mine.check) return "我跳" + (mine.kind === "psychic" ? "通靈師" : "預言家") +
        "，報 " + mine.check + "號查殺，今日點票出 " + mine.check + "號，唔好分票。";
      if (mine && mine.gold) return "我跳" + (mine.kind === "psychic" ? "通靈師" : "預言家") +
        "，報 " + mine.gold + "號金水，保住佢，今日喺外置位搵狼。";
      var checks = g.claims.filter(function (c) { return c.day === g.day && c.check && player(g, c.check).alive; });
      var golds = g.claims.filter(function (c) { return c.day === g.day && c.gold && player(g, c.gold).alive; });
      var top = highestSuspicion(g, seat, rnd);
      var lines = [];
      if (checks.length) lines.push(checks[0].seat + "號報 " + checks[0].check +
        "號查殺，我表水係好人，今日跟查驗點票出 " + checks[0].check + "號。");
      if (golds.length) lines.push(golds[0].seat + "號報 " + golds[0].gold +
        "號金水，我信呢條查驗線，唔好投金水位。");
      if (ctx.hasSheriff && g.sheriffTarget && player(g, g.sheriffTarget).alive)
        lines.push("我表水好人，跟警長歸票，今日出 " + g.sheriffTarget + "號。");
      if (top && top !== seat) lines.push("我係好人表水，聽落 " + top +
        "號發言最可疑，前後有啲矛盾，我今日傾向投 " + top + "號。");
      if (ctx.deaths.length) lines.push("昨晚 " + ctx.deaths.join("、") +
        "號倒牌，我冇咩視角，先聽查驗同票型，唔好亂投。");
      lines = lines.filter(function (l) { return lineAllowed(l, ctx); });
      if (lines.length) return pick(lines, rnd);
    }
    var pool = SPEAK_LINES.filter(function (l) { return lineAllowed(l, ctx); });
    return pick(pool.length ? pool : SPEAK_LINES, rnd);
  }
  var MY_SPEAK_LINES = [
    "我係好人，尋晚冇咩視角，聽大家講先。",
    "我覺得要睇票型，唔好畀人帶風向。",
    "我跟警長，呢輪我會投最可疑嗰個。"
  ];
  /* 快速語句跟同一套過濾；被濾走嘅位用中性句補返，維持 3 句揀。 */
  var MY_SPEAK_FILL = [
    "我先聽大家發言，唔急住表態。",
    "我留意吓邊個發言前後矛盾。",
    "今日先搵最可疑嗰個，唔好亂投。"
  ];
  function mySpeakLines(g) {
    var ctx = speakCtx(g);
    var out = MY_SPEAK_LINES.filter(function (l) { return lineAllowed(l, ctx); });
    for (var i = 0; out.length < 3 && i < MY_SPEAK_FILL.length; i++) {
      if (lineAllowed(MY_SPEAK_FILL[i], ctx) && out.indexOf(MY_SPEAK_FILL[i]) === -1) out.push(MY_SPEAK_FILL[i]);
    }
    return out;
  }
  function claimLines(g) {
    ensureState(g);
    return g.claims.filter(function (c) { return c.day === g.day; }).map(function (c) {
      if (c.kind === "god") return c.seat + "號跳" + c.role;
      var who = c.seat + "號跳" + (c.kind === "psychic" ? "通靈師" : "預言家");
      if (c.check) return who + "，報 " + c.check + "號查殺";
      if (c.gold) return who + "，報 " + c.gold + "號金水";
      return who;
    });
  }

  function winnerSeats(g) {
    var w = g.winner;
    if (w === "third") {
      var out = [];
      g.players.forEach(function (p) {
        thirdTeam(g, p.seat).forEach(function (x) {
          if (out.indexOf(x) === -1) out.push(x); }); });
      return out.length ? out : (g.lovers || []).slice();
    }
    var roleWin = { zombie: "殭屍", qin: "秦始皇", xiang: "項少龍", revenge: "復仇者" }[w];
    if (roleWin) {
      var rp = g.players.filter(function (x) { return x.role === roleWin; })[0];
      return rp ? [rp.seat] : [];
    }
    return g.players.filter(function (p) {
      return effectiveFaction(g, p) === w; }).map(function (p) { return p.seat; });
  }
  function computeScores(g) {
    var winSide = g.winner;
    var winSeats = winnerSeats(g);
    g.players.forEach(function (p) {
      var s = 0;
      if (winSeats.indexOf(p.seat) !== -1) s += 20; /* G2A 第三方同普通勝利計分 */
      if (p.alive) s += 10;
      if (p.role === "預言家") s += g.seerChecks.filter(function (c) { return c.result === "查殺"; }).length * 5;
      if (p.isMe) s += 8;
      p.score = s;
      p.likes = p.isMe ? (s >= 30 ? 5 : 3) : (p.seat * 7) % 6;
    });
    var mvp = g.players.slice().sort(function (a, b) { return b.score - a.score || a.seat - b.seat; })[0];
    return mvp;
  }
  function buildResult(g) {
    ensureState(g);
    var mvp = computeScores(g);
    var me = player(g, g.mySeat);
    var myWin = winnerSeats(g).indexOf(me.seat) !== -1;
    return { id: g.room + "-" + g.board + "-" + g.day + "-" + g.players.map(function (p) { return p.role + (p.alive ? "1" : "0"); }).join("."),
      ts: Date.now(), mode: "bot", /* ninefix62-D Bot局結算唔派水晶 */ room: g.room, board: g.board, boardName: g.boardName, winner: g.winner,
      /* 覆盤身份只讀 seats：myRole = 自己座位 role，唔讀另一份 g.myRole */
      myRole: me.role, mySeat: me.seat, myScore: me.score, myWin: myWin,
      mvpSeat: mvp.seat, mvpName: mvp.name, mvpRole: mvp.role, mvpScore: mvp.score,
      days: g.day, timeline: g.timeline || [], sheriffSeat: g.sheriffSeat || 0,
      players: g.players.map(function (p) { return { seat: p.seat, name: p.name, role: p.role,
        faction: (isThird(p.role) || p.role === "超級黑商" || p.role === "混子")
          ? p.faction : factionOf(p.role),
        alive: p.alive, isMe: p.isMe, deathReason: p.deathReason,
        score: p.score, likes: p.likes, avatar: p.avatar }; }) };
  }

  function arrayMap(arr) { var m = {}; arr.forEach(function (s) { m[s] = true; }); return m; }
  // ---- 全 bot 模擬（Node 測試用；阿傑都當 bot 玩）----
  function simulateGame(boardId, seed) {
    var rnd = mulberry32(seed || 1);
    var g = createGame(boardId, "", null, { rnd: rnd });
    var guard = 0;
    var pendingSheriff = null; /* 第一爆後翌日退水續選（雙爆吞警徽） */
    while (guard++ < 40) {
      var ch = botNightChoices(g, rnd);
      nightResolve(g, ch, rnd);
      var w = winCheck(g);
      if (w) { g.winner = w; break; }
      // 白天：跳身 → 警長競選（首日）→ 歸票 → 白狼王自爆/騎士決鬥 → 投票
      dayStartClaims(g, rnd);
      var sheriffInterrupted = false;
      if (pendingSheriff && g.sheriffBoom && g.sheriffBoom.pendingWithdraw) {
        /* 翌日退水環節：已公布死者唔再係候選人／選民；昨夜死訊未公布者照續選。
           期間再有狼自爆即第二爆吞徽入夜；無第二爆就警下投票。 */
        var knownDead = {};
        (g.events || []).forEach(function (e) { if (e.day < g.day) knownDead[e.seat] = true; });
        var pCands = pendingSheriff.cands.slice();
        var pWithdrawn = pendingSheriff.withdrawn.slice();
        var pActive0 = pCands.filter(function (s) {
          return pWithdrawn.indexOf(s) === -1 && !knownDead[s] &&
            g.sheriffBoom.boomSeats.indexOf(s) === -1; });
        for (var pi = 0; pi < pActive0.length; pi++) {
          var pSeat = pActive0[pi];
          if (botWolfBoomSheriff(g, pSeat, rnd)) {
            wolfBoom(g, pSeat, rnd);
            g.election.candidates = pCands.slice();
            g.election.withdrawn = pWithdrawn.slice();
            pendingSheriff = null; sheriffInterrupted = true; break;
          }
          if (botSheriffWithdraw(g, pSeat, pActive0.length, rnd)) pWithdrawn.push(pSeat);
        }
        if (!sheriffInterrupted) {
          var pActive = pActive0.filter(function (s) { return pWithdrawn.indexOf(s) === -1; });
          var pVoters = g.players.map(function (p) { return p.seat; })
            .filter(function (s) { return pActive.indexOf(s) === -1 && !knownDead[s]; });
          var pVotes = {};
          pVoters.forEach(function (s) { pVotes[s] = botSheriffVote(g, s, pActive, rnd); });
          var pEl = sheriffElection(g, arrayMap(pActive), pVotes,
            { allowDead: true, withdrawn: pWithdrawn, voterSeats: pVoters });
          pEl.candidates = pCands.slice();
          if (!pEl.winner && pEl.tied && pEl.tied.length > 1) {
            var pPkVotes = {};
            pVoters.filter(function (s) { return pEl.tied.indexOf(s) === -1; })
              .forEach(function (s) { pPkVotes[s] = botSheriffVote(g, s, pEl.tied, rnd); });
            pEl = sheriffElection(g, arrayMap(pEl.tied), pPkVotes,
              { allowDead: true, withdrawn: pWithdrawn, pkRound: 1,
                voterSeats: pVoters.filter(function (s) { return pEl.tied.indexOf(s) === -1; }) });
            pEl.candidates = pCands.slice();
          }
          g.sheriffBoom.pendingWithdraw = false;
          pendingSheriff = null;
          if (g.sheriffSeat && !player(g, g.sheriffSeat).alive) passSheriff(g);
        }
      } else if (g.day === 1 && g.sheriffOn && !g.election) {
        /* 先上警後死訊：首夜死者都可上警/警下投票（allowDead） */
        var raise = {};
        g.players.forEach(function (p) { raise[p.seat] = botRaise(g, p.seat, rnd); });
        var cands = Object.keys(raise).map(Number).filter(function (s) { return raise[s]; });
        /* 警上依序發言（抽象）：可退水；狼自爆係第一爆，唔吞徽，翌日退水續選 */
        var withdrawn = [];
        for (var ci = 0; ci < cands.length; ci++) {
          var cSeat = cands[ci];
          if (botWolfBoomSheriff(g, cSeat, rnd)) {
            wolfBoom(g, cSeat, rnd);
            g.election.candidates = cands.slice();
            g.election.withdrawn = withdrawn.slice();
            pendingSheriff = { cands: cands.slice(), withdrawn: withdrawn.slice() };
            sheriffInterrupted = true; break;
          }
          if (botSheriffWithdraw(g, cSeat, cands.length, rnd)) withdrawn.push(cSeat);
        }
        var active = cands.filter(function (s) { return withdrawn.indexOf(s) === -1; });
        var votes = {};
        if (!sheriffInterrupted) g.players.forEach(function (p) {
          if (active.indexOf(p.seat) !== -1) return;
          votes[p.seat] = botSheriffVote(g, p.seat, active, rnd);
        });
        var el = sheriffInterrupted ? g.election : sheriffElection(g, arrayMap(active), votes,
          { allowDead: true, withdrawn: withdrawn,
            voterSeats: g.players.map(function (p) { return p.seat; })
              .filter(function (s) { return active.indexOf(s) === -1; }) });
        /* 平票 PK 一輪（抽象重投）；再平票無警長 */
        if (!el.winner && el.tied && el.tied.length > 1) {
          var pkVotes = {};
          g.players.forEach(function (p) {
            if (el.tied.indexOf(p.seat) !== -1) return;
            pkVotes[p.seat] = botSheriffVote(g, p.seat, el.tied, rnd);
          });
          el = sheriffElection(g, arrayMap(el.tied), pkVotes,
            { allowDead: true, withdrawn: withdrawn, pkRound: 1,
              voterSeats: g.players.map(function (p) { return p.seat; })
                .filter(function (s) { return el.tied.indexOf(s) === -1; }) });
        }
        /* 首夜死者當選：死訊公布後移交警徽（無合適即落地） */
        if (g.sheriffSeat && !player(g, g.sheriffSeat).alive) passSheriff(g);
      }
      if (sheriffInterrupted) {
        w = winCheck(g);
        if (w) { g.winner = w; break; }
        g.day++; continue; /* 自爆公布死訊後直接入夜 */
      }
      setSheriffTarget(g, rnd);
      var dayBoom = botDayBoom(g, rnd);
      w = winCheck(g);
      if (w) { g.winner = w; break; }
      if (dayBoom) { g.day++; continue; } // 普通狼自爆立即入夜
      var boom = botWhiteWolfBoom(g, rnd);
      w = winCheck(g);
      if (w) { g.winner = w; break; }
      if (boom) { g.day++; continue; } // 自爆立即入夜
      var duel = botKnightDuel(g, rnd);
      w = winCheck(g);
      if (w) { g.winner = w; break; }
      if (duel && duel.goNight) { g.day++; continue; } // 決鬥中狼立刻入夜
      var bv = {};
      aliveSeats(g).forEach(function (s) {
        bv[s] = rnd() < TUNING.abstainProb ? 0 : botVoteTarget(g, s, rnd);
      });
      exileTally(g, bv, rnd);
      applyExile(g, rnd);
      w = winCheck(g);
      if (w) { g.winner = w; break; }
      g.day++;
      if (g.day > 30) break;
    }
    if (!g.winner) g.winner = winCheck(g) || "good";
    g.result = buildResult(g);
    return g;
  }

  var api = { WOLF: WOLF, THIRD: THIRD, DECKS: DECKS, BOARD_NAMES: BOARD_NAMES, BOT_NAMES: BOT_NAMES,
    BOT_AVATARS: BOT_AVATARS, NIGHT_ROLES: NIGHT_ROLES, NIGHT_ORDER: NIGHT_ORDER, ROLE_IDS: ROLE_IDS,
    TUNING: TUNING, SPEAK_LINES: SPEAK_LINES, MY_SPEAK_LINES: MY_SPEAK_LINES,
    isWolf: isWolf, isThird: isThird, isGod: isGod, factionOf: factionOf, hasNightAction: hasNightAction,
    sheriffEnabled: sheriffEnabled, sheriffBoomRule: sheriffBoomRule,
    sheriffBoomEligible: sheriffBoomEligible, NO_SHERIFF_BOOM: NO_SHERIFF_BOOM,
    NO_BOOM: NO_SHERIFF_BOOM, playerCount: playerCount, seatPos: seatPos,
    skillLabel: skillLabel, SKILL_LABELS: SKILL_LABELS,
    roleArt: roleArt, createGame: createGame, ensureState: ensureState,
    alivePlayers: alivePlayers, aliveSeats: aliveSeats, canSpeak: canSpeak, speechSeats: speechSeats, player: player, byRole: byRole,
    effectiveFaction: effectiveFaction, wolfCount: wolfCount, goodCount: goodCount, winCheck: winCheck,
    loversFaction: loversFaction, thirdTeam: thirdTeam, winnerSeats: winnerSeats,
    kill: kill, resolveDeath: resolveDeath, applyPendingShot: applyPendingShot, afterDeath: afterDeath,
    addSuspicion: addSuspicion, addTrust: addTrust, highestSuspicion: highestSuspicion,
    highestTrust: highestTrust, claimedSeers: claimedSeers, dayStartClaims: dayStartClaims,
    setSheriffTarget: setSheriffTarget, claimLines: claimLines,
    botNightChoices: botNightChoices, nightResolve: nightResolve,
    botRaise: botRaise, botSheriffVote: botSheriffVote, sheriffElection: sheriffElection,
    botSheriffWithdraw: botSheriffWithdraw, wolfBoom: wolfBoom, botWolfBoomSheriff: botWolfBoomSheriff,
    passSheriff: passSheriff, onSheriffDeath: onSheriffDeath,
    botVoteTarget: botVoteTarget, exileTally: exileTally, applyExile: applyExile,
    knightDuel: knightDuel, botKnightDuel: botKnightDuel, botDayBoom: botDayBoom,
    whiteWolfBoom: whiteWolfBoom, botWhiteWolfBoom: botWhiteWolfBoom, botSpeakLine: botSpeakLine, mySpeakLines: mySpeakLines,
    computeScores: computeScores, buildResult: buildResult, simulateGame: simulateGame,
    shuffle: shuffle, mulberry32: mulberry32 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HKGame = api;
})(typeof window !== "undefined" ? window : globalThis);

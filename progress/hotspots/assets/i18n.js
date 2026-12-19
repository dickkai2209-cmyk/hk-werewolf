/* HK狼人殺 — 顯示語言 繁體中文 / 簡體中文 / English (2026-12-15 Leung)
   存 hk-ui-lang: zh-HK(預設繁) / zh-CN(簡) / en(英)。
   簡體:全站常用字繁->簡轉換表 + 粵語詞書面化;英文:核心介面詞彙字典(長詞優先)。
   原文存 WeakMap,切換可即時來回唔使 reload;MutationObserver 跟動態內容。
   圖片內烘字(牌匾/卡圖)唔會變,屬素材限制。 */
(function(){
"use strict";
if(window.HKI18n) return;
var KEY="hk-ui-lang";
function norm(v){ return v==="zh-CN"||v==="en" ? v : "zh-HK"; }
var lang="zh-HK";
try{ lang=norm(localStorage.getItem(KEY)); }catch(e){}
try{ var q=new URLSearchParams(location.search).get("uilang"); if(q){ lang=norm(q); localStorage.setItem(KEY,lang); } }catch(e){}
var SC={"並": "并", "乾": "干", "亂": "乱", "亞": "亚", "佈": "布", "佔": "占", "併": "并", "來": "来", "侶": "侣", "係": "系", "個": "个", "們": "们", "側": "侧", "偵": "侦", "偽": "伪", "傑": "杰", "備": "备", "傳": "传", "傷": "伤", "僅": "仅", "僕": "仆", "價": "价", "償": "偿", "優": "优", "儲": "储", "兌": "兑", "兒": "儿", "內": "内", "兩": "两", "冊": "册", "冪": "幂", "凍": "冻", "別": "别", "刪": "删", "則": "则", "剛": "刚", "創": "创", "劃": "划", "劇": "剧", "劍": "剑", "動": "动", "務": "务", "勝": "胜", "勢": "势", "勵": "励", "勻": "匀", "匯": "汇", "區": "区", "協": "协", "參": "参", "叢": "丛", "員": "员", "問": "问", "啟": "启", "喚": "唤", "喪": "丧", "單": "单", "嗎": "吗", "嗰": "𠮶", "嗶": "哔", "嘗": "尝", "嘯": "啸", "噓": "嘘", "噹": "当", "嚴": "严", "國": "国", "圍": "围", "園": "园", "圓": "圆", "圖": "图", "團": "团", "執": "执", "報": "报", "場": "场", "塊": "块", "塵": "尘", "墊": "垫", "壇": "坛", "壓": "压", "壞": "坏", "夠": "够", "夢": "梦", "夥": "伙", "夾": "夹", "奪": "夺", "娛": "娱", "婦": "妇", "孫": "孙", "學": "学", "宮": "宫", "實": "实", "寧": "宁", "審": "审", "寫": "写", "寬": "宽", "寵": "宠", "寶": "宝", "將": "将", "專": "专", "尋": "寻", "對": "对", "導": "导", "屍": "尸", "層": "层", "屬": "属", "師": "师", "帳": "帐", "帶": "带", "幀": "帧", "幣": "币", "幫": "帮", "幾": "几", "庫": "库", "廢": "废", "廣": "广", "廳": "厅", "張": "张", "強": "强", "彈": "弹", "彎": "弯", "後": "后", "徑": "径", "從": "从", "復": "复", "徹": "彻", "惡": "恶", "愛": "爱", "態": "态", "慣": "惯", "慳": "悭", "慶": "庆", "憑": "凭", "憶": "忆", "應": "应", "懶": "懒", "懷": "怀", "懸": "悬", "懼": "惧", "戀": "恋", "戰": "战", "戲": "戏", "戶": "户", "拋": "抛", "捲": "卷", "掃": "扫", "掛": "挂", "採": "采", "揀": "拣", "換": "换", "損": "损", "搖": "摇", "搵": "揾", "搶": "抢", "摺": "折", "撐": "撑", "撳": "揿", "擁": "拥", "擇": "择", "擊": "击", "擋": "挡", "據": "据", "擠": "挤", "擬": "拟", "擲": "掷", "擴": "扩", "擺": "摆", "擾": "扰", "攔": "拦", "攜": "携", "攝": "摄", "攬": "揽", "敗": "败", "敵": "敌", "數": "数", "斬": "斩", "斷": "断", "於": "于", "時": "时", "暈": "晕", "暫": "暂", "曉": "晓", "曬": "晒", "書": "书", "會": "会", "東": "东", "條": "条", "棄": "弃", "業": "业", "極": "极", "榮": "荣", "構": "构", "槍": "枪", "樂": "乐", "標": "标", "樣": "样", "樹": "树", "橋": "桥", "機": "机", "橢": "椭", "橫": "横", "檔": "档", "檢": "检", "櫻": "樱", "欄": "栏", "權": "权", "歡": "欢", "歷": "历", "歸": "归", "殘": "残", "殭": "僵", "殺": "杀", "殼": "壳", "毀": "毁", "氣": "气", "決": "决", "沒": "没", "況": "况", "洩": "泄", "淨": "净", "淺": "浅", "減": "减", "渦": "涡", "測": "测", "湊": "凑", "準": "准", "溫": "温", "滅": "灭", "滲": "渗", "滾": "滚", "滿": "满", "漸": "渐", "潑": "泼", "潛": "潜", "濛": "蒙", "濟": "济", "濱": "滨", "濾": "滤", "瀏": "浏", "瀕": "濒", "灑": "洒", "灣": "湾", "災": "灾", "為": "为", "烏": "乌", "無": "无", "熱": "热", "燈": "灯", "營": "营", "燼": "烬", "爍": "烁", "爭": "争", "爾": "尔", "牽": "牵", "犧": "牺", "狀": "状", "猶": "犹", "獄": "狱", "獅": "狮", "獎": "奖", "獨": "独", "獲": "获", "獵": "猎", "獸": "兽", "獻": "献", "現": "现", "環": "环", "產": "产", "畫": "画", "異": "异", "當": "当", "疊": "叠", "瘋": "疯", "癒": "愈", "癡": "痴", "發": "发", "盃": "杯", "盜": "盗", "監": "监", "盤": "盘", "睜": "睁", "矇": "蒙", "確": "确", "碼": "码", "磚": "砖", "礎": "础", "礙": "碍", "禦": "御", "禮": "礼", "種": "种", "稱": "称", "積": "积", "窩": "窝", "窺": "窥", "競": "竞", "筆": "笔", "節": "节", "範": "范", "築": "筑", "篩": "筛", "簡": "简", "簽": "签", "籠": "笼", "籤": "签", "粵": "粤", "糧": "粮", "紀": "纪", "約": "约", "紅": "红", "紋": "纹", "納": "纳", "純": "纯", "紙": "纸", "級": "级", "細": "细", "紳": "绅", "紹": "绍", "終": "终", "組": "组", "結": "结", "絕": "绝", "絡": "络", "給": "给", "絨": "绒", "統": "统", "絲": "丝", "綁": "绑", "經": "经", "綠": "绿", "綫": "线", "維": "维", "網": "网", "綴": "缀", "緊": "紧", "緋": "绯", "線": "线", "緣": "缘", "編": "编", "緩": "缓", "緻": "致", "縫": "缝", "縮": "缩", "總": "总", "績": "绩", "繪": "绘", "繼": "继", "續": "续", "罵": "骂", "羅": "罗", "義": "义", "習": "习", "聖": "圣", "聯": "联", "聲": "声", "職": "职", "聽": "听", "脫": "脱", "腦": "脑", "腳": "脚", "膠": "胶", "臥": "卧", "臨": "临", "與": "与", "舉": "举", "舊": "旧", "茲": "兹", "華": "华", "萬": "万", "蓋": "盖", "薔": "蔷", "薦": "荐", "藍": "蓝", "藥": "药", "蘋": "苹", "處": "处", "虛": "虚", "號": "号", "蝕": "蚀", "螢": "萤", "蠱": "蛊", "術": "术", "衛": "卫", "衝": "冲", "裏": "里", "補": "补", "裝": "装", "裡": "里", "製": "制", "複": "复", "襯": "衬", "襲": "袭", "見": "见", "規": "规", "覓": "觅", "視": "视", "親": "亲", "覺": "觉", "覽": "览", "觀": "观", "觸": "触", "訂": "订", "計": "计", "訊": "讯", "討": "讨", "記": "记", "訪": "访", "設": "设", "訴": "诉", "註": "注", "評": "评", "詛": "诅", "詞": "词", "詠": "咏", "詢": "询", "試": "试", "詩": "诗", "詭": "诡", "話": "话", "該": "该", "詳": "详", "認": "认", "誕": "诞", "語": "语", "誠": "诚", "誤": "误", "說": "说", "誰": "谁", "誹": "诽", "調": "调", "請": "请", "論": "论", "諗": "谂", "諧": "谐", "諸": "诸", "謀": "谋", "謗": "谤", "講": "讲", "謝": "谢", "證": "证", "識": "识", "議": "议", "護": "护", "譽": "誉", "讀": "读", "變": "变", "讓": "让", "讚": "赞", "豎": "竖", "貓": "猫", "貝": "贝", "負": "负", "財": "财", "貢": "贡", "貨": "货", "貫": "贯", "責": "责", "貴": "贵", "買": "买", "費": "费", "貼": "贴", "資": "资", "賊": "贼", "賜": "赐", "質": "质", "賬": "账", "賭": "赌", "賴": "赖", "賺": "赚", "購": "购", "賽": "赛", "贈": "赠", "贏": "赢", "贖": "赎", "趕": "赶", "趙": "赵", "蹟": "迹", "蹤": "踪", "躍": "跃", "軍": "军", "軒": "轩", "軟": "软", "軸": "轴", "較": "较", "載": "载", "輕": "轻", "輪": "轮", "輯": "辑", "輸": "输", "轉": "转", "轟": "轰", "迴": "回", "這": "这", "連": "连", "週": "周", "進": "进", "遊": "游", "運": "运", "過": "过", "達": "达", "違": "违", "遙": "遥", "遞": "递", "遠": "远", "適": "适", "遲": "迟", "遷": "迁", "選": "选", "遺": "遗", "還": "还", "邊": "边", "邏": "逻", "郵": "邮", "鄰": "邻", "釋": "释", "釘": "钉", "針": "针", "鈕": "钮", "鈴": "铃", "鉤": "钩", "銀": "银", "銅": "铜", "銜": "衔", "銳": "锐", "銷": "销", "鋪": "铺", "錄": "录", "錢": "钱", "錨": "锚", "錯": "错", "錶": "表", "鍵": "键", "鍾": "钟", "鎖": "锁", "鏈": "链", "鏗": "铿", "鏘": "锵", "鏡": "镜", "鐘": "钟", "鐵": "铁", "鑑": "鉴", "鑽": "钻", "長": "长", "門": "门", "閃": "闪", "閉": "闭", "開": "开", "閒": "闲", "間": "间", "閱": "阅", "闊": "阔", "關": "关", "陣": "阵", "陰": "阴", "陸": "陆", "陽": "阳", "隊": "队", "階": "阶", "際": "际", "隨": "随", "險": "险", "隱": "隐", "隻": "只", "雖": "虽", "雙": "双", "雞": "鸡", "離": "离", "雲": "云", "電": "电", "霧": "雾", "靈": "灵", "靚": "靓", "靜": "静", "響": "响", "頁": "页", "頂": "顶", "項": "项", "順": "顺", "須": "须", "預": "预", "頒": "颁", "領": "领", "頭": "头", "頻": "频", "題": "题", "額": "额", "顏": "颜", "願": "愿", "顛": "颠", "類": "类", "顯": "显", "風": "风", "飛": "飞", "飲": "饮", "飽": "饱", "飾": "饰", "餅": "饼", "養": "养", "餘": "余", "餡": "馅", "餵": "喂", "饋": "馈", "馬": "马", "馴": "驯", "駁": "驳", "駐": "驻", "騎": "骑", "騙": "骗", "騰": "腾", "騷": "骚", "驅": "驱", "驗": "验", "驟": "骤", "髏": "髅", "體": "体", "髮": "发", "鬆": "松", "鬥": "斗", "魘": "魇", "鳥": "鸟", "鳴": "鸣", "鴉": "鸦", "鴿": "鸽", "鵝": "鹅", "鷹": "鹰", "麗": "丽", "麥": "麦", "麼": "么", "黃": "黄", "點": "点", "齊": "齐", "齒": "齿", "龍": "龙", "龕": "龛"};
var SC_PHRASE=[["唔好","不要"],["唔使","不用"],["唔會","不会"],["唔係","不是"],["唔知","不知道"],["唔該","谢谢"],["冇有","没有"],["冇","没有"],["嘅","的"],["咗","了"],["係","是"],["俾","给"],["撳","按"],["睇","看"],["邊度","哪里"],["邊個","哪个"],["乜嘢","什么"],["點樣","怎样"],["而家","现在"],["今日","今天"],["聽日","明天"],["琴日","昨天"],["一齊","一起"],["鍾意","喜欢"],["返嚟","回来"],["入嚟","进来"],["出嚟","出来"],["嚟","来"],["唔","不"],["啲","些"],["咁","这么"],["仲","还"],["先至","才"],["即刻","立刻"],["快啲","快点"],["慢慢嚟","慢慢来"]];
var EN={"可玩":"Playable","詳情":"Details","即將開放":"Coming Soon","重試":"Retry","重置":"Reset","未連到":"Not connected to","連唔到":"Cannot connect to","練習房":"Practice Room","空位":"Empty Seat","單機":"Solo","聯機":"Online","預設造型":"Default Look","旅行手帳":"Travel Journal","盲盒抽寵":"Pet Blind Box","申請":"Requests","紀錄":"Records","天梯":"Ladder","未上榜":"Unranked","本月":"This Month","聊天":"Chat","一鍵領取":"Claim All","歡迎來到":"Welcome to","神職":"God Roles","中立":"Neutral","第三方":"Third Party","超級":"Super","補滿":"Fill","招財柴犬":"Fortune Shiba","阿傑":"Ajie","紫晶碎":"Amethyst Shards","雙倍卡":"Double Card","抽獎券":"Draw Ticket","限時板入口":"Limited Board","活動暫未開放":"Event not open yet","暫無倒數":"No countdown yet","資料":"Data","載入緊":"Loading","暫時讀唔到":"Cannot load for now","唔會顯示假數據":"No fake data will be shown","探訪":"Visit","全站生效":"Applies Site-wide","暫無對局紀錄":"No match records yet","總對局數據":"Overall Stats","近期對局":"Recent Matches","建議":"Recommended","歲或以上":"years old or above","未成年請先徵得家長同意":"Minors please get parental consent first","盲盒":"Blind Box","抽寵":"Pet Draw","排名":"Rankings","策略對抗":"Strategy","休閒組局":"Relaxed Games","基礎規則":"Basic Rules","進階場":"Advanced","娛樂場":"Casual","新手場":"Beginner","香港狼人殺": "HK Werewolf", "狼人殺": "Werewolf", "首頁": "Home", "角色": "Roles", "板子": "Boards", "好友": "Friends", "我的": "Me", "商城": "Shop", "任務": "Tasks", "觀戰": "Spectate", "訊息": "Messages", "公會": "Guild", "排行榜": "Rankings", "小遊戲": "Mini Games", "萌寵": "Pets", "寵物": "Pet", "設定": "Settings", "系統設定": "Settings", "規則": "Rules", "規則手冊": "Rulebook", "返回": "Back", "取消": "Cancel", "確認": "Confirm", "確定": "OK", "關閉": "Off", "儲存": "Save", "購買": "Buy", "已購買": "Owned", "已擁有": "Owned", "使用中": "Equipped", "裝備": "Equip", "前往商城": "Go to Shop", "水晶": "Crystals", "金幣": "Coins", "幣": "Coins", "迴避卡": "Dodge Card", "身份迴避卡": "Identity Dodge Card", "開房": "Create Room", "跟房": "Join Room", "開房 / 跟房": "Create / Join", "建立房間": "Create Room", "加入房間": "Join Room", "快速配對": "Quick Match", "開始遊戲": "Start Game", "邀請好友": "Invite Friends", "邀請": "Invite", "房號": "Room Code", "房間": "Room", "房間密碼": "Room Password", "密碼": "Password", "公開": "Public", "密碼私房": "Private (Password)", "離開": "Leave", "結束房間": "End Room", "更換板子": "Change Board", "查看規則": "View Rules", "準備": "Ready", "已準備": "Ready", "未準備": "Not Ready", "等待開局": "Waiting to Start", "等待": "Waiting", "玩家": "Player", "房主": "Host", "觀戰者": "Spectator", "新手局": "Beginner", "新手": "Beginner", "娛樂": "Casual", "進階": "Advanced", "基本板": "Standard Boards", "特別板子": "Special Boards", "第三方板子": "Third-Party Boards", "板子配置": "Board Setup", "遊戲板子": "Game Board", "房間權限": "Room Access", "發言模式": "Speech Mode", "輪流發言": "Turn-Based Speech", "自由麥": "Open Mic", "語音麥克風": "Microphone", "開麥聊天": "Voice Chat", "過咪": "Pass Mic", "按住發言": "Hold to Talk", "發言中": "Speaking", "發言": "Speak", "投票": "Vote", "贊成": "Approve", "反對": "Reject", "棄票": "Abstain", "警長": "Sheriff", "上警": "Run for Sheriff", "警下": "Not Running", "退水": "Withdraw", "競選": "Election", "放逐": "Exile", "黑夜": "Night", "白天": "Day", "天亮了": "Dawn", "請閉眼": "Close Your Eyes", "請睜眼": "Open Your Eyes", "等待中": "Waiting", "身份": "Identity", "底牌": "Identity Card", "我的身份": "My Identity", "技能": "Skill", "陣營": "Faction", "狼人陣營": "Werewolf Team", "神職陣營": "God Roles", "平民陣營": "Villagers", "中立陣營": "Neutral", "第三方陣營": "Third Party", "狼人": "Werewolf", "平民": "Villager", "預言家": "Seer", "女巫": "Witch", "獵人": "Hunter", "守衛": "Guard", "騎士": "Knight", "白痴": "Idiot", "狼王": "Wolf King", "白狼王": "White Wolf King", "狼美人": "Wolf Beauty", "攝夢人": "Dreamer", "丘比特": "Cupid", "守墓人": "Gravekeeper", "石像鬼": "Gargoyle", "惡靈騎士": "Evil Knight", "烏鴉": "Crow", "黑市商人": "Black Market Dealer", "魔術師": "Magician", "混血兒": "Mixed Blood", "獵魔人": "Demon Hunter", "典獄長": "Warden", "狼父": "Wolf Father", "狼女": "Wolf Daughter", "勝利": "Victory", "失敗": "Failed", "結算": "Results", "覆盤": "Review", "戰績": "Record", "總場次": "Games", "勝率": "Win Rate", "最高連勝": "Best Streak", "信譽分": "Reputation", "等級": "Level", "經驗": "EXP", "稱號": "Title", "成就": "Achievements", "每日任務": "Daily Tasks", "每週任務": "Weekly Tasks", "簽到": "Check-in", "領取": "Claim", "已領取": "Claimed", "獎勵": "Reward", "今日獎勵": "Today's Rewards", "保底進度": "Pity Progress", "保底": "Pity", "扭蛋": "Gacha", "抽蛋": "Draw", "十連抽": "10x Draw", "單抽": "Single Draw", "抽卡": "Draw", "星願": "Star Wish", "萌寵小窩": "Pet Nest", "寵物圖鑑": "Pet Codex", "圖鑑": "Codex", "出戰萌寵": "Deployed Pet", "出戰": "Deploy", "派遣": "Dispatch", "突破": "Breakthrough", "餵食": "Feed", "親密度": "Intimacy", "收集": "Collection", "已收集": "Collected", "未收集": "Not Collected", "稀有度": "Rarity", "頭像框": "Avatar Frame", "頭像": "Avatar", "場景": "Scene", "特效": "Effect", "卡背": "Card Back", "人物": "Characters", "更換人物": "Change Character", "更換": "Change", "個人檔案": "Profile", "個人形象": "Appearance", "更換個人形象": "Change Appearance", "名字": "Name", "改名": "Rename", "帳號": "Account", "登入": "Log In", "登出": "Log Out", "登出帳號": "Log Out", "註冊": "Sign Up", "遊客": "Guest", "綁定": "Link", "帳號狀態": "Account Status", "帳號綁定": "Account Linking", "雲端存檔": "Cloud Save", "立即同步": "Sync Now", "上次同步": "Last Sync", "未同步": "Not Synced", "伺服器狀態": "Server Status", "伺服器位址": "Server Address", "伺服器": "Server", "檢查中": "Checking", "讀取中": "Loading", "載入中": "Loading", "計算中": "Calculating", "背景音樂": "Background Music", "遊戲音效": "Sound Effects", "音效": "Sound", "法官語音": "Judge Voice", "法官語音語言": "Judge Voice Language", "廣東話": "Cantonese", "普通話": "Mandarin", "英文": "English", "震動提示": "Vibration", "震動": "Vibration", "語音降噪": "Noise Reduction", "語音轉文字": "Speech to Text", "介面語言": "Display Language", "顯示語言": "Display Language", "繁體中文": "Traditional Chinese", "簡體中文": "Simplified Chinese", "場景日夜": "Scene Day/Night", "跟隨香港時間": "Follow HK Time", "強制白天": "Force Day", "強制黑夜": "Force Night", "開局推送通知": "Game Notifications", "清除快取": "Clear Cache", "服務條款與私隱政策": "Terms & Privacy", "服務條款": "Terms", "私隱政策": "Privacy Policy", "查看": "View", "客服支援": "Support", "測試版全開放": "Test Build: All Unlocked", "測試版": "Test Build", "全開放": "All Unlocked", "音量": "Volume", "開啟": "On", "已開啟": "On", "已關閉": "Off", "全部": "All", "搜尋": "Search", "加入": "Join", "建立新公會": "Create Guild", "尋找公會": "Find Guild", "未加入公會": "Not in a Guild", "公會頻道": "Guild Channel", "玩家聊天": "Player Chat", "系統郵件": "System Mail", "郵件": "Mail", "未讀": "Unread", "發送": "Send", "輸入訊息": "Type a message", "在線": "Online", "離線": "Offline", "重連中": "Reconnecting", "連線中斷": "Disconnected", "已重新連線": "Reconnected", "推薦房間": "Recommended Rooms", "房間大廳": "Room Lobby", "本機 Bot 房": "Local Bot Room", "真人房": "Real Room", "請耐心等待其他玩家準備或加入": "Waiting for other players to ready up or join", "複製密碼": "Copy Password", "複製邀局連結": "Copy Invite Link", "複製": "Copy", "已複製": "Copied", "分享": "Share", "下載": "Download", "確認準備 · 進入黑夜": "Ready · Enter Night", "進入黑夜": "Enter Night", "進入白天": "Enter Day", "抽取底牌": "Draw Identity", "開局準備": "Game Setup", "點擊翻開底牌": "Tap to Reveal", "我知道了": "Got It", "撳任何位置跳過": "Tap anywhere to skip", "好友列表": "Friends", "添加好友": "Add Friend", "加好友": "Add Friend", "已是好友": "Friends", "申請已送出": "Request Sent", "黑名單": "Blocklist", "封鎖": "Block", "舉報": "Report", "狼王大話骰": "Wolf Liar's Dice", "萌寵維港賽跑": "Pet Harbour Race", "塔羅記憶翻牌": "Tarot Memory", "誰是臥底": "Who's the Spy", "開新局": "New Game", "贈送": "Gift", "儲值": "Top Up", "月卡": "Monthly Pass", "首充": "First Top-Up", "免費": "Free", "價格": "Price", "數量": "Quantity", "剩餘": "Remaining", "擁有": "Owned", "未擁有": "Not Owned", "解鎖": "Unlock", "未解鎖": "Locked", "已解鎖": "Unlocked", "第": "Round ", "日": "Day", "夜": "Night", "號": "#", "人": " players", "局": "game", "次": "times", "分鐘": "min", "秒": "s", "死訊": "Deaths", "平安夜": "Peaceful Night", "被放逐": "Exiled", "票形": "Votes", "對局記錄": "Game Record", "警徽移交": "Badge Transfer", "撕毀警徽": "Tear Badge", "當選警長": "Elected Sheriff", "沒有警長": "No Sheriff", "查驗": "Check", "好人": "Good", "壞人": "Evil", "解藥": "Antidote", "毒藥": "Poison", "救人": "Save", "毒人": "Poison", "守護": "Protect", "開槍": "Shoot", "自爆": "Self-Destruct", "決鬥": "Duel", "翻牌": "Flip", "遺言": "Last Words", "總結": "Summary", "繼續": "Continue", "下一步": "Next", "上一步": "Back", "完成": "Done", "成功": "Success", "錯誤": "Error", "提示": "Notice", "警告": "Warning", "注意": "Note", "請選擇": "Please select", "請輸入": "Please enter", "輸入房號": "Enter room code", "輸入房號跟房": "Enter code to join", "血月伯爵": "Blood Moon Earl", "星辰占卜師": "Star Astrologer", "霓虹夜行者": "Neon Nightwalker", "緋紅女武神": "Crimson Valkyrie", "銀翼審判官": "Silverwing Judge", "翡翠蝶姬": "Jade Butterfly", "幽藍魔導士": "Azure Mage", "黑玫瑰大小姐": "Black Rose Lady", "機械狼獵手": "Mech Wolf Hunter", "月見巫女": "Moon Shrine Maiden", "阿傑": "Ajie", "維多利亞港": "Victoria Harbour", "維港": "Harbour", "旺角": "Mong Kok", "京都": "Kyoto", "富士山": "Mt. Fuji", "九份": "Jiufen", "台北": "Taipei", "山頂": "The Peak", "星夜維港卡背": "Starry Harbour Card Back", "狼王金冠框": "Wolf King Crown Frame", "血月登場特效": "Blood Moon Entrance", "狼王守衛": "Wolf King & Guard", "預女獵": "Seer Witch Hunter", "標準": "Standard", "歡樂局": "Fun Game", "娛樂局": "Casual Game", "權限": "Access", "系統": "System", "本機": "Local", "真人": "Real Players", "未接伺服器": "Server not connected", "真人伺服器未開通": "Real-player server not yet open", "改用本機 Bot": "Use Local Bot", "跟房頁面": "Join page", "今日": "Today", "每日": "Daily", "每週": "Weekly", "每月": "Monthly", "賽季": "Season", "段位": "Rank", "積分": "Points", "見習市民": "Trainee Citizen", "旺角偵探": "Mong Kok Detective", "尖沙咀獵人": "TST Hunter", "中環審判官": "Central Judge", "維港狼王": "Harbour Wolf King", "我的任務": "My Tasks", "前往": "Go", "進行中": "In Progress", "已完成": "Completed", "未完成": "Incomplete", "進度": "Progress", "目標": "Goal", "條件": "Requirement", "說明": "Description", "介紹": "Intro", "功能": "Ability", "官方卡": "Official Card", "卡片": "Card", "大廳": "Lobby", "主頁": "Home", "開始": "Start", "結束": "End", "暫停": "Pause", "恢復": "Resume", "重新開始": "Restart", "再來一局": "Play Again", "返回首頁": "Back to Home", "返回大廳": "Back to Lobby", "離開房間": "Leave Room", "解散房間": "Disband Room", "踢出": "Kick", "移除": "Remove", "刪除": "Delete", "編輯": "Edit", "新增": "Add", "刷新": "Refresh", "重新整理": "Refresh", "更新": "Update", "版本": "Version", "關於": "About", "幫助": "Help", "教學": "Tutorial", "新手教學": "Tutorial", "客服": "Support", "聯絡我們": "Contact Us", "意見反饋": "Feedback", "公告": "Announcements", "活動": "Events", "限時": "Limited Time", "限定": "Limited", "熱門": "Popular", "推薦": "Recommended", "最新": "New", "精選": "Featured", "道具": "Items", "禮包": "Pack", "寶箱": "Chest", "鑰匙": "Key", "碎片": "Shards", "材料": "Materials", "經驗值": "EXP", "體力": "Energy", "精力": "Energy", "幸運": "Luck", "暴擊": "Critical", "防禦": "Defense", "攻擊": "Attack", "生命": "HP", "魔法": "MP", "速度": "Speed", "力量": "Power", "智慧": "Wisdom", "魅力": "Charisma"};
var EN_KEYS=Object.keys(EN).sort(function(a,b){return b.length-a.length;});
function toSC(s){
  for(var i=0;i<SC_PHRASE.length;i++) s=s.split(SC_PHRASE[i][0]).join(SC_PHRASE[i][1]);
  var out="";
  for(var j=0;j<s.length;j++){ var c=s[j]; out+=SC[c]||c; }
  return out;
}
function toEN(s){
  for(var i=0;i<EN_KEYS.length;i++){ var k=EN_KEYS[i]; if(s.indexOf(k)>=0) s=s.split(k).join(EN[k]); }
  return s;
}
function tr(s){
  if(!s||lang==="zh-HK") return s;
  return lang==="zh-CN" ? toSC(s) : toEN(s);
}
var origText=new WeakMap(), origAttr=new WeakMap(), applying=false;
function skipNode(n){
  var p=n.parentNode;
  while(p&&p.nodeType===1){
    var t=p.tagName;
    if(t==="SCRIPT"||t==="STYLE"||t==="TEXTAREA"||t==="CODE") return true;
    if(p.hasAttribute&&p.hasAttribute("data-no-i18n")) return true;
    p=p.parentNode;
  }
  return false;
}
function doText(n){
  if(skipNode(n)) return;
  var cur=n.nodeValue;
  if(!cur||!/[\u4e00-\u9fff]/.test(cur)&&!origText.has(n)) return;
  var orig=origText.get(n);
  if(orig===undefined){ orig=cur; origText.set(n,orig); }
  else if(cur!==tr(orig)){ orig=cur; origText.set(n,orig); }
  var next=tr(orig);
  if(next!==cur) n.nodeValue=next;
}
var ATTRS=["placeholder","title","aria-label","alt"];
function doAttrs(el){
  if(!el.getAttribute||el.hasAttribute("data-no-i18n")) return;
  var store=origAttr.get(el); if(!store){ store={}; origAttr.set(el,store); }
  ATTRS.forEach(function(a){
    var cur=el.getAttribute(a); if(cur==null) return;
    if(store[a]===undefined){ if(!/[\u4e00-\u9fff]/.test(cur)) return; store[a]=cur; }
    else if(cur!==tr(store[a])) store[a]=cur;
    var next=tr(store[a]);
    if(next!==cur) el.setAttribute(a,next);
  });
}
function apply(root){
  if(applying) return; applying=true;
  try{
    document.documentElement.lang = lang==="en"?"en":lang;
    if(document.title){
      if(!apply._t) apply._t=document.title;
      else if(document.title!==tr(apply._t)) apply._t=document.title;
      document.title=tr(apply._t);
    }
    root=root||document.body; if(!root){ return; }
    var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    var nodes=[],n;
    while((n=w.nextNode())) nodes.push(n);
    nodes.forEach(doText);
    if(root.querySelectorAll) root.querySelectorAll("[placeholder],[title],[aria-label],[alt]").forEach(doAttrs);
    if(root.nodeType===1) doAttrs(root);
  }finally{ applying=false; }
}
var obs=null;
function watch(){
  if(obs||!window.MutationObserver||!document.body) return;
  obs=new MutationObserver(function(muts){
    if(applying||lang==="zh-HK") return;
    muts.forEach(function(m){
      if(m.type==="characterData") { applying=true; try{doText(m.target);}finally{applying=false;} }
      else m.addedNodes.forEach(function(nd){
        if(nd.nodeType===3){ applying=true; try{doText(nd);}finally{applying=false;} }
        else if(nd.nodeType===1) apply(nd);
      });
    });
  });
  obs.observe(document.body,{childList:true,subtree:true,characterData:true});
}
function set(v){
  lang=norm(v);
  try{ localStorage.setItem(KEY,lang); }catch(e){}
  apply(); watch();
  try{ window.dispatchEvent(new CustomEvent("hk-lang-change",{detail:{lang:lang}})); }catch(e){}
  return lang;
}
window.HKI18n={get:function(){return lang;},set:set,t:tr,apply:apply,
  names:{"zh-HK":"繁體中文","zh-CN":"简体中文",en:"English"}};
function init(){ apply(); watch(); try{ window.dispatchEvent(new CustomEvent("hk-lang-change",{detail:{lang:lang}})); }catch(e){} }
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",init);
else init();
window.addEventListener("storage",function(e){ if(e.key===KEY){ lang=norm(e.newValue); apply(); watch(); } });
})();

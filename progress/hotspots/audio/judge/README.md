# 法官錄音 audio/judge/

廣東話真人法官 30 句錄音放呢度。台詞原文同觸發時機見
`phase1-pack/02_工程與錄音規格書/HK狼人殺_廣東話法官30句錄音台詞表.md`，
程式對照表喺 `assets/judge-lines.js`（`HKJudge.LINES`）。

## 錄音規格
- 自然地道香港廣東話口語，語速適中，帶少少懸疑／壓場感
- 每句獨立一個檔，`.wav`（44.1kHz, Mono，可加少少房間混響）
- 檔名必須跟下面清單一字不差

## 啟用方法
錄音檔齊（或者齊幾多得幾多）之後，喺頁面載入 `assets/judge-lines.js`
之前或之後設定 `window.HK_JUDGE_AUDIO = true`
（或者 `HKJudge.useAudio = true`），法官就會先播 wav，
播唔到（缺檔／格式錯）自動 fallback 去 zh-HK TTS。
未開旗標之前唔會 request 任何 wav，唔會有 404；
而家未有真人錄音，全部用 TTS + 螢幕法官字幕。

## 預期檔案（30 個）
| 編號 | 檔名 | 觸發時機 | 台詞 |
|---|---|---|---|
| 01 | `judge_01_deal_cards.wav` | 開局抽底牌 | 各位玩家請注意，而家開始抽取身份底牌，千祈唔好俾人偷睇呀。 |
| 02 | `judge_02_night_falls.wav` | 入夜 | 天黑請閉眼。 |
| 03 | `judge_03_cupid_open.wav` | 邱比特（第1夜） | 邱比特請睜眼，請揀選兩位玩家連成情侶。 |
| 04 | `judge_04_cupid_close.wav` | 邱比特結束 | 邱比特請閉眼。 |
| 05 | `judge_05_guard_open.wav` | 守衛行動 | 守衛請睜眼，今晚你想守護邊一位玩家？ |
| 06 | `judge_06_guard_close.wav` | 守衛結束 | 守衛請閉眼。 |
| 07 | `judge_07_wolf_open.wav` | 狼人睜眼 | 狼人請睜眼，請確認隊友並決定今晚嘅目標，或者選擇空刀。 |
| 08 | `judge_08_wolf_close.wav` | 狼人結束 | 狼人請閉眼。 |
| 09 | `judge_09_witch_open.wav` | 女巫行動 | 女巫請睜眼，今晚呢位玩家倒牌，你要用解藥定毒藥？ |
| 10 | `judge_10_witch_close.wav` | 女巫結束 | 女巫請閉眼。 |
| 11 | `judge_11_seer_open.wav` | 預言家行動 | 預言家請睜眼，今晚你想查驗邊一位玩家嘅身份？ |
| 12 | `judge_12_seer_good.wav` | 驗出好人（僅本人聽） | 佢係好人。 |
| 13 | `judge_13_seer_wolf.wav` | 驗出狼人（僅本人聽） | 佢係狼人。 |
| 14 | `judge_14_seer_close.wav` | 預言家結束 | 預言家請閉眼。 |
| 15 | `judge_15_dawn.wav` | 天亮 | 天光啦，各位玩家請睜眼。 |
| 16 | `judge_16_peace_night.wav` | 昨夜平安夜 | 昨晚係平安夜，無人倒牌。 |
| 17 | `judge_17_death_announce.wav` | 昨夜有死訊 | 昨晚有玩家倒牌，請大家睇清楚死訊。 |
| 18 | `judge_18_sheriff_run.wav` | 舉手上警 | 而家開始警長競選，想上警嘅玩家請舉手。 |
| 19 | `judge_19_sheriff_vote.wav` | 警長投票 | 請警下玩家投票選出今局警長。 |
| 20 | `judge_20_sheriff_elected.wav` | 警長當選 | 恭喜新任警長誕生，請決定今日發言順序。 |
| 21 | `judge_21_last_words.wav` | 遺言時間 | 請倒牌玩家發表遺言。 |
| 22 | `judge_22_speak_start.wav` | 輪流發言開始 | 請按順序輪流發言，每位一百二十秒。 |
| 23 | `judge_23_time_warning.wav` | 發言餘 15 秒 | 發言時間仲剩最後十五秒。 |
| 24 | `judge_24_vote_start.wav` | 放逐投票 | 發言結束，而家開始放逐投票，請揀選你認為係狼人嘅玩家。 |
| 25 | `judge_25_vote_tie.wav` | 平票 PK | 出現平票，請平票玩家輪流進行 PK 發言。 |
| 26 | `judge_26_hunter_shot.wav` | 獵人／狼王開槍 | 觸發開槍技能，請揀選一位玩家帶走。 |
| 27 | `judge_27_knight_duel.wav` | 騎士決鬥 | 騎士發動決鬥！請大家睇清楚決鬥結果。 |
| 28 | `judge_28_wolf_boom.wav` | 狼人自爆 | 有狼人自爆，發言立即終止，直接進入黑夜！ |
| 29 | `judge_29_good_win.wav` | 好人勝利 | 所有狼人已經出局，好人陣營獲勝！ |
| 30 | `judge_30_wolf_win.wav` | 狼人勝利 | 達成屠邊條件，狼人陣營獲勝！ |

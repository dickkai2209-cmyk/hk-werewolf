# HK狼人殺 Server（真人多人語音／帳號雲存檔／Apple·Google 登入／內購）

Node.js ≥22.5，**零依賴**（只用 built-ins），唔使 npm install，唔涉及付費服務。
未部署——部署同開戶要 Leung 決定主機同提供下面嘅憑證（經主機 env 設定，**唔好經 chat 傳密鑰**）。

## 本機試行
```bash
cd server
JWT_SECRET=$(openssl rand -hex 32) node src/index.js
# 開 http://localhost:8787/login.html （伺服器同時 serve homepage-hotspots/）
npm test   # node --test "test/*.test.js"（test/ 目錄寫法喺 Node 24 會當 module path 失敗）
```

## 已實作
- **真人多人**：WebSocket 房間（6 字房號、create/join/ready/房主開局、Bot 補滿、斷線 Bot 代行＋token 重連 resync）、伺服器權威派牌同夜/日/投票流程（守衛→狼刀→女巫→預言家→天亮→發言→放逐→屠邊），身份秘密只派 entitled 玩家。支援板：6-rookie、8/10/12 standard＋狼王守衛等 8 板；其他特殊板誠實 reject。警長 v1 未開。
- **語音**：WebRTC mesh 信令經同一 WS（offer/answer/ice、mute、speaking 指示），客戶端 `assets/voice.js`。預設公共 STUN；嚴格 NAT 要 TURN（見 env）。
- **帳號／雲存檔**：電郵+密碼（scrypt）、遊客帳號、遊客升級（保留 id 同存檔）、JWT 30 日、刪帳號、雲存檔 GET/PUT/merge（版本衝突 409；合併策略：key 聯集、餘額取 max、空值唔覆蓋）。儲存 SQLite（node:sqlite，`DATA_DIR`）或 JSON fallback。
- **Apple／Google 登入**：config-gated，未設定回 503 講明欠邊個 env，唔扮登入。Google web OAuth（JWKS 驗 id_token）；Apple web（Services ID + ES256 client_secret）＋原生 identityToken 驗證。
- **內購**：產品目錄同 topup.html 對齊（月卡 HK$38 即得300+每日30；水晶包 80/400/880/1880/4880/10480，HK$8–788，贈送＋首充雙倍每產品一次）；App Store Server API／Google Play 驗證、交易冪等、月卡每日領取。未設定回 503，唔派水晶。
- **客戶端接駁**：lobby/create/join/hall 連線狀態（連唔到誠實「本機 Bot 房」）、login Apple/Google/電郵/遊客升級、topup 購買流程（要原生橋 `window.HKNativeIAP`）、settings 帳號狀態／雲同步／伺服器位址。同源部署時伺服器自動注入 `hk-server-url`。

## 部署（Render / Fly.io 例）
- Start command：`node server/src/index.js`；Node ≥22.5；持久碟掛 `DATA_DIR`（SQLite 檔），或者之後接 Postgres。
- `render.yaml` 已備（web service + 1GB disk 掛 /data）。Fly：`fly launch` 後 set secrets + volume 掛 DATA_DIR。
- **注意**：房間狀態喺記憶體，單實例運行；多實例要 Redis/Postgres 改造（未做）。`DATABASE_URL` 而家 set 咗會明確報錯（Postgres adapter 未實作，唔會靜默分流帳號數據）——生產先用 SQLite+持久碟。

## Leung 要提供嘅 env（主機後台 set，唔好經 chat）
| Env | 用途 | 邊度攞 |
|---|---|---|
| `JWT_SECRET` | 簽 token（必填，唔 set 用 dev fallback 可被偽造） | 自己生成隨機 32+ 字 |
| `CLIENT_URL` | OAuth 完成跳返邊 | 遊戲網址 |
| `DATA_DIR` | SQLite 目錄 | 主機持久碟路徑 |
| `TURN_URLS`（逗號分隔多個，舊 `TURN_URL` 單個仍支援）`/TURN_USERNAME/TURN_CREDENTIAL` | 語音 NAT 穿透；未 set 只用公共 STUN，嚴格 NAT 可能連唔到 | TURN 供應商帳戶（例如 Cloudflare／Metered 或 coturn 自架），憑證只入主機 env，唔好 commit |
| `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI` | Google 登入 | Google Cloud Console → OAuth Web client，redirect = `https://<api>/auth/google/callback` |
| `APPLE_CLIENT_ID/TEAM_ID/KEY_ID/PRIVATE_KEY/REDIRECT_URI/BUNDLE_ID` | Apple 登入 | Apple Developer：App ID 開 Sign in with Apple、Services ID（domain+return URL=`https://<api>/auth/apple/callback`）、.p8 key（只可下載一次，PRIVATE_KEY 用 `\n` 轉義單行） |
| `APPLE_IAP_KEY_ID/ISSUER_ID/PRIVATE_KEY/BUNDLE_ID`（+`APPLE_IAP_SANDBOX=true` 只限測試） | App Store 內購驗證 | App Store Connect → In-App Purchase key；產品 ID 要同目錄一致（hk.crystals.* / hk.monthly.pass） |
| `GOOGLE_PLAY_PACKAGE_NAME/SERVICE_ACCOUNT_JSON` | Google Play 內購驗證 | Play Console 產品 ID 一致；service account 開 Play Developer API + 訂單權限，JSON 原文或 base64 |
| `ADMIN_KEY` | 開 `GET /api/admin/reports`（header `x-admin-key`）；未 set 回 503 `admin_disabled`，錯 key 回 401。只係最小查舉報 endpoint，唔係完整後台 UI | 自己生成隨機長字串，只入主機 env |
| `REPORT_RATE_LIMIT_PER_MIN` | `POST /api/reports` 每 IP 每分鐘上限（預設 10） | 可選 |
| `TRUST_PROXY=1` | 喺 Render／proxy 後面時，限流用 `x-forwarded-for` 第一個 IP（唔 set 就全部用戶共用 proxy IP 一個桶） | 部署喺 proxy 後面就 set |

## 舉報／踢人／TURN 收窄（第二批）
- **舉報**：`POST /api/reports` body `{targetId,targetName,reason,detail?,roomCode?,reporterId?,reporterName?}`；`reason` 必須係前端六個原因之一（辱罵騷擾／作弊／外掛／場外作弊／冒充他人／不當內容／其他），存 SQLite `reports` table（status=`received`），回 `201 {ok:true,id,status:"received"}`。管理員查：`GET /api/admin/reports?limit=50` + `x-admin-key` header（見上表 `ADMIN_KEY`）。
- **房主踢人**（真人房、開局前）：WS `{type:"kick_player",seat}`；只房主、唔可踢自己、開局後回 `error game_started`。被踢者收 `{type:"kicked",message:"你已被房主移出房間",code,seat}` 後斷線（close 4003，重連 token 作廢）；其他人收 `{type:"player_kicked",seat,name,bySeat}`、座位重排者收 `{type:"seat_changed",code,seat,oldSeat}`，跟住 `room_state` 廣播。
- **TURN 收窄**：WS `welcome` 唔再俾 `iceServers`；入房成功 `room_joined` 先附 `iceServers`（含觀戰／重連／一鍵湊局）。Cloudflare credential TTL 縮到 2 小時（7200s），cache 剩 30 分鐘先 renew；mint 失敗仍 fallback Metered legacy。`/api/config` 只回 `turnConfigured`，唔洩露 credential。

## 誠實限制
- 未部署、未接 TURN、未有 Apple/Google/IAP 憑證——嗰啲功能而家係誠實停用狀態。
- 引擎 v1 無警長、獵人/狼王開槍、騎士決鬥、白癡翻牌同特殊板技能（本機 bot 版有，伺服器版未搬）；lobby 真人座位渲染同夜/日頁事件接駁係下一步（HKServer/HKVoice API 已備）。
- 水晶餘額存喺雲存檔（客戶端可寫），唔係錢包帳本；IAP 派發本身有交易記錄防重派。
- 無電郵驗證/忘記密碼、無 App Store Server Notifications/RTDN（退款續訂要客戶端再驗）、Apple refresh token 未存（刪帳號撤銷待做）。
- 登入限流同房間都係單進程記憶體。

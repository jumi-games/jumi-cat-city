# 架構 — 捏貓全城 3D（jumi-cat-city）

> Elephant 規格文件。這份文件是全公司 slice 切分與依賴方向的唯一真相來源；
> 與程式碼衝突時，先改文件再改程式碼，或改程式碼並同步文件，不准兩邊各說各話。
> 盲點與風險清單見 [RISKS.md](RISKS.md)（Goldfish 視角）。

## 0. 目標與誠實邊界

Delusional 目標：整座城市、10000 隻貓的關係網、AI 導演排事件、玩家 UGC
（捏貓、家庭分享）——架構從第一天就按這個量級切 slice。
Empirical 邊界：**每條主張要嘛有可跑的 test，要嘛在 §8 明確標「未驗證」**。
目前真正驗證過的只有 shared 契約層（`node --test tests/shared.test.mjs`，
32 個測試，含 1000 組隨機 DNA / share code 往返 / 惡意輸入 property 測試）。
城市規模、幀率、後端負載都還沒有實測數字，不准在對外文案裡當成事實講。

## 1. Slice 地圖

```
jumi-cat-city/
├── index.html            入口頁（只做掛載與載入順序，不塞邏輯）
├── src/                  前端（瀏覽器）
│   ├── main.mjs          組裝根：唯一知道全部 slice 的地方
│   ├── render/           Three.js 場景、chunk 串流、材質貼圖
│   ├── sim/              貓行為、關係、AI 導演（純邏輯，可在 Node 測）
│   ├── ui/               捏貓介面、HUD、分享流程
│   └── net/              API client（唯一對 functions/ 說話的 slice）
├── functions/            後端（Cloudflare Pages Functions / Workers）
│   └── api/              每個檔案一個 endpoint，只做驗證→存取→回應
├── shared/               前後端共用契約層（零依賴，見 §2）
│   └── contracts.mjs     DNA/family 驗證、RNG、share code、API 格式
├── assets/               貼圖、sprite、音效（AI 生成 + 真焗米素材）
├── tools/                離線腳本（素材處理、稽核、產生器），不進部署包
├── tests/                node --test 測試（shared 已有；sim 比照辦理）
└── docs/                 本文件、RISKS.md、後續規格
```

> 現況對照（首版平行開發落地的實際目錄，CTO 收尾時統一命名）：
> 前端實際為 `src/core/`（組裝根）、`src/world/`（城市/chunk）、
> `src/cats/`（貓模型）、`src/creator/`（捏貓）、`src/sim/`、`src/ui/`、
> `src/audio/`、`src/vendor/`（Three.js）；後端為 `functions/api/`
> （health/chaos/daily/share + `_lib.js`），已動態 import
> `shared/contracts.mjs` 做驗證與錯誤格式。對應關係：
> render≈world+cats、ui≈creator+ui、net 尚未獨立成 slice（待抽）。
> 命名統一前，新程式碼先跟隨所在目錄的既有慣例，不要自創第三套。

切分原則：**依「變更理由」切，不依檔案類型切**。捏貓 UI 改版不該碰 sim；
換渲染引擎不該碰 contracts；加一個 API endpoint 不該碰 render。
單檔 74KB 塞主站的舊做法就是反例——任何 slice 超過約 800 行先想拆，
不是硬性門禁，是審查時的提問點。

## 2. 依賴方向鐵律

```
        ┌─────────────┐
        │   shared/   │  零依賴：無 DOM、無 Node API、無外部套件
        └──────▲──────┘
               │ import（唯一允許方向：外層 → shared）
   ┌───────────┴───────────┐
┌──┴───┐               ┌───┴────┐
│ src/ │               │functions/│
│ 前端 │               │ 後端   │
└──┬───┘               └────────┘
   │ HTTPS + JSON（經 src/net/，格式由 shared 定義）
   └────────────────────▶ functions/api/*
```

1. **shared 零依賴**。只准用 ECMAScript 標準與 `TextEncoder/TextDecoder`
   （瀏覽器、Workers、Node 三邊都有）。不用 `Buffer`、`process`、`window`、
   `document`。理由：同一份驗證邏輯前後端各跑一次，行為必須逐字一致；
   任何一邊專屬 API 都會讓另一邊悄悄分叉。門禁：`tests/shared.test.mjs`
   在 Node 跑得過只是必要條件，code review 時 grep 專屬 API（見 RISKS R9）。
2. **前端不直連 DB**。瀏覽器只准透過 `src/net/` 打 `functions/api/*`。
   DB 連線字串、service key 永遠只存在後端環境變數，永遠不進前端包、
   不進 repo。前端拿到的任何資料都當「可被玩家竄改」處理。
3. **後端不信任 client**。每個 endpoint 收到 body 先過 shared 驗證
   （`validateFamily` 等）再碰 DB；分數、時間戳、擁有權一律後端重算或
   後端核發，client 傳來的數字只當「主張」不當「事實」（見 RISKS R2）。
   `clampChaosScore` 只是防爆掉的最後防線，不是防作弊。
4. **slice 之間不橫向偷 import**。`src/render/` 不准 import `src/ui/` 的
   內部檔案；跨 slice 溝通走 `src/main.mjs` 組裝時注入的介面或事件。
   `sim/` 不准 import `render/`（sim 要能在 Node 無頭跑測試與 bot 實測）。
5. **tools/ 不進部署包，assets/ 不含程式碼**。部署包 = `index.html` +
   `src/` + `shared/` + `assets/` + `functions/`，其餘都是開發期東西。

## 3. 資料流

### 3.1 捏貓 → 分享（UGC 主路徑）

```
ui 捏貓 ──▶ validateCatDNA（前端，體驗用：即時紅字提示）
        ──▶ encodeShareCode ──▶ 玩家複製 JMC1.… 貼給朋友（零後端成本）
朋友貼上 ──▶ decodeShareCode ──▶ validateFamily ──▶ 進城當鄰居
（可選）上傳雲端 ──▶ net/ POST /api/families
                  ──▶ functions 再跑一次 validateFamily（信任邊界）
                  ──▶ 存 DB ──▶ apiOk({ id }) / apiError('validation_failed', …)
```

Share code 是**不需帳號、不需後端**的 UGC 通道：base64url JSON、
長度上限 4096 字、解碼逐層檢查（前綴/版本/字元集/UTF-8/JSON/schema）。
代價：code 本身就是資料，沒有撤銷與審核——這是刻意的取捨，見 RISKS R3。

### 3.2 世界生成（決定性）

```
worldSeed ──▶ createRng(seed).fork('chunk:x,z') ──▶ 該 chunk 的建築/NPC/事件
           └─▶ fork('npc:<id>') ──▶ 單隻 NPC 的個性與排班
```

同一 seed 在任何裝置、任何載入順序生成同一個世界——靠 `fork(label)`
子串流與呼叫順序無關（已由 test 驗證）。**不准用 `Math.random` 生成世界
內容**（粒子、音效抖動等純表現層可以用）。改 RNG 演算法 = 世界重生，
必須升 `CONTRACT_VERSION` 並寫存檔遷移（RISKS R4）。

### 3.3 分數與事件（後端權威）

```
前端回報事件（做了什麼）──▶ functions 驗證事件合法性與速率
                        ──▶ 後端累計 chaos score（clamp 上限）
                        ──▶ 回傳權威分數，前端只負責顯示
```

前端本地分數只做即時回饋動畫，排行榜與結算只認後端數字。

## 4. 擴張路徑（10000 隻貓怎麼撐）

核心觀念：**10000 隻貓是「資料量」，不是「同時模擬量」**。
玩家任何時刻只看得到一小塊城市；其餘用統計模擬維持「活著」的假象，
靠近時再具現化。分三層 LOD：

| 層 | 範圍 | 數量級 | 模擬方式 | 狀態 |
|---|---|---|---|---|
| L0 全模擬 | 玩家周圍 chunk | ≤ 60 隻 | 完整行為樹、關係、對話、動畫 | 未驗證 |
| L1 輕模擬 | 鄰近 chunk | ≤ 500 隻 | 位置/狀態機粗更新（1Hz），無動畫細節 | 未驗證 |
| L2 統計人口 | 全城其餘 | ~9500 隻 | 只存聚合統計（各區貓口、平均飢餓、關係邊權重摘要），事件由 AI 導演以機率抽樣具現化 | 未驗證 |

- **Chunk 串流**：城市切固定大小 chunk（建議 24m 起步，實測後調整），
  玩家周圍 3×3 常駐、其外卸載；chunk 內容由 `chunkSeed(worldSeed, x, z)`
  決定性生成，不需存整座城市、也不需伺服器下發地圖。卸載前只存
  「玩家造成的差異」（delta），不存生成結果本身。
- **關係網**：10000 隻的完整關係圖是 ~5 千萬條邊，不全存。
  L0/L1 貓存真實邊；L2 只存每隻貓的 top-k 關係摘要（k ≤ 8），
  具現化時用 seed 補齊其餘關係——玩家分辨不出來，但這是主張，
  需要 bot 實測與真人試玩驗證（未驗證）。
- **AI 導演**：不跑在每隻貓身上，跑在「事件」層——依時間、地點、
  統計人口狀態抽事件（吵架、搶罐頭、集體喵叫），把 L2 的貓拉進 L0
  演出。導演邏輯放 `src/sim/` 純函數，輸入世界狀態快照、輸出事件清單，
  可在 Node 用 bot 大軍重播驗證不 degenerate（例如全城同時餓死）。
- **UGC 擴張**：先 share code（零成本、無審核）→ 再雲端家庭庫
  （需帳號、審核、檢舉，RISKS R3）→ 最後才考慮玩家自製場景。
  每一步都是新的信任邊界，不准跳級。

## 5. 效能預算

預算是**門禁不是願望**：超標就砍功能或做 LOD，不准「先上線再說」。
以下數字是起始預算，全部**未驗證**，第一次實機量測後回來修訂本表
（量測方法：中階 Android 實機 + Chrome DevTools performance trace，
不接受只看桌面幀率）。

| 指標 | 預算 | 理由 |
|---|---|---|
| Draw calls | ≤ 100 / frame | 手機 GPU 的硬天花板；靠 instancing 與材質合併達成 |
| 幀率 | 手機 60fps 目標，30fps 底線 | 低於 30 直接砍 L0 數量，不砍操作回應 |
| 首屏 JS | ≤ 300KB（gzip 前，含 Three.js 需另議） | 零 build step 下沒有 tree-shaking，每支檔案都要自己克制 |
| 首屏總下載 | ≤ 2MB | 貼圖延遲載入，首屏只載玩家出生 chunk |
| L0 全模擬貓 | ≤ 60 隻 | 行為樹 + 動畫的 CPU 預算 |
| 記憶體 | 中階手機不被系統殺掉（實測訂數字） | chunk 卸載必須真的釋放 geometry/texture（RISKS R5） |
| 點擊回應 | ≤ 100ms 出聲光回饋 | 聲光先行鐵律：先有反應，模擬可以慢半拍 |

## 6. 為何不用 build step，何時引入

**現在不用**，理由：

1. 零成本部署：Cloudflare Pages 直接 serve 靜態檔案 + `functions/`，
   沒有 build 就沒有 build 失敗、沒有 CI 排隊、推上去就是上線。
2. 原生 ES modules 已夠：`import` 在瀏覽器、Workers、Node 三邊行為一致，
   shared 契約層正是靠這個成立。加 bundler 等於多一層「打包後才知道」
   的不確定性。
3. 團隊是 AI 員工平行派工：檔案即真相，grep 得到、diff 看得懂，
   不需要理解 bundler 設定才能改一行字。

**引入觸發條件**（任一成立就開會評估，不預先引入）：

- 首屏 JS 超過預算且靠拆檔/延遲載入救不回來（需要 tree-shaking / minify）。
- 需要 TypeScript 型別檢查來擋跨 slice 介面漂移（先考慮 JSDoc + `tsc --checkJs`，不一定要打包）。
- 資產管線複雜到手動管理會出錯（貼圖 atlas、音效壓縮自動化）。
- 引入時必須保留「無 build 也能跑 dev」的退路，或明確記錄放棄理由。

## 7. 部署與環境

- **正式**：Cloudflare Pages（靜態 + Functions 同 repo 部署），零 build command。
- **本機**：任何靜態伺服器跑前端；要測 `functions/api/*` 用
  `wrangler pages dev`（細節見 README）。
- **密鑰**：只放 Pages 環境變數 / 本機 `.dev.vars`（不進 repo）。
  前端包裡出現任何 key 視為事故，立即輪換。
- **測試**：`node --test tests/` 全過才准推；shared 契約改動必須附新測試。

## 8. 主張與證據對照表

| 主張 | 證據 | 狀態 |
|---|---|---|
| DNA/family 驗證擋得住惡意輸入（未知欄位、原型污染、超長、NaN…） | `tests/shared.test.mjs` 惡意輸入 + 1000 組垃圾 property | ✅ 已驗證 |
| Share code 往返一致、竄改不放行壞資料 | 1000 組往返 + 1000 組竄改 property | ✅ 已驗證 |
| RNG 同 seed 同序列、fork 與順序無關 | 決定性測試（100 值逐一相等） | ✅ 已驗證 |
| 地頭貓鄰居（焗米）不可被玩家冒名建立 | 保留 id/名字測試 | ✅ 已驗證（僅契約層；UI 不可編輯待前端驗收） |
| 10000 隻貓 / 三層 LOD 撐得住 | 無 | ❌ 未驗證（§4 是設計，不是實測） |
| Draw calls ≤ 100、手機 60fps | 無 | ❌ 未驗證（§5 是預算，不是量測） |
| Chunk 串流記憶體不爆 | 無 | ❌ 未驗證 |
| AI 導演事件不 degenerate | 無 | ❌ 未驗證（需 bot 大軍重播） |
| 後端防作弊有效 | 無 | ❌ 未驗證（只有 clamp，見 RISKS R2） |
| 首屏 ≤ 2MB | 無 | ❌ 未驗證 |

## 9. 變更規格的流程

1. 改契約（shared 欄位/上限/演算法）→ 先改本文件與 RISKS，再改程式碼，
   同步升 `CONTRACT_VERSION`（破壞相容時）並寫遷移說明。
2. 新增 slice 或改依賴方向 → 更新 §1/§2，CTO 審查。
3. 效能預算數字修訂 → 附實測數據來源（裝置、工具、日期），不准憑感覺改。

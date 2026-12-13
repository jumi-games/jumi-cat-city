# 捏貓全城 3D — jumi-cat-city

捏你自己的貓，住進一整座吵鬧的城市。

玩家捏 1–3 隻貓組成家庭（毛色、花紋、眼睛霧度、個性、吵度全部自己調），
放進 3D 城市裡跟整城的貓與人類互動：找吃的、吵架、交朋友、半夜集體喵叫。
地頭貓鄰居是**焗米**——橘白貓、不穿衣服、兩隻眼睛都霧但程度不同，
歪著頭看世界，餓了就喊「飯呢？」。他是鄰居，不是玩家可編輯的角色。

這是焗米遊戲公司的獨立專案 repo。架構規格見
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，盲點清單見
[docs/RISKS.md](docs/RISKS.md)。

## 架構圖（文字版）

```
┌──────────────────────── 瀏覽器 ────────────────────────┐
│  index.html ──▶ src/main.mjs（組裝根）                  │
│                   ├─ src/render/  Three.js 場景/chunk   │
│                   ├─ src/sim/     貓行為/關係/AI 導演   │
│                   ├─ src/ui/      捏貓介面/HUD/分享    │
│                   └─ src/net/     API client（唯一出口）│
└──────────────────────────┬─────────────────────────────┘
                           │ HTTPS + JSON
┌──────────────────────────▼─────────────────────────────┐
│  functions/api/*  Cloudflare Pages Functions（後端）    │
│  驗證 ──▶ 存取 ──▶ 回應；不信任 client 傳來的任何數字   │
└────────────────────────────────────────────────────────┘
        ▲                                   ▲
        │ import                            │ import
┌───────┴───────────────────────────────────┴────────────┐
│  shared/contracts.mjs  前後端共用契約層（零依賴）        │
│  DNA/family 驗證・決定性 RNG・share code・API 錯誤格式  │
│  瀏覽器 / Workers / Node 三邊跑同一份，行為逐字一致      │
└────────────────────────────────────────────────────────┘
```

依賴方向鐵律：外層只能往 shared 依賴；前端不直連 DB；
後端不信任 client。細節與理由見 ARCHITECTURE §2。

## Slice 目錄表

| 目錄 | 內容 | 備註 |
|---|---|---|
| `index.html` | 入口頁 | 只掛載，不塞邏輯 |
| `src/render/` | Three.js 場景、chunk 串流、材質 | draw calls ≤ 100 預算 |
| `src/sim/` | 貓行為、關係網、AI 導演 | 純邏輯，可在 Node 無頭測 |
| `src/ui/` | 捏貓介面、HUD、分享流程 | 使用者文字一律 textContent |
| `src/net/` | API client | 前端唯一對後端說話的 slice |
| `functions/api/` | 後端 endpoint | 每檔一個 endpoint，先驗證再存取 |
| `shared/` | 前後端共用契約層 | 零依賴、無 DOM、無 Node 專屬 API |
| `assets/` | 貼圖、sprite、音效 | AI 生成 + 真焗米素材 |
| `tools/` | 離線腳本 | 不進部署包 |
| `tests/` | `node --test` 測試 | 契約層已有 32 個測試 |
| `docs/` | 架構規格、風險清單 | 改規格先改文件 |

## 本機跑法

需求：Node.js（跑測試用）；瀏覽器（玩遊戲用）。沒有 build step，不用裝套件。

```bash
# 1. 跑契約層測試（改 shared/ 前後都跑）
node --test tests/shared.test.mjs

# 2. 只跑前端（靜態伺服器任選其一）
python3 -m http.server 8000
# 開 http://localhost:8000

# 3. 前端 + 後端 API 一起跑（需要 wrangler）
npx wrangler pages dev .
```

注意：ES modules 不能用 `file://` 直接開，一定要走 http 伺服器。

## 部署法

Cloudflare Pages，零 build command、零成本：

1. Pages 專案連到本 repo，build command 留空，輸出目錄設 repo 根目錄。
2. `functions/` 會被 Pages 自動辨識為 Functions，與靜態檔案同次部署。
3. 密鑰（DB 連線等）放 Pages 環境變數，**永遠不進 repo、不進前端包**；
   本機開發用 `.dev.vars`（已列入忽略清單的慣例，勿提交）。
4. 推版前門禁：`node --test tests/` 全過；
   `grep -rnE 'Buffer|process\.|window\.|document\.' shared/` 為 0。

## 開發約定

- 改契約（`shared/` 欄位、上限、RNG 演算法）先改
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，破壞相容時升
  `CONTRACT_VERSION` 並寫遷移；舊 share code 至少保留一個大版本可讀。
- 世界生成只准用 `shared` 的決定性 RNG，`src/sim/` 與 chunk 生成
  禁止 `Math.random`（同 seed 必須生成同一個世界）。
- 每條效能/規模主張要嘛附實測數字，要嘛標「未驗證」——
  見 ARCHITECTURE §8 主張與證據對照表。

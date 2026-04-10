# OfficeLedger — 給代理／協作者的說明

## 專案是什麼

單一辦公室的**分攤記帳**：消費交易、預付款、還款；雙餘額（消費債務 / 預付）分開；登入為 **Email + 密碼**，session cookie；可預先建立同事帳號（見 `createColleague`）。

## 套件與指令

- **套件管理器**：請使用 **Bun**（`bun install`、`bun run …`，需要時 `bunx`）。
- **開發**：`bun run dev`（Vite，預設 port 3000）
- **建置**：`bun run build`
- **測試**：`bun run test`（Vitest；勿用裸 `bun test`，那是 Bun 內建 runner）
- **資料庫**：Prisma **6.19.x** + **MongoDB**。用 **`bun run db:push`** 同步 schema，**不用** migrate 流程。Mongo 寫入交易（`$transaction`）需 **replica set**（本機或 Atlas 需符合）。
- **Prisma Client**：`postinstall` 會 `prisma generate`；改 schema 後可再執行 `bun run db:generate`。

## 環境變數

複製 `.env.example` 為 `.env`：

| 變數 | 說明 |
|------|------|
| `DATABASE_URL` | MongoDB 連線字串；**路徑須含資料庫名稱**（例如 `.../office-ledger?...`），不可 `...net/?...`。 |
| `SESSION_COOKIE_NAME` | 選填；預設 `office_ledger_session`（見 `src/features/auth/session-constants.ts`）。 |

## 目錄與架構

- **`src/routes/`** — TanStack Router **檔案式路由**；`__root.tsx` 為根 layout。新增路由後建置會更新 `routeTree.gen.ts`。
- **`#/*`** — TypeScript path alias，對應 `src/*`（見 `package.json` `imports`）。
- **`src/features/auth/`** — Session、`require-session`、多數 **Server Functions** 集中在 `auth.functions.ts`（註冊／登入／同事／帳務讀寫）。
- **`src/features/ledger/domain/`** — 純邏輯：分攤 `allocation.ts`、算式 `parse-addition.ts`；**單元測試**放同層 `*.test.ts`。
- **`src/features/ledger/server/ledger.service.server.ts`** — 餘額與 `PaymentLog` 的寫入規則（預付沖抵、還款不可超還等）。
- **`src/lib/db/prisma.ts`** — Prisma 單例。
- **`src/lib/money/`** — 金額以**分**整數儲存；`formatTwd` 等顯示用。
- **`src/components/ui/`** — shadcn/ui；新頁面優先組合既有元件。
- **`public/`** — 靜態資源；**logo** 若為 AI 輸出帶白邊，可先 `bun run trim-logo`（依近白／透明算 bounding box 裁切）再 `bun run favicon`。favicon 由 `sharp` 等比例 `contain` 後封 ICO。導覽列用 `office-ledger-logo.png`。

## 實作時請遵守

1. **金額**：DB 與核心邏輯用**分**（整數）；表單若用「元」，經 `yuanToCents` 再寫入。
2. **消費交易**：原始金額算式僅允許非負整數與 `+`（`parse-addition`）；實付總額與分攤用 `computeAllocations`；餘數 tie-break：**付款人最後補貼，其餘依表單順序**。
3. **還款**：後端禁止超還（`applySettlement`）；UI 可參考 `settlements/new` 的欠款上限提示。
4. **Server Functions**：使用 `@tanstack/react-start` 的 `createServerFn`；cookie 用 `@tanstack/react-start/server` 的 `getCookie` / `setCookie`。
5. **認證**：需登入的頁面在 route 的 `beforeLoad` 呼叫 `requireSessionUser()`；敏感操作已內建 session 檢查。
6. **變更範圍**：依使用者需求最小修改；不要順手大改無關檔案或刪註解。

## 驗證

完成功能後至少執行：`bun run test` 與 `bun run build`，確認通過再交差。

## 產品假設（V1）

詳見 `README.md` 的 **OfficeLedger V1 假設**（單幣別、無交易更正、占位 Email 登入、同事預先建立等）。

## 機密

勿將 `.env`、連線字串或密碼寫入版本庫或對外文件。使用者若貼出憑證，應提醒旋轉密碼。

## Learned User Preferences

- UI 全面採用 shadcn 元件與專案既有設計語彙，避免 TanStack 預設外觀；介面維持簡潔、現代、易用並重視使用者體驗。

## Learned Workspace Facts

- PWA `manifest` 等設定不以硬編 PNG 圖示路徑取代由 logo 產出的 `favicon.ico` 流程（見 `bun run favicon`）。

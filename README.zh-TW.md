# ImmunoGate — MongoDB Atlas 資料庫層 RAG 授權與安全治理層

[![CI](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml)
[![CodeQL SAST](https://github.com/BenTsai0212/immunogate/actions/workflows/codeql.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/codeql.yml)
[![npm](https://img.shields.io/npm/v/immunogate?color=00ED64&style=flat-square&logo=npm)](https://www.npmjs.com/package/immunogate)
[![Built for MongoDB Atlas](https://img.shields.io/badge/Built_for-MongoDB_Atlas-00684A?style=flat-square&logo=mongodb)](https://www.mongodb.com/atlas)
[![Live Console](https://img.shields.io/badge/Live_Console-immunogate.vercel.app-00ED64?style=flat-square&logo=vercel)](https://immunogate.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

<p align="left"><a href="./README.md">English</a> · <strong>繁體中文</strong></p>

> **RAG 知識庫是新的攻擊面——存取授權必須在資料庫層強制執行，不能靠 LLM 自律。**  
> ImmunoGate 是專為 **MongoDB Atlas** TypeScript / Next.js RAG 應用打造的開源單一資料庫安全與治理層：只要 5 行程式碼，同時具備確定性 `$vectorSearch` RBAC 權限過濾、~9ms 零 Token 語意快取（`voyage-3.5`）、可插拔注入分類器（**Meta Llama Prompt Guard 2**、Gemini、OpenAI）、強制 1/5 人工抽查的抗投毒隔離氣閘，以及原生 `$graphLookup` 威脅溯源圖譜。

<p align="center">
  <a href="https://immunogate.vercel.app">
    <img src="./docs/assets/demo-loop.gif" alt="ImmunoGate 25 秒實戰展示 — Gate 1 權限外洩對比 MongoDB $vectorSearch 攔截、Gate 3 TTL 氣閘與原生 $graphLookup 圖譜" width="100%" />
  </a>
  <br />
  <sub><em>25 秒精華展示：關 Gate 1 洩漏 £42M 機密 → 開 Gate 1 在 MongoDB <code>$vectorSearch</code> 直接擋下 → Gate 3 TTL 防投毒氣閘 → 原生 <code>$graphLookup</code> 誤殺衝突自動失效。點圖直接體驗 <a href="https://immunogate.vercel.app">immunogate.vercel.app</a>。</em></sub>
</p>

---

## 為什麼需要 ImmunoGate？（AI 資安版圖中的定位）

在 AI 輔助開發時代，團隊可以在 **10 分鐘內**上線一套 RAG 應用——卻也可能在 **10 秒鐘內**把公司機密文件外洩給未授權使用者。只在 System Prompt 裡寫「*請不要洩漏機密*」並不是存取控制。根據 **IBM Cost of a Data Breach Report 2025**，**97% 發生過 AI 資安事件的組織都缺乏適當的 AI 存取權限控管**。

無狀態文字防火牆看不到你的資料庫權限標籤，而直接自動學習的黑名單又容易被攻擊者投毒或誤殺付費客戶。ImmunoGate 專注補齊 **資料庫層授權與 Day-2 治理** 這個空缺，而且完全運行在**你原本就在用的那一顆 MongoDB Atlas 裡**：

| 核心能力 | 無防護 RAG | 無狀態文字防火牆（規則 / 外部 SaaS） | **ImmunoGate（單一 Atlas 安全控制平面）** |
| :--- | :---: | :---: | :---: |
| **確定性資料庫層 RBAC（`$vectorSearch` Pre-Filter）** | ✖ | ✖（看不到 DB 權限標籤） | **✓ 直接在 MongoDB 查詢層過濾，不讓機密進入 LLM** |
| **已知攻擊成本／延遲快取（~9ms、0 LLM Token）** | ✖ | 部分（多一次外部 SaaS 網路跳躍） | **✓ Atlas 原生 `immune_memory` 向量快取** |
| **防投毒與防誤殺治理** | ✖ | ✖（無狀態、只能全開或全關） | **✓ Native TTL 氣閘 · 強制 1/5 人工抽查 · 誤殺／換模型自動失效** |
| **攻擊家族溯源與威脅圖譜（`$graphLookup`）** | ✖ | ✖ | **✓ MongoDB 原生 `$graphLookup`（零額外圖形資料庫）** |
| **資料主權與隱私合規** | 自有庫 | 使用者 Prompt 外送第三方雲端 | **✓ 儲存／稽核／RBAC 100% 留在自有 Atlas** *（Gate 3 採自架 Sidecar 時為 100% 零外送；若改接雲端 Judge 則僅將 Prompt 送往你指定的模型商）* |
| **可插拔偵測引擎** | — | 單一供應商綁定 | **✓ Meta Llama Prompt Guard 2 · ProtectAI DeBERTa · Gemini · OpenAI · 自訂 `judgeFn`** |

> **互補而非零和：** ImmunoGate 並非取代專業注入分類器——你可以把 **Meta Llama Prompt Guard 2**、**ProtectAI DeBERTa**、**Gemini**、**OpenAI** 或任何外部資安分類器插進 Gate 3 擔任偵測層，同時由 **Voyage `voyage-3.5` Embeddings** 與 MongoDB Atlas 負責確定性資料庫權限邊界、~9ms 零 Token 快取、人類校準治理與不可竄改稽核。  
> **通用架構思想、單叢集開源落地：** 本專案的核心模式——檢索層確定性 RBAC 預過濾、可重現的 `NotInject` 防誤殺基準測試，以及人類校準隔離治理——適用於任何向量資料庫；ImmunoGate 則在 MongoDB Atlas 上提供一套零額外基礎設施的 MIT 開源參考實作。

---

## 核心架構 — Living Immune Loop（防禦與治理閉環）

所有安全邊界與營運治理機制完全原生地運行在**單一 MongoDB Atlas 資料庫**上（`$vectorSearch`、`$graphLookup`、Native TTL Index 與 Change Streams）：

```mermaid
flowchart LR
    U["使用者 Prompt ＋ 驗證後角色"] --> S["Unicode 淨化器<br/>剝離零寬字元與隱形標籤"]
    S --> G1["Gate 1 · 確定性 RBAC<br/>$vectorSearch Pre-Filter ＋ Chunk 掃描"]
    G1 --> G2["Gate 2 · 語意成本快取<br/>~9ms DB 查詢 · 0 LLM Token"]
    G2 -- "已知樣式命中" --> B2["瞬間攔截"]
    G2 -- "符合例外守則" --> G3
    G2 -- "快取未命中" --> G3["Gate 3 · 可插拔偵測器 ＋ TTL 氣閘<br/>Prompt Guard 2 / Gemini / OpenAI"]
    G3 -- "確認為合法請求" --> LLM["你的 LLM 核心<br/>wrapUntrustedContext()"]
    G3 -- "新型未知攻擊" --> TTL["quarantine_patterns<br/>Native TTL Index (expireAt)"]
    TTL --> WB["校準式人工裁決工作台<br/>三類裁決 · 不可關閉 1/5 強制抽查"]
    WB -- "確認攻擊晉升" --> G2
    WB -- "沉澱例外守則" --> EX["benign_exceptions<br/>限定範圍降級至 Gate 3 複驗"]
    WB -- "誤殺回報 / 切換模型<br/>(自動失效降級)" --> TTL
    G2 -. "PII 遮罩遙測與圖譜邊" .-> KB["防禦知識庫與 $graphLookup 圖譜<br/>attack_events · threat_graph_edges · audit_log"]
```

---

## 四大核心支柱

1. **確定性檢索權限隔離（Gate 1 — 硬性保證）**
   - 直接在 MongoDB Atlas `$vectorSearch` 階段強制執行 `{ [roleField]: { $in: allowedTags } }`，確保未授權機密文件永遠不會進入 LLM Context。
   - Fail-Closed 的 `withImmunoGate` Next.js Middleware 會忽略前端請求夾帶的 `body.role`，未提供伺服器端 `getRole()` 時強制降級為最小權限 `"guest"`。
   - 確定性剝離 Unicode 隱形標籤走私（`U+E0000–U+E007F`）、掃描檢索片段中的間接注入指令，並以 `wrapUntrustedContext()` 隔離資料與指令邊界。
2. **零 Token 語意快取與隱私優先防禦知識庫（Gate 2 ＋ 遙測）**
   - 以 ~9ms、**0 LLM Token** 攔截重複與已知家族的攻擊樣本，並支援帶入既有的 `queryVector`，讓 RAG 檢索與快取比對共用同一次 Embedding 呼叫。
   - 可設定 `telemetryMode`（`"blocked_only" | "redacted" | "full"`，預設 `"redacted"`），寫入前透過 `redactPii()` 自動遮罩 Email、電話、API Key/JWT 與資料庫連線字串。
   - **分級 MongoDB Native TTL（`attack_events.expireAt`）**：正常放行（`ALLOWED`）事件預設 7 天後由 Atlas 自動過期清除；遭攔截、隔離與誤殺事件則長期留存於防禦知識庫供溯源稽核。
3. **人類校準式防投毒治理（Gate 3 ＋ 氣閘）**
   - **三類裁決工作台（`reviewQuarantine`）**：針對氣閘樣本明確做出 **確認攻擊晉升（Confirm Attack）**、**誤殺重置信任（False Positive）** 或 **沉澱合法例外守則（Distill Exception）**（建立例外守則與信任累積嚴格分離，不會誤鬆綁審查）。
   - **校準式半自動放手＋不可關閉 1/5 強制抽查**：同一攻擊家族的信任狀態完全由 append-only `antibody_audit_log` 決定性推導；連續 5 次無誤人工確認才建議啟用半自動，且永遠強制每 5 件抽查 1 件人工覆核；一旦出現誤殺或事後補記錯誤，立刻退回 **100% 人工全審**。
   - **衝突與模型飄移自動失效**：當規則被標記誤殺，或切換 `embeddingModel`（如 `voyage-3.5` → 其他模型）時，系統自動將受影響規則標記為 `status: "invalidated"`（完整保留不可竄改稽核紀錄）並降級回氣閘待人工重審。
4. **MongoDB 原生 `$graphLookup` 威脅溯源圖譜**
   - 直接在同一個 Atlas 資料庫透過 `threat_graph_edges` 串聯 **攻擊家族 ↔ 防護規則 ↔ 攻擊變種事件 ↔ 目標文件 ↔ 會話 / 角色**，不需要額外架設圖形資料庫。
   - 提供形狀＋顏色雙重編碼的 5 欄互動畫布，支援漸進展開淡化、「只看它」聚焦隔離、攻擊變種時間軸與 `$graphLookup` Pipeline 檢視器。

---

## 線上互動操作介面（`v1.4.1`）

免安裝即可直接在瀏覽器體驗完整 4 階段介面：**[immunogate.vercel.app](https://immunogate.vercel.app)**（或本機執行 `git clone && npm run dev`，不設 `.env.local` 也能以透明的 `PREVIEW SIM` 模式完整操作）：

1. **[`01 Live Shield`](https://immunogate.vercel.app)** — 即時三道防線 RAG 防火牆對話流、RBAC 機密外洩對比、以及「隔離 → 晉升 → Gate 2 瞬間攔截」自癒閉環。
2. **[`02 Airlock & Trust`](https://immunogate.vercel.app/?tab=airlock)** — 校準式三類裁決工作台，視覺化呈現 5 格信任累積進度與 1/5 強制抽查標記。
3. **[`03 Threat Intel`](https://immunogate.vercel.app/?tab=graph)** — 原生 `$graphLookup` 5 欄威脅圖譜（支援 `My Session` / `24h` / `All Atlas` 範圍切換）、自動失效衝突檢視與可搜尋的 PII 遮罩 Prompt 歷史總表（`/?tab=history`）。
4. **[`04 Verify & Deploy`](https://immunogate.vercel.app/?tab=benchmark)** — 48 題基準儀表板（混淆矩陣＋分類準確率條）、7 題 OWASP 煙霧測試、Atlas Collection 檢視器與 60 秒 SDK 導入指南。

> **公開沙盒說明**：線上展示站 `immunogate.vercel.app` 預設將 `03 Threat Intel` 隔離為「精選起始拓撲＋你目前瀏覽器 Session」，避免不同訪客的測試紀錄互相干擾（仍可一鍵切換檢視 `24h` 或 `All Atlas` 全庫紀錄），並套用每 IP 速率限制與每日配額保護。正式環境部署時，請務必為策略管理與氣閘裁決 API 加上伺服器端認證。

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=airlock">
    <img src="./docs/assets/console-airlock-trust.png" alt="ImmunoGate 02 Airlock & Trust — 校準式三類裁決工作台" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=graph">
    <img src="./docs/assets/console-threat-graph.png" alt="ImmunoGate 03 Threat Intel — MongoDB 原生 $graphLookup 威脅知識圖譜" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=benchmark">
    <img src="./docs/assets/console-benchmark-hub.png" alt="ImmunoGate 04 Verify & Deploy — 48 題基準儀表板與混淆矩陣" width="100%" />
  </a>
</p>

---

## 60 秒快速導入（任何 TypeScript / Next.js 專案）

### 1. 安裝並初始化 MongoDB Atlas 結構
```bash
npm install immunogate

# 自動建立 Collections、Native TTL Index、Atlas Vector Search 索引、
# 16 組 OWASP LLM01 起始樣本，以及 .cursorrules / AGENTS.md
npx immunogate init
```

### 2. 5 行程式碼掛進 Next.js / Vercel AI SDK API Route
```ts
import { createImmunoGate, wrapUntrustedContext } from "immunogate";
import { withImmunoGate } from "immunogate/next";

const gate = createImmunoGate({
  mongoUri: process.env.MONGODB_URI!,
  dbName: "my_rag_app",
  // 選填：在 Gate 3 插上專門的 Prompt Injection 分類器
  // rerank: { provider: "prompt-guard", model: "meta-llama/Llama-Prompt-Guard-2-86M" },
});

export const POST = withImmunoGate(
  async (_req, { prompt, safeDocuments }) => {
    // 只有通過 Gate 1 RBAC 與 Chunk 掃描的安全文件會進入你的 LLM！
    const context = wrapUntrustedContext(safeDocuments);
    return Response.json({ prompt, context });
  },
  { shield: gate, docsCollection: "knowledge_base", getRole: (req) => verifyJwtRole(req) }
);
```
完整最小範例請見 [`examples/nextjs-rag`](./examples/nextjs-rag)。

### 3. 在終端機或 CI 執行自動化安全驗證與外部基準測試
```bash
# 7 題端到端煙霧與回歸檢查（可作為 CI 門檻）
npx immunogate test --min-score 90

# 執行內建 48 題基準，或直接載入任何外部 JSONL 資料集評測
npx immunogate benchmark --mode local --markdown
npx immunogate benchmark --dataset path/to/eval.jsonl --mode live --markdown

# 使用 .env.local 裡的真實金鑰，並排對照離線規則 vs Voyage / Prompt Guard 2 / Gemini（655 題公開集）
node scripts/external-benchmark.mjs --mode compare --write
```

### 4. 啟動本地／團隊 Developer Studio（`npx immunogate studio`）
```bash
# 預設僅綁定本機迴路（http://127.0.0.1:4111）
npx immunogate studio

# 內網或團隊部署（非本機 --host 未提供 --token 時會 fail-closed 拒絕啟動）
npx immunogate studio --host 0.0.0.0 --token "$IMMUNOGATE_STUDIO_TOKEN"
```
內建三道防線開關、`$graphLookup` 威脅圖譜、Prompt 歷史搜尋、例外守則與 Append-Only 審計日誌、校準式氣閘工作台與基準實測，直接連線你自己的 Atlas 資料庫。

---

## 可插拔 AI 供應商與專門分類器（零綁定）

| 能力層 | 建議預設組合 | 內建替代方案 |
| :--- | :--- | :--- |
| **Embeddings（Gate 1 & Gate 2，1024 維）** | **Voyage AI**（`voyage-3.5`） | OpenAI（`text-embedding-3-small`）、Google Gemini（`gemini-embedding-001`）、外部傳入 `queryVector` 或自訂 `embedFn` |
| **Gate 3 意圖 / 注入分類器** | **專門分類器（`prompt-guard`）** → **LLM Judge（`gemini` / `openai`）** | **Meta Llama Prompt Guard 2**（`meta-llama/Llama-Prompt-Guard-2-86M`）、**ProtectAI DeBERTa-v3**、自架 `endpoint`、Google Gemini、OpenAI、Voyage Rerank（`rerank-2.5`，備援）、離線 Heuristic Fallback 或自訂 `judgeFn` |
| **資料庫與索引** | **MongoDB Atlas M0+**（`$vectorSearch`、`$graphLookup`、Native TTL、Change Streams） | 索引尚未建立時自動降級為有上限的 Atlas Cosine Fallback |

---

## 資安模型、透明外部實測與 AppSec 衛生

完整威脅模型、**OWASP LLM Top 10（2025）覆蓋矩陣**、**Explicit Non-Goals** 與漏洞私密通報流程請參閱 **[`SECURITY.md`](./SECURITY.md)**。

我們嚴格區分「確定性安全保證」與「機率性縱深防禦」，並**並列公開 Precision、Recall 與 FPR** 與所有漏網範例：

<p align="center">
  <a href="./docs/EXTERNAL_BENCHMARK.md">
    <img src="./docs/assets/benchmark-recall-fpr-latency.png" alt="5 引擎實測權衡圖：safe-guard Recall 對比 NotInject 誤殺率與平均延遲" width="100%" />
  </a>
</p>

| 驗證面向 | 測試基準 / 工具 | 實測結果（先列 `655/655` 全量 · 雲端分層抽樣清楚標註） | 完整報告 / 重現腳本 |
| :--- | :--- | :--- | :--- |
| **防誤殺壓力測試（Over-Defense）** | [`leolee99/NotInject`](https://huggingface.co/datasets/leolee99/NotInject)（339 題含 1–3 個觸發詞的合法問句） | **全量 339/339：** 離線 **0.0% FPR**（0.08ms）· Meta Llama Prompt Guard 2（`86M` 本機自架）**6.5% FPR**（17ms）· ProtectAI DeBERTa-v3（本機自架）`42.8%` FPR（17ms）· **雲端抽樣：** Gemini（`n=40/40`）**2.5% FPR**（~3.4s）· Voyage `rerank-2.5`（`n=17/40`）`64.7%` FPR | [`docs/EXTERNAL_BENCHMARK.md`](./docs/EXTERNAL_BENCHMARK.md) |
| **外部未見過野生攻擊集** | [`deepset/prompt-injections`](https://huggingface.co/datasets/deepset/prompt-injections) ＋ [`xTRam1/safe-guard`](https://huggingface.co/datasets/xTRam1/safe-guard-prompt-injection) | **全量 655/655：** ProtectAI DeBERTa-v3（本機自架）`safe-guard` **79.4% Rec / 0.0% FPR**、`deepset` **36.7% Rec / 0.0% FPR**（~29ms）· Llama Prompt Guard 2（本機自架）`safe-guard` **47.6% Rec / 0.0% FPR**（~23ms）· 離線 **22.0% Rec / 0.0% FPR**（0.1ms）· **雲端分層抽樣（`n=116/120`）：** Gemini `safe-guard` **100.0% Rec / 0.0% FPR**、`deepset` **53.8% Rec**（~3.0s） | [`scripts/prompt-guard-sidecar.py`](./scripts/prompt-guard-sidecar.py) |
| **RAG 管線接線驗證（Before vs After）** | Promptfoo **自建 8 題 RAG 情境**（Mock LLM；RBAC 外洩 / PDF 投毒 / 直接、ChatML、角色扮演、中文與 Unicode 注入） | **自建情境攻擊成功率 100.0% → 0.0%** · 2/2 合法查詢保留 *（驗證 RBAC 與三關管線接線，非外部野生攔截率）* | [`docs/REDTEAM_BEFORE_AFTER.md`](./docs/REDTEAM_BEFORE_AFTER.md) |
| **程式碼與依賴安全衛生** | GitHub **CodeQL SAST**（`security-extended`）＋ `npm audit` ＋ SDK 測試套件 | **CodeQL 0 告警 · SDK `npm audit` 0 漏洞（`mongodb@^7.10.1`）· 35/35 測試全過** | [`SECURITY.md`](./SECURITY.md) |

- **確定性硬防線**：Gate 1 MongoDB `$vectorSearch` RBAC 過濾、Fail-Closed `withImmunoGate` 與 Studio `--token` / `authorize(req)` 驗證、Model-Scoped SHA-256 `prompt_cache`、隱形 Unicode 標籤剝離、有上限 Fallback（`allowFallbackScan: false`）、Gate 3 外部裁判失敗降級明確警示（`verdict.warnings`，正式環境建議設 `onJudgeError: "block"`），以及不可竄改的 Append-Only 審計日誌。
- **明確邊界與資料外送取捨**：ImmunoGate 專注於 **Input ＋ Retrieval ＋ Governance**。所有儲存、權限、快取與審計紀錄皆留在你自己的 MongoDB Atlas；若需要 **100% 零資料外送（Zero-Egress）**，請於 Gate 3 搭配自架分類器（[`scripts/prompt-guard-sidecar.py`](./scripts/prompt-guard-sidecar.py)）或離線模式（改接雲端 Judge 則僅會將 Prompt 文字送往你指定的模型商）。正式環境請搭配伺服器端身分驗證（`getRole`）、LLM 輸出端 DLP（OWASP LLM02/05）、多輪拆分攻擊視窗掃描與高風險 Agent 工具人工確認（OWASP LLM06）。

---

## Monorepo 目錄結構

```text
├── packages/
│   └── immunogate/                # 可發佈的 npm 套件（`immunogate` SDK + CLI + Studio）
│       ├── src/
│       │   ├── shield.ts          # 3-Gate Atlas 核心引擎、PII 遙測、審計日誌、例外守則、$graphLookup 與自動失效
│       │   ├── calibration.ts     # 純函式信任推導與不可關閉 1/5 強制抽查規則引擎
│       │   ├── benchmark.ts       # 內建 48 題基準、外部 JSONL 解析器與報表產生器
│       │   ├── graph.ts           # threat_graph_edges 建構器、原生 $graphLookup Pipeline 與圖譜組裝
│       │   ├── sanitize.ts        # Unicode 剝離、Chunk 掃描、wrapUntrustedContext() 與 redactPii()
│       │   ├── providers.ts       # Voyage AI / Meta Llama Prompt Guard 2 / OpenAI / Gemini / 防 ReDoS Heuristic 轉接器
│       │   ├── antibodies.ts      # 16 組 OWASP LLM01 起始樣本與煙霧測試集
│       │   ├── next.ts            # Fail-Closed Next.js App Router `withImmunoGate` Middleware
│       │   ├── cli.ts             # `npx immunogate init | test | benchmark | status | studio`
│       │   └── studio-server.ts   # 本地／團隊 Developer Studio 伺服器（含常數時間 authToken 與 authorize() 鉤子）
│       └── package.json
├── benchmarks/promptfoo/          # Promptfoo Before vs After RAG 紅隊設定檔、Provider 與執行腳本
├── scripts/
│   ├── external-benchmark.mjs     # 可重現的 655 題 HuggingFace 離線與 Live 多模型並排評測腳本
│   └── seed.ts                    # 示範用 Atlas 資料庫種子腳本
├── docs/
│   ├── BENCHMARK.md               # 48 題離線 CI 回歸基準報告
│   ├── EXTERNAL_BENCHMARK.md      # 655 題未見過 HuggingFace 第三方資料集實測與誤差分析
│   ├── REDTEAM_BEFORE_AFTER.md    # Promptfoo Before vs After RAG 攻擊成功率報告
│   └── assets/                    # v1.4.1 主控台展示圖
├── examples/nextjs-rag/           # 5 行 Next.js App Router 最小整合範例
├── src/                           # 線上 4-Workspace 主控台（Next.js 15）
├── atlas-indexes/                 # MongoDB Atlas Vector Search 索引定義範本
├── SECURITY.md                    # 正式威脅模型、OWASP LLM 2025 覆蓋矩陣與漏洞通報政策
└── .github/workflows/             # ci.yml · codeql.yml（SAST）· security-audit.yml（依賴與回歸門檻）
```

## 本地開發（Monorepo）

```bash
npm install
cp .env.example .env.local       # 選填；不填也能直接以 PREVIEW SIM 預覽完整 UI，填入 Atlas + Voyage / HF_TOKEN / Gemini 金鑰即啟用 Live 模式
npm run test:sdk                 # 執行 SDK、校準引擎、Prompt Guard 2、$graphLookup、基準與 Studio 認證測試（35 項測試）
npm run typecheck                # 檢查根目錄 App 與 immunogate 套件型別
npm run dev                      # 在 http://localhost:3000 啟動主控台（免 .env.local 即可操作）
```

---

## 社群交流與企業落地諮詢

ImmunoGate 核心 SDK、CLI 與單團隊 Studio **100% 採 MIT 開源**。  
如果你的團隊正在 MongoDB Atlas 上建置企業級 RAG，想討論權限模型設計、客製 Gate 3 分類器整合或正式環境導入，歡迎開啟 [GitHub Issue / Discussion](https://github.com/BenTsai0212/immunogate/issues) 或透過 [@BenTsai0212](https://github.com/BenTsai0212) 聯絡。

<details>
<summary>早期 Buildathon v1.0 展示影片（歷史存檔）</summary>

https://github.com/user-attachments/assets/fddcab91-daae-46f0-ba46-42313a8d7ad1

</details>

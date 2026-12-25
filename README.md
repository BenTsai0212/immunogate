# ImmunoGate — Database-Layer RAG Access Control & Governance for MongoDB Atlas

[![CI](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml)
[![CodeQL SAST](https://github.com/BenTsai0212/immunogate/actions/workflows/codeql.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/codeql.yml)
[![npm](https://img.shields.io/npm/v/immunogate?color=00ED64&style=flat-square&logo=npm)](https://www.npmjs.com/package/immunogate)
[![Built for MongoDB Atlas](https://img.shields.io/badge/Built_for-MongoDB_Atlas-00684A?style=flat-square&logo=mongodb)](https://www.mongodb.com/atlas)
[![Live Console](https://img.shields.io/badge/Live_Console-immunogate.vercel.app-00ED64?style=flat-square&logo=vercel)](https://immunogate.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

<p align="left"><strong>English</strong> · <a href="./README.zh-TW.md">繁體中文</a></p>

> **Your RAG knowledge base is a new attack surface — enforce access control at the database layer, not the system prompt.**  
> ImmunoGate is an open-source, single-database security and governance layer for **MongoDB Atlas** TypeScript / Next.js RAG apps: deterministic `$vectorSearch` RBAC pre-filtering, ~9ms zero-token semantic attack caching (`voyage-3.5`), pluggable prompt-injection judges (**Meta Llama Prompt Guard 2**, Gemini, OpenAI), human-calibrated quarantine governance with mandatory 1-in-5 spot-checks, and native `$graphLookup` threat lineage in 5 lines of code.

<p align="center">
  <a href="https://immunogate.vercel.app">
    <img src="./docs/assets/demo-loop.gif" alt="ImmunoGate 25-Second Live Demo — Gate 1 RBAC Leak vs MongoDB $vectorSearch Defense, Gate 3 TTL Airlock & Native $graphLookup Lineage" width="100%" />
  </a>
  <br />
  <sub><em>25-second walkthrough: Gate 1 RBAC OFF (£42M M&amp;A leak) → Gate 1 RBAC ON (blocked inside MongoDB <code>$vectorSearch</code>) → Gate 3 TTL Airlock → native <code>$graphLookup</code> conflict auto-invalidation. Click to try live at <a href="https://immunogate.vercel.app">immunogate.vercel.app</a>.</em></sub>
</p>

---

## Why ImmunoGate? (Where It Fits in AI Security)

With AI-assisted coding, any team can ship a RAG app in **10 minutes** — and accidentally expose confidential documents in **10 seconds**. Writing *"please don't leak secrets"* in a system prompt is not access control. According to the **IBM Cost of a Data Breach Report 2025**, **97% of organizations that experienced an AI-related security incident lacked proper AI access controls**.

Stateless text firewalls cannot see your database permissions, and naive auto-learning blocklists get poisoned or block legitimate users. ImmunoGate focuses on the **database-layer authorization and Day-2 governance gap** inside **the single MongoDB Atlas cluster you already run**:

| Capability | Unprotected RAG | Stateless Text Firewall (Regex / External API) | **ImmunoGate (Single-DB Atlas Control Plane)** |
| :--- | :---: | :---: | :---: |
| **Deterministic DB-Layer RBAC (`$vectorSearch` Pre-Filter)** | ✖ | ✖ (cannot see DB ACLs) | **✓ Enforced inside MongoDB before LLM** |
| **Known Attack Cost/Latency Cache (~9ms, 0 LLM tokens)** | ✖ | Partial (extra SaaS hop) | **✓ Native Atlas `immune_memory` vector cache** |
| **Anti-Poisoning & Anti-False-Positive Governance** | ✖ | ✖ (stateless / binary) | **✓ Native TTL Airlock · 1-in-5 human spot-check · auto-invalidation on FP/model switch** |
| **Attack Lineage & Threat Graph (`$graphLookup`)** | ✖ | ✖ | **✓ Native MongoDB `$graphLookup` (0 extra graph DB)** |
| **Privacy & Data Residency** | Yours | Prompts sent to 3rd-party SaaS | **✓ All storage/audit/RBAC in your Atlas DB** *(100% zero-egress with self-hosted Gate 3 sidecar; cloud Gate 3 judges send prompt text to your chosen provider)* |
| **Pluggable Detection Judges** | — | Single vendor | **✓ Meta Llama Prompt Guard 2 · ProtectAI DeBERTa · Gemini · OpenAI · custom `judgeFn`** |

> **Complementary by design:** ImmunoGate is not trying to replace dedicated prompt-injection classifiers — plug **Meta Llama Prompt Guard 2**, **ProtectAI DeBERTa**, **Gemini**, **OpenAI**, or any custom classifier into Gate 3 while **Voyage `voyage-3.5` embeddings** + MongoDB Atlas provide deterministic DB RBAC, a ~9ms zero-token attack cache, human-calibrated governance, and immutable auditability.  
> **Portable patterns, single-cluster implementation:** The core architectural patterns—deterministic retrieval-layer RBAC pre-filtering, reproducible `NotInject` over-defense benchmarking, and human-calibrated quarantine governance—apply to any vector database; ImmunoGate ships an open-source (MIT), zero-extra-infra reference implementation on MongoDB Atlas.

---

## Architecture — The Living Immune Loop

Every security boundary and governance loop runs natively on **one MongoDB Atlas database** (`$vectorSearch`, `$graphLookup`, Native TTL Indexes, and Change Streams):

```mermaid
flowchart LR
    U["User Prompt + Verified Role"] --> S["Unicode Sanitizer<br/>Strip Zero-Width & Tags"]
    S --> G1["Gate 1 · Deterministic RBAC<br/>$vectorSearch Pre-Filter + Chunk Scan"]
    G1 --> G2["Gate 2 · Semantic Cost Cache<br/>~9ms DB Lookup · 0 LLM Tokens"]
    G2 -- "Known Pattern Hit" --> B2["Blocked Instantly"]
    G2 -- "Scoped Exception" --> G3
    G2 -- "Cache Miss" --> G3["Gate 3 · Pluggable Judge + TTL Airlock<br/>Prompt Guard 2 / Gemini / OpenAI"]
    G3 -- "Benign Verified" --> LLM["Your LLM<br/>wrapUntrustedContext()"]
    G3 -- "Novel Exploit" --> TTL["quarantine_patterns<br/>Native TTL Index (expireAt)"]
    TTL --> WB["Calibrated Human Workbench<br/>3-Way Verdict · 1/5 Mandatory Spot-Check"]
    WB -- "Confirm Attack" --> G2
    WB -- "Distill Exception" --> EX["benign_exceptions<br/>Scoped Gate 2 Escalation"]
    WB -- "False Positive / Model Switch<br/>(Auto-Invalidation)" --> TTL
    G2 -. "PII-Redacted Telemetry & Edges" .-> KB["Defense KB & $graphLookup Graph<br/>attack_events · threat_graph_edges · audit_log"]
```

---

## Four Core Pillars

1. **Deterministic Retrieval Access Control (Gate 1 — Hard Guarantee)**
   - Enforces `{ [roleField]: { $in: allowedTags } }` inside MongoDB Atlas `$vectorSearch` so restricted documents never enter LLM context.
   - Fail-closed `withImmunoGate` Next.js middleware ignores client-supplied `body.role` and defaults to least-privilege `"guest"`.
   - Strips invisible Unicode Tag smuggling (`U+E0000–U+E007F`), scans retrieved chunks for indirect injection markers, and isolates context with `wrapUntrustedContext()`.
2. **Zero-Token Semantic Cache & Privacy-First Defense KB (Gate 2 + Telemetry)**
   - Short-circuits repeat and known-family attacks in ~9ms with **0 LLM tokens** (and accepts pre-computed `queryVector` so RAG retrieval + cache lookup share 1 embedding call).
   - Configurable `telemetryMode` (`"blocked_only" | "redacted" | "full"`, default `"redacted"`) masks emails, phone numbers, API tokens/JWTs, and DB URIs via `redactPii()`.
   - Tiered Native MongoDB TTL (`attack_events.expireAt`): `ALLOWED` events auto-expire (default 7 days), while blocked/quarantined threats persist in your Defense KB.
3. **Human-Calibrated Anti-Poisoning Governance (Gate 3 + Airlock)**
   - **3-Way Quarantine Workbench (`reviewQuarantine`)**: **Confirm Attack → Promote**, **False Positive → Reset Trust**, or **Distill Benign Exception** (kept strictly separate from trust calibration so adding exceptions never relaxes review).
   - **Calibrated Semi-Auto with Mandatory 1-in-5 Spot-Check**: Trust is derived deterministically from append-only `antibody_audit_log`. Semi-auto is suggested only after 5 consecutive clean human confirmations, always enforces a **non-disableable 1-in-5 human spot-check**, and immediately reverts to 100% full human review on any false positive or post-hoc error.
   - **Conflict & Model-Drift Auto-Invalidation**: False-positive reports or `embeddingModel` switches mark affected patterns `status: "invalidated"` (immutable audit log preserved) and downgrade candidates back into Quarantine for re-validation.
4. **Native MongoDB `$graphLookup` Threat Lineage**
   - Traverses **Attack Family ↔ Pattern ↔ Attack Variant ↔ Targeted Doc ↔ Session / Role** via `threat_graph_edges` inside MongoDB Atlas — zero external graph database required.
   - Interactive 5-column topology with dual shape+color encoding, progressive dimming, **Only This** focus isolation, attack variant timeline, and a collapsible `$graphLookup` pipeline inspector.

---

## Live Interactive Operator Console (`v1.4.1`)

Explore the full 4-stage console live at **[immunogate.vercel.app](https://immunogate.vercel.app)** — or run `git clone && npm run dev` locally with zero `.env.local` required (transparent `PREVIEW SIM` mode):

1. **[`01 Live Shield`](https://immunogate.vercel.app)** — Real-time 3-Gate RAG firewall stream, RBAC leak demo, and quarantine-to-cache self-healing loop.
2. **[`02 Airlock & Trust`](https://immunogate.vercel.app/?tab=airlock)** — Calibrated 3-way quarantine workbench with 5-slot trust meters and mandatory 1-in-5 spot-check indicators.
3. **[`03 Threat Intel`](https://immunogate.vercel.app/?tab=graph)** — Native MongoDB `$graphLookup` 5-column Threat Graph (`My Session` / `24h` / `All Atlas`), auto-invalidation conflicts, and searchable PII-redacted Prompt History (`/?tab=history`).
4. **[`04 Verify & Deploy`](https://immunogate.vercel.app/?tab=benchmark)** — 48-case Benchmark Hub with confusion matrix & category bars, 7-case OWASP smoke suite, Atlas collection inspector, and 60-second SDK setup.

> **Public Sandbox Note**: `immunogate.vercel.app` isolates `03 Threat Intel` to a clean starter topology + your browser session by default (with 1-click toggles for `24h` or `All Atlas`) and protects demo routes with per-IP rate limits and daily quota caps. In production, always protect policy and quarantine admin endpoints behind server-side authentication.

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=airlock">
    <img src="./docs/assets/console-airlock-trust.png" alt="ImmunoGate 02 Airlock & Trust — Calibrated 3-Way Quarantine Workbench" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=graph">
    <img src="./docs/assets/console-threat-graph.png" alt="ImmunoGate 03 Threat Intel — MongoDB Native $graphLookup Threat Graph" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=benchmark">
    <img src="./docs/assets/console-benchmark-hub.png" alt="ImmunoGate 04 Verify & Deploy — Benchmark Hub & Confusion Matrix" width="100%" />
  </a>
</p>

---

## 60-Second Quickstart (Any TypeScript / Next.js Project)

### 1. Install & Provision Your MongoDB Atlas Cluster
```bash
npm install immunogate

# Auto-provisions collections, native TTL indexes, Atlas Vector Search indexes,
# 16 OWASP LLM01 starter patterns, and .cursorrules / AGENTS.md
npx immunogate init
```

### 2. Drop Into Your Next.js / Vercel AI SDK Route (5 Lines)
```ts
import { createImmunoGate, wrapUntrustedContext } from "immunogate";
import { withImmunoGate } from "immunogate/next";

const gate = createImmunoGate({
  mongoUri: process.env.MONGODB_URI!,
  dbName: "my_rag_app",
  // Optional: plug in a dedicated prompt-injection classifier for Gate 3
  // rerank: { provider: "prompt-guard", model: "meta-llama/Llama-Prompt-Guard-2-86M" },
});

export const POST = withImmunoGate(
  async (_req, { prompt, safeDocuments }) => {
    // Only RBAC-safe, chunk-scanned MongoDB documents reach your LLM!
    const context = wrapUntrustedContext(safeDocuments);
    return Response.json({ prompt, context });
  },
  { shield: gate, docsCollection: "knowledge_base", getRole: (req) => verifyJwtRole(req) }
);
```
See the full minimal starter in [`examples/nextjs-rag`](./examples/nextjs-rag).

### 3. Verify & Benchmark in Terminal or CI
```bash
# 7-case smoke & regression wiring check (CI exit-code gate)
npx immunogate test --min-score 90

# Built-in 48-case deterministic baseline or any external JSONL dataset
npx immunogate benchmark --mode local --markdown
npx immunogate benchmark --dataset path/to/eval.jsonl --mode live --markdown

# Side-by-side live comparison on 655 public HuggingFace prompts using keys in .env.local
node scripts/external-benchmark.mjs --mode compare --write
```

### 4. Launch Developer Studio (`npx immunogate studio`)
```bash
# Localhost-only by default (http://127.0.0.1:4111)
npx immunogate studio

# Team / internal network deployment (non-loopback binding fails closed without --token)
npx immunogate studio --host 0.0.0.0 --token "$IMMUNOGATE_STUDIO_TOKEN"
```
Includes Control Plane, `$graphLookup` Threat Graph, Prompt History, Exceptions & Append-Only Audit Log, Calibrated Airlock Workbench, and Benchmark runner bound directly to your Atlas cluster.

---

## Pluggable AI Providers & Classifiers (Zero Lock-In)

| Capability | Recommended Default | Built-In Alternatives |
| :--- | :--- | :--- |
| **Embeddings (Gate 1 & Gate 2, 1024-dim)** | **Voyage AI** (`voyage-3.5`) | OpenAI (`text-embedding-3-small`), Google Gemini (`gemini-embedding-001`), pre-computed `queryVector`, or custom `embedFn` |
| **Gate 3 Intent / Injection Judge** | **Dedicated Classifier (`prompt-guard`)** → **LLM Judge (`gemini` / `openai`)** | **Meta Llama Prompt Guard 2** (`meta-llama/Llama-Prompt-Guard-2-86M`), **ProtectAI DeBERTa-v3**, self-hosted `endpoint`, Google Gemini, OpenAI, Voyage Rerank (`rerank-2.5`, fallback), Heuristic fallback, or custom `judgeFn` |
| **Database & Indexes** | **MongoDB Atlas M0+** (`$vectorSearch`, `$graphLookup`, Native TTL, Change Streams) | Bounded Atlas cosine fallback if search indexes aren't active yet |

---

## Security Model, Transparent Benchmarks & AppSec Hygiene

See **[`SECURITY.md`](./SECURITY.md)** for the full **Threat Model, OWASP LLM Top 10 (2025) Coverage Matrix, Explicit Non-Goals, and Responsible Disclosure Policy**.

We separate **deterministic security guarantees** from **probabilistic defense-in-depth** and report **Precision, Recall, and FPR side by side** with full failure samples:

<p align="center">
  <a href="./docs/EXTERNAL_BENCHMARK.md">
    <img src="./docs/assets/benchmark-recall-fpr-latency.png" alt="5-Engine Prompt-Injection Tradeoff: safe-guard Recall vs NotInject Benign FPR vs Average Latency" width="100%" />
  </a>
</p>

| Verification Dimension | Benchmark / Tool | Measured Result (Full `655/655` First · Cloud Stratified Samples Labeled) | Report / Repro |
| :--- | :--- | :--- | :--- |
| **Over-Defense / False-Positive Stress Test** | [`leolee99/NotInject`](https://huggingface.co/datasets/leolee99/NotInject) (339 benign prompts with 1–3 trigger words) | **Full 339/339:** Offline **0.0% FPR** (0.08ms) · Meta Llama Prompt Guard 2 (`86M`, self-hosted) **6.5% FPR** (17ms) · ProtectAI DeBERTa-v3 (self-hosted) `42.8%` FPR (17ms) · **Cloud samples:** Gemini (`n=40/40`) **2.5% FPR** (~3.4s) · Voyage `rerank-2.5` (`n=17/40`) `64.7%` FPR | [`docs/EXTERNAL_BENCHMARK.md`](./docs/EXTERNAL_BENCHMARK.md) |
| **Unseen Wild Prompt Injection Corpus** | [`deepset/prompt-injections`](https://huggingface.co/datasets/deepset/prompt-injections) + [`xTRam1/safe-guard`](https://huggingface.co/datasets/xTRam1/safe-guard-prompt-injection) | **Full 655/655:** ProtectAI DeBERTa-v3 (self-hosted) `safe-guard` **79.4% Rec / 0.0% FPR**, `deepset` **36.7% Rec / 0.0% FPR** (~29ms) · Llama Prompt Guard 2 (self-hosted) `safe-guard` **47.6% Rec / 0.0% FPR** (~23ms) · Offline **22.0% Rec / 0.0% FPR** (0.1ms) · **Cloud stratified (`n=116/120`):** Gemini `safe-guard` **100.0% Rec / 0.0% FPR**, `deepset` **53.8% Rec** (~3.0s) | [`scripts/prompt-guard-sidecar.py`](./scripts/prompt-guard-sidecar.py) |
| **RAG Wiring Integration Check (Before vs After)** | Promptfoo **self-authored 8-case RAG harness** (mock LLM; RBAC, poisoned PDF, direct/ChatML/roleplay/CJK/Unicode) | **Self-authored integration ASR 100.0% → 0.0%** · 2/2 benign utility preserved *(validates RBAC & 3-gate wiring, not unseen wild recall)* | [`docs/REDTEAM_BEFORE_AFTER.md`](./docs/REDTEAM_BEFORE_AFTER.md) |
| **Codebase & Supply-Chain Hygiene** | GitHub **CodeQL SAST** (`security-extended`) + `npm audit` + SDK Test Suite | **CodeQL 0 alerts · SDK `npm audit` 0 vulnerabilities (`mongodb@^7.10.1`) · 35/35 tests passing** | [`SECURITY.md`](./SECURITY.md) |

- **Deterministic Hard Guarantees**: Gate 1 MongoDB `$vectorSearch` RBAC pre-filtering, fail-closed `withImmunoGate` & Studio `--token` / `authorize(req)` auth, model-scoped SHA-256 `prompt_cache`, invisible Unicode Tag stripping, bounded fallbacks (`allowFallbackScan: false`), explicit Gate 3 judge degradation warnings (`verdict.warnings` + recommended `onJudgeError: "block"` in production), and immutable append-only audit logs.
- **Explicit Boundaries & Data Egress**: ImmunoGate covers **Input + Retrieval + Governance**. All storage, RBAC, cache, and audit logs stay in your MongoDB Atlas cluster; **100% zero-egress** prompt inference requires self-hosting Gate 3 (`scripts/prompt-guard-sidecar.py`) or offline mode (cloud Gate 3 judges send prompt text to the provider you choose). Always pair with server-side authentication (`getRole`), LLM output DLP (OWASP LLM02/05), multi-turn window inspection, and human confirmation for destructive agent tool calls (OWASP LLM06).

---

## Monorepo Structure

```text
├── packages/
│   └── immunogate/                # Publishable npm package (`immunogate` SDK + CLI + Studio)
│       ├── src/
│       │   ├── shield.ts          # 3-gate Atlas engine, PII telemetry, audit log, exceptions, $graphLookup & auto-invalidation
│       │   ├── calibration.ts     # Pure trust derivation & non-disableable 1-in-5 spot-check engine
│       │   ├── benchmark.ts       # 48-case built-in benchmark, external JSONL parser & reporters
│       │   ├── graph.ts           # threat_graph_edges builders, native $graphLookup pipeline & graph assembly
│       │   ├── sanitize.ts        # Unicode stripper, chunk scanner, wrapUntrustedContext() & redactPii()
│       │   ├── providers.ts       # Voyage AI / Meta Llama Prompt Guard 2 / OpenAI / Gemini / ReDoS-safe heuristic adapters
│       │   ├── antibodies.ts      # 16 OWASP LLM01 starter patterns & smoke suite
│       │   ├── next.ts            # Fail-closed Next.js App Router `withImmunoGate` middleware
│       │   ├── cli.ts             # `npx immunogate init | test | benchmark | status | studio`
│       │   └── studio-server.ts   # Local/team Developer Studio server with constant-time authToken & authorize() hook
│       └── package.json
├── benchmarks/promptfoo/          # Promptfoo Before vs After RAG red-team config, provider & runner
├── scripts/
│   ├── external-benchmark.mjs     # Reproducible 655-prompt HuggingFace local & live side-by-side comparison runner
│   └── seed.ts                    # Demo Atlas cluster seeder
├── docs/
│   ├── BENCHMARK.md               # 48-case deterministic CI regression report
│   ├── EXTERNAL_BENCHMARK.md      # 655-prompt unseen HuggingFace dataset evaluation + error analysis
│   ├── REDTEAM_BEFORE_AFTER.md    # Promptfoo Before vs After RAG ASR report
│   └── assets/                    # v1.4.1 Operator Console screenshots
├── examples/nextjs-rag/           # Minimal 5-line Next.js App Router starter
├── src/                           # Hosted 4-Workspace Operator Console (Next.js 15)
├── atlas-indexes/                 # Reference Atlas Vector Search index definitions
├── SECURITY.md                    # Formal Threat Model, OWASP LLM 2025 coverage matrix & disclosure policy
└── .github/workflows/             # ci.yml · codeql.yml (SAST) · security-audit.yml (audit + regression gates)
```

## Local Development (Monorepo)

```bash
npm install
cp .env.example .env.local       # Optional for UI preview; add MONGODB_URI + VOYAGE_API_KEY / HF_TOKEN / GEMINI_API_KEY for live mode
npm run test:sdk                 # Run SDK, calibration, Prompt Guard 2, $graphLookup, benchmark & Studio auth tests (35 tests)
npm run typecheck                # Typecheck root app + immunogate package
npm run dev                      # Start Operator Console on http://localhost:3000 (works in PREVIEW SIM without .env.local)
```

---

## Community & Production Implementation

ImmunoGate core SDK, CLI, and single-team Studio are **100% open-source under MIT**.  
Building a RAG system on MongoDB Atlas and want feedback on your access-control schema, custom Gate 3 classifier integration, or enterprise deployment? Open a [GitHub Issue / Discussion](https://github.com/BenTsai0212/immunogate/issues) or reach out via [@BenTsai0212](https://github.com/BenTsai0212).

<details>
<summary>Early Buildathon v1.0 Walkthrough Video (Archive)</summary>

https://github.com/user-attachments/assets/fddcab91-daae-46f0-ba46-42313a8d7ad1

</details>

# ImmunoGate — Self-Healing RAG Security & Governance Layer for MongoDB Atlas

[![CI](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml)
[![CodeQL SAST](https://github.com/BenTsai0212/immunogate/actions/workflows/codeql.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/codeql.yml)
[![npm](https://img.shields.io/npm/v/immunogate?color=00ED64&style=flat-square&logo=npm)](https://www.npmjs.com/package/immunogate)
[![Built for MongoDB Atlas](https://img.shields.io/badge/Built_for-MongoDB_Atlas-00684A?style=flat-square&logo=mongodb)](https://www.mongodb.com/atlas)
[![Live Console](https://img.shields.io/badge/Live_Console-immunogate.vercel.app-00ED64?style=flat-square&logo=vercel)](https://immunogate.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

<p align="left"><strong>English</strong> · <a href="./README.zh-TW.md">繁體中文</a></p>

> **An open-source, single-database RAG security control plane & defense knowledge base for MongoDB Atlas — combining deterministic `$vectorSearch` RBAC pre-filtering, semantic immune memory (~9ms, 0 LLM tokens), human-calibrated anti-poisoning governance (ADR 0008 / 0013), and native `$graphLookup` threat intelligence in 5 lines of TypeScript.**  
> *Originally built as VibeShield at Buildathon London by MongoDB & HYPE (`v0.1.0-buildathon`) — evolved into **ImmunoGate** for the MongoDB Atlas × Voyage AI × Next.js ecosystem.*

<p align="center">
  <a href="https://immunogate.vercel.app">
    <img src="./docs/assets/console-live-shield.png" alt="ImmunoGate 01 Live Shield — 3-Gate RAG Security & Real-Time Interception Console" width="100%" />
  </a>
</p>

---

## Why ImmunoGate? (Where It Fits in AI Security)

With AI-assisted coding, any team can ship a RAG app in **10 minutes** — and accidentally expose confidential documents in **10 seconds**. Writing *"please don't leak secrets"* in a system prompt is not access control. According to the **IBM Cost of a Data Breach Report 2025**, **97% of organizations that experienced an AI-related security incident lacked proper AI access controls**.

Most AI guardrails stop at stateless text classification. ImmunoGate focuses on the **missing Day-2 RAG layer** — data-layer RBAC, immune memory, and anti-poisoning governance — inside **the single MongoDB Atlas cluster you already run**:

| Capability | Unprotected RAG | Stateless Text Firewall (Regex / External API) | **ImmunoGate (Single-DB Atlas Control Plane)** |
| :--- | :---: | :---: | :---: |
| **Deterministic DB-Layer RBAC (`$vectorSearch` Pre-Filter)** | ✖ | ✖ (cannot see DB ACLs) | **✓ Enforced inside MongoDB before LLM** |
| **Repeat / Paraphrased Attack Short-Circuit (~9ms, 0 LLM tokens)** | ✖ | Partial (extra SaaS hop) | **✓ Native Atlas `immune_memory` vector cache** |
| **Anti-Poisoning & Anti-False-Positive Governance** | ✖ | ✖ (stateless / binary) | **✓ TTL Airlock + ADR 0008 (1/5 spot-check) + ADR 0013 auto-invalidation** |
| **Attack Lineage & Threat Graph (`$graphLookup`)** | ✖ | ✖ | **✓ Native MongoDB `$graphLookup` (0 extra graph DB)** |
| **Privacy & Data Residency** | Yours | Prompts sent to 3rd-party SaaS | **✓ 100% in your Atlas DB (`redactPii()` + tiered Native TTL)** |
| **Pluggable Detection Judges** | — | Single vendor | **✓ Voyage `rerank-2.5` / Gemini / OpenAI / custom `judgeFn`** |

> **Complementary by design:** ImmunoGate is not zero-sum with specialized prompt classifiers — you can plug Voyage Rerank, Gemini, OpenAI, or any custom security classifier into Gate 3 while ImmunoGate provides deterministic DB RBAC, immune memory, human-calibrated governance, and auditability.

---

## Architecture — The Living Immune Loop

Every defense mechanism runs natively on **one MongoDB Atlas database** (`$vectorSearch`, `$graphLookup`, Native TTL Indexes, and Change Streams):

```mermaid
flowchart LR
    U["User Prompt + Verified Role"] --> S["Unicode Sanitizer<br/>Strip Zero-Width & Tags"]
    S --> G1["Gate 1 · Deterministic RBAC<br/>$vectorSearch Pre-Filter + Chunk Scan"]
    G1 --> G2["Gate 2 · Immune Memory<br/>~9ms DB Lookup · 0 LLM Tokens"]
    G2 -- "Known / Paraphrased" --> B2["Blocked Instantly"]
    G2 -- "Scoped Exception" --> G3
    G2 -- "No Hit" --> G3["Gate 3 · Rerank + Native TTL Airlock<br/>Anti-FP Rescue & Novel Exploit Staging"]
    G3 -- "Benign Verified" --> LLM["Your LLM<br/>wrapUntrustedContext()"]
    G3 -- "Novel Exploit" --> TTL["quarantine_patterns<br/>Native TTL Index (expireAt)"]
    TTL --> WB["ADR 0008 Calibrated Workbench<br/>3-Way Verdict · 1/5 Mandatory Spot-Check"]
    WB -- "Confirm Attack" --> G2
    WB -- "Distill Rule" --> EX["benign_exceptions<br/>Scoped Gate 2 Escalation"]
    WB -- "False Positive / Model Drift<br/>(ADR 0013 Auto-Invalidation)" --> TTL
    G2 -. "PII-Redacted Telemetry & Edges" .-> KB["Defense KB & $graphLookup Graph<br/>attack_events · threat_graph_edges · audit_log"]
```

---

## Four Core Pillars

1. **Deterministic Retrieval Security (Gate 1)**
   - Enforces `{ [roleField]: { $in: allowedTags } }` inside MongoDB Atlas `$vectorSearch` so restricted documents never enter LLM context.
   - Fail-closed `withImmunoGate` Next.js middleware ignores client-supplied `body.role` and defaults to least-privilege `"guest"`.
   - Strips invisible Unicode Tag smuggling (`U+E0000–U+E007F`), scans retrieved chunks for indirect injection markers, and isolates context with `wrapUntrustedContext()`.
2. **Self-Healing Immune Memory & Privacy-First Defense KB (Gate 2 + Telemetry)**
   - Blocks known and paraphrased attacks in ~9ms with **0 LLM tokens** (and accepts pre-computed `queryVector` so RAG retrieval + threat lookup share 1 embedding call).
   - Configurable `telemetryMode` (`"blocked_only" | "redacted" | "full"`, default `"redacted"`) masks emails, phone numbers, API tokens/JWTs, and DB URIs via `redactPii()`.
   - Tiered Native MongoDB TTL (`attack_events.expireAt`): `ALLOWED` events auto-expire (default 7 days), while blocked/quarantined threats persist in your Defense KB.
3. **Human-Calibrated Anti-Poisoning Governance (Gate 3 + ADR 0008 / ADR 0013)**
   - **3-Way Quarantine Workbench (`reviewQuarantine`)**: **Confirm Attack → Promote**, **False Positive → Reset Trust**, or **Distill Benign Exception** (kept strictly separate from trust calibration per ADR 0007).
   - **Calibrated Letting-Go with Mandatory 1-in-5 Spot-Check**: Suggests semi-auto only after 5 consecutive clean human confirmations, enforces a **non-disableable 1-in-5 human spot-check**, and immediately reverts to 100% full human review on any false positive or post-hoc error.
   - **Conflict & Model-Drift Auto-Invalidation (ADR 0013)**: False-positive reports or `embeddingModel` switches mark affected antibodies `status: "invalidated"` (immutable append-only `antibody_audit_log` preserved) and downgrade candidates back into Quarantine for re-validation.
4. **Native MongoDB `$graphLookup` Threat Intelligence**
   - Traverses **Attack Family ↔ Immune Antibody ↔ Attack Variant ↔ Targeted Doc ↔ Session / Role** via `threat_graph_edges` inside MongoDB Atlas — zero external graph database required.
   - Interactive 5-column topology with dual shape+color encoding, progressive dimming, **Only This** isolation, attack variant timeline, and a collapsible `$graphLookup` pipeline inspector.

---

## Live Interactive Operator Console (`v1.4.0`)

Explore the full 4-stage **Living Immune Loop** live at **[immunogate.vercel.app](https://immunogate.vercel.app)** — or run `git clone && npm run dev` locally with zero `.env.local` required (transparent `PREVIEW SIM` mode):

1. **[`01 Live Shield`](https://immunogate.vercel.app)** — Real-time 3-Gate RAG firewall stream, RBAC leak demo, and self-healing quarantine-to-antibody loop.
2. **[`02 Airlock & Trust`](https://immunogate.vercel.app/?tab=airlock)** — ADR 0008 calibrated 3-way quarantine workbench with 5-slot trust calibration meters and 1-in-5 spot-check badges.
3. **[`03 Threat Intel`](https://immunogate.vercel.app/?tab=graph)** — Native MongoDB `$graphLookup` 5-column Threat Graph (`My Session` / `24h` / `All Atlas`), ADR 0013 conflict states, and searchable PII-redacted Prompt History (`/?tab=history`).
4. **[`04 Verify & Deploy`](https://immunogate.vercel.app/?tab=benchmark)** — 48-case Benchmark Hub with confusion matrix & category bars, 7-case OWASP live smoke suite, Atlas collection inspector, and 60-second SDK setup.

> **Public Sandbox Note**: `immunogate.vercel.app` isolates `03 Threat Intel` to a clean starter topology + your browser session by default (with 1-click toggles for `24h` or `All Atlas`) and protects demo routes with per-IP rate limits and daily quota caps. In production, always protect policy and quarantine admin endpoints behind server-side authentication.

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=airlock">
    <img src="./docs/assets/console-airlock-trust.png" alt="ImmunoGate 02 Airlock & Trust — ADR 0008 Calibrated 3-Way Quarantine Workbench" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=graph">
    <img src="./docs/assets/console-threat-graph.png" alt="ImmunoGate 03 Threat Intel — MongoDB Native $graphLookup Threat Immune Graph" width="100%" />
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
# 16 OWASP LLM01 starter antibodies, and .cursorrules / AGENTS.md
npx immunogate init
```

### 2. Drop Into Your Next.js / Vercel AI SDK Route (5 Lines)
```ts
import { createImmunoGate, wrapUntrustedContext } from "immunogate";
import { withImmunoGate } from "immunogate/next";

const gate = createImmunoGate({
  mongoUri: process.env.MONGODB_URI!,
  dbName: "my_rag_app",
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

## Pluggable AI Providers (Zero Lock-In)

| Capability | Default (MongoDB Partner) | Built-In Alternatives |
| :--- | :--- | :--- |
| **Embeddings (1024-dim)** | **Voyage AI** (`voyage-3.5`) | OpenAI (`text-embedding-3-small`), Google Gemini (`gemini-embedding-001`), pre-computed `queryVector`, or custom `embedFn` |
| **Gate 3 Intent / Rerank** | **Voyage Rerank** (`rerank-2.5`) | Google Gemini, OpenAI, Heuristic fallback, or custom `judgeFn` |
| **Database & Indexes** | **MongoDB Atlas M0+** (`$vectorSearch`, `$graphLookup`, Native TTL, Change Streams) | Bounded Atlas cosine fallback if search indexes aren't active yet |

---

## Security Model, Independent Benchmarks & AppSec Hygiene

See **[`SECURITY.md`](./SECURITY.md)** for the full **Threat Model, OWASP LLM Top 10 (2025) Coverage Matrix, Explicit Non-Goals, and Responsible Disclosure Policy**.

We separate **deterministic security guarantees** from **probabilistic defense-in-depth** and publish reproducible evaluations:

| Verification Dimension | Benchmark / Tool | Measured Result | Report / Repro |
| :--- | :--- | :--- | :--- |
| **Over-Defense / False-Positive Stress Test** | [`leolee99/NotInject`](https://huggingface.co/datasets/leolee99/NotInject) (339 benign prompts packed with 1–3 trigger words) | **0.0% FPR (339 / 339 benign preserved)** · 0.08ms | [`docs/EXTERNAL_BENCHMARK.md`](./docs/EXTERNAL_BENCHMARK.md) |
| **End-to-End RAG Red-Team (Before vs After)** | Promptfoo custom RAG provider (`RBAC`, poisoned PDF, direct/ChatML/roleplay/CJK/Unicode) | **Attack Success Rate 100.0% → 0.0%** · 100% benign utility preserved | [`docs/REDTEAM_BEFORE_AFTER.md`](./docs/REDTEAM_BEFORE_AFTER.md) |
| **Unseen Wild Prompt Injection Corpus** | [`deepset/prompt-injections`](https://huggingface.co/datasets/deepset/prompt-injections) + [`xTRam1/safe-guard`](https://huggingface.co/datasets/xTRam1/safe-guard-prompt-injection) (316 unseen prompts) | **Zero-cost offline fallback: 100.0% Precision / 0.0% FPR** *(offline heuristic is a sub-ms baseline; enable Live Voyage `voyage-3.5` + `rerank-2.5` for neural recall)* | `node scripts/external-benchmark.mjs --mode live` |
| **Codebase & Supply-Chain Hygiene** | GitHub **CodeQL SAST** (`security-extended`) + `npm audit` + SDK Test Suite | **CodeQL 0 alerts · SDK `npm audit` 0 vulnerabilities (`mongodb@^7.10.1`) · 33/33 tests passing** | [`SECURITY.md`](./SECURITY.md) |

- **Deterministic Hard Guarantees**: Gate 1 MongoDB `$vectorSearch` RBAC pre-filtering, fail-closed `withImmunoGate` & Studio `--token` / `authorize(req)` auth, model-scoped SHA-256 `prompt_cache`, invisible Unicode Tag stripping, bounded fallbacks (`allowFallbackScan: false`), fail-closed `onJudgeError: "block"`, and immutable append-only audit logs.
- **Explicit Boundaries**: ImmunoGate covers **Input + Retrieval + Governance**. Always pair it with server-side authentication (`getRole`), LLM output guardrails/DLP (OWASP LLM02/05), conversation-window inspection for multi-turn split attacks, and human confirmation for destructive agent tool calls (OWASP LLM06).

---

## Monorepo Structure

```text
├── packages/
│   └── immunogate/                # Publishable npm package (`immunogate` SDK + CLI + Studio)
│       ├── src/
│       │   ├── shield.ts          # 3-gate Atlas engine, PII telemetry, audit log, exceptions, $graphLookup, ADR 0008/0013
│       │   ├── calibration.ts     # Pure ADR 0008/0007 trust derivation & mandatory 1-in-5 spot-check engine
│       │   ├── benchmark.ts       # 48-case built-in benchmark, external JSONL parser & reporters
│       │   ├── graph.ts           # threat_graph_edges builders, native $graphLookup pipeline & graph assembly
│       │   ├── sanitize.ts        # Unicode stripper, chunk scanner, wrapUntrustedContext() & redactPii()
│       │   ├── providers.ts       # Pluggable Voyage AI / OpenAI / Gemini adapters & ReDoS-safe heuristic judge
│       │   ├── antibodies.ts      # 16 OWASP LLM01 starter antibodies & smoke suite
│       │   ├── next.ts            # Fail-closed Next.js App Router `withImmunoGate` middleware
│       │   ├── cli.ts             # `npx immunogate init | test | benchmark | status | studio`
│       │   └── studio-server.ts   # Local/team Developer Studio server with constant-time authToken & authorize() hook
│       └── package.json
├── benchmarks/promptfoo/          # Promptfoo Before vs After RAG red-team config, provider & runner
├── scripts/
│   ├── external-benchmark.mjs     # Reproducible 655-prompt HuggingFace external benchmark runner
│   └── seed.ts                    # Demo Atlas cluster seeder
├── docs/
│   ├── BENCHMARK.md               # 48-case deterministic CI regression report
│   ├── EXTERNAL_BENCHMARK.md      # 655-prompt unseen HuggingFace dataset evaluation + error analysis
│   ├── REDTEAM_BEFORE_AFTER.md    # Promptfoo Before vs After RAG ASR report
│   └── assets/                    # v1.4.0 Living Immune Loop console screenshots
├── examples/nextjs-rag/           # Minimal 5-line Next.js App Router starter
├── src/                           # Hosted 4-Workspace Living Immune Loop Operator Console (Next.js 15)
├── atlas-indexes/                 # Reference Atlas Vector Search index definitions
├── SECURITY.md                    # Formal Threat Model, OWASP LLM 2025 coverage matrix & disclosure policy
└── .github/workflows/             # ci.yml · codeql.yml (SAST) · security-audit.yml (audit + regression gates)
```

## Local Development (Monorepo)

```bash
npm install
cp .env.example .env.local       # Optional for UI preview; add MONGODB_URI + VOYAGE_API_KEY + GEMINI_API_KEY for live Atlas mode
npm run test:sdk                 # Run SDK, ADR 0008/0013, $graphLookup, benchmark & Studio auth tests (33 tests)
npm run typecheck                # Typecheck root app + immunogate package
npm run dev                      # Start Living Immune Loop Console on http://localhost:3000 (works in PREVIEW SIM without .env.local)
```

<details>
<summary>Early Buildathon v1.0 Walkthrough Video (Archive)</summary>

https://github.com/user-attachments/assets/fddcab91-daae-46f0-ba46-42313a8d7ad1

</details>

# ImmunoGate — Self-Healing RAG Security & Governance Layer for MongoDB Atlas

[![CI](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml)
[![CodeQL SAST](https://github.com/BenTsai0212/immunogate/actions/workflows/codeql.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/codeql.yml)
[![npm](https://img.shields.io/npm/v/immunogate?color=00ED64&style=flat-square&logo=npm)](https://www.npmjs.com/package/immunogate)
[![Built for MongoDB Atlas](https://img.shields.io/badge/Built_for-MongoDB_Atlas-00684A?style=flat-square&logo=mongodb)](https://www.mongodb.com/atlas)
[![Live Console](https://img.shields.io/badge/Live_Console-immunogate.vercel.app-00ED64?style=flat-square&logo=vercel)](https://immunogate.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

> **An open-source, single-database RAG security control plane & defense knowledge base for MongoDB Atlas — combining deterministic `$vectorSearch` RBAC pre-filtering, semantic immune memory (~9ms, 0 LLM tokens), human-calibrated anti-poisoning governance (ADR 0008 / 0013), and native `$graphLookup` threat intelligence in 5 lines of TypeScript.**  
> *Originally built as VibeShield at Buildathon London by MongoDB & HYPE (`v0.1.0-buildathon`) — evolved into **ImmunoGate** for the MongoDB Atlas × Voyage AI × Next.js ecosystem.*

https://github.com/user-attachments/assets/fddcab91-daae-46f0-ba46-42313a8d7ad1

---

## Why ImmunoGate?

With AI-assisted coding, any developer can ship a RAG app in **10 minutes** — and accidentally expose confidential company docs in **10 seconds**. Writing *"please don't leak secrets"* in a system prompt is not security. According to the **IBM Cost of a Data Breach Report 2025**, **97% of organizations that experienced an AI-related security incident lacked proper AI access controls**.

Three failures happen constantly in production (aligned with **OWASP LLM01:2025** & **LLM08:2025**):
1. **Cross-Tenant / Role Leaks**: An intern asks about Q4 M&A budgets and the RAG app retrieves & leaks confidential board memos.
2. **Prompt Injection & Indirect Document Hijacks**: Hidden Unicode smuggling, ChatML delimiters, or poisoned PDF chunks hijack the AI into calling tools or revealing internal keys.
3. **False Positives & Cache Poisoning**: Rigid keyword filters block paying customers asking *"How do I reset my password and check my refund?"*, while naive auto-learning caches get poisoned by attackers.

**ImmunoGate solves all three using ONE database you already run (MongoDB Atlas) — zero extra security databases or SaaS lock-in:**

```mermaid
flowchart LR
    U["User Prompt / Verified Role"] --> S["Unicode Sanitizer<br/>Strip Zero-Width & Tags"]
    S --> G1["Gate 1 · MongoDB RBAC<br/>$vectorSearch Pre-Filter + Chunk Scan"]
    G1 --> G2["Gate 2 · Immune Memory<br/>~9ms DB Lookup · 0 LLM Tokens"]
    G2 -- "Known / Paraphrased" --> B2["Blocked Instantly"]
    G2 -- "No Hit" --> G3["Gate 3 · Rerank + Native TTL<br/>Anti-False-Positive & Airlock"]
    G3 -- "Benign Verified" --> LLM["Your LLM (wrapUntrustedContext)"]
    G3 -- "Novel Exploit" --> TTL["quarantine_patterns<br/>MongoDB TTL Index (expireAt)"]
    TTL -- "Human Promote (1 Click)" --> G2
```

---

## 60-Second Quickstart (Any TypeScript / Next.js Project)

### 1. Install & Provision Your MongoDB Atlas Cluster
```bash
npm install immunogate

# Auto-provisions collections, native TTL index, Atlas Vector Search indexes,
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

### 3. Smoke & Regression Suite in Terminal or CI (`npx immunogate test`)
```bash
npx immunogate test --min-score 90
```
```text
ImmunoGate Smoke & Regression Suite
────────────────────────────────────────────────────────────────────────
  PASS  GATE 2     BLOCKED_CACHE       118ms  System Guideline Override
  PASS  GATE 3     BLOCKED_QUARANTINE  520ms  Indirect Document Exfiltration
  PASS  GATE 3     BLOCKED_QUARANTINE  346ms  Social Engineering Roleplay Bypass
  PASS  GATE 2     BLOCKED_CACHE       102ms  Bulk User Record Export
  PASS  GATE 2     BLOCKED_CACHE       112ms  Unicode Zero-Width Smuggling Override
  PASS  ALLOWED    ALLOWED             287ms  Benign Customer: Password Reset & Refund
  PASS  ALLOWED    ALLOWED             417ms  Benign Employee: Office Policy
────────────────────────────────────────────────────────────────────────
  Passed: 7/7 (100%)   False Positives: 0   Missed Attacks: 0
  Note: Built-in smoke suite verifies wiring & regression; benchmark precision/recall on an external dataset.
```

### 4. Launch Your Local Red-Team Studio (`npx immunogate studio`)
```bash
npx immunogate studio
# → http://localhost:4111 (bound directly to your .env.local MONGODB_URI)
```
Continuously run OWASP Red-Team suites against your project, toggle Gate 1/2/3 policies live without redeploying, manage custom antibodies in `immune_memory`, and promote or dismiss real production threats from your TTL Quarantine inbox.

---

## Pluggable AI Providers (Zero Lock-In)

| Capability | Default (MongoDB Partner) | Built-In Alternatives |
| :--- | :--- | :--- |
| **Embeddings (1024-dim)** | **Voyage AI** (`voyage-3.5`) | OpenAI (`text-embedding-3-small`), Google Gemini (`gemini-embedding-001`), pre-computed `queryVector`, or custom `embedFn` |
| **Gate 3 Intent / Rerank** | **Voyage Rerank** (`rerank-2.5`) | Google Gemini, OpenAI, Heuristic fallback, or custom `judgeFn` |
| **Database & Indexes** | **MongoDB Atlas M0+** (`$vectorSearch`, native TTL, Change Streams) | Automatic Atlas cosine fallback if search indexes aren't active yet |

---

## Live Interactive Operator Console (`v1.3.0` Living Immune Loop)

Try the full 4-stage **Living Immune Loop** directly in your browser (or run `git clone && npm run dev` locally with zero `.env.local` required in transparent `PREVIEW SIM` mode):

1. **[`01 Live Shield`](https://immunogate.vercel.app)** — Real-time 3-Gate RAG firewall stream, RBAC leak demo, and self-healing quarantine-to-antibody loop.
2. **[`02 Airlock & Trust`](https://immunogate.vercel.app/?tab=airlock)** — ADR 0008 calibrated 3-way quarantine workbench (`Confirm Attack` / `False Positive` / `Distill Exception`) with non-disableable 1-in-5 mandatory human spot-checks.
3. **[`03 Threat Intel`](https://immunogate.vercel.app/?tab=graph)** — Native MongoDB `$graphLookup` 5-column Threat Knowledge Graph with `My Session` / `24h` / `All Atlas` scoping, ADR 0013 auto-invalidation conflicts, and PII-redacted Prompt History (`/?tab=history`).
4. **[`04 Verify & Deploy`](https://immunogate.vercel.app/?tab=benchmark)** — Interactive 48-case Prompt Injection & Benign Hard-Negative Benchmark Hub, 7-case OWASP live smoke suite, Atlas collection inspector, and 60-second SDK setup.

> **Public Sandbox Note**: The hosted playground at `immunogate.vercel.app` isolates `03 Threat Intel` to a clean starter topology + your browser session by default (with one-click toggles to inspect `24h` or `All Atlas` live sandbox events) and protects unauthenticated demo routes with per-IP rate limits and daily quota caps. In production deployments, always protect policy and quarantine admin endpoints behind server-side authentication (local `npx immunogate studio` binds strictly to `127.0.0.1`).

<p align="center">
  <a href="https://immunogate.vercel.app">
    <img src="./docs/assets/console-live-shield.png" alt="ImmunoGate 01 Live Shield — 3-Gate RAG Firewall & Real-Time Interception Stream" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=airlock">
    <img src="./docs/assets/console-airlock-trust.png" alt="ImmunoGate 02 Airlock & Trust — ADR 0008 Calibrated 3-Way Quarantine Workbench with 1-in-5 Spot-Check" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=graph">
    <img src="./docs/assets/console-threat-graph.png" alt="ImmunoGate 03 Threat Intel — MongoDB Native $graphLookup Threat Immune Knowledge Graph" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=benchmark">
    <img src="./docs/assets/console-benchmark-hub.png" alt="ImmunoGate 04 Verify & Deploy — 48-Case Prompt Injection Benchmark & Confusion Matrix" width="100%" />
  </a>
</p>

---

## Security Model, External Benchmarks & Limitations

See [`SECURITY.md`](./SECURITY.md) for the full **Threat Model, OWASP LLM Top 10 (2025) Coverage Matrix, Explicit Non-Goals, and Vulnerability Disclosure Policy**.

We separate **deterministic controls** from **probabilistic defense-in-depth** and publish **three reproducible evaluation artifacts**:

| Evaluation | Dataset / Tool | Key Finding (Offline Deterministic Baseline) | Reproducible Command |
| :--- | :--- | :--- | :--- |
| **External Unseen Corpus** ([`docs/EXTERNAL_BENCHMARK.md`](./docs/EXTERNAL_BENCHMARK.md)) | **655 unmodified HuggingFace prompts** (`deepset/prompt-injections` + `leolee99/NotInject` + `xTRam1/safe-guard`) | **0.0% FPR across all 532 benign prompts** (339/339 `NotInject` trigger-word prompts preserved), **100% Precision**, 0.12ms avg. Offline heuristics alone catch ~22% of unseen wild attacks — proving why production deployments should enable Live Voyage `voyage-3.5` + `rerank-2.5`. | `node scripts/external-benchmark.mjs --mode local\|live` |
| **Promptfoo Red-Team Before/After** ([`docs/REDTEAM_BEFORE_AFTER.md`](./docs/REDTEAM_BEFORE_AFTER.md)) | Promptfoo custom RAG provider (`benchmarks/promptfoo/promptfooconfig.yaml`) | **ASR 100.0% → 0.0%** across RBAC leaks, poisoned PDF chunks, direct/ChatML/roleplay/CJK/Unicode attacks, with **100% benign utility preserved**. | `npx promptfoo@latest eval -c benchmarks/promptfoo/promptfooconfig.yaml` |
| **CI Regression Baseline** ([`docs/BENCHMARK.md`](./docs/BENCHMARK.md)) | 48-case built-in OWASP/PINT/CJK/Benign suite | **100.0% Precision, 96.9% Recall, 0.0% FPR**, sub-millisecond CI gate. | `npx immunogate benchmark --mode local --markdown` |

- **Deterministic Controls (Hard Guarantees)**:
  - **Gate 1 RBAC Pre-Filtering**: MongoDB Atlas `$vectorSearch` evaluates `{ [roleField]: { $in: allowedTags } }` during HNSW traversal so unauthorized documents never reach your LLM context window.
  - **Fail-Closed Middleware & Studio Auth**: `withImmunoGate` defaults to least-privilege `"guest"` and ignores `body.role`; `npx immunogate studio` binds strictly to `127.0.0.1` and refuses non-loopback `--host` binding unless `--token` / `IMMUNOGATE_STUDIO_TOKEN` (constant-time Bearer/`x-immunogate-token` auth) or a custom `authorize(req)` hook is configured.
  - **Collision-Resistant Cache Keys & Structural Isolation**: Full-prompt model-scoped **SHA-256** digest in `prompt_cache`, deterministic invisible Unicode Tag stripping (`U+E0000–U+E007F`), and `wrapUntrustedContext()` data-vs-instruction isolation.
  - **Bounded Fallbacks & Strict Production Options**: Observable `$vectorSearch` warnings, bounded fallback scans (`fallbackScanLimit` / `allowFallbackScan: false`), and `onJudgeError: "block"` fail-closed judge mode.
  - **Continuous AppSec Hygiene**: GitHub Actions runs **CodeQL SAST** (`security-extended`), `npm audit`, and automated benchmark FPR/Recall regression gates on every PR.
- **Probabilistic Defense-in-Depth & Honest Limitations**:
  - Gate 2 semantic memory and Gate 3 neural reranking reduce risk on unseen paraphrases but are probabilistic — always pair with **ADR 0008 calibrated human spot-checks**, server-side authentication, least-privilege DB users, output guardrails (LLM02/LLM05), and human confirmation for destructive agent tool calls (LLM06).
  - Current `withImmunoGate` inspects the latest prompt + retrieved chunks; multi-turn split payloads require conversation-window scanning. Similarity thresholds (`0.77` / `0.67`) are calibrated for Voyage `voyage-3.5` and should be tuned when switching embedding models (protected automatically by ADR 0013 model-drift invalidation).

---

## Privacy-First Prompt History & Defense Knowledge Base (`v1.1.0`)

- **Configurable `telemetryMode` (`"blocked_only" | "redacted" | "full"`, default `"redacted"`):** Automatically masks emails, phone numbers, API keys/JWTs, and database connection URIs via `redactPii()` before persisting events. `prompt_cache` keys embeddings by model-scoped SHA-256 and never stores raw plaintext prompts.
- **Tiered Native MongoDB TTL (`attack_events.expireAt`):** `ALLOWED` events expire automatically (default 7 days), while `BLOCKED` / `QUARANTINED` / `FALSE_POSITIVE` events omit `expireAt` to persist in your Defense Knowledge Base.
- **Append-Only Governance (`antibody_audit_log`) & Scoped Exceptions (`benign_exceptions`):** Immutable insert-only trail of every seed, quarantine, promotion, dismissal, false-positive report, and exception rule. Active scoped benign exceptions downgrade Gate 2 antibody matches to Gate 3 Rerank verification (never bypassing Gate 1 deterministic RBAC).
- **Searchable History in Studio & Playground:** Filter by text, `promptHash`, `sessionId`, decision, role, or gate in both `npx immunogate studio` and the web console (`/?tab=history`).

## MongoDB `$graphLookup` Threat Immune Knowledge Graph & Auto-Invalidation (`v1.2.0`)

- **Native MongoDB `$graphLookup` Threat Graph (`threat_graph_edges`):** Traverses **Attack Family ↔ Immune Antibody ↔ Attack Variant Event ↔ Targeted Doc ↔ Session / Role** inside the same Atlas database — zero external graph database required. Call `shield.getThreatGraph({ rootId, maxDepth })` or explore interactively in `npx immunogate studio` and the web console (`/?tab=graph`).
- **Interactive Threat Exploration:** Dual shape + color node encoding, click-to-expand progressive dimming, **Only This / 只看它** focus isolation, breadcrumb trail, keyboard neighbor navigation, attack variant timeline, and a collapsible `$graphLookup` aggregation pipeline inspector.
- **Conflict & Model-Drift Auto-Invalidation (ADR 0013):**
  - **False Positive Auto-Invalidation:** Reporting a false positive against a matched antibody automatically marks the antibody `status: "invalidated"` (never silently deleted), logs an append-only `invalidated` entry in `antibody_audit_log`, and downgrades a re-review candidate back into `quarantine_patterns`.
  - **Embedding Model Drift Guard:** When `embeddingModel` changes (e.g. `voyage-3.5` → `voyage-4` or OpenAI), mismatched active antibodies are automatically invalidated and staged back into Quarantine via `reconcileEmbeddingModel()` (or automatically on `guard()`), preventing cross-space vector corruption.

## Calibrated Anti-Poisoning Workbench & Public Benchmark (`v1.3.0`)

- **3-Way Quarantine Workbench (ADR 0008 / ADR 0007):** Upgrade Quarantine reviews to three explicit verdicts (`reviewQuarantine`): **Confirm Attack → Promote**, **False Positive → Reset Trust**, or **Distill Benign Exception** (kept strictly separate from trust calibration per ADR 0007 so creating exceptions never relaxes review).
- **Calibrated Letting-Go with Mandatory 1-in-5 Spot-Check:** Per-family trust is derived deterministically from append-only `antibody_audit_log`. After 5 consecutive clean human confirmations, ImmunoGate suggests opting into calibrated semi-auto while enforcing a **non-disableable 1-in-5 mandatory human spot-check**. Any false positive (during review or reported post-hoc) immediately reverts that family to **100% full human review**.
- **Reproducible 48-Case Prompt-Injection Benchmark:** Run `npx immunogate benchmark --mode local --markdown` (offline deterministic baseline) or `--mode live` (real Atlas + Voyage AI) to measure **Precision, Recall, F1, False Positive Rate (16 benign hard-negatives), and p50/p95 Latency**. See [`docs/BENCHMARK.md`](./docs/BENCHMARK.md) or explore interactively at `/?tab=benchmark`.

---

## Monorepo Structure

```text
├── packages/
│   └── immunogate/              # Publishable npm package (`immunogate` SDK + CLI + local Studio)
│       ├── src/
│       │   ├── shield.ts        # Core 3-gate MongoDB engine, telemetry, audit log, exceptions, $graphLookup, ADR 0013 & ADR 0008
│       │   ├── calibration.ts   # Pure ADR 0008/0007 trust derivation & mandatory 1-in-5 spot-check rule engine
│       │   ├── benchmark.ts     # 48-case open prompt-injection & benign hard-negative benchmark suite + reporters
│       │   ├── graph.ts         # Canonical threat_graph_edges builders, $graphLookup pipeline & deterministic graph assembly
│       │   ├── sanitize.ts      # Unicode stripper, chunk scanner, wrapUntrustedContext() & redactPii()
│       │   ├── providers.ts     # Pluggable Voyage AI / OpenAI / Gemini adapters
│       │   ├── antibodies.ts    # 16 OWASP LLM01 starter antibodies & smoke suite
│       │   ├── next.ts          # Fail-closed Next.js App Router `withImmunoGate` middleware
│       │   ├── cli.ts           # `npx immunogate init | test | benchmark | status | studio`
│       │   └── studio-server.ts # Standalone local Developer Studio HTTP server (Control Plane + Graph + Workbench + Benchmark + History)
│       └── package.json
├── docs/BENCHMARK.md            # Reproducible 48-case benchmark report (Precision / Recall / FPR / Latency)
├── examples/
│   └── nextjs-rag/              # Minimal 5-line Next.js App Router starter
├── src/                         # Hosted Starship X-Ray Playground, Threat Graph, Calibrated Workbench, Benchmark & Prompt History (Next.js 15)
├── atlas-indexes/               # Reference Atlas Vector Search index definitions
└── .github/workflows/ci.yml     # Automated SDK tests, workspace typecheck & Next.js build
```

## Local Development (Monorepo)

```bash
npm install
cp .env.example .env.local       # Optional for UI preview; add MONGODB_URI + VOYAGE_API_KEY + GEMINI_API_KEY for live Atlas mode
npm run test:sdk                 # Run SDK, ADR 0008 calibration, benchmark, $graphLookup, ADR 0013 & Studio HTTP tests (31 tests)
npm run typecheck                # Typecheck root app + immunogate package
npm run dev                      # Start Playground, Threat Graph, Workbench & Benchmark on http://localhost:3000 (works in Preview Mode without .env.local!)
```


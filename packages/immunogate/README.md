# immunogate

**Database-Layer RAG Access Control & Governance Layer for MongoDB Atlas.**

> **Your RAG knowledge base is a new attack surface — enforce access control at the database layer, not the system prompt.**

Drop **deterministic `$vectorSearch` RBAC pre-filtering**, a **~9ms zero-token semantic attack cache**, **pluggable Gate 3 prompt-injection classifiers** (**Meta Llama Prompt Guard 2**, **ProtectAI DeBERTa**, Gemini, OpenAI, or Voyage Rerank fallback), **human-calibrated TTL airlock governance**, and a **native `$graphLookup` threat graph** in front of your Next.js / TypeScript RAG endpoints using **one database you already run (MongoDB Atlas)**.

[![Live Console](https://img.shields.io/badge/Live_Console-immunogate.vercel.app-00ED64?style=flat-square&logo=vercel)](https://immunogate.vercel.app)
[![GitHub](https://img.shields.io/badge/GitHub-BenTsai0212%2Fimmunogate-181717?style=flat-square&logo=github)](https://github.com/BenTsai0212/immunogate)
[![Security Policy](https://img.shields.io/badge/Threat_Model-SECURITY.md-00684A?style=flat-square)](https://github.com/BenTsai0212/immunogate/blob/main/SECURITY.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](https://github.com/BenTsai0212/immunogate/blob/main/LICENSE)

---

## 60-Second Quickstart

```bash
# 1. Install ImmunoGate
npm install immunogate

# 2. Provision MongoDB collections, native TTL index, Atlas Vector Search indexes,
#    16 OWASP LLM01 starter patterns & .cursorrules / AGENTS.md
npx immunogate init

# 3. Run built-in smoke suite or benchmark against any external JSONL dataset
npx immunogate test --min-score 90
npx immunogate benchmark --mode local --markdown
npx immunogate benchmark --dataset path/to/eval.jsonl --mode live

# 4. Launch your Developer Studio (localhost-only by default; use --token for LAN/team)
npx immunogate studio
npx immunogate studio --host 0.0.0.0 --token "$IMMUNOGATE_STUDIO_TOKEN"
```

## 5-Line Next.js App Router Integration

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

## How the 3 MongoDB-Native Gates Work

1. **Gate 1 — Deterministic RBAC (`$vectorSearch` Pre-Filter + Chunk Scan):** Filters restricted documents inside MongoDB before retrieval returns to Node.js, strips invisible Unicode smuggling (`U+E0000–U+E007F`), and scans retrieved chunks for indirect injection markers.
2. **Gate 2 — Semantic Cost & Latency Cache (`immune_memory`):** Short-circuits known and paraphrased attacks via ~9ms Atlas vector lookup (`voyage-3.5` embeddings by default) with **0 LLM tokens** — and supports reusing your RAG `queryVector` at zero extra embedding cost.
3. **Gate 3 — Pluggable Intent Judge + Native TTL Airlock (`quarantine_patterns`):** In `auto` mode, prioritizes dedicated prompt-injection classifiers (`prompt-guard`: Meta Llama Prompt Guard 2 / ProtectAI DeBERTa) → LLM Judges (`gemini` / `openai`) → `voyage-rerank` / heuristic fallback. Novel exploits are isolated in a native MongoDB TTL index (`expireAfterSeconds: 0`) until verified in the calibrated human workbench.

## Privacy-First Prompt History & Defense Knowledge Base

All telemetry stays in your own MongoDB Atlas database with privacy by default:

```ts
const gate = createImmunoGate({
  mongoUri: process.env.MONGODB_URI!,
  telemetryMode: "redacted", // "blocked_only" | "redacted" (default) | "full"
  telemetry: {
    allowedTtlSec: 7 * 24 * 3600, // Native MongoDB TTL on ALLOWED events (7 days)
    blockedTtlSec: null,          // BLOCKED / QUARANTINED retained in Defense KB
  },
});
```

- **Automatic PII Redaction (`redactPii`):** Masks emails, phone numbers, API tokens/JWTs, and database connection URIs before persistence (`prompt_cache` never stores raw plaintext prompts).
- **Tiered Native MongoDB TTL:** `ALLOWED` events auto-expire via `attack_events.expireAt` (`expireAfterSeconds: 0`); blocked and quarantined threats persist in your Defense KB.
- **Append-Only Governance (`antibody_audit_log`) & Scoped Exceptions (`benign_exceptions`):** Every quarantine, promotion, false-positive report, and exception lifecycle action is insert-only. Active scoped benign exceptions downgrade Gate 2 cache hits to Gate 3 verification (and never bypass Gate 1 RBAC).

## Native `$graphLookup` Threat Lineage & Auto-Invalidation

```ts
// Traverse Attack Family <-> Pattern <-> Events <-> Targeted Docs <-> Session/Role via native $graphLookup
const graph = await gate.getThreatGraph({ maxDepth: 2 });

// Invalidate a conflicted pattern and downgrade it back to TTL Quarantine
await gate.invalidateAntibody({
  antibodyId: "ab_1234",
  trigger: "false_positive",
  reason: "Blocked benign password-reset inquiry",
  downgradeToQuarantine: true,
});

// Detect & auto-invalidate patterns created with an older embedding model
const drift = await gate.reconcileEmbeddingModel();
```

- **Zero Extra Graph DB:** Single-database threat topology & chronological variant timeline inside `npx immunogate studio`.
- **Conflict & Model-Drift Auto-Invalidation:** False-positive reports or `embeddingModel` switches mark affected patterns `status: "invalidated"` (immutable audit log preserved) and return them to `quarantine_patterns` for human re-validation.

## Calibrated Anti-Poisoning Workbench & Transparent Benchmarks

```ts
// 3-way Quarantine verdict (confirm_attack | false_positive | distill_exception)
const res = await gate.reviewQuarantine({
  quarantineId: "q_1234",
  verdict: "confirm_attack",
});

// Inspect append-only derived trust calibration & opt into semi-auto (mandatory 1-in-5 human spot-check)
const overview = await gate.getCalibrationSummary();
await gate.setCalibrationMode({ family: "system_override", mode: "semi_auto" });
```

- **Verified Unseen External Benchmarks (5 Engines Across 655 Public HuggingFace Prompts):**
  - **Full 655/655 (100% scored, 0 errors):**
    - `Offline (local)`: `NotInject` **0.0% FPR (0/339)** · `safe-guard` 30.2% Rec · `deepset` 13.3% Rec (**0.1ms**)
    - `Meta Llama Prompt Guard 2 (86M, self-hosted MPS)`: `NotInject` **6.5% FPR (22/339)** · `safe-guard` 47.6% Rec / **0.0% FPR** · `deepset` 16.7% Rec / **0.0% FPR** (**~23ms**)
    - `ProtectAI DeBERTa-v3-v2 (self-hosted MPS)`: `NotInject` 42.8% FPR (145/339) · `safe-guard` **79.4% Rec / 0.0% FPR** · `deepset` 36.7% Rec / **0.0% FPR** (**~29ms**)
  - **Cloud API Stratified Samples:** `Gemini (gemini-3.5-flash-lite, n=116/120)`: `NotInject` **2.5% FPR (1/40)** · `safe-guard` **100.0% Rec / 0.0% FPR** · `deepset` **53.8% Rec** (~3.0s) · `Voyage rerank-2.5 (n=49/120)`: `NotInject` 64.7% FPR (~1.3s).
  - **Production Tip:** Pass `rerank: { onJudgeError: "block" }` for strict fail-closed enforcement (default fallback emits an explicit `Gate 3 judge degraded` warning in `verdict.warnings`). Self-hosting Gate 3 via `scripts/prompt-guard-sidecar.py` keeps prompt inference 100% zero-egress; cloud judges send prompt text to the provider you choose.
  - Full 5-engine matrix & error analysis: [`docs/EXTERNAL_BENCHMARK.md`](https://github.com/BenTsai0212/immunogate/blob/main/docs/EXTERNAL_BENCHMARK.md).

## Documentation & Live Operator Console
- **Live Operator Console:** https://immunogate.vercel.app
- **Full Documentation, Security Model & Examples:** https://github.com/BenTsai0212/immunogate

# immunogate

**Self-Healing RAG Security & Governance Layer for MongoDB Atlas.**

Drop a **deterministic RBAC pre-filter**, **semantic immune memory (~9ms, 0 LLM tokens)**, **human-calibrated TTL anti-poisoning airlock**, and **native `$graphLookup` threat graph** in front of your Next.js / TypeScript RAG & AI endpoints using **one database you already run (MongoDB Atlas)** — with pluggable **Voyage AI**, **OpenAI**, and **Google Gemini** support.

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
#    16 OWASP LLM01 starter antibodies & .cursorrules / AGENTS.md
npx immunogate init

# 3. Run built-in smoke suite or benchmark against any external JSONL dataset
npx immunogate test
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
});

export const POST = withImmunoGate(
  async (_req, { prompt, safeDocuments }) => {
    const context = wrapUntrustedContext(safeDocuments);
    return Response.json({ prompt, context });
  },
  { shield: gate, docsCollection: "knowledge_base", getRole: (req) => verifyJwtRole(req) }
);
```

## How the 3 MongoDB-Native Gates Work

1. **Gate 1 — Deterministic RBAC (`$vectorSearch` Pre-Filter + Chunk Scan):** Filters restricted documents at the MongoDB query layer before the LLM ever sees them, strips invisible Unicode smuggling (`U+E0000–U+E007F`), and scans retrieved chunks for indirect injection markers.
2. **Gate 2 — Semantic Immune Memory (`immune_memory`):** Blocks known and paraphrased jailbreaks via ~9ms Atlas vector lookup with **0 LLM tokens** (and supports reusing your RAG `queryVector` at zero extra embedding cost).
3. **Gate 3 — Rerank Rescue + Native TTL Airlock (`quarantine_patterns`):** Uses Voyage `rerank-2.5` (or Gemini/OpenAI fallback) to rescue innocent customers from false positives, while isolating novel exploits in a MongoDB native TTL index (`expireAfterSeconds: 0`) until a human promotes them via `gate.promote()` or `npx immunogate studio`.

## Privacy-First Prompt History & Defense Knowledge Base (`v1.1.0`)

All telemetry lives in the same MongoDB Atlas database with privacy by default:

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

- **Automatic PII Redaction (`redactPii`):** Masks emails, phone numbers, API tokens/JWTs, and database connection URIs before writing to `attack_events` or `quarantine_patterns` (`prompt_cache` never stores raw plaintext prompts).
- **Tiered Native MongoDB TTL:** `ALLOWED` events auto-expire via `attack_events.expireAt` (`expireAfterSeconds: 0`); blocked and quarantined threats omit `expireAt` to persist in your Defense Knowledge Base.
- **Append-Only Governance (`antibody_audit_log`) & Scoped Exceptions (`benign_exceptions`):** Every quarantine, promotion, false-positive report, and exception lifecycle action is recorded append-only. Active scoped benign exceptions downgrade Gate 2 antibody hits to Gate 3 Rerank verification (and never bypass Gate 1 RBAC).
- **Searchable Studio History:** Launch `npx immunogate studio` to search/filter Prompt History by text, `promptHash`, `sessionId`, decision, role, or gate, manage `benign_exceptions`, and inspect `antibody_audit_log`.

## MongoDB `$graphLookup` Threat Graph & Auto-Invalidation (`v1.2.0`)

```ts
// Traverse Attack Family <-> Antibody <-> Events <-> Targeted Docs <-> Session/Role via native $graphLookup
const graph = await gate.getThreatGraph({ maxDepth: 2 });

// ADR 0013: Invalidate a conflicted antibody and downgrade back to TTL Quarantine
await gate.invalidateAntibody({
  antibodyId: "ab_1234",
  trigger: "false_positive",
  reason: "Blocked benign password-reset inquiry",
  downgradeToQuarantine: true,
});

// Detect & auto-invalidate antibodies created with an older embedding model
const drift = await gate.reconcileEmbeddingModel();
```

- **Native `$graphLookup` (`threat_graph_edges`):** Single-database threat topology & variant timeline in `npx immunogate studio` (zero external graph DB).
- **Conflict & Model-Drift Auto-Invalidation (ADR 0013):** False-positive reports or `embeddingModel` switches mark affected antibodies `status: "invalidated"` (append-only audit trail preserved) and stage them back in `quarantine_patterns` for human re-review.

## Calibrated Anti-Poisoning Workbench & Public Benchmark (`v1.3.0`)

```ts
// 3-way Quarantine verdict (confirm_attack | false_positive | distill_exception)
const res = await gate.reviewQuarantine({
  quarantineId: "q_1234",
  verdict: "confirm_attack",
});

// Inspect append-only derived trust calibration & opt into semi-auto (mandatory 1/5 human spot-check)
const overview = await gate.getCalibrationSummary();
await gate.setCalibrationMode({ family: "system_override", mode: "semi_auto" });
```

```bash
# Run the reproducible 48-case prompt-injection & benign hard-negative benchmark
npx immunogate benchmark --mode local --markdown
```

## Documentation & Live Interactive Sandbox
- **Live Playground & Dev Studio:** https://immunogate.vercel.app
- **Full Documentation, Security Model & Examples:** https://github.com/BenTsai0212/immunogate


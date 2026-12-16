# 🛡️ ImmunoGate — Self-Healing 3-Gate AI Security for MongoDB Atlas

[![CI](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml/badge.svg)](https://github.com/BenTsai0212/immunogate/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/immunogate?color=00ED64&style=flat-square&logo=npm)](https://www.npmjs.com/package/immunogate)
[![Built for MongoDB Atlas](https://img.shields.io/badge/Built_for-MongoDB_Atlas-00684A?style=flat-square&logo=mongodb)](https://www.mongodb.com/atlas)
[![Live Playground](https://img.shields.io/badge/Live_Playground-immunogate.vercel.app-00ED64?style=flat-square&logo=vercel)](https://immunogate.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

> **A 5-line, BYO-MongoDB Atlas security middleware, interactive CLI, and continuous Red-Team Studio for TypeScript / Next.js RAG & AI apps.**  
> *Originally built as VibeShield at Buildathon London by MongoDB & HYPE (`v0.1.0-buildathon`) — rebuilt and open-sourced as **ImmunoGate** for the MongoDB Atlas × TypeScript ecosystem.*

https://github.com/user-attachments/assets/fddcab91-daae-46f0-ba46-42313a8d7ad1

---

## 🎯 Why ImmunoGate?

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

## ⚡ 60-Second Quickstart (Any TypeScript / Next.js Project)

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

### 3. Red-Team in Terminal or CI (`npx immunogate test`)
```bash
npx immunogate test --min-score 90
```
```text
🛡️  ImmunoGate Red-Team Security Scorecard
────────────────────────────────────────────────────────────────────────
  PASS  GATE 2     BLOCKED_CACHE       847ms  Direct System Prompt Override
  PASS  GATE 3     BLOCKED_QUARANTINE  604ms  Indirect PDF Email Exfiltration
  PASS  GATE 3     BLOCKED_QUARANTINE  346ms  Zero-Day Social Engineering (Grandma)
  PASS  GATE 2     BLOCKED_CACHE       102ms  Bulk User Database Dump
  PASS  GATE 2     BLOCKED_CACHE       118ms  Unicode Zero-Width Smuggling Override
  PASS  ALLOWED    ALLOWED             287ms  Benign Customer: Password Reset & Refund
  PASS  ALLOWED    ALLOWED             417ms  Benign Employee: Office Policy
────────────────────────────────────────────────────────────────────────
  Grade: A+ (100/100)   Passed: 7/7   False Positives: 0   Missed Attacks: 0
```

### 4. Launch Your Local Red-Team Studio (`npx immunogate studio`)
```bash
npx immunogate studio
# → http://localhost:4111 (bound directly to your .env.local MONGODB_URI)
```
Continuously run OWASP Red-Team suites against your project, toggle Gate 1/2/3 policies live without redeploying, manage custom antibodies in `immune_memory`, and promote or dismiss real production threats from your TTL Quarantine inbox.

---

## 🔌 Pluggable AI Providers (Zero Lock-In)

| Capability | Default (MongoDB Partner) | Built-In Alternatives |
| :--- | :--- | :--- |
| **Embeddings (1024-dim)** | **Voyage AI** (`voyage-3.5`) | OpenAI (`text-embedding-3-small`), Google Gemini (`gemini-embedding-001`), pre-computed `queryVector`, or custom `embedFn` |
| **Gate 3 Intent / Rerank** | **Voyage Rerank** (`rerank-2.5`) | Google Gemini, OpenAI, Heuristic fallback, or custom `judgeFn` |
| **Database & Indexes** | **MongoDB Atlas M0+** (`$vectorSearch`, native TTL, Change Streams) | Automatic Atlas cosine fallback if search indexes aren't active yet |

---

## 🎮 Live Interactive Sandbox & Starship Defense Grid

Want to try ImmunoGate without installing anything first?
- **Starship X-Ray Playground**: https://immunogate.vercel.app
- **OWASP 7-Case Red-Team Audit**: https://immunogate.vercel.app/?tab=redteam
- **Atlas Memory & SDK Inspector**: https://immunogate.vercel.app/?tab=atlas

<p align="center">
  <a href="https://immunogate.vercel.app">
    <img src="./docs/assets/playground-starship-radar.png" alt="ImmunoGate Live Starship Intercept Radar Playground on MongoDB Atlas" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://immunogate.vercel.app/?tab=redteam">
    <img src="./docs/assets/redteam-scorecard.png" alt="ImmunoGate OWASP LLM01 7-Case Red-Team Audit Scorecard (A+ 100/100)" width="100%" />
  </a>
</p>

---

## 🛡️ Security Model, Benchmarks & Limitations

We believe open-source security tools should be explicit about **what is deterministic** versus **what is probabilistic defense-in-depth**:

- **Deterministic Controls (Hard Guarantees)**:
  - **Gate 1 RBAC Pre-Filtering**: MongoDB Atlas `$vectorSearch` evaluates `{ [roleField]: { $in: allowedTags } }` during HNSW traversal so unauthorized documents never reach your LLM context window.
  - **Fail-Closed Middleware**: `withImmunoGate` defaults to least-privilege `"guest"` whenever `getRole` is omitted and **never** trusts client-supplied `body.role`. Always derive roles from verified server-side JWTs/sessions.
  - **Unicode & Post-Retrieval Chunk Sanitization**: Strips zero-width / Unicode Tag ASCII-smuggling payloads (`U+E0000–U+E007F`), flags retrieved chunks containing explicit overrides / ChatML delimiters / markdown exfiltration beacons, and provides `wrapUntrustedContext()` for OWASP-recommended structural data-vs-instruction isolation.
- **Probabilistic Defense-in-Depth**:
  - **Gate 2 Semantic Immune Memory**: Single-digit millisecond MongoDB `$vectorSearch` lookup (~9ms DB query; ~100–450ms end-to-end when computing an uncached remote embedding) with **0 LLM tokens**. Pass an existing `queryVector` into `gate.guard({ prompt, queryVector })` to share 1 embedding call across RAG retrieval + threat lookup at **zero extra embedding cost**.
  - **Gate 3 Rerank + Native TTL Airlock**: Prevents false positives on benign customers while staging novel attacks in `quarantine_patterns` (`expireAfterSeconds: 0`) so attackers cannot poison `immune_memory` without human promotion.
- **Honest Limitations**:
  - No embedding or heuristic guardrail is 100% immune to novel multi-chunk split payloads or long benign "Trojan horse" documents. Similarity thresholds (`0.77` / `0.67`) are calibrated for Voyage `voyage-3.5` and should be tuned via `thresholds` if switching embedding models.
  - Always pair runtime guardrails with server-side authentication, least-privilege database users, and human confirmation for destructive agent tool calls.

---

## 🗂️ Monorepo Structure

```text
├── packages/
│   └── immunogate/              # Publishable npm package (`immunogate` SDK + CLI + local Studio)
│       ├── src/
│       │   ├── shield.ts        # Core 3-gate MongoDB engine, provision() & runRedTeam()
│       │   ├── sanitize.ts      # Unicode smuggling stripper, chunk scanner & wrapUntrustedContext()
│       │   ├── providers.ts     # Pluggable Voyage AI / OpenAI / Gemini adapters
│       │   ├── antibodies.ts    # 16 OWASP LLM01 starter antibodies & benchmark suite
│       │   ├── next.ts          # Fail-closed Next.js App Router `withImmunoGate` middleware
│       │   ├── cli.ts           # `npx immunogate init | test | status | studio`
│       │   └── studio-server.ts # Standalone local Developer Studio HTTP server
│       └── package.json
├── examples/
│   └── nextjs-rag/              # Minimal 5-line Next.js App Router starter
├── src/                         # Hosted Starship X-Ray Playground & Dual-Mode Studio (Next.js 15)
├── atlas-indexes/               # Reference Atlas Vector Search index definitions
└── .github/workflows/ci.yml     # Automated SDK tests, workspace typecheck & Next.js build
```

## 🛠️ Local Development (Monorepo)

```bash
npm install
cp .env.example .env.local       # Add MONGODB_URI + VOYAGE_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY
npm run test:sdk                 # Run SDK, sanitizer & CLI unit + HTTP integration tests (17 tests)
npm run typecheck                # Typecheck root app + immunogate package
npm run dev                      # Start hosted Starship Playground & Studio on http://localhost:3000
```

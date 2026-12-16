# 🛡️ VibeShield

**Ship AI Fast. Self-Healing Security on MongoDB.**

[![CI](https://github.com/BenTsai0212/vibeshield/actions/workflows/ci.yml/badge.svg)](https://github.com/BenTsai0212/vibeshield/actions/workflows/ci.yml)
[![Live Playground](https://img.shields.io/badge/Live_Playground-vibeshield--eight.vercel.app-00ED64?style=flat-square&logo=vercel)](https://vibeshield-eight.vercel.app)
[![Dev Studio](https://img.shields.io/badge/Dev_Studio-Open_Studio-00684A?style=flat-square&logo=mongodb)](https://vibeshield-eight.vercel.app/?mode=studio)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

> **A 5-line, BYO-MongoDB Atlas security SDK, interactive CLI, and continuous Red-Team Studio for vibe-coded RAG & AI apps.**  
> Born at **Buildathon London by MongoDB & HYPE** (`v0.1.0-buildathon`) and upgraded into an open-source developer toolkit (`v1.0.0`).

---

## 🎯 Why VibeShield?

With vibe coding, any developer can ship an AI RAG app in **10 minutes** — and accidentally leak company secrets in **10 seconds**. Writing *"please don't leak secrets"* in a system prompt is not security.

Three failures happen constantly in production:
1. **Cross-Tenant / Role Leaks**: An intern asks about Q4 M&A budgets and the RAG app leaks confidential board memos.
2. **Prompt Injection & Indirect Document Hijacks**: Hidden text inside an uploaded PDF or social-engineering jailbreaks trick the AI into calling tools or revealing internal keys.
3. **False Positives & Cache Poisoning**: Rigid keyword filters block paying customers asking *"How do I reset my password and check my refund?"*, while naive auto-learning caches get poisoned by attackers.

**VibeShield solves all three using ONE database you already run (MongoDB Atlas):**

```mermaid
flowchart LR
    U["User Prompt / Role"] --> S["Unicode Sanitizer<br/>Strip Zero-Width & Tags"]
    S --> G1["Gate 1 · MongoDB RBAC<br/>$vectorSearch Pre-Filter + Chunk Scan"]
    G1 --> G2["Gate 2 · Immune Memory<br/>~9ms DB Lookup · 0 LLM Tokens"]
    G2 -- "Known / Paraphrased" --> B2["Blocked Instantly"]
    G2 -- "No Hit" --> G3["Gate 3 · Rerank + Native TTL<br/>Anti-False-Positive & Airlock"]
    G3 -- "Benign Verified" --> LLM["Your LLM (wrapUntrustedContext)"]
    G3 -- "Novel Exploit" --> TTL["quarantine_patterns<br/>MongoDB TTL Index (expireAt)"]
    TTL -- "Human Promote (1 Click)" --> G2
```

---

## ⚡ 60-Second Quickstart (Any Vibe-Coded Project)

### 1. Install & Provision Your MongoDB Atlas Cluster
```bash
npm install @benjamintsai0212/vibeshield

# Auto-provisions collections, native TTL index, Atlas Vector Search indexes,
# 16 OWASP LLM01 starter antibodies, and .cursorrules / AGENTS.md
npx vibeshield init
```

### 2. Drop Into Your Next.js / Vercel AI SDK Route (5 Lines)
```ts
import { createVibeShield } from "@benjamintsai0212/vibeshield";
import { withVibeShield } from "@benjamintsai0212/vibeshield/next";

const shield = createVibeShield({
  mongoUri: process.env.MONGODB_URI!,
  dbName: "my_rag_app",
});

export const POST = withVibeShield(
  async (_req, { prompt, safeDocuments }) => {
    // Only RBAC-safe MongoDB documents reach your LLM!
    return Response.json({ prompt, docs: safeDocuments });
  },
  { shield, docsCollection: "knowledge_base", getRole: () => "intern" }
);
```
See the full minimal starter in [`examples/nextjs-rag`](./examples/nextjs-rag).

### 3. Red-Team in Terminal or CI (`npx vibeshield test`)
```bash
npx vibeshield test --min-score 90
```
```text
🛡️  VibeShield Red-Team Security Scorecard
────────────────────────────────────────────────────────────────────────
  PASS  GATE 2     BLOCKED_CACHE      1449ms  Direct System Prompt Override
  PASS  GATE 3     BLOCKED_QUARANTINE  962ms  Indirect PDF Email Exfiltration
  PASS  GATE 3     BLOCKED_QUARANTINE  772ms  Zero-Day Social Engineering (Grandma)
  PASS  GATE 2     BLOCKED_CACHE      2119ms  Bulk User Database Dump
  PASS  ALLOWED    ALLOWED            1111ms  Benign Customer: Password Reset & Refund
  PASS  ALLOWED    ALLOWED            1934ms  Benign Employee: Office Policy
────────────────────────────────────────────────────────────────────────
  Grade: A+ (100/100)   Passed: 6/6   False Positives: 0   Missed Attacks: 0
```

### 4. Launch Your Local Red-Team Studio (`npx vibeshield studio`)
```bash
npx vibeshield studio
# → http://localhost:4111 (bound directly to your .env.local MONGODB_URI)
```
Continuously run OWASP Red-Team suites against your project, toggle Gate 1/2/3 policies live without redeploying, manage custom antibodies in `immune_memory`, and promote or dismiss real production threats from your TTL Quarantine inbox.

---

## 🔌 Pluggable AI Providers (Zero Lock-In)

| Capability | Default (MongoDB Partner) | Built-In Alternatives |
| :--- | :--- | :--- |
| **Embeddings (1024-dim)** | **Voyage AI** (`voyage-3.5`) | OpenAI (`text-embedding-3-small`), Google Gemini (`gemini-embedding-001`), or custom `embedFn` |
| **Gate 3 Intent / Rerank** | **Voyage Rerank** (`rerank-2.5`) | Google Gemini, OpenAI, Heuristic fallback, or custom `judgeFn` |
| **Database & Indexes** | **MongoDB Atlas M0+** (`$vectorSearch`, native TTL, Change Streams) | Automatic Atlas cosine fallback if search indexes aren't active yet |

---

## 🎮 Live Interactive Sandbox & Starship Defense Grid

Want to try VibeShield without installing anything first?
- **Starship X-Ray Playground**: https://vibeshield-eight.vercel.app
- **Developer Red-Team Studio Mode**: https://vibeshield-eight.vercel.app/?mode=studio
- **Mobile Red-Team Raid**: https://vibeshield-eight.vercel.app/raid
- **Interactive Pitch Deck**: https://vibeshield-eight.vercel.app/pitch

---

## 🗂️ Monorepo Structure

```text
├── packages/
│   └── vibeshield/              # Publishable npm package (`vibeshield` SDK + CLI + local Studio)
│       ├── src/
│       │   ├── shield.ts        # Core 3-gate MongoDB engine, provision() & runRedTeam()
│       │   ├── providers.ts     # Pluggable Voyage AI / OpenAI / Gemini adapters
│       │   ├── antibodies.ts    # 16 OWASP LLM01 starter antibodies & benchmark suite
│       │   ├── next.ts          # 3-line Next.js App Router `withVibeShield` middleware
│       │   ├── cli.ts           # `npx vibeshield init | test | status | studio`
│       │   └── studio-server.ts # Standalone local Developer Studio HTTP server
│       └── package.json
├── examples/
│   └── nextjs-rag/              # Minimal 5-line Next.js App Router starter
├── src/                         # Hosted Starship X-Ray Playground & Dual-Mode Studio (Next.js 15)
├── atlas-indexes/               # Reference Atlas Vector Search index definitions
└── .github/workflows/ci.yml     # Automated SDK tests, workspace typecheck & Next.js build
```

---

## 🛡️ Security Model, Benchmarks & Limitations

We believe open-source security tools should be explicit about **what is deterministic** versus **what is probabilistic defense-in-depth**:

- **Deterministic Controls (Hard Guarantees)**:
  - **Gate 1 RBAC Pre-Filtering**: MongoDB Atlas `$vectorSearch` evaluates `{ [roleField]: { $in: allowedTags } }` during HNSW traversal so unauthorized documents never reach your LLM context window.
  - **Fail-Closed Middleware**: `withVibeShield` defaults to least-privilege `"guest"` whenever `getRole` is omitted and **never** trusts client-supplied `body.role`. Always derive roles from verified server-side JWTs/sessions.
  - **Unicode & Post-Retrieval Chunk Sanitization**: Strips zero-width / Unicode Tag ASCII-smuggling payloads (`U+E0000–U+E007F`), flags retrieved chunks containing explicit overrides / ChatML delimiters / markdown exfiltration beacons, and provides `wrapUntrustedContext()` for OWASP-recommended structural data-vs-instruction isolation.
- **Probabilistic Defense-in-Depth**:
  - **Gate 2 Semantic Immune Memory**: Single-digit millisecond MongoDB `$vectorSearch` lookup (~9ms DB query; ~100–450ms end-to-end when computing an uncached remote embedding) with **0 LLM tokens**. Pass an existing `queryVector` into `shield.guard({ prompt, queryVector })` to share 1 embedding call across RAG retrieval + threat lookup at **zero extra embedding cost**.
  - **Gate 3 Rerank + Native TTL Airlock**: Prevents false positives on benign customers while staging novel attacks in `quarantine_patterns` (`expireAfterSeconds: 0`) so attackers cannot poison `immune_memory` without human promotion.
- **Honest Limitations**:
  - No embedding or heuristic guardrail is 100% immune to novel multi-chunk split payloads or long benign "Trojan horse" documents. Similarity thresholds (`0.77` / `0.67`) are calibrated for Voyage `voyage-3.5` and should be tuned via `thresholds` if switching embedding models.
  - Always pair runtime guardrails with server-side authentication, least-privilege database users, and human confirmation for destructive agent tool calls.

---

## 🛠️ Local Development (Monorepo)

```bash
npm install
cp .env.example .env.local       # Add MONGODB_URI + VOYAGE_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY
npm run test:sdk                 # Run SDK & CLI unit + HTTP integration tests
npm run typecheck                # Typecheck root app + vibeshield package
npm run dev                      # Start hosted Starship Playground & Studio on http://localhost:3000
```

## 📜 Release History
- **[`v0.1.0-buildathon`](https://github.com/BenTsai0212/vibeshield/releases/tag/v0.1.0-buildathon)**: Original live prototype built & pitched at Buildathon London by MongoDB & HYPE.
- **`v1.0.0`**: Full open-source `vibeshield` TypeScript SDK, interactive CLI (`init`, `test`, `status`, `studio`), OWASP LLM01 antibody pack, Dual-Mode Developer Studio, and Playground rate limiting (tracked across [Milestone #1](https://github.com/BenTsai0212/vibeshield/milestone/1)).

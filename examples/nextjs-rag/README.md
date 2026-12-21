# Minimal Next.js App Router + ImmunoGate Starter

Drop **ImmunoGate** (database-layer RAG access control & governance for MongoDB Atlas) into any Next.js App Router RAG endpoint in **5 lines of code**.

## 1. Install & Provision Your MongoDB Atlas Cluster
```bash
npm install immunogate
npx immunogate init
```
`npx immunogate init` automatically:
- Provisions collections (`immune_memory`, `quarantine_patterns`, `guardrail_policies`, `attack_events`, `antibody_audit_log`, `benign_exceptions`, `threat_graph_edges`)
- Creates the **MongoDB Native TTL Indexes** (`expireAfterSeconds: 0`)
- Creates **Atlas Vector Search Indexes** via MongoDB Node Driver `createSearchIndex()`
- Seeds 16 **OWASP LLM01 starter patterns**
- Generates `.cursorrules` and `AGENTS.md` for Cursor / Claude Code / Antigravity

## 2. Drop in the Two Files
- [`lib/shield.ts`](./lib/shield.ts) — shared `createImmunoGate()` singleton
- [`app/api/chat/route.ts`](./app/api/chat/route.ts) — `withImmunoGate()` route handler + `wrapUntrustedContext()` structural isolation

## 3. Verify & Benchmark Continuously
```bash
# Terminal CI smoke check & reproducible benchmark
npx immunogate test --min-score 90
npx immunogate benchmark --mode local --markdown

# Launch your local Developer Studio UI (http://127.0.0.1:4111)
npx immunogate studio
```

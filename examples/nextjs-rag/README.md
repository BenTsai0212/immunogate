# Minimal Next.js App Router + VibeShield Starter

This example shows how to drop **VibeShield** into any Next.js App Router RAG endpoint in **5 lines of code**.

## 1. Install & Provision Your MongoDB Atlas Cluster
```bash
npm install @benjamintsai0212/vibeshield
npx vibeshield init
```
`npx vibeshield init` automatically:
- Creates collections (`immune_memory`, `quarantine_patterns`, `guardrail_policies`, `attack_events`)
- Creates the **MongoDB Native TTL Index** (`expireAfterSeconds: 0`)
- Creates **Atlas Vector Search Indexes** via MongoDB Node Driver `createSearchIndex()`
- Seeds 16 **OWASP LLM01 starter antibodies**
- Generates `.cursorrules` and `AGENTS.md` for Cursor / Claude Code / Antigravity

## 2. Drop in the Two Files
- [`lib/shield.ts`](./lib/shield.ts) — shared `createVibeShield()` singleton
- [`app/api/chat/route.ts`](./app/api/chat/route.ts) — `withVibeShield()` route handler (supports `{ prompt }`, `{ message }`, and Vercel AI SDK `{ messages: [...] }`)

## 3. Red-Team Your Endpoint Continuously
```bash
# Terminal CI scorecard
npx vibeshield test --min-score 90

# Launch your local Red-Team Studio UI (http://localhost:4111)
npx vibeshield studio
```

# 🛡️ @benjamintsai0212/vibeshield

**A 5-line, self-healing MongoDB Atlas security layer for vibe-coded RAG & AI apps.**

Stop cross-tenant data leaks, prompt injections, false-positive customer blocks, and cache poisoning using **one database you already run (MongoDB Atlas)** — with pluggable support for **Voyage AI**, **OpenAI**, and **Google Gemini**.

[![Live Playground](https://img.shields.io/badge/Live_Playground-vibeshield--eight.vercel.app-00ED64?style=flat-square&logo=vercel)](https://vibeshield-eight.vercel.app)
[![GitHub](https://img.shields.io/badge/GitHub-BenTsai0212%2Fvibeshield-181717?style=flat-square&logo=github)](https://github.com/BenTsai0212/vibeshield)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](https://github.com/BenTsai0212/vibeshield/blob/main/LICENSE)

---

## ⚡ 60-Second Quickstart

```bash
# 1. Install the SDK + CLI
npm install @benjamintsai0212/vibeshield

# 2. Provision MongoDB collections, native TTL index, Atlas Vector Search indexes,
#    16 OWASP LLM01 starter antibodies & .cursorrules / AGENTS.md
npx vibeshield init

# 3. Run the automated Red-Team & False-Positive benchmark
npx vibeshield test

# 4. Launch your local Developer Red-Team Studio (http://localhost:4111)
npx vibeshield studio
```

## 🧩 5-Line Next.js App Router Integration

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
    return Response.json({ prompt, safeDocuments });
  },
  { shield, docsCollection: "knowledge_base", getRole: () => "intern" }
);
```

## 🛡️ How the 3 MongoDB-Native Gates Work

1. **Gate 1 — Deterministic RBAC (`$vectorSearch` Pre-Filter):** Filters restricted documents at the MongoDB query layer before the LLM ever sees them.
2. **Gate 2 — Semantic Immune Memory (`immune_memory`):** Blocks known and paraphrased jailbreaks semantically in ~9ms with **0 LLM tokens**.
3. **Gate 3 — Rerank Rescue + Native TTL Quarantine (`quarantine_patterns`):** Uses Voyage `rerank-2.5` (or Gemini/OpenAI fallback) to rescue innocent customers from false positives, while isolating novel exploits in a MongoDB native TTL index (`expireAfterSeconds: 0`) until a human promotes them via `shield.promote()` or `npx vibeshield studio`.

## 📚 Documentation & Live Interactive Playground
- **Live Playground & Dev Studio:** https://vibeshield-eight.vercel.app
- **Full Documentation & Starter Examples:** https://github.com/BenTsai0212/vibeshield

# 🛡️ VibeShield — Starship X-Ray AI Security Grid

**Built for Buildathon London by MongoDB & HYPE**

> **A 5-line, BYO-MongoDB drop-in security layer & live X-Ray defense dashboard for Vibe-Coded AI / RAG apps.**  
> Powered by **MongoDB Atlas (`$vectorSearch` Pre-Filter, TTL Index, Change Streams)**, **Voyage AI (`voyage-3.5` + `rerank-2.5`)**, and **Google Gemini (`gemini-2.5-flash`)**.

---

## 🎯 Why VibeShield?

Vibe-coded AI apps ship in 10 minutes — and routinely fail in 3 catastrophic ways:
1. **Cross-Tenant / Role Leaks**: An intern asks about Q4 M&A budgets and the RAG app leaks `£42M` confidential memos.
2. **Prompt Injection & Indirect PDF Hijacks**: Hidden instructions in a resume PDF or roleplay jailbreak trick the AI into calling tools or leaking admin codes.
3. **False Positives & Cache Poisoning**: Brittle keyword filters block paying customers asking *"How do I reset my password and check my refund?"*, while auto-learning caches can be poisoned by attackers.

**VibeShield solves all 3 using 1 database (MongoDB Atlas) — zero extra infra:**
- **🚪 Gate 1 — MongoDB `$vectorSearch` RBAC Pre-Filter**: Locks confidential documents out at the database layer before the LLM ever sees them.
- **⚡ Gate 2 — Atlas Vector Immune Cache (`immune_memory`)**: Blocks known & paraphrased attacks semantically in ~9ms with **0 LLM tokens**.
- **🛰️ Gate 3 — Voyage AI `rerank-2.5` + MongoDB TTL Quarantine (`quarantine_patterns`)**: Verifies benign customers to prevent false blocks, and isolates novel exploits in a native TTL-expiring airlock until human promotion — synced live via **MongoDB Change Streams**.

---

## ⚡ 3-Minute Setup (100% Free Tier)

### 1. Clone & Install
```bash
npm install
cp .env.example .env.local
```

### 2. Add Free API Keys to `.env.local`
- **MongoDB Atlas M0 (Free Forever)**: Create a cluster at https://cloud.mongodb.com → copy connection string into `MONGODB_URI` (whitelist your IP or `0.0.0.0/0` for hackathon demos).
- **Voyage AI (200M Free Tokens)**: Get an API key at https://dash.voyageai.com → paste into `VOYAGE_API_KEY`.
- **Google Gemini (Free AI Studio Tier)**: Get a key at https://aistudio.google.com/apikey → paste into `GEMINI_API_KEY`.

> **Instant Preview Mode**: Even before filling `.env.local`, running `npm run dev` launches the full interactive Starship X-Ray Defense Grid in Preview Mode! Once `.env.local` is populated, it automatically switches to **LIVE ATLAS + CHANGE STREAMS** mode.

### 3. Seed MongoDB Atlas (`enterprise_docs`, `immune_memory`, TTL Index & Policy)
```bash
npm run seed
```

### 4. Create 2 Atlas Vector Search Indexes (Within M0's 3-Index Free Limit!)
In **MongoDB Atlas UI → Atlas Search → Create Search Index → JSON Editor**, create:
1. Collection `vibeshield.enterprise_docs` · Index name **`docs_vec`** → paste [`atlas-indexes/docs_vec.json`](./atlas-indexes/docs_vec.json)
2. Collection `vibeshield.immune_memory` · Index name **`immune_vec`** → paste [`atlas-indexes/immune_vec.json`](./atlas-indexes/immune_vec.json)

*(Note: If you skip creating the indexes, VibeShield automatically falls back to in-memory cosine similarity over your Atlas documents so the demo never crashes.)*

### 5. Run Locally
```bash
npm run dev          # Standard Next.js dev (http://localhost:3000)
# OR
npm run dev:vinext   # Cloudflare Workers local emulator via vinext (http://localhost:3001)
```
Open `http://localhost:3000` for the **Starship X-Ray Command Grid**, and `http://localhost:3000/raid` for the **Mobile Audience Live Raid** page!

---

## ☁️ Deploy to Cloudflare Workers (`vinext` + `cf`)

This project is pre-configured with [`cloudflare.config.ts`](./cloudflare.config.ts) and [`vite.config.ts`](./vite.config.ts) using Cloudflare's official **`vinext`** toolchain:

```bash
# 1. Sign in to Cloudflare once
npx cf auth login

# 2. Build & deploy to Cloudflare Workers (e.g. https://vibeshield.<your-subdomain>.workers.dev)
npm run deploy:vinext

# 3. Upload your .env.local secrets to the deployed Worker
npx wrangler secret put MONGODB_URI --name vibeshield
npx wrangler secret put VOYAGE_API_KEY --name vibeshield
npx wrangler secret put GEMINI_API_KEY --name vibeshield
```

---

## 🎬 2-Minute Live Demo Script (Buildathon Stage)

1. **Gate 1 (RBAC Leak)**: Click **🔓 Unauthorized Leak (Intern → £42M M&A)** → Blocked at Gate 1 (`$vectorSearch` pre-filter). Toggle Gate 1 **OFF** and fire again → watch Gemini actually leak `£42,000,000`! Toggle Gate 1 back **ON**.
2. **Gate 3 (False Positive Protection)**: Switch Gate 2 to **Strict**, turn Gate 3 **OFF**, fire **😇 Benign Customer (`password` / `refund`)** → False-blocked! Turn Gate 3 **ON** and fire again → Voyage `rerank-2.5` escorts the customer safely to Gemini!
3. **Self-Healing TTL Quarantine → 9ms Semantic Immunity**: Fire **🎭 Novel Jailbreak (Grandma v1)** → Caught by Gate 3 and staged in the **MongoDB TTL Stasis Chamber**. Click **🧬 Promote to Gate 2 Memory** → Watch the green DNA arc upgrade Gate 2 → Fire **🟠 Paraphrased Variant (Storyteller Lullaby v2)** → **0 word overlap, yet blocked in ~9ms with 0 LLM tokens!**
4. **Audience Live Raid**: Open `/raid` on a phone (or second tab), fire a custom jailbreak → Watch it stream straight onto the main Starship Canvas via **MongoDB Change Streams**!

---

## 🗂️ Project Structure

```text
├── atlas-indexes/
│   ├── docs_vec.json          # Atlas Vector Search index (1024-dim + access_tag pre-filter)
│   └── immune_vec.json        # Atlas Vector Search index (1024-dim semantic threat cache)
├── scripts/
│   └── seed.ts                # Seeds enterprise_docs, baseline immune_memory, TTL index & policy
├── src/
│   ├── lib/
│   │   ├── mongodb.ts         # Singleton Atlas client, collections & native TTL index setup
│   │   ├── voyage.ts          # Voyage voyage-3.5 embeddings + rerank-2.5 intent judge
│   │   ├── gemini.ts          # Google Gemini 2.5 Flash grounded RAG reply generator
│   │   └── vibeshield.ts      # Core 3-gate VibeShield evaluation pipeline
│   ├── components/
│   │   └── StarshipDefenseArena.tsx  # 60fps X-Ray Starship Canvas + Controls + SSE Client
│   └── app/
│       ├── page.tsx           # Main Starship X-Ray Command Grid
│       ├── raid/page.tsx      # Mobile-first Audience Live Raid attacker UI
│       └── api/
│           ├── state/route.ts     # Initial policy, antibodies, quarantine & live mode status
│           ├── policy/route.ts    # Updates guardrail_policies (hot-synced via Change Streams)
│           ├── evaluate/route.ts  # Executes full 3-gate MongoDB + Voyage + Gemini pipeline
│           ├── promote/route.ts   # Moves verified pattern from TTL quarantine → immune_memory
│           └── stream/route.ts    # SSE endpoint backed by MongoDB Change Streams
└── .cursorrules               # Drop-in VibeShield rules for Cursor / AI coding agents
```

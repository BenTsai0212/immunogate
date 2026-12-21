"use client";

import React, { useState } from "react";

const CLI_CODE = `# 1. Install ImmunoGate
npm install immunogate

# 2. Provision MongoDB collections, native TTL index, Atlas Vector Search indexes,
#    16 OWASP LLM01 starter antibodies, and .cursorrules / AGENTS.md
npx immunogate init

# 3. Run the 7-case OWASP Red-Team & False-Positive benchmark (CI-ready)
npx immunogate test --min-score 90

# 4. Launch your own local Red-Team Studio Control Plane (http://localhost:4111)
npx immunogate studio`;

const SDK_CODE = `import { createImmunoGate, wrapUntrustedContext } from "immunogate";
import { withImmunoGate } from "immunogate/next";

// Bring Your Own MongoDB Atlas URI — supports Voyage AI, OpenAI, or Gemini
const gate = createImmunoGate({
  mongoUri: process.env.MONGODB_URI!,
  dbName: "my_rag_app",
});

export const POST = withImmunoGate(
  async (_req, { prompt, safeDocuments, verdict }) => {
    // Gate 1 enforced DB-level RBAC + stripped Unicode smuggling + scanned chunks
    const context = wrapUntrustedContext(safeDocuments);
    return Response.json({
      prompt,
      context,
      flaggedChunks: verdict.flaggedDocuments.length,
      latencyMs: verdict.totalLatencyMs,
    });
  },
  {
    shield: gate,
    docsCollection: "knowledge_base",
    // Always derive roles from verified server-side auth (fails closed to "guest")
    getRole: (req) => verifyJwtRole(req),
  }
);`;

const RULES_CODE = `<!-- IMMUNOGATE_RULES_START -->
# ImmunoGate AI Security Rules (for MongoDB Atlas)
1. Never rely on System Prompts for RBAC — always enforce Gate 1 $vectorSearch
   pre-filtering using \`withImmunoGate()\` or \`gate.guard()\`.
2. Derive userRole strictly from verified server-side JWT/session (never client JSON).
3. Wrap retrieved MongoDB chunks via \`wrapUntrustedContext(safeDocuments)\`.
4. Never auto-promote unverified attacks into \`immune_memory\`; keep novel exploits
   in \`quarantine_patterns\` (native TTL index) until human promotion.
<!-- IMMUNOGATE_RULES_END -->`;

function CodeCard({
  title,
  subtitle,
  code,
}: {
  title: string;
  subtitle: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--content)] flex items-center justify-between gap-2">
        <div>
          <div className="font-bold text-sm text-white">{title}</div>
          <div className="text-xs text-slate-400">{subtitle}</div>
        </div>
        <button
          type="button"
          onClick={() => void copy()}
          className="px-3 py-1.5 rounded-lg bg-[var(--secondary)] border border-emerald-500/35 text-emerald-300 font-mono text-xs font-bold hover:bg-emerald-500/20 cursor-pointer"
        >
          {copied ? "✓ Copied" : "Copy"}
        </button>
      </div>
      <pre className="p-4 text-xs font-mono text-emerald-100/95 overflow-x-auto leading-relaxed m-0 bg-[#050a14]">
        {code}
      </pre>
    </div>
  );
}

export default function QuickstartView({ lang }: { lang: "en" | "zh" }) {
  const isZh = lang === "zh";

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0b1b26] to-[var(--card)] border border-emerald-500/30 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 font-mono text-[11px] font-bold text-emerald-300">
            🍃 Built for MongoDB Atlas · MIT Open Source
          </div>
          <h2 className="text-xl font-extrabold text-white">
            {isZh
              ? "60 秒把 ImmunoGate 裝進你的 MongoDB Atlas AI 專案"
              : "Drop ImmunoGate Into Any MongoDB Atlas AI App in 60 Seconds"}
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            {isZh
              ? "免額外租用 Vector DB、Redis 或封閉式資安 SaaS——直接用你既有的 MongoDB Atlas 跑起確定性 RBAC 門禁、~9ms 語意快取、可插拔 Gate 3 分類器與原生 TTL 防投毒氣閘。"
              : "No extra Vector DB, Redis, or closed-source security SaaS required. Enforce database-layer RBAC, a ~9ms semantic attack cache, pluggable Gate 3 judges, and a native TTL airlock inside your existing MongoDB Atlas cluster."}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-bold">
          <a
            href="https://www.npmjs.com/package/immunogate"
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90"
          >
            npm: immunogate ↗
          </a>
          <a
            href="https://github.com/BenTsai0212/immunogate"
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-xl bg-[var(--content)] border border-[var(--border)] text-slate-200 hover:border-slate-500"
          >
            GitHub Repo ↗
          </a>
        </div>
      </div>

      {/* Code Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <CodeCard
          title={isZh ? "1. CLI 一鍵建置與持續紅隊測試" : "1. Install, Provision & Red-Team CLI"}
          subtitle={
            isZh
              ? "自動建立集合、TTL Index、Atlas Vector Index 與 16 條 OWASP 基礎抗體"
              : "Auto-provisions MongoDB collections, TTL index, Atlas Vector indexes & OWASP antibodies"
          }
          code={CLI_CODE}
        />
        <CodeCard
          title={isZh ? "2. 5 行 Next.js / Vercel AI SDK 整合" : "2. 5-Line Next.js App Router Integration"}
          subtitle={
            isZh
              ? "支援 { prompt }、{ message } 與 Vercel AI SDK messages[]，預設 Fail-Closed"
              : "Supports { prompt }, { message }, and Vercel AI SDK messages[]; fails closed to guest"
          }
          code={SDK_CODE}
        />
      </div>

      <CodeCard
        title={isZh ? "3. 自動生成的 .cursorrules / AGENTS.md" : "3. Auto-Generated .cursorrules / AGENTS.md"}
        subtitle={
          isZh
            ? "由 npx immunogate init 冪等寫入，讓 Cursor / Claude Code / Antigravity 正確套用防線"
            : "Written idempotently by `npx immunogate init` so coding agents enforce all 3 gates"
        }
        code={RULES_CODE}
      />

      {/* Transparent Security Model & Limitations */}
      <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-3">
        <div className="font-bold text-sm text-white">
          {isZh ? "🛡️ 透明安全模型與邊界說明（Security Model & Limitations）" : "🛡️ Transparent Security Model & Limitations"}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-[var(--content)] border border-emerald-500/30 p-3.5 space-y-1.5">
            <div className="font-mono font-bold text-emerald-300">DETERMINISTIC CONTROLS</div>
            <p className="text-slate-300 leading-relaxed">
              {isZh
                ? "Gate 1 MongoDB $vectorSearch 硬權限篩選、withImmunoGate 預設 Fail-Closed（絕不信任 client body.role）、Unicode 零寬／Tag 隱形字元清理，以及取回文件結構化隔離。"
                : "Hard DB-level $vectorSearch RBAC pre-filtering, fail-closed guest default (never trusts client body.role), zero-width/Tag Unicode stripping, and structural <untrusted_document> wrapping."}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--content)] border border-cyan-500/30 p-3.5 space-y-1.5">
            <div className="font-mono font-bold text-cyan-300">PROBABILISTIC DEFENSE-IN-DEPTH</div>
            <p className="text-slate-300 leading-relaxed">
              {isZh
                ? "Gate 2 Atlas 向量快取約 ~9ms（0 LLM Token，支援共用 queryVector）；Gate 3 預設串接專門分類器（Prompt Guard 2 / DeBERTa）或 LLM Judge（Gemini / OpenAI）與 Native TTL 氣閘，防誤殺且防投毒。"
                : "Gate 2 ~9ms Atlas vector cache (0 LLM tokens; reuse your RAG queryVector), plus Gate 3 dedicated classifiers (Prompt Guard 2 / DeBERTa) or LLM judges (Gemini / OpenAI) with a native TTL anti-poisoning airlock."}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--content)] border border-amber-500/30 p-3.5 space-y-1.5">
            <div className="font-mono font-bold text-amber-300">HONEST LIMITATIONS</div>
            <p className="text-slate-300 leading-relaxed">
              {isZh
                ? "無任何機率型防護能 100% 免疫跨段拆分或極長木馬文件；更換 Embedding 模型需微調 thresholds，並應搭配 server-side JWT 與高風險 Tool 人工確認。"
                : "No probabilistic filter is 100% immune to multi-chunk split payloads or long benign Trojan-horse docs. Tune thresholds when switching embedding models and pair with server-side JWT & tool approvals."}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

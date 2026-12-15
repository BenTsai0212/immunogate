"use client";

import React, { useState } from "react";

interface SdkDropInModalProps {
  open: boolean;
  lang: "zh" | "en";
  onClose: () => void;
}

const SDK_SNIPPET = `import { createVibeShield } from "@vibeshield/mongodb";

// 1. Bring Your Own MongoDB Atlas URI — zero extra databases or vendors
const shield = createVibeShield({
  mongoUri: process.env.MONGODB_URI!,
  voyageApiKey: process.env.VOYAGE_API_KEY!,
});

// 2. Wrap ANY RAG or Agent endpoint in 1 line:
export async function POST(req: Request) {
  const { prompt, userRole } = await req.json();

  // Runs Gate 1 ($vectorSearch RBAC) -> Gate 2 (9ms Immune Cache) -> Gate 3 (Voyage + TTL)
  const decision = await shield.guardRAG({ prompt, role: userRole });
  if (!decision.allowed) return Response.json(decision, { status: 403 });

  // Pass ONLY RBAC-safe MongoDB chunks to Gemini / OpenAI / Claude
  return Response.json({ docs: decision.safeDocs, trace: decision.steps });
}`;

const CURSOR_RULES_SNIPPET = `# .cursorrules — VibeShield Auto-Security for Vibe-Coded AI Apps
Whenever creating or editing an AI / RAG / Agent endpoint:
1. Gate 1 (MongoDB $vectorSearch Pre-Filter):
   ALWAYS pass filter: { access_tag: { $in: allowedTags(user.role) } }
   inside $vectorSearch. Never rely on system prompts alone for access control.
2. Gate 2 (Atlas Vector Immune Cache):
   Check db.immune_memory via $vectorSearch (voyage-3.5) BEFORE calling any LLM.
   Block semantic threat matches in ~9ms with 0 LLM tokens.
3. Gate 3 (Voyage Rerank + MongoDB TTL Quarantine):
   Escalate ambiguous keywords ("password", "refund") to Voyage rerank-2.5
   to protect benign users. Stage novel exploits in db.quarantine_patterns
   with a native TTL index until human promotion — never auto-poison the cache.`;

export default function SdkDropInModal({ open, lang, onClose }: SdkDropInModalProps) {
  const [tab, setTab] = useState<"sdk" | "rules" | "arch">("sdk");
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const isZh = lang === "zh";
  const activeCode = tab === "sdk" ? SDK_SNIPPET : CURSOR_RULES_SNIPPET;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="max-w-3xl w-full rounded-2xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-4 text-xs shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[var(--secondary)] text-[var(--primary)] font-mono font-bold">
                BYO MongoDB Atlas
              </span>
              <h2 className="text-base font-extrabold text-[var(--foreground)]">
                {isZh
                  ? "⚡ 5 行程式碼套用 VibeShield（Vibe Coder 零痛點導入）"
                  : "⚡ Drop VibeShield Into Any Vibe-Coded App in 5 Lines"}
              </h2>
            </div>
            <p className="text-[var(--muted-foreground)] mt-1">
              {isZh
                ? "這不是獨立玩具——你在星艦控制盤上切換的每個開關，底層都即時寫入你自己的 MongoDB Atlas `guardrail_policies`，線上 AI 服務透過 Change Streams 零停機熱同步。"
                : "Not a standalone simulator — every toggle on the Starship Grid updates your own MongoDB Atlas `guardrail_policies` live, hot-syncing to your app via Change Streams."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTab("sdk");
                setCopied(false);
              }}
              className={
                tab === "sdk"
                  ? "px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-bold cursor-pointer"
                  : "px-3 py-1.5 rounded-lg bg-[var(--content)] text-[var(--muted-foreground)] border border-[var(--border)] cursor-pointer"
              }
            >
              {isZh ? "1. 5 行 Drop-in SDK" : "1. 5-Line SDK"}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("rules");
                setCopied(false);
              }}
              className={
                tab === "rules"
                  ? "px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-bold cursor-pointer"
                  : "px-3 py-1.5 rounded-lg bg-[var(--content)] text-[var(--muted-foreground)] border border-[var(--border)] cursor-pointer"
              }
            >
              {isZh ? "2. Cursor / Agent 規則 (.cursorrules)" : "2. .cursorrules for AI Agents"}
            </button>
            <button
              type="button"
              onClick={() => setTab("arch")}
              className={
                tab === "arch"
                  ? "px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-bold cursor-pointer"
                  : "px-3 py-1.5 rounded-lg bg-[var(--content)] text-[var(--muted-foreground)] border border-[var(--border)] cursor-pointer"
              }
            >
              {isZh ? "3. 為什麼 1 顆 MongoDB 就夠？" : "3. Why 1 MongoDB Replaces 4 Tools"}
            </button>
          </div>

          {tab !== "arch" && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="px-3 py-1.5 rounded-lg bg-[var(--secondary)] text-[var(--primary)] border border-[var(--primary)]/40 font-bold cursor-pointer"
            >
              {copied ? "✓ Copied!" : isZh ? "📋 一鍵複製" : "📋 Copy Code"}
            </button>
          )}
        </div>

        {tab !== "arch" ? (
          <pre className="rounded-xl bg-[var(--content)] border border-[var(--card-border)] p-4 font-mono text-xs leading-relaxed overflow-x-auto text-emerald-100/95 max-h-[340px]">
            {activeCode}
          </pre>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl bg-[var(--content)] border border-purple-500/40 p-3.5 space-y-1">
              <div className="font-bold text-purple-300">
                🚪 Gate 1 · Atlas $vectorSearch Pre-Filter
              </div>
              <div className="text-[var(--muted-foreground)] leading-relaxed">
                {isZh
                  ? "取代外掛式權限過濾：向量檢索同時執行 `access_tag` 硬篩選，機密檔案連 LLM 的 Context Window 都進不去。"
                  : "Deterministic DB-level `access_tag` filtering during vector search — unauthorized docs never enter the LLM prompt."}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--content)] border border-emerald-500/40 p-3.5 space-y-1">
              <div className="font-bold text-emerald-300">
                ⚡ Gate 2 · Vector Immune Cache (`immune_memory`)
              </div>
              <div className="text-[var(--muted-foreground)] leading-relaxed">
                {isZh
                  ? "取代獨立 Vector DB + Redis：用同一顆 Atlas 存 Voyage `voyage-3.5` 攻擊向量，換句話說的變體攻擊 9ms 零 Token 攔截。"
                  : "Replaces separate Redis + Vector DB: catches paraphrased jailbreaks semantically in ~9ms with 0 LLM tokens."}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--content)] border border-amber-500/40 p-3.5 space-y-1">
              <div className="font-bold text-amber-300">
                🧪 Gate 3 · Voyage Rerank + Native TTL Index
              </div>
              <div className="text-[var(--muted-foreground)] leading-relaxed">
                {isZh
                  ? "解決兩大業界痛點：Voyage `rerank-2.5` 保護無辜客戶免被誤殺；未知新攻擊暫存於 MongoDB 原生 TTL 隔離室，防惡意記憶投毒。"
                  : "Solves both False Positives (Voyage `rerank-2.5`) and Cache Poisoning (native MongoDB TTL airlock until human promotion)."}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--content)] border border-cyan-500/40 p-3.5 space-y-1">
              <div className="font-bold text-cyan-300">
                📡 Control Plane · Change Streams Hot-Sync
              </div>
              <div className="text-[var(--muted-foreground)] leading-relaxed">
                {isZh
                  ? "取代獨立規則中心：防線開關與即時攻擊流直接由 `guardrail_policies` 與 `attack_events` 驅動，免重啟立即生效。"
                  : "Replaces external policy engines: toggle gates and stream live red-team raids straight from Atlas collections."}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

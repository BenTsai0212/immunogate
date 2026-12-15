"use client";

import React, { useCallback, useEffect, useState } from "react";

export type AtlasCollectionKey =
  | "immune_memory"
  | "quarantine_patterns"
  | "guardrail_policies"
  | "enterprise_docs"
  | "attack_events";

interface CollectionBucket {
  count: number;
  desc: string;
  docs: Array<Record<string, unknown>>;
}

interface CollectionsPayload {
  live: boolean;
  database: string;
  latencyMs: number;
  fetchedAt: string;
  collections: Record<AtlasCollectionKey, CollectionBucket>;
}

interface AtlasExplorerModalProps {
  open: boolean;
  lang: "zh" | "en";
  initialCollection?: AtlasCollectionKey;
  onClose: () => void;
}

const COLLECTION_ORDER: Array<{ key: AtlasCollectionKey; icon: string }> = [
  { key: "immune_memory", icon: "🧬" },
  { key: "quarantine_patterns", icon: "🧪" },
  { key: "guardrail_policies", icon: "🎛️" },
  { key: "enterprise_docs", icon: "📄" },
  { key: "attack_events", icon: "📡" },
];

export default function AtlasExplorerModal({
  open,
  lang,
  initialCollection = "immune_memory",
  onClose,
}: AtlasExplorerModalProps) {
  const [selected, setSelected] = useState<AtlasCollectionKey>(initialCollection);
  const [payload, setPayload] = useState<CollectionsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setSelected(initialCollection);
  }, [open, initialCollection]);

  const fetchCollections = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      for (let attempt = 0; attempt <= 2; attempt++) {
        const res = await fetch("/api/collections", { cache: "no-store" });
        const text = await res.text();
        try {
          const data = JSON.parse(text) as CollectionsPayload & { error?: string };
          if (!res.ok) {
            setError(data.error || "Failed to load collections");
            return;
          }
          setPayload(data);
          return;
        } catch {
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 400));
            continue;
          }
          setError(`Edge worker busy (HTTP ${res.status}). Click Refresh to retry.`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void fetchCollections();
    }
  }, [open, fetchCollections]);

  if (!open) return null;

  const isZh = lang === "zh";
  const activeBucket = payload?.collections?.[selected];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="max-w-5xl w-full h-[82vh] max-h-[680px] rounded-2xl bg-[#04141d] border border-emerald-500/40 shadow-2xl flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* MongoDB Atlas-style Top Bar */}
        <div className="px-4 py-3 bg-[#001e2b] border-b border-emerald-900/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-[#00ed64] text-[#001e2b] flex items-center justify-center font-black text-sm">
              🍃
            </span>
            <div>
              <div className="flex items-center gap-2 font-mono">
                <span className="font-extrabold text-sm text-white">MongoDB Atlas Live Explorer</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[#00ed64] text-[10.5px] font-bold">
                  READ-ONLY · LIVE CLUSTER
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                Cluster0 › {payload?.database || "vibeshield"} ›{" "}
                <span className="text-emerald-300 font-bold">{selected}</span>
                {payload ? ` · ${payload.latencyMs}ms` : ""}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchCollections()}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-bold hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
            >
              {loading ? "⏳ ..." : isZh ? "↻ 重新整理" : "↻ Refresh"}
            </button>
            <a
              href="https://cloud.mongodb.com/"
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#051a24] text-slate-300 hover:text-white font-mono"
            >
              Atlas UI ↗
            </a>
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body: Left Collections Tree | Right Live BSON/JSON Documents */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 min-h-0">
          {/* Sidebar */}
          <aside className="md:col-span-3 border-b md:border-b-0 md:border-r border-emerald-900/50 bg-[#021017] p-3 space-y-1.5 overflow-y-auto">
            <div className="px-2 py-1 font-mono text-[10.5px] uppercase tracking-wider text-slate-500 font-bold">
              COLLECTIONS ({COLLECTION_ORDER.length})
            </div>
            {COLLECTION_ORDER.map(({ key, icon }) => {
              const count = payload?.collections?.[key]?.count;
              const isSelected = selected === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelected(key)}
                  className={`w-full text-left px-3 py-2 rounded-xl font-mono flex items-center justify-between gap-2 transition cursor-pointer ${
                    isSelected
                      ? "bg-[#00ed64]/15 border border-[#00ed64]/50 text-[#00ed64] font-bold"
                      : "bg-transparent border border-transparent text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <span className="truncate">
                    {icon} {key}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-black/40 text-[10.5px] shrink-0">
                    {typeof count === "number" ? count : "—"}
                  </span>
                </button>
              );
            })}

            <div className="pt-3 mt-3 border-t border-slate-800/80 px-2 text-[11px] text-slate-400 leading-relaxed">
              {isZh
                ? "💡 這裡直接查詢雲端 MongoDB Atlas，免登入即可讓評審即時驗證抗體晉升、TTL 隔離與權限規則。"
                : "💡 Queries your live MongoDB Atlas cluster directly (read-only) so judges can inspect promoted vectors & TTL docs without logging in."}
            </div>
          </aside>

          {/* Documents List */}
          <div className="md:col-span-9 p-4 overflow-y-auto space-y-3 bg-[#04141d]">
            {error && (
              <div className="rounded-xl bg-rose-950/60 border border-rose-500/50 p-3 text-rose-200">
                ⚠️ {error}
              </div>
            )}

            {activeBucket && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/90">
                <span className="text-slate-300 font-mono text-[11.5px]">{activeBucket.desc}</span>
                <span className="font-mono text-[11px] text-emerald-300 font-bold">
                  {activeBucket.docs.length} / {activeBucket.count} docs
                </span>
              </div>
            )}

            {loading && !activeBucket ? (
              <div className="py-12 text-center font-mono text-slate-400">
                Loading live documents from MongoDB Atlas...
              </div>
            ) : activeBucket && activeBucket.docs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-slate-400 space-y-1.5">
                <div className="font-bold text-slate-200 font-mono">0 documents in {selected}</div>
                <div>
                  {selected === "quarantine_patterns"
                    ? isZh
                      ? "目前 TTL 隔離室是空的！發射「🎭 裝奶奶 v1」後再按右上角 ↻ 重新整理，就會看到帶有 expireAt 的即時隔離文件。"
                      : "TTL airlock is empty! Launch 'Grandma v1' and click Refresh to see the live TTL-staged document."
                    : isZh
                    ? "尚無文件。"
                    : "No documents yet."}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeBucket?.docs.map((doc, idx) => {
                  const isPromoted =
                    selected === "immune_memory" &&
                    typeof doc.promoted_by === "string" &&
                    doc.promoted_by !== "baseline_seed";
                  return (
                    <div
                      key={String(doc._id ?? idx)}
                      className={`rounded-xl bg-[#020d14] border p-3.5 space-y-1.5 font-mono text-[11.5px] ${
                        isPromoted ? "border-[#00ed64]/70" : "border-slate-800/90"
                      }`}
                    >
                      {isPromoted && (
                        <div className="inline-block px-2 py-0.5 rounded bg-[#00ed64]/20 text-[#00ed64] text-[10.5px] font-bold mb-1">
                          ✨ LIVE PROMOTED ANTIBODY
                        </div>
                      )}
                      <div className="space-y-1">
                        {Object.entries(doc).map(([k, v]) => {
                          if (v === undefined) return null;
                          const isValObj = typeof v === "object" && v !== null;
                          const rendered = isValObj ? JSON.stringify(v) : String(v);
                          return (
                            <div key={k} className="flex items-start gap-2 leading-relaxed">
                              <span className="text-emerald-300 shrink-0 min-w-[128px]">{k}:</span>
                              <span
                                className={
                                  k === "_id"
                                    ? "text-amber-300 break-all"
                                    : k === "embedding"
                                    ? "text-cyan-300 break-all"
                                    : k === "access_tag" || k === "outcome"
                                    ? "text-purple-300 font-bold break-all"
                                    : "text-slate-200 break-all"
                                }
                              >
                                {rendered.length > 260 ? `${rendered.slice(0, 260)}…` : rendered}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

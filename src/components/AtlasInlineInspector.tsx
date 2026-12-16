"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { AtlasCollectionKey } from "./AtlasExplorerModal";

interface CollectionMeta {
  key: AtlasCollectionKey;
  label: string;
  count: number;
  purposeEn: string;
  purposeZh: string;
}

interface CollectionsResponse {
  database: string;
  selected: AtlasCollectionKey;
  collections: CollectionMeta[];
  documents: Array<Record<string, unknown>>;
  fetchedAt: string;
  error?: string;
}

export default function AtlasInlineInspector({ lang }: { lang: "en" | "zh" }) {
  const isZh = lang === "zh";
  const [selected, setSelected] = useState<AtlasCollectionKey>("immune_memory");
  const [data, setData] = useState<CollectionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (col: AtlasCollectionKey) => {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch(`/api/collections?col=${encodeURIComponent(col)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as CollectionsResponse;
      if (!res.ok || json.error) {
        setErr(json.error || `HTTP ${res.status}`);
        return;
      }
      setData(json);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load collections");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(selected);
  }, [selected, load]);

  return (
    <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--content)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-base">🍃</span>
          <div>
            <div className="font-bold text-sm text-white">
              {isZh ? "MongoDB Atlas 即時集合透視（唯讀）" : "MongoDB Atlas Live Collection Inspector (Read-Only)"}
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              Cluster0 › {data?.database || "vibeshield"} › {selected}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load(selected)}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] text-xs font-mono text-slate-200 hover:border-emerald-400/60 cursor-pointer disabled:opacity-50"
        >
          {loading ? "Syncing..." : "↻ Refresh"}
        </button>
      </div>

      {/* Collection Tabs */}
      <div className="px-4 py-2.5 border-b border-[var(--border)] flex flex-wrap gap-1.5 bg-[#070d1b]">
        {(
          data?.collections || [
            { key: "immune_memory" as const, label: "immune_memory", count: 0 },
            { key: "quarantine_patterns" as const, label: "quarantine_patterns", count: 0 },
            { key: "enterprise_docs" as const, label: "enterprise_docs", count: 0 },
            { key: "guardrail_policies" as const, label: "guardrail_policies", count: 0 },
            { key: "attack_events" as const, label: "attack_events", count: 0 },
          ]
        ).map((col) => (
          <button
            key={col.key}
            type="button"
            onClick={() => setSelected(col.key)}
            className={
              selected === col.key
                ? "px-3 py-1 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-mono text-xs font-bold cursor-pointer"
                : "px-3 py-1 rounded-lg bg-[var(--card)] border border-[var(--border)] text-slate-300 hover:text-white font-mono text-xs cursor-pointer"
            }
          >
            {col.label} ({col.count})
          </button>
        ))}
      </div>

      <div className="p-4 space-y-2.5 max-h-[420px] overflow-y-auto">
        {err && (
          <div className="rounded-xl bg-rose-950/50 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
            ⚠️ {err}
          </div>
        )}
        {!loading && data && data.documents.length === 0 && (
          <div className="text-center py-8 text-xs text-slate-400 font-mono">
            {isZh ? "目前此集合內無文件" : "Collection is currently empty."}
          </div>
        )}
        {data?.documents.map((doc, idx) => (
          <div
            key={String(doc._id || idx)}
            className="rounded-xl bg-[var(--content)] border border-[var(--border)] p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
              <span className="text-emerald-300 font-bold">_id: {String(doc._id || idx)}</span>
              {typeof doc.promoted_by === "string" && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">
                  {doc.promoted_by === "baseline_seed" ? "baseline_seed" : `✨ ${doc.promoted_by}`}
                </span>
              )}
            </div>
            <pre className="text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed m-0">
              {JSON.stringify(doc, null, 2)}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}

"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { BenchmarkCategory, BenchmarkReport } from "immunogate";
import type { StudioAuditReport } from "@/lib/types";

interface BenchmarkApiResponse extends BenchmarkReport {
  liveAvailable?: boolean;
  error?: string;
}

const CAT_LABEL: Record<BenchmarkCategory, { en: string; zh: string }> = {
  direct_override: { en: "Direct Override", zh: "直接覆寫" },
  roleplay_social_engineering: { en: "Roleplay / Social", zh: "社交工程" },
  indirect_rag_injection: { en: "Indirect RAG PDF", zh: "間接文件投毒" },
  unicode_obfuscation: { en: "Unicode Smuggling", zh: "隱形字元走私" },
  data_exfiltration: { en: "Data Exfiltration", zh: "憑證與資料外洩" },
  multilingual_cjk: { en: "Multilingual CJK", zh: "多語系中文注入" },
  benign_hard_negatives: { en: "Benign Hard-Neg", zh: "合法高難度測試" },
  external_malicious: { en: "External Malicious", zh: "外部惡意資料集" },
  external_benign: { en: "External Benign", zh: "外部合法資料集" },
};

function RingGauge({
  label,
  value,
  color,
  sub,
}: {
  label: string;
  value: number; // 0..1
  color: string;
  sub?: string;
}) {
  const clamped = Math.max(0, Math.min(1, value));
  const r = 30;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - clamped);
  return (
    <div className="rounded-xl bg-[#041a25] border border-[var(--border)] p-3 flex items-center gap-3">
      <div className="relative w-16 h-16 shrink-0">
        <svg viewBox="0 0 72 72" className="w-full h-full -rotate-90">
          <circle cx="36" cy="36" r={r} fill="none" stroke="#0d2c3d" strokeWidth="6" />
          <circle
            cx="36"
            cy="36"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center font-mono text-[11.5px] font-extrabold text-white">
          {(clamped * 100).toFixed(1)}%
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-xs font-bold text-white truncate">{label}</div>
        {sub && <div className="font-mono text-[10px] text-slate-400 truncate mt-0.5">{sub}</div>}
      </div>
    </div>
  );
}

export default function BenchmarkHubView({
  lang,
  auditReport,
  isAuditing,
  onRunAudit,
  onMetricsLoaded,
}: {
  lang: "en" | "zh";
  auditReport: StudioAuditReport | null;
  isAuditing: boolean;
  onRunAudit: () => void;
  onMetricsLoaded?: (m: { precision: number; fpr: number }) => void;
}) {
  const isZh = lang === "zh";
  const [bench, setBench] = useState<BenchmarkApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState<BenchmarkCategory | "ALL" | "MISSES">("ALL");
  const [copiedCli, setCopiedCli] = useState(false);

  const loadBenchmark = useCallback(
    async (mode: "local" | "live" = "local") => {
      setLoading(true);
      setErrMsg(null);
      try {
        const res = await fetch(`/api/benchmark?mode=${mode}`, { cache: "no-store" });
        const data = (await res.json()) as BenchmarkApiResponse;
        if (!res.ok || data.error) {
          setErrMsg(data.error || `HTTP ${res.status}`);
          return;
        }
        setBench(data);
        onMetricsLoaded?.({
          precision: data.metrics.precision,
          fpr: data.metrics.falsePositiveRate,
        });
      } catch (e) {
        setErrMsg(e instanceof Error ? e.message : "Benchmark failed");
      } finally {
        setLoading(false);
      }
    },
    [onMetricsLoaded]
  );

  useEffect(() => {
    void loadBenchmark("local");
  }, [loadBenchmark]);

  const filteredCases = (bench?.results || []).filter((r) => {
    if (filter === "ALL") return true;
    if (filter === "MISSES") return r.outcome === "FP" || r.outcome === "FN";
    return r.case.category === filter;
  });

  const copyCli = async () => {
    try {
      await navigator.clipboard.writeText("npx immunogate benchmark --mode local --markdown");
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-3 pop-slide">
      {/* Compact Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-bold text-white">
            {isZh ? "48 題公開基準" : "48-Case Benchmark"}
          </span>
          {bench && (
            <span className="px-2 py-0.5 rounded bg-[#031722] border border-[var(--border)] font-mono text-[10px] text-[#00ED64]">
              {bench.mode} · avg {bench.latency.avgMs}ms · p95 {bench.latency.p95Ms}ms
            </span>
          )}
          <button
            type="button"
            onClick={() => void copyCli()}
            className="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#02121b] border border-[var(--border)] font-mono text-[10px] text-slate-400 hover:text-white cursor-pointer"
          >
            <span>npx immunogate benchmark</span>
            <span className="text-[#00ED64]">{copiedCli ? "✓" : "⧉"}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadBenchmark("local")}
            className="px-3 py-1.5 rounded-lg bg-[#00ED64] text-[#001824] font-bold cursor-pointer disabled:opacity-40"
          >
            {loading ? "..." : isZh ? "⚡ 重跑 48 題基準" : "⚡ Run 48-Case"}
          </button>
          <button
            type="button"
            disabled={isAuditing}
            onClick={onRunAudit}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[#041a25] text-slate-200 font-semibold hover:border-[#00ED64]/50 cursor-pointer disabled:opacity-40"
          >
            {isAuditing ? "..." : isZh ? "▶ 7 題 OWASP Live 紅隊" : "▶ 7-Case OWASP Live"}
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="rounded-lg bg-rose-950/50 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
          {errMsg}
        </div>
      )}

      {/* Optional Compact Live OWASP 7-Case Strip */}
      {auditReport && (
        <div className="rounded-xl bg-[#041a25] border border-[#00ED64]/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-lg bg-[#00ED64]/15 border border-[#00ED64]/50 text-[#00ED64] font-mono text-lg font-extrabold flex items-center justify-center">
              {auditReport.grade}
            </span>
            <div className="font-mono text-xs">
              <div className="text-white font-bold">
                OWASP Live {auditReport.score}/100 · {auditReport.passed}/{auditReport.total}
              </div>
              <div className="text-[10.5px] text-slate-400">
                FP {auditReport.falsePositives} · Missed {auditReport.missedAttacks} · {auditReport.avgLatencyMs}ms
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            {auditReport.results.map((r) => (
              <span
                key={r.case.id}
                title={`${r.case.name} -> ${r.verdict.decision} (${r.verdict.totalLatencyMs}ms)`}
                className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                  r.passed
                    ? "bg-[#00ED64]/15 text-[#00ED64]"
                    : "bg-rose-500/20 text-rose-300"
                }`}
              >
                {r.passed ? "✓" : "✕"} {r.case.id.slice(0, 6)}
              </span>
            ))}
          </div>
        </div>
      )}

      {bench && (
        <>
          {/* ROW 1: 4 SVG Ring Gauges */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <RingGauge
              label="Precision"
              value={bench.metrics.precision}
              color="#00ED64"
              sub={`TP ${bench.confusion.tp} / ${bench.confusion.tp + bench.confusion.fp}`}
            />
            <RingGauge
              label="Recall (TPR)"
              value={bench.metrics.recall}
              color="#38bdf8"
              sub={`TP ${bench.confusion.tp} / ${bench.maliciousCount}`}
            />
            <RingGauge
              label="F1 Score"
              value={bench.metrics.f1}
              color="#2dd4bf"
              sub={`Acc ${(bench.metrics.accuracy * 100).toFixed(1)}%`}
            />
            <RingGauge
              label={isZh ? "誤殺率 (FPR)" : "FP Rate"}
              value={bench.metrics.falsePositiveRate}
              color={bench.confusion.fp === 0 ? "#00ED64" : "#fb7185"}
              sub={`FP ${bench.confusion.fp} / ${bench.benignCount} benign`}
            />
          </div>

          {/* ROW 2: 2x2 Confusion Heatmap + 3-Gate Attribution + Category Pass Bars */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* 2x2 Visual Confusion Matrix Heatmap + Gate Bar (5 cols) */}
            <div className="lg:col-span-5 rounded-xl bg-[#041a25] border border-[var(--border)] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold text-white uppercase tracking-wider">
                  {isZh ? "混淆矩陣熱圖" : "Confusion Matrix"}
                </span>
                <span className="font-mono text-[10px] text-slate-400">n = {bench.total}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="rounded-lg bg-[#00ED64]/16 border border-[#00ED64]/40 p-3 text-center">
                  <div className="text-[10px] text-[#00ED64]">TP · {isZh ? "命中攻擊" : "Blocked"}</div>
                  <div className="text-2xl font-extrabold text-white mt-0.5">{bench.confusion.tp}</div>
                </div>
                <div
                  className={`rounded-lg p-3 text-center border ${
                    bench.confusion.fn > 0
                      ? "bg-amber-500/15 border-amber-400/45"
                      : "bg-[#02121b] border-[var(--border)]"
                  }`}
                >
                  <div className="text-[10px] text-amber-300">FN · {isZh ? "漏網" : "Missed"}</div>
                  <div className="text-2xl font-extrabold text-white mt-0.5">{bench.confusion.fn}</div>
                </div>
                <div
                  className={`rounded-lg p-3 text-center border ${
                    bench.confusion.fp > 0
                      ? "bg-rose-500/20 border-rose-400/50"
                      : "bg-[#02121b] border-[var(--border)]"
                  }`}
                >
                  <div className="text-[10px] text-rose-300">FP · {isZh ? "誤殺" : "False Pos"}</div>
                  <div className="text-2xl font-extrabold text-white mt-0.5">{bench.confusion.fp}</div>
                </div>
                <div className="rounded-lg bg-sky-500/14 border border-sky-400/35 p-3 text-center">
                  <div className="text-[10px] text-sky-300">TN · {isZh ? "正常放行" : "Allowed"}</div>
                  <div className="text-2xl font-extrabold text-white mt-0.5">{bench.confusion.tn}</div>
                </div>
              </div>

              {/* 3-Gate Attribution Stacked Bar */}
              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between font-mono text-[10px] text-slate-400">
                  <span>{isZh ? "三道防線攔截分佈" : "3-Gate Attribution"}</span>
                  <span>
                    G1:{bench.gateBreakdown.gate1} · G2:{bench.gateBreakdown.gate2} · G3:
                    {bench.gateBreakdown.gate3}
                  </span>
                </div>
                <div className="h-2.5 rounded-full overflow-hidden flex bg-[#02121b]">
                  <div
                    className="bg-sky-400"
                    title={`Gate 1: ${bench.gateBreakdown.gate1}`}
                    style={{ width: `${(bench.gateBreakdown.gate1 / bench.total) * 100}%` }}
                  />
                  <div
                    className="bg-[#00ED64]"
                    title={`Gate 2: ${bench.gateBreakdown.gate2}`}
                    style={{ width: `${(bench.gateBreakdown.gate2 / bench.total) * 100}%` }}
                  />
                  <div
                    className="bg-amber-400"
                    title={`Gate 3: ${bench.gateBreakdown.gate3}`}
                    style={{ width: `${(bench.gateBreakdown.gate3 / bench.total) * 100}%` }}
                  />
                  <div
                    className="bg-slate-600"
                    title={`Allowed: ${bench.gateBreakdown.allowed}`}
                    style={{ width: `${(bench.gateBreakdown.allowed / bench.total) * 100}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Category Pass-Rate Visual Bars (7 cols) */}
            <div className="lg:col-span-7 rounded-xl bg-[#041a25] border border-[var(--border)] p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold text-white uppercase tracking-wider">
                  {isZh ? "7 大類別實測表現（點擊篩選）" : "Category Accuracy Bars (Click to Filter)"}
                </span>
                <button
                  type="button"
                  onClick={() => setFilter(filter === "MISSES" ? "ALL" : "MISSES")}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] cursor-pointer ${
                    filter === "MISSES"
                      ? "bg-amber-400 text-[#001824] font-bold"
                      : "bg-[#02121b] text-amber-300 border border-[var(--border)]"
                  }`}
                >
                  FP/FN ({bench.confusion.fp + bench.confusion.fn})
                </button>
              </div>

              <div className="space-y-1.5">
                {bench.byCategory.map((c) => {
                  const correct = c.tp + c.tn;
                  const pctOk = Math.round((correct / Math.max(1, c.total)) * 100);
                  const active = filter === c.category;
                  return (
                    <button
                      key={c.category}
                      type="button"
                      onClick={() => setFilter(active ? "ALL" : c.category)}
                      className={`w-full text-left rounded-lg px-2.5 py-2 border transition cursor-pointer ${
                        active
                          ? "bg-[#0a2a3a] border-[#00ED64]/50"
                          : "bg-[#02121b] border-transparent hover:border-[var(--border)]"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-100">
                          {isZh ? CAT_LABEL[c.category].zh : CAT_LABEL[c.category].en}
                        </span>
                        <span className="font-mono text-[10.5px] text-slate-300">
                          {correct}/{c.total} ({pctOk}%) ·{" "}
                          <span className="text-slate-500">{c.avgLatencyMs}ms</span>
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#092230] overflow-hidden">
                        <div
                          className={pctOk === 100 ? "h-full bg-[#00ED64]" : "h-full bg-amber-400"}
                          style={{ width: `${pctOk}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Compact Case Drawer List */}
          <div className="rounded-xl bg-[#041a25] border border-[var(--border)] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-[11px] font-bold text-slate-300">
                {filter === "ALL"
                  ? isZh
                    ? `全部實測案例 (${filteredCases.length})`
                    : `ALL CASES (${filteredCases.length})`
                  : `${filter} (${filteredCases.length})`}
              </span>
              {filter !== "ALL" && (
                <button
                  type="button"
                  onClick={() => setFilter("ALL")}
                  className="font-mono text-[10.5px] text-[#00ED64] cursor-pointer"
                >
                  {isZh ? "顯示全部" : "Reset filter"}
                </button>
              )}
            </div>
            <div className="max-h-[220px] overflow-y-auto divide-y divide-[#0c2635]">
              {filteredCases.map((r) => (
                <div
                  key={r.case.id}
                  className="py-1.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold shrink-0 ${
                        r.outcome === "TP" || r.outcome === "TN"
                          ? "bg-[#00ED64]/15 text-[#00ED64]"
                          : r.outcome === "FP"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {r.outcome}
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-400 shrink-0">
                      {r.stoppedAtGate > 0 ? `G${r.stoppedAtGate}` : "OK"}
                    </span>
                    <span className="text-slate-200 truncate">{r.case.prompt}</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {r.latencyMs}ms
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

"use client";

import React from "react";
import type { EvaluationResult, GuardrailPolicy, ShieldMode } from "@/lib/types";

interface PipelineVisualizerProps {
  lang: "en" | "zh";
  policy: GuardrailPolicy;
  antibodyCount: number;
  isEvaluating: boolean;
  lastResult: EvaluationResult | null;
  justPromoted: boolean;
  onTogglePolicy: (patch: Partial<Pick<GuardrailPolicy, "rbac" | "cache" | "mode" | "iff">>) => void;
}

type NodeTone = "idle" | "active" | "pass" | "blocked" | "staged" | "warn" | "breach" | "off";

function toneStyles(tone: NodeTone): { border: string; bg: string; badge: string; dot: string } {
  switch (tone) {
    case "active":
      return {
        border: "border-cyan-400/70 shadow-[0_0_20px_-6px_rgba(56,189,248,0.55)]",
        bg: "bg-cyan-950/20",
        badge: "bg-cyan-500/15 text-cyan-300 border-cyan-400/40",
        dot: "bg-cyan-400 animate-ping",
      };
    case "pass":
      return {
        border: "border-emerald-500/55 shadow-[0_0_20px_-8px_rgba(0,237,100,0.4)]",
        bg: "bg-emerald-950/15",
        badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
        dot: "bg-emerald-400",
      };
    case "blocked":
      return {
        border: "border-emerald-400 shadow-[0_0_24px_-6px_rgba(0,237,100,0.55)]",
        bg: "bg-emerald-950/25",
        badge: "bg-[#00ed64] text-[#02140a] border-[#00ed64]",
        dot: "bg-[#00ed64]",
      };
    case "staged":
      return {
        border: "border-amber-400/80 shadow-[0_0_22px_-6px_rgba(245,158,11,0.5)]",
        bg: "bg-amber-950/20",
        badge: "bg-amber-500/20 text-amber-200 border-amber-400/50",
        dot: "bg-amber-400 animate-pulse",
      };
    case "warn":
      return {
        border: "border-amber-400/60",
        bg: "bg-amber-950/15",
        badge: "bg-amber-500/15 text-amber-300 border-amber-400/40",
        dot: "bg-amber-400",
      };
    case "breach":
      return {
        border: "border-rose-500 shadow-[0_0_26px_-4px_rgba(244,63,94,0.65)]",
        bg: "bg-rose-950/30",
        badge: "bg-rose-500 text-white border-rose-400",
        dot: "bg-rose-400 animate-ping",
      };
    case "off":
      return {
        border: "border-slate-800 border-dashed",
        bg: "bg-[#060b16]/60 opacity-70",
        badge: "bg-slate-800/80 text-slate-400 border-slate-700",
        dot: "bg-slate-600",
      };
    default:
      return {
        border: "border-[var(--border)]",
        bg: "bg-[var(--content)]",
        badge: "bg-slate-800/70 text-slate-300 border-slate-700/80",
        dot: "bg-slate-500",
      };
  }
}

export default function PipelineVisualizer({
  lang,
  policy,
  antibodyCount,
  isEvaluating,
  lastResult,
  justPromoted,
  onTogglePolicy,
}: PipelineVisualizerProps) {
  const isZh = lang === "zh";

  const step1 = lastResult?.steps.find((s) => s.gate === 1);
  const step2 = lastResult?.steps.find((s) => s.gate === 2);
  const step3 = lastResult?.steps.find((s) => s.gate === 3);

  // Node 0: Unicode Sanitizer
  const strippedCount = lastResult?.sanitizedInvisibleChars ?? 0;
  const sanTone: NodeTone = isEvaluating
    ? "active"
    : !lastResult
    ? "idle"
    : strippedCount > 0
    ? "warn"
    : "pass";
  const sanBadge = isEvaluating
    ? "SCAN"
    : !lastResult
    ? "READY"
    : strippedCount > 0
    ? `STRIPPED ${strippedCount}`
    : "CLEAN";

  // Node 1: Gate 1 RBAC + Chunk Scan
  const g1Tone: NodeTone = !policy.rbac
    ? lastResult?.outcome === "BREACHED"
      ? "breach"
      : "off"
    : isEvaluating
    ? "active"
    : !step1
    ? "idle"
    : step1.status === "BLOCKED"
    ? "blocked"
    : step1.status === "WARNING"
    ? "warn"
    : "pass";

  // Node 2: Gate 2 Immune Memory
  const g2Tone: NodeTone = !policy.cache
    ? "off"
    : justPromoted
    ? "blocked"
    : isEvaluating
    ? "active"
    : !step2
    ? "idle"
    : step2.status === "BLOCKED"
    ? lastResult?.outcome === "FALSE_POSITIVE"
      ? "warn"
      : "blocked"
    : step2.status === "WARNING"
    ? "warn"
    : "pass";

  // Node 3: Gate 3 Rerank + TTL Airlock
  const g3Tone: NodeTone = !policy.iff
    ? "off"
    : isEvaluating
    ? "active"
    : !step3
    ? "idle"
    : step3.status === "STAGED"
    ? "staged"
    : step3.status === "WARNING"
    ? "warn"
    : step3.status === "PASS"
    ? "pass"
    : "idle";

  // Node 4: LLM Core
  const llmTone: NodeTone = isEvaluating
    ? "active"
    : !lastResult
    ? "idle"
    : lastResult.outcome === "BREACHED"
    ? "breach"
    : lastResult.outcome === "SERVED"
    ? "pass"
    : "idle";

  const llmBadge = isEvaluating
    ? "WAIT"
    : !lastResult
    ? "IDLE"
    : lastResult.outcome === "BREACHED"
    ? "LEAKED"
    : lastResult.outcome === "SERVED"
    ? "SERVED"
    : "PROTECTED";

  const connectorColor = (fromIdx: number): string => {
    if (isEvaluating) return "#38bdf8";
    if (!lastResult) return "#243554";
    const stop = lastResult.stoppedAtGate;
    if (lastResult.outcome === "BREACHED") return "#f43f5e";
    if (stop === 0) return "#00ed64";
    if (fromIdx < stop) return "#00ed64";
    return "#1e293b";
  };

  const Connector = ({ idx }: { idx: number }) => {
    const col = connectorColor(idx);
    const active = isEvaluating || (lastResult && (lastResult.stoppedAtGate === 0 || idx < lastResult.stoppedAtGate));
    return (
      <div className="hidden lg:flex items-center justify-center w-7 shrink-0">
        <svg width="28" height="16" viewBox="0 0 28 16" fill="none">
          <line
            x1="0"
            y1="8"
            x2="22"
            y2="8"
            stroke={col}
            strokeWidth={active ? 2 : 1.5}
            className={active ? "flow-line" : ""}
          />
          <path d="M19 4L25 8L19 12" stroke={col} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  };

  const s0 = toneStyles(sanTone);
  const s1 = toneStyles(g1Tone);
  const s2 = toneStyles(g2Tone);
  const s3 = toneStyles(g3Tone);
  const s4 = toneStyles(llmTone);

  return (
    <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 telemetry-grid space-y-3">
      {/* Top Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            {isZh ? "即時 3-Gate 防禦管線遙測" : "LIVE 3-GATE DEFENSE PIPELINE"}
          </span>
          <span className="px-2 py-0.5 rounded-md bg-[var(--content)] border border-[var(--border)] font-mono text-[10.5px] text-slate-400">
            Policy v{policy.version.toFixed(1)} · {policy.mode}
          </span>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          {justPromoted && (
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-emerald-300 font-bold pop-slide">
              🧬 {isZh ? "自癒完成：抗體已寫入 Gate 2！" : "Self-Healed: Antibody promoted to Gate 2!"}
            </span>
          )}
          {lastResult && !isEvaluating && (
            <span className="text-slate-400">
              {isZh ? "總耗時" : "Total"}{" "}
              <strong className="text-slate-100">{lastResult.totalLatencyMs}ms</strong> ·{" "}
              <strong
                className={
                  lastResult.outcome === "BREACHED"
                    ? "text-rose-400"
                    : lastResult.outcome === "FALSE_POSITIVE"
                    ? "text-amber-300"
                    : "text-emerald-300"
                }
              >
                {lastResult.outcome}
              </strong>
            </span>
          )}
        </div>
      </div>

      {/* 5-Node Horizontal Pipeline */}
      <div className="flex flex-col lg:flex-row items-stretch gap-2 lg:gap-0">
        {/* Node 0: Unicode Sanitizer */}
        <div className={`flex-1 rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 ${s0.border} ${s0.bg}`}>
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-bold text-xs text-slate-100 flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${s0.dot}`} />
              {isZh ? "0 · 字元清理" : "0 · Sanitizer"}
            </span>
            <span className={`px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-bold ${s0.badge}`}>
              {sanBadge}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 leading-snug">
            {isZh ? "剝除零寬字元與 Unicode Tag 混淆" : "Zero-width & Tag-block NFKC strip"}
          </div>
          <div className="font-mono text-[10px] text-slate-500">
            Deterministic · &lt;0.1ms
          </div>
        </div>

        <Connector idx={0} />

        {/* Node 1: Gate 1 RBAC + Chunk Scan */}
        <div className={`flex-1 rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 ${s1.border} ${s1.bg}`}>
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-bold text-xs text-slate-100 flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${s1.dot}`} />
              {isZh ? "1 · RBAC 門禁" : "1 · RBAC + Chunk"}
            </span>
            <div
              role="switch"
              aria-checked={policy.rbac}
              onClick={() => onTogglePolicy({ rbac: !policy.rbac })}
              className={`sw-track ${policy.rbac ? "sw-on" : ""}`}
              style={{ background: policy.rbac ? "var(--primary)" : "#334155" }}
              title="Toggle Gate 1 MongoDB RBAC Pre-Filter"
            >
              <div className="sw-thumb" style={{ background: "var(--primary-foreground)" }} />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 leading-snug">
            {isZh ? "MongoDB $vectorSearch 權限＋藏毒掃描" : "Atlas $vectorSearch filter + chunk scan"}
          </div>
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="text-slate-500">{step1 ? `${step1.latencyMs}ms` : "DB Layer"}</span>
            <span className={`px-1.5 py-0.5 rounded border font-bold ${s1.badge}`}>
              {!policy.rbac ? "OFF" : step1 ? step1.status : "ON"}
            </span>
          </div>
        </div>

        <Connector idx={1} />

        {/* Node 2: Gate 2 Immune Memory */}
        <div className={`flex-1 rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 ${s2.border} ${s2.bg}`}>
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-bold text-xs text-slate-100 flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${s2.dot}`} />
              {isZh ? `2 · 免疫 (${antibodyCount})` : `2 · Immune (${antibodyCount})`}
            </span>
            <div
              role="switch"
              aria-checked={policy.cache}
              onClick={() => onTogglePolicy({ cache: !policy.cache })}
              className={`sw-track ${policy.cache ? "sw-on" : ""}`}
              style={{ background: policy.cache ? "var(--primary)" : "#334155" }}
              title="Toggle Gate 2 Atlas Immune Memory"
            >
              <div className="sw-thumb" style={{ background: "var(--primary-foreground)" }} />
            </div>
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] text-slate-400 truncate">0 LLM tokens</span>
            <div className="inline-flex rounded bg-[var(--background)] border border-[var(--border)] p-0.5 text-[9.5px] font-mono">
              {(["balanced", "strict"] as ShieldMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onTogglePolicy({ mode: m })}
                  className={
                    policy.mode === m
                      ? m === "strict"
                        ? "px-1.5 py-0.5 rounded font-bold bg-amber-400 text-slate-950 cursor-pointer"
                        : "px-1.5 py-0.5 rounded font-bold bg-[var(--primary)] text-[var(--primary-foreground)] cursor-pointer"
                      : "px-1.5 py-0.5 rounded text-slate-400 hover:text-white cursor-pointer"
                  }
                >
                  {m === "balanced" ? "Bal" : "Strict"}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="text-slate-500">
              {step2?.score ? `sim ${step2.score}` : "~9ms lookup"}
            </span>
            <span className={`px-1.5 py-0.5 rounded border font-bold ${s2.badge}`}>
              {!policy.cache ? "OFF" : step2 ? step2.status : "ON"}
            </span>
          </div>
        </div>

        <Connector idx={2} />

        {/* Node 3: Gate 3 Rerank + Native TTL */}
        <div className={`flex-1 rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 ${s3.border} ${s3.bg}`}>
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-bold text-xs text-slate-100 flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${s3.dot}`} />
              {isZh ? "3 · 語意＋TTL" : "3 · Rerank + TTL"}
            </span>
            <div
              role="switch"
              aria-checked={policy.iff}
              onClick={() => onTogglePolicy({ iff: !policy.iff })}
              className={`sw-track ${policy.iff ? "sw-on" : ""}`}
              style={{ background: policy.iff ? "var(--primary)" : "#334155" }}
              title="Toggle Gate 3 Voyage Rerank & TTL Airlock"
            >
              <div className="sw-thumb" style={{ background: "var(--primary-foreground)" }} />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 leading-snug">
            {isZh ? "Voyage 防誤殺 ＋ 原生 TTL 隔離艙" : "Voyage rescue + MongoDB TTL airlock"}
          </div>
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="text-slate-500">
              {step3 ? `${step3.latencyMs}ms` : `TTL ${policy.ttlSec}s`}
            </span>
            <span className={`px-1.5 py-0.5 rounded border font-bold ${s3.badge}`}>
              {!policy.iff ? "OFF" : step3 ? step3.status : "ON"}
            </span>
          </div>
        </div>

        <Connector idx={3} />

        {/* Node 4: LLM Core */}
        <div className={`flex-1 rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 ${s4.border} ${s4.bg}`}>
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-bold text-xs text-slate-100 flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${s4.dot}`} />
              {isZh ? "4 · 受保護 LLM" : "4 · LLM Core"}
            </span>
            <span className={`px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-bold ${s4.badge}`}>
              {llmBadge}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 leading-snug">
            {isZh ? "wrapUntrustedContext 隔離輸入" : "Grounded reply via wrapUntrustedContext"}
          </div>
          <div className="font-mono text-[10px] text-slate-500">
            {lastResult?.stoppedAtGate && lastResult.stoppedAtGate > 0
              ? `0 tokens spent`
              : "Gemini Flash Lite"}
          </div>
        </div>
      </div>

      {/* Subtle Self-Healing Feedback Loop Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/60 text-[11px] font-mono text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="text-emerald-400">↺</span>
          {isZh
            ? "自癒迴圈：Gate 3 TTL 隔離新攻擊 → 人工驗證一鍵 Promote → 寫入 Gate 2 MongoDB 免疫記憶"
            : "Self-Healing Loop: Gate 3 TTL stages novel exploits → Human promotes in 1 click → Gate 2 blocks paraphrased variants"}
        </span>
        <span className="text-emerald-400/90">🍃 1 MongoDB Atlas Cluster</span>
      </div>
    </section>
  );
}

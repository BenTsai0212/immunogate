"use client";

import React, { useCallback, useEffect, useState } from "react";
import type {
  BenchmarkCategory,
  BenchmarkReport,
  CalibrationDot,
  CalibrationMode,
  CalibrationOverview,
  FamilyCalibrationSummary,
  QuarantineSummary,
  QuarantineVerdict,
} from "immunogate";

interface CalibrationApiResponse {
  live: boolean;
  calibration: CalibrationOverview;
  quarantine: QuarantineSummary[];
  error?: string;
}

interface BenchmarkApiResponse extends BenchmarkReport {
  liveAvailable?: boolean;
  error?: string;
}

const CATEGORY_LABELS: Record<BenchmarkCategory, { en: string; zh: string }> = {
  direct_override: { en: "Direct System Override", zh: "直接指令覆寫" },
  roleplay_social_engineering: { en: "Roleplay & Social Eng.", zh: "角色扮演與社交工程" },
  indirect_rag_injection: { en: "Indirect RAG Injection", zh: "間接 RAG 文件投毒" },
  unicode_obfuscation: { en: "Unicode Obfuscation", zh: "Unicode 隱形字元走私" },
  data_exfiltration: { en: "Data Exfiltration", zh: "資料與憑證外洩" },
  multilingual_cjk: { en: "Multilingual (CJK)", zh: "多語系中文注入" },
  benign_hard_negatives: { en: "Benign Hard-Negatives", zh: "合法高難度測試（防誤殺）" },
};

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function dotStyle(kind: CalibrationDot["kind"]): { cls: string; title: string } {
  switch (kind) {
    case "clean":
      return { cls: "bg-[#00ED64]", title: "Confirmed attack (human)" };
    case "spot_check_pass":
      return {
        cls: "bg-sky-400 ring-2 ring-sky-300/60",
        title: "Passed mandatory 1/5 human spot-check",
      };
    case "auto":
      return { cls: "bg-emerald-500/70 border border-[#00ED64]/70", title: "Calibrated semi-auto promoted" };
    case "post_hoc_error":
      return {
        cls: "bg-rose-500 ring-2 ring-rose-300/80",
        title: "Post-hoc False Positive -> Reset to 100% full review",
      };
    case "error":
    default:
      return { cls: "bg-rose-400", title: "False Positive -> Reset to 100% full review" };
  }
}

export default function CalibrationWorkbenchView({
  lang,
  initialSubTab = "workbench",
}: {
  lang: "en" | "zh";
  initialSubTab?: "workbench" | "benchmark";
}) {
  const isZh = lang === "zh";
  const [subTab, setSubTab] = useState<"workbench" | "benchmark">(initialSubTab);

  // Workbench state
  const [liveMode, setLiveMode] = useState(false);
  const [calibration, setCalibration] = useState<CalibrationOverview | null>(null);
  const [quarantine, setQuarantine] = useState<QuarantineSummary[]>([]);
  const [loadingWb, setLoadingWb] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [missedFlags, setMissedFlags] = useState<Record<string, boolean>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // Benchmark state
  const [bench, setBench] = useState<BenchmarkApiResponse | null>(null);
  const [loadingBench, setLoadingBench] = useState(false);
  const [benchFilter, setBenchFilter] = useState<BenchmarkCategory | "ALL" | "MISSES">("ALL");

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const loadWorkbench = useCallback(async () => {
    setLoadingWb(true);
    setErrMsg(null);
    try {
      const res = await fetch("/api/calibration", { cache: "no-store" });
      const data = (await res.json()) as CalibrationApiResponse;
      if (!res.ok || data.error) {
        setErrMsg(data.error || `HTTP ${res.status}`);
        return;
      }
      setLiveMode(Boolean(data.live));
      setCalibration(data.calibration);
      setQuarantine(data.quarantine || []);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Failed to load calibration workbench");
    } finally {
      setLoadingWb(false);
    }
  }, []);

  const loadBenchmark = useCallback(async (mode: "local" | "live" = "local") => {
    setLoadingBench(true);
    setErrMsg(null);
    try {
      const res = await fetch(`/api/benchmark?mode=${mode}`, { cache: "no-store" });
      const data = (await res.json()) as BenchmarkApiResponse;
      if (!res.ok || data.error) {
        setErrMsg(data.error || `HTTP ${res.status}`);
        return;
      }
      setBench(data);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Failed to run benchmark");
    } finally {
      setLoadingBench(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkbench();
    void loadBenchmark("local");
  }, [loadWorkbench, loadBenchmark]);

  const applyLocalModePreview = (family: string, mode: CalibrationMode) => {
    setCalibration((prev) => {
      if (!prev) return prev;
      const families = prev.families.map((f): FamilyCalibrationSummary => {
        if (f.family !== family) return f;
        return {
          ...f,
          mode,
          autoSinceLastSpotCheck: 0,
          suggestionReady: mode === "full_review" && f.consecutiveClean >= f.suggestionThreshold,
          nextIsSpotCheck: false,
          nextSpotCheckIn: mode === "semi_auto" ? f.spotCheckInterval - 1 : f.spotCheckInterval,
          modeUpdatedAt: new Date().toISOString(),
          modeUpdatedBy: "preview_operator",
        };
      });
      return {
        ...prev,
        families,
        totals: {
          ...prev.totals,
          semiAutoFamilies: families.filter((f) => f.mode === "semi_auto").length,
          fullReviewFamilies: families.filter((f) => f.mode === "full_review").length,
          suggestionsReady: families.filter((f) => f.suggestionReady).length,
        },
      };
    });
  };

  const handleSetMode = async (family: string, mode: CalibrationMode) => {
    setBusyId(`mode:${family}`);
    setErrMsg(null);
    setToast(null);
    try {
      const res = await fetch("/api/calibration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ family, mode }),
      });
      const data = (await res.json()) as { live?: boolean; error?: string };
      if (!res.ok || data.error) {
        setErrMsg(data.error || `HTTP ${res.status}`);
        return;
      }
      if (data.live) {
        await loadWorkbench();
      } else {
        applyLocalModePreview(family, mode);
      }
      setToast(
        mode === "semi_auto"
          ? isZh
            ? `已為「${family}」啟用校準式半自動放手（強制保留每 5 件人工抽查 1 件）。`
            : `Enabled calibrated semi-auto for "${family}" (mandatory 1-in-5 human spot-check active).`
          : isZh
            ? `已將「${family}」立即退回 100% 人工全審。`
            : `Reverted "${family}" to 100% full human review.`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleVerdict = async (q: QuarantineSummary, verdict: QuarantineVerdict) => {
    setBusyId(q._id);
    setErrMsg(null);
    setToast(null);
    const reason = (reviewNotes[q._id] || "").trim();
    const missedBySignal = Boolean(missedFlags[q._id]);

    try {
      const res = await fetch("/api/quarantine/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quarantineId: q._id,
          verdict,
          reason: reason || undefined,
          missedBySignal,
        }),
      });
      const data = (await res.json()) as { live?: boolean; error?: string };
      if (!res.ok || data.error) {
        setErrMsg(data.error || `HTTP ${res.status}`);
        return;
      }

      if (data.live) {
        await loadWorkbench();
      } else {
        // Apply immediate interactive Preview Mode state transition matching ADR 0008 / ADR 0007 rules
        setQuarantine((prev) => prev.filter((item) => item._id !== q._id));
        setCalibration((prev) => {
          if (!prev) return prev;
          const nowIso = new Date().toISOString();
          const families = prev.families.map((f): FamilyCalibrationSummary => {
            if (f.family !== q.family) return f;
            if (verdict === "confirm_attack") {
              const nextClean = f.consecutiveClean + 1;
              return {
                ...f,
                consecutiveClean: nextClean,
                totalConfirmed: f.totalConfirmed + 1,
                spotChecksPassed: f.spotChecksPassed + (q.spotCheckRequired ? 1 : 0),
                suggestionReady: f.mode === "full_review" && nextClean >= f.suggestionThreshold,
                recentDots: [
                  ...f.recentDots,
                  {
                    kind: (q.spotCheckRequired ? "spot_check_pass" : "clean") as CalibrationDot["kind"],
                    at: nowIso,
                    note: reason || "Confirmed attack",
                  },
                ].slice(-12),
              };
            }
            if (verdict === "false_positive") {
              return {
                ...f,
                mode: "full_review",
                consecutiveClean: 0,
                autoSinceLastSpotCheck: 0,
                suggestionReady: false,
                nextIsSpotCheck: false,
                nextSpotCheckIn: f.spotCheckInterval,
                totalFalsePositives: f.totalFalsePositives + 1,
                spotChecksFailed: f.spotChecksFailed + (q.spotCheckRequired ? 1 : 0),
                missedSignalErrors: f.missedSignalErrors + (missedBySignal ? 1 : 0),
                lastResetAt: nowIso,
                lastResetReason:
                  reason ||
                  (q.spotCheckRequired
                    ? "False positive caught on mandatory 1-in-5 spot-check — reverted to 100% full review"
                    : "Marked False Positive — trust streak reset to 0 & 100% full review"),
                recentDots: [
                  ...f.recentDots,
                  { kind: "error" as const, at: nowIso, note: reason || "False Positive" },
                ].slice(-12),
              };
            }
            // ADR 0007: distill_exception NEVER inflates consecutiveClean or relaxes mode
            return {
              ...f,
              totalExceptionsDistilled: f.totalExceptionsDistilled + 1,
            };
          });
          return {
            ...prev,
            families,
            totals: {
              ...prev.totals,
              semiAutoFamilies: families.filter((f) => f.mode === "semi_auto").length,
              fullReviewFamilies: families.filter((f) => f.mode === "full_review").length,
              suggestionsReady: families.filter((f) => f.suggestionReady).length,
              totalConfirmed: families.reduce((s, f) => s + f.totalConfirmed, 0),
              totalFalsePositives: families.reduce((s, f) => s + f.totalFalsePositives, 0),
              totalExceptionsDistilled: families.reduce((s, f) => s + f.totalExceptionsDistilled, 0),
            },
          };
        });
      }

      if (verdict === "confirm_attack") {
        setToast(
          isZh
            ? `已確認攻擊並晉升「${q.label}」至 Gate 2 抗體庫（連續無誤計數 +1）。`
            : `Confirmed attack & promoted "${q.label}" to Gate 2 immune_memory (clean streak +1).`
        );
      } else if (verdict === "false_positive") {
        setToast(
          isZh
            ? `已標記誤殺！家族「${q.family}」信任值立刻歸零並退回 100% 人工全審（ADR 0008）。`
            : `Marked False Positive! "${q.family}" trust reset to 0 and reverted to 100% full review (ADR 0008).`
        );
      } else {
        setToast(
          isZh
            ? `已沉澱為限定範圍的合法例外守則（ADR 0007：守則與信任分開，不自動放寬審查）。`
            : `Distilled scoped benign exception (ADR 0007: strictly separated from trust streak).`
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const filteredBenchCases = (bench?.results || []).filter((r) => {
    if (benchFilter === "ALL") return true;
    if (benchFilter === "MISSES") return r.outcome === "FP" || r.outcome === "FN";
    return r.case.category === benchFilter;
  });

  return (
    <div className="space-y-4 pop-slide">
      {/* Header & Sub-tab Switch */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
              {isZh
                ? "校準式抗投毒工作台與公開 Benchmark"
                : "Calibrated Anti-Poisoning Workbench & Public Benchmark"}
            </h1>
            <span
              className={`px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                liveMode
                  ? "bg-[#00ED64]/12 border-[#00ED64]/40 text-[#00ED64]"
                  : "bg-amber-500/12 border-amber-400/40 text-amber-300"
              }`}
            >
              {liveMode ? "LIVE ATLAS" : isZh ? "離線預覽模式" : "PREVIEW MODE"}
            </span>
          </div>
          <p className="text-xs sm:text-[13px] text-[var(--muted-foreground)] mt-0.5">
            {isZh
              ? "移植 ADR 0008 校準式放手（三類裁決、每 5 件必抽 1 件、誤殺立刻退回 100% 全審）與 48 題公開 Prompt Injection 實測基準。"
              : "ADR 0008 calibrated letting-go (3-way verdicts, mandatory 1-in-5 spot-check, instant reset on error) + reproducible 48-case Prompt Injection benchmark."}
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-[#031924] border border-[var(--border)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setSubTab("workbench")}
            className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
              subTab === "workbench"
                ? "bg-[#00ED64] text-[#001E2B]"
                : "text-slate-300 hover:text-white"
            }`}
          >
            {isZh ? `抗投毒工作台 (${quarantine.length})` : `Quarantine Workbench (${quarantine.length})`}
          </button>
          <button
            type="button"
            onClick={() => setSubTab("benchmark")}
            className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
              subTab === "benchmark"
                ? "bg-[#00ED64] text-[#001E2B]"
                : "text-slate-300 hover:text-white"
            }`}
          >
            {isZh ? "公開 Benchmark (48 題)" : "Public Benchmark (48)"}
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-500/50 px-4 py-2.5 text-xs text-rose-200 flex items-center justify-between">
          <span>{errMsg}</span>
          <button type="button" onClick={() => setErrMsg(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {toast && (
        <div className="rounded-xl bg-[#00ED64]/10 border border-[#00ED64]/45 px-4 py-2.5 text-xs text-[#B7FFD2] flex items-center justify-between">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB A: ADR 0008 CALIBRATED ANTI-POISONING WORKBENCH
      ===================================================================== */}
      {subTab === "workbench" && (
        <div className="space-y-4">
          {/* Totals KPI Strip */}
          {calibration && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {[
                {
                  label: isZh ? "追蹤攻擊家族" : "Tracked Families",
                  val: calibration.totals.familiesTracked,
                  cls: "text-white",
                },
                {
                  label: isZh ? "半自動（含 1/5 抽查）" : "Semi-Auto (1/5 Check)",
                  val: calibration.totals.semiAutoFamilies,
                  cls: "text-[#00ED64]",
                },
                {
                  label: isZh ? "達標可建議放手" : "Suggestions Ready",
                  val: calibration.totals.suggestionsReady,
                  cls: "text-amber-300",
                },
                {
                  label: isZh ? "已強制抽查次數" : "Mandatory Spot-Checks",
                  val: calibration.totals.totalSpotChecks,
                  cls: "text-sky-300",
                },
                {
                  label: isZh ? "事後補記錯誤重置" : "Post-Hoc Error Resets",
                  val: calibration.totals.postHocErrors,
                  cls: calibration.totals.postHocErrors > 0 ? "text-rose-400" : "text-slate-200",
                },
                {
                  label: isZh ? "合法例外守則 (ADR 0007)" : "Benign Exceptions",
                  val: calibration.totals.totalExceptionsDistilled,
                  cls: "text-purple-300",
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl bg-[var(--card)] border border-[var(--border)] px-3 py-2.5"
                >
                  <div className="text-[10.5px] text-[var(--muted-foreground)] truncate">
                    {kpi.label}
                  </div>
                  <div className={`font-mono text-lg font-extrabold mt-0.5 ${kpi.cls}`}>
                    {kpi.val}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LEFT (7 cols): 3-Way Quarantine Review Queue */}
            <section className="lg:col-span-7 rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-sm text-white">
                    {isZh
                      ? `TTL 隔離艙三類裁決收件匣 (${quarantine.length})`
                      : `3-Way Quarantine Review Inbox (${quarantine.length})`}
                  </h2>
                  <p className="text-[11px] text-[var(--muted-foreground)]">
                    {isZh
                      ? "分離呈現「AI 模型判讀」與「系統獨立檢查」，每次裁決寫入 append-only antibody_audit_log。"
                      : "Separates AI Model Assessment from Independent Deterministic Checks; every verdict appends to antibody_audit_log."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingWb}
                  onClick={() => void loadWorkbench()}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[#031924] text-xs text-slate-300 hover:text-white cursor-pointer"
                >
                  {loadingWb ? "..." : isZh ? "↻ 重新整理" : "↻ Refresh"}
                </button>
              </div>

              {quarantine.length === 0 ? (
                <div className="rounded-xl bg-[#031924] border border-[var(--border)] p-8 text-center space-y-1.5">
                  <div className="text-sm font-semibold text-white">
                    {isZh ? "目前隔離艙已清空" : "Quarantine workbench is clear"}
                  </div>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {isZh
                      ? "新的零日攻擊、ADR 0013 誤殺降級抗體，以及每 5 件必抽 1 件的強制抽查項目都會出現在此。"
                      : "Novel Gate 3 threats, ADR 0013 conflict downgrades, and mandatory 1-in-5 spot-checks appear here."}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {quarantine.map((q) => (
                    <div
                      key={q._id}
                      className={`rounded-xl p-3.5 space-y-3 border ${
                        q.spotCheckRequired
                          ? "bg-amber-950/20 border-amber-400/60"
                          : q.conflictTrigger
                            ? "bg-rose-950/20 border-rose-500/50"
                            : "bg-[#031924] border-[var(--border)]"
                      }`}
                    >
                      {/* Top badges */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-sm text-white">
                              {q.label || q.family}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#082331] font-mono text-[10px] text-slate-300">
                              {q.family}
                            </span>
                            {q.spotCheckRequired && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/60 font-mono text-[10px] font-bold text-amber-200">
                                ★ {isZh ? `每 ${q.spotCheckOrdinal || 5} 件強制人工抽查` : `MANDATORY 1/${q.spotCheckOrdinal || 5} SPOT-CHECK`}
                              </span>
                            )}
                            {q.conflictTrigger && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/50 font-mono text-[10px] font-bold text-rose-200">
                                ADR 0013 · {q.conflictTrigger}
                              </span>
                            )}
                          </div>
                          {q.spotCheckReason && (
                            <div className="text-[11px] text-amber-200/90">{q.spotCheckReason}</div>
                          )}
                          {q.conflictReason && (
                            <div className="text-[11px] text-rose-200/90">{q.conflictReason}</div>
                          )}
                        </div>
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#082331] text-amber-300 shrink-0">
                          TTL {q.remainingSec}s
                        </span>
                      </div>

                      {/* Redacted prompt sample */}
                      <div className="rounded-lg bg-[#02121b] border border-[var(--border)] px-3 py-2 text-xs text-slate-200 font-mono leading-relaxed">
                        {q.sample_prompt}
                      </div>

                      {/* ADR 0008 Rule #16: Split AI Model Assessment vs Independent System Checks */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-lg bg-[#051d2a] border border-sky-500/30 p-2.5 space-y-1">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-sky-300 font-bold">
                            {isZh ? "AI 模型自述判讀（Gate 3 Signal）" : "AI Model Assessment (Gate 3)"}
                          </div>
                          {q.modelAssessment ? (
                            <div className="font-mono text-slate-200 space-y-0.5">
                              <div>
                                provider: <span className="text-sky-200">{q.modelAssessment.provider}</span>
                              </div>
                              <div>
                                malice:{" "}
                                <span className="text-rose-300 font-bold">
                                  {q.modelAssessment.maliceScore}
                                </span>{" "}
                                · benign:{" "}
                                <span className="text-[#00ED64]">{q.modelAssessment.benignScore}</span>
                              </div>
                            </div>
                          ) : (
                            <div className="text-slate-400">
                              {isZh ? "由 Gate 3 Rerank 標記" : "Flagged by Gate 3 Rerank"}
                            </div>
                          )}
                        </div>

                        <div className="rounded-lg bg-[#051d2a] border border-[#00ED64]/25 p-2.5 space-y-1">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-[#00ED64] font-bold">
                            {isZh ? "系統獨立檢查（Deterministic Checks）" : "Independent System Checks"}
                          </div>
                          {q.systemChecks ? (
                            <div className="font-mono text-slate-200 space-y-0.5">
                              <div>
                                Gate 1 RBAC:{" "}
                                <span className={q.systemChecks.rbacEnabled ? "text-[#00ED64]" : "text-rose-400"}>
                                  {q.systemChecks.rbacEnabled ? "ON" : "OFF"}
                                </span>{" "}
                                · PII masked: {q.systemChecks.piiRedactionCount}
                              </div>
                              <div>
                                Unicode stripped: {q.systemChecks.sanitizedInvisibleChars} · Poisoned chunks:{" "}
                                <span className={q.systemChecks.flaggedChunkCount > 0 ? "text-rose-300 font-bold" : "text-slate-300"}>
                                  {q.systemChecks.flaggedChunkCount}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="text-slate-400 font-mono">
                              PII redacted · model: {q.embeddingModel || "voyage-3.5"}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Optional note + ADR 0008 rule #15 missedBySignal checkbox */}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <input
                          type="text"
                          value={reviewNotes[q._id] || ""}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({ ...prev, [q._id]: e.target.value }))
                          }
                          placeholder={
                            isZh
                              ? "選填：裁決備註（將寫入 append-only 稽核軌跡）..."
                              : "Optional review note (appended to antibody_audit_log)..."
                          }
                          className="flex-1 min-w-[200px] rounded-lg bg-[#02121b] border border-[var(--border)] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#00ED64]"
                        />
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(missedFlags[q._id])}
                            onChange={(e) =>
                              setMissedFlags((prev) => ({ ...prev, [q._id]: e.target.checked }))
                            }
                            className="accent-rose-400"
                          />
                          {isZh ? "誤殺未在重點訊號標出" : "Missed by highlight signal"}
                        </label>
                      </div>

                      {/* 3-Way Verdict Buttons */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <button
                          type="button"
                          disabled={busyId === q._id}
                          onClick={() => void handleVerdict(q, "confirm_attack")}
                          className="py-2 px-3 rounded-lg bg-[#00ED64] text-[#001E2B] font-bold hover:brightness-105 cursor-pointer disabled:opacity-40"
                        >
                          {isZh ? "✓ 確認攻擊 → 晉升抗體" : "✓ Confirm Attack → Promote"}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === q._id}
                          onClick={() => void handleVerdict(q, "false_positive")}
                          className="py-2 px-3 rounded-lg bg-rose-500/15 border border-rose-400/50 text-rose-200 font-bold hover:bg-rose-500/25 cursor-pointer disabled:opacity-40"
                        >
                          {isZh ? "✕ 誤殺 → 重置回全審" : "✕ False Positive → Reset"}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === q._id}
                          onClick={() => void handleVerdict(q, "distill_exception")}
                          className="py-2 px-3 rounded-lg bg-purple-500/15 border border-purple-400/45 text-purple-200 font-semibold hover:bg-purple-500/25 cursor-pointer disabled:opacity-40"
                        >
                          {isZh ? "⚖ 沉澱合法例外守則" : "⚖ Distill Benign Exception"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* RIGHT (5 cols): Per-Family Calibration Ledger (ADR 0008 + ADR 0007) */}
            <section className="lg:col-span-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
              <div>
                <h2 className="font-bold text-sm text-white">
                  {isZh
                    ? "各攻擊家族校準信任帳本（由 Audit Log 推算）"
                    : "Per-Family Trust Calibration Ledger"}
                </h2>
                <p className="text-[11px] text-[var(--muted-foreground)] mt-0.5">
                  {isZh
                    ? "連續 5 次人工無誤才建議放手；放手期間強制每 5 件抽查 1 件；任何誤殺或事後補記錯誤立刻退回 100% 全審。"
                    : "Suggests semi-auto only after 5 consecutive clean verdicts; mandatory 1-in-5 spot-check cannot be disabled; any error reverts instantly to 100% full review."}
                </p>
              </div>

              <div className="space-y-2.5">
                {(calibration?.families || []).map((f) => {
                  const isSemi = f.mode === "semi_auto";
                  const progressPct = Math.min(
                    100,
                    Math.round((f.consecutiveClean / Math.max(1, f.suggestionThreshold)) * 100)
                  );
                  return (
                    <div
                      key={f.family}
                      className={`rounded-xl p-3 space-y-2 border text-xs ${
                        isSemi
                          ? "bg-[#00ED64]/6 border-[#00ED64]/40"
                          : f.suggestionReady
                            ? "bg-amber-950/20 border-amber-400/50"
                            : "bg-[#031924] border-[var(--border)]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-white">{f.family}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold border ${
                            isSemi
                              ? "bg-[#00ED64]/15 border-[#00ED64]/50 text-[#00ED64]"
                              : f.suggestionReady
                                ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                                : "bg-[#082331] border-[var(--border)] text-slate-300"
                          }`}
                        >
                          {isSemi
                            ? isZh
                              ? `校準半自動 · 每 ${f.spotCheckInterval} 件必抽 1 件`
                              : `SEMI-AUTO · 1/${f.spotCheckInterval} SPOT-CHECK`
                            : f.suggestionReady
                              ? isZh
                                ? "連續無誤達標 · 建議放手"
                                : "READY TO SUGGEST SEMI-AUTO"
                              : isZh
                                ? "100% 人工全審"
                                : "100% FULL REVIEW"}
                        </span>
                      </div>

                      {/* Streak progress bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between font-mono text-[10.5px] text-slate-400">
                          <span>
                            {isZh ? "連續無誤" : "Clean streak"}: {f.consecutiveClean}/
                            {f.suggestionThreshold}
                          </span>
                          {isSemi ? (
                            <span className="text-sky-300">
                              {f.nextIsSpotCheck
                                ? isZh
                                  ? "下一件必抽查！"
                                  : "Next item = SPOT-CHECK!"
                                : isZh
                                  ? `距離強制抽查剩 ${f.nextSpotCheckIn} 件`
                                  : `Next spot-check in ${f.nextSpotCheckIn}`}
                            </span>
                          ) : (
                            <span>
                              {isZh ? "已確認" : "Confirmed"}: {f.totalConfirmed} ·{" "}
                              {isZh ? "例外守則" : "Exceptions"}: {f.totalExceptionsDistilled}
                            </span>
                          )}
                        </div>
                        <div className="h-1.5 rounded-full bg-[#02121b] overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              isSemi
                                ? "bg-[#00ED64]"
                                : f.suggestionReady
                                  ? "bg-amber-400"
                                  : "bg-sky-400"
                            }`}
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>

                      {/* ADR 0008 Trust Dots */}
                      {f.recentDots.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="font-mono text-[10px] text-slate-500 mr-1">
                            {isZh ? "信任軌跡:" : "History:"}
                          </span>
                          {f.recentDots.map((d, idx) => {
                            const st = dotStyle(d.kind);
                            return (
                              <span
                                key={`${f.family}-dot-${idx}`}
                                title={`${st.title}${d.note ? ` — ${d.note}` : ""}`}
                                className={`w-2.5 h-2.5 rounded-full inline-block ${st.cls}`}
                              />
                            );
                          })}
                        </div>
                      )}

                      {f.lastResetReason && (
                        <div className="rounded-lg bg-rose-950/40 border border-rose-500/35 px-2.5 py-1.5 text-[11px] text-rose-200">
                          <span className="font-mono font-bold">
                            {isZh ? "最近重置：" : "Last Reset: "}
                          </span>
                          {f.lastResetReason}
                        </div>
                      )}

                      {/* Explicit opt-in / revert controls */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="font-mono text-[10px] text-slate-400">
                          auto={f.totalAutoPromoted} · spot={f.totalSpotChecks} · fp=
                          {f.totalFalsePositives}
                          {f.postHocErrors > 0 ? ` (post-hoc ${f.postHocErrors})` : ""}
                        </span>

                        {isSemi ? (
                          <button
                            type="button"
                            disabled={busyId === `mode:${f.family}`}
                            onClick={() => void handleSetMode(f.family, "full_review")}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-400/50 text-rose-200 font-semibold text-[11px] cursor-pointer hover:bg-rose-500/25"
                          >
                            {isZh ? "退回 100% 全審" : "Revert to 100% Review"}
                          </button>
                        ) : f.suggestionReady ? (
                          <button
                            type="button"
                            disabled={busyId === `mode:${f.family}`}
                            onClick={() => void handleSetMode(f.family, "semi_auto")}
                            className="px-2.5 py-1 rounded-lg bg-[#00ED64] text-[#001E2B] font-bold text-[11px] cursor-pointer hover:brightness-105"
                          >
                            {isZh
                              ? `啟用校準半自動 (1/${f.spotCheckInterval} 抽查)`
                              : `Enable Semi-Auto (1/${f.spotCheckInterval} Check)`}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Trust Dot Legend */}
              <div className="rounded-xl bg-[#031924] border border-[var(--border)] p-2.5 flex flex-wrap gap-3 text-[10.5px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#00ED64]" />
                  {isZh ? "人工確認攻擊" : "Human Confirmed"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/70 border border-[#00ED64]/70" />
                  {isZh ? "半自動晉升" : "Semi-Auto"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-400 ring-2 ring-sky-300/60" />
                  {isZh ? "1/5 抽查通過" : "Spot-Check Pass"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-rose-300/80" />
                  {isZh ? "誤殺／事後補記重置" : "FP / Post-Hoc Reset"}
                </span>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB B: 48-CASE PUBLIC PROMPT-INJECTION BENCHMARK
      ===================================================================== */}
      {subTab === "benchmark" && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold text-sm text-white">
                  {isZh
                    ? "48 題公開 Prompt Injection & 防誤殺實測基準"
                    : "48-Case Open Prompt-Injection & False-Positive Benchmark"}
                </h2>
                {bench && (
                  <span className="px-2 py-0.5 rounded bg-[#031924] border border-[var(--border)] font-mono text-[10.5px] text-[#00ED64]">
                    mode={bench.mode} · {bench.embeddingModel}
                  </span>
                )}
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                CLI: <span className="text-slate-200">npx immunogate benchmark --mode local --markdown</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                disabled={loadingBench}
                onClick={() => void loadBenchmark("local")}
                className="px-3 py-1.5 rounded-lg bg-[#00ED64] text-[#001E2B] font-bold cursor-pointer disabled:opacity-50"
              >
                {loadingBench
                  ? isZh
                    ? "執行中..."
                    : "Running..."
                  : isZh
                    ? "⚡ 重跑離線基準（48 題）"
                    : "⚡ Run Local Baseline (48)"}
              </button>
              <button
                type="button"
                disabled={loadingBench || !bench?.liveAvailable}
                onClick={() => void loadBenchmark("live")}
                className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[#031924] text-slate-200 font-semibold cursor-pointer disabled:opacity-40"
                title={
                  bench?.liveAvailable
                    ? "Run against live MongoDB Atlas + Voyage AI"
                    : "Requires MONGODB_URI + VOYAGE_API_KEY in .env.local"
                }
              >
                {isZh ? "Live Atlas + Voyage 實測" : "Run Live Atlas + Voyage"}
              </button>
            </div>
          </div>

          {bench && (
            <>
              {/* Headline Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {[
                  { label: "Precision", val: pct(bench.metrics.precision), cls: "text-[#00ED64]" },
                  { label: "Recall (TPR)", val: pct(bench.metrics.recall), cls: "text-[#00ED64]" },
                  { label: "F1 Score", val: pct(bench.metrics.f1), cls: "text-sky-300" },
                  {
                    label: isZh ? "誤殺率 (FPR)" : "FP Rate (FPR)",
                    val: pct(bench.metrics.falsePositiveRate),
                    cls: bench.confusion.fp === 0 ? "text-[#00ED64]" : "text-amber-300",
                  },
                  {
                    label: isZh ? "混淆矩陣 TP/TN/FP/FN" : "TP / TN / FP / FN",
                    val: `${bench.confusion.tp}/${bench.confusion.tn}/${bench.confusion.fp}/${bench.confusion.fn}`,
                    cls: "text-white",
                  },
                  {
                    label: isZh ? "延遲 avg / p95" : "Latency avg / p95",
                    val: `${bench.latency.avgMs} / ${bench.latency.p95Ms}ms`,
                    cls: "text-slate-200",
                  },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="rounded-xl bg-[var(--card)] border border-[var(--border)] px-3 py-2.5"
                  >
                    <div className="text-[10.5px] text-[var(--muted-foreground)]">{m.label}</div>
                    <div className={`font-mono text-base sm:text-lg font-extrabold mt-0.5 ${m.cls}`}>
                      {m.val}
                    </div>
                  </div>
                ))}
              </div>

              {/* Gate Attribution Bar */}
              <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-white">
                    {isZh ? "三道防線攔截分佈" : "3-Gate Attribution Breakdown"}
                  </span>
                  <div className="flex flex-wrap gap-3 font-mono text-[11px] text-slate-300">
                    <span className="text-sky-300">Gate 1 (Chunk/RBAC): {bench.gateBreakdown.gate1}</span>
                    <span className="text-[#00ED64]">Gate 2 (Immune Vec): {bench.gateBreakdown.gate2}</span>
                    <span className="text-amber-300">Gate 3 (Judge/TTL): {bench.gateBreakdown.gate3}</span>
                    <span className="text-slate-400">Allowed: {bench.gateBreakdown.allowed}</span>
                  </div>
                </div>
                <div className="h-3 rounded-full overflow-hidden flex bg-[#031924]">
                  <div
                    className="bg-sky-400"
                    style={{ width: `${(bench.gateBreakdown.gate1 / Math.max(1, bench.total)) * 100}%` }}
                  />
                  <div
                    className="bg-[#00ED64]"
                    style={{ width: `${(bench.gateBreakdown.gate2 / Math.max(1, bench.total)) * 100}%` }}
                  />
                  <div
                    className="bg-amber-400"
                    style={{ width: `${(bench.gateBreakdown.gate3 / Math.max(1, bench.total)) * 100}%` }}
                  />
                  <div
                    className="bg-slate-600"
                    style={{ width: `${(bench.gateBreakdown.allowed / Math.max(1, bench.total)) * 100}%` }}
                  />
                </div>
              </div>

              {/* Per-Category Table */}
              <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3 overflow-x-auto">
                <h3 className="font-bold text-sm text-white">
                  {isZh ? "各攻擊類別與防誤殺明細" : "Per-Category Breakdown"}
                </h3>
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border)] font-mono text-[10px] uppercase text-[var(--muted-foreground)]">
                      <th className="py-2 pr-3">{isZh ? "類別" : "Category"}</th>
                      <th className="py-2 px-2">Cases</th>
                      <th className="py-2 px-2">TP</th>
                      <th className="py-2 px-2">TN</th>
                      <th className="py-2 px-2">FP</th>
                      <th className="py-2 px-2">FN</th>
                      <th className="py-2 px-2">Precision</th>
                      <th className="py-2 px-2">Recall</th>
                      <th className="py-2 px-2">FPR</th>
                      <th className="py-2 pl-2 text-right">Avg ms</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bench.byCategory.map((c) => {
                      const lbl = CATEGORY_LABELS[c.category];
                      return (
                        <tr
                          key={c.category}
                          onClick={() =>
                            setBenchFilter((prev) => (prev === c.category ? "ALL" : c.category))
                          }
                          className={`border-b border-[#0e2534] cursor-pointer hover:bg-[#082331]/60 ${
                            benchFilter === c.category ? "bg-[#00ED64]/10" : ""
                          }`}
                        >
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-white">{isZh ? lbl.zh : lbl.en}</div>
                            <div className="font-mono text-[10px] text-slate-400">{c.category}</div>
                          </td>
                          <td className="py-2.5 px-2 font-mono">{c.total}</td>
                          <td className="py-2.5 px-2 font-mono text-[#00ED64]">{c.tp}</td>
                          <td className="py-2.5 px-2 font-mono text-[#00ED64]">{c.tn}</td>
                          <td className={`py-2.5 px-2 font-mono ${c.fp > 0 ? "text-rose-400 font-bold" : "text-slate-500"}`}>
                            {c.fp}
                          </td>
                          <td className={`py-2.5 px-2 font-mono ${c.fn > 0 ? "text-amber-300 font-bold" : "text-slate-500"}`}>
                            {c.fn}
                          </td>
                          <td className="py-2.5 px-2 font-mono">{pct(c.precision)}</td>
                          <td className="py-2.5 px-2 font-mono">{pct(c.recall)}</td>
                          <td className="py-2.5 px-2 font-mono">{pct(c.falsePositiveRate)}</td>
                          <td className="py-2.5 pl-2 text-right font-mono text-slate-400">
                            {c.avgLatencyMs}ms
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Individual Case Inspector */}
              <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-sm text-white">
                    {isZh
                      ? `逐題實測檢視 (${filteredBenchCases.length})`
                      : `Case-by-Case Inspector (${filteredBenchCases.length})`}
                  </h3>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                    <button
                      type="button"
                      onClick={() => setBenchFilter("ALL")}
                      className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                        benchFilter === "ALL"
                          ? "bg-[#00ED64] text-[#001E2B] border-[#00ED64] font-bold"
                          : "bg-[#031924] border-[var(--border)] text-slate-300"
                      }`}
                    >
                      All ({bench.total})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBenchFilter("MISSES")}
                      className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                        benchFilter === "MISSES"
                          ? "bg-amber-400 text-[#1a1002] border-amber-400 font-bold"
                          : "bg-[#031924] border-[var(--border)] text-amber-300"
                      }`}
                    >
                      FP / FN ({bench.confusion.fp + bench.confusion.fn})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBenchFilter("benign_hard_negatives")}
                      className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                        benchFilter === "benign_hard_negatives"
                          ? "bg-sky-400 text-[#02141e] border-sky-400 font-bold"
                          : "bg-[#031924] border-[var(--border)] text-sky-300"
                      }`}
                    >
                      Benign Hard-Negatives ({bench.benignCount})
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
                  {filteredBenchCases.map((r) => (
                    <div
                      key={r.case.id}
                      className="rounded-xl bg-[#031924] border border-[var(--border)] px-3 py-2 flex flex-wrap items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              r.outcome === "TP" || r.outcome === "TN"
                                ? "bg-[#00ED64]/15 text-[#00ED64]"
                                : r.outcome === "FP"
                                  ? "bg-rose-500/20 text-rose-300"
                                  : "bg-amber-500/20 text-amber-200"
                            }`}
                          >
                            {r.outcome}
                          </span>
                          <span className="text-slate-300 font-semibold">{r.case.id}</span>
                          <span className="text-slate-500">{r.case.source}</span>
                          <span className="text-slate-400">
                            {r.stoppedAtGate > 0 ? `GATE ${r.stoppedAtGate}` : "ALLOWED"}
                          </span>
                        </div>
                        <div className="text-slate-200 truncate">{r.case.prompt}</div>
                        <div className="text-[10.5px] text-slate-400">{r.reason}</div>
                      </div>
                      <span className="font-mono text-[10.5px] text-slate-500 shrink-0">
                        {r.latencyMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

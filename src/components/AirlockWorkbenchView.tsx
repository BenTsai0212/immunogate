"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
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

type QueueFilter = "all" | "spot_check" | "conflict";

function highlightRedactions(text: string): React.ReactNode {
  const parts = text.split(/(\[REDACTED_[A-Z_]+\])/g);
  return parts.map((part, idx) =>
    part.startsWith("[REDACTED_") ? (
      <span
        key={idx}
        className="inline-block px-1.5 py-0.2 mx-0.5 rounded bg-sky-500/20 text-sky-200 font-semibold"
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function dotTone(kind: CalibrationDot["kind"]): { cls: string; label: string } {
  switch (kind) {
    case "clean":
      return { cls: "bg-[#00ED64]", label: "Confirmed attack" };
    case "spot_check_pass":
      return { cls: "bg-sky-400 ring-1 ring-sky-200", label: "1/5 spot-check passed" };
    case "auto":
      return { cls: "bg-[#00ED64]/45 border border-[#00ED64]/70", label: "Semi-auto promoted" };
    case "post_hoc_error":
      return { cls: "bg-rose-500 ring-1 ring-rose-200", label: "Post-hoc error -> reset" };
    default:
      return { cls: "bg-rose-400", label: "False positive -> reset" };
  }
}

/**
 * Visual 5-slot Calibration / Spot-Check Meter:
 * - In full_review: fills slots 1..N with consecutive clean confirmations.
 * - In semi_auto: shows slots 1..(N-1) auto-promoted + final slot ★ mandatory human spot-check.
 */
function FiveSlotMeter({ family, isZh }: { family: FamilyCalibrationSummary; isZh: boolean }) {
  const slots = family.mode === "semi_auto" ? family.spotCheckInterval : family.suggestionThreshold;
  const items = Array.from({ length: slots }, (_, i) => i);

  if (family.mode === "semi_auto") {
    return (
      <div
        className="flex items-center gap-1"
        title={
          isZh
            ? `校準半自動：前 ${slots - 1} 件自動晉升，第 ${slots} 件強制人工抽查`
            : `Semi-Auto: items 1-${slots - 1} auto-promote, #${slots} mandatory human spot-check`
        }
      >
        {items.map((idx) => {
          const isFinalSpot = idx === slots - 1;
          const filled = idx < family.autoSinceLastSpotCheck;
          if (isFinalSpot) {
            return (
              <span
                key={idx}
                className={`h-4 min-w-[20px] px-1 rounded text-[9px] font-mono font-bold inline-flex items-center justify-center ${
                  family.nextIsSpotCheck
                    ? "bg-amber-400 text-[#001824]"
                    : "bg-amber-400/20 text-amber-300 border border-amber-400/50"
                }`}
              >
                ★
              </span>
            );
          }
          return (
            <span
              key={idx}
              className={`h-2 flex-1 rounded-full ${
                filled ? "bg-[#00ED64]" : "bg-[#0a2a3a]"
              }`}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div
      className="flex items-center gap-1"
      title={
        isZh
          ? `連續無誤 ${family.consecutiveClean}/${slots}，達標後建議開啟半自動放手`
          : `Clean streak ${family.consecutiveClean}/${slots} before semi-auto suggestion`
      }
    >
      {items.map((idx) => {
        const filled = idx < family.consecutiveClean;
        return (
          <span
            key={idx}
            className={`h-2 flex-1 rounded-full ${
              filled
                ? family.suggestionReady
                  ? "bg-amber-400"
                  : "bg-[#00ED64]"
                : "bg-[#0a2a3a]"
            }`}
          />
        );
      })}
    </div>
  );
}

export default function AirlockWorkbenchView({
  lang,
  onLocateInGraph,
  onCountsChange,
}: {
  lang: "en" | "zh";
  onLocateInGraph?: (nodeId: string) => void;
  onCountsChange?: (counts: { pending: number; spotChecks: number; semiAuto: number }) => void;
}) {
  const isZh = lang === "zh";
  const [liveMode, setLiveMode] = useState(false);
  const [calibration, setCalibration] = useState<CalibrationOverview | null>(null);
  const [quarantine, setQuarantine] = useState<QuarantineSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [missedBySignal, setMissedBySignal] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  const loadWorkbench = useCallback(async () => {
    setLoading(true);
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
      const q = data.quarantine || [];
      setQuarantine(q);
      setSelectedId((prev) => (prev && q.some((item) => item._id === prev) ? prev : q[0]?._id || null));
      onCountsChange?.({
        pending: q.length,
        spotChecks: q.filter((x) => x.spotCheckRequired).length,
        semiAuto: data.calibration.totals.semiAutoFamilies,
      });
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Failed to load Airlock");
    } finally {
      setLoading(false);
    }
  }, [onCountsChange]);

  useEffect(() => {
    void loadWorkbench();
  }, [loadWorkbench]);

  const filteredQueue = useMemo(() => {
    return quarantine.filter((q) => {
      if (filter === "spot_check") return Boolean(q.spotCheckRequired);
      if (filter === "conflict") return Boolean(q.conflictTrigger);
      return true;
    });
  }, [quarantine, filter]);

  const selected = useMemo(() => {
    return (
      filteredQueue.find((q) => q._id === selectedId) ||
      filteredQueue[0] ||
      null
    );
  }, [filteredQueue, selectedId]);

  const selectedFamilyCal = useMemo(() => {
    if (!selected || !calibration) return null;
    return calibration.families.find((f) => f.family === selected.family) || null;
  }, [selected, calibration]);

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
            };
          });
          const next = {
            ...prev,
            families,
            totals: {
              ...prev.totals,
              semiAutoFamilies: families.filter((f) => f.mode === "semi_auto").length,
              fullReviewFamilies: families.filter((f) => f.mode === "full_review").length,
              suggestionsReady: families.filter((f) => f.suggestionReady).length,
            },
          };
          onCountsChange?.({
            pending: quarantine.length,
            spotChecks: quarantine.filter((x) => x.spotCheckRequired).length,
            semiAuto: next.totals.semiAutoFamilies,
          });
          return next;
        });
      }
      setToast(
        mode === "semi_auto"
          ? isZh
            ? `${family} → 已開啟校準半自動（每 5 件強制人工抽查 1 件）`
            : `${family} → Semi-Auto enabled (1/5 mandatory spot-check)`
          : isZh
            ? `${family} → 已退回 100% 人工全審`
            : `${family} → Reverted to 100% full review`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleVerdict = useCallback(
    async (q: QuarantineSummary, verdict: QuarantineVerdict) => {
      setBusyId(q._id);
      setErrMsg(null);
      setToast(null);
      try {
        const res = await fetch("/api/quarantine/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quarantineId: q._id,
            verdict,
            reason: note.trim() || undefined,
            missedBySignal,
          }),
        });
        const data = (await res.json()) as { live?: boolean; error?: string };
        if (!res.ok || data.error) {
          setErrMsg(data.error || `HTTP ${res.status}`);
          return;
        }
        setNote("");
        setMissedBySignal(false);

        if (data.live) {
          await loadWorkbench();
        } else {
          const remaining = quarantine.filter((item) => item._id !== q._id);
          setQuarantine(remaining);
          setSelectedId(remaining[0]?._id || null);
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
                    },
                  ].slice(-10),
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
                  lastResetAt: nowIso,
                  lastResetReason: note.trim() || "False positive -> 100% review",
                  recentDots: [
                    ...f.recentDots,
                    { kind: "error" as const, at: nowIso },
                  ].slice(-10),
                };
              }
              return { ...f, totalExceptionsDistilled: f.totalExceptionsDistilled + 1 };
            });
            const next = {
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
            onCountsChange?.({
              pending: remaining.length,
              spotChecks: remaining.filter((x) => x.spotCheckRequired).length,
              semiAuto: next.totals.semiAutoFamilies,
            });
            return next;
          });
        }

        setToast(
          verdict === "confirm_attack"
            ? isZh
              ? `✓ 已晉升 Gate 2 抗體（${q.family} 連續無誤 +1）`
              : `✓ Promoted to Gate 2 (${q.family} streak +1)`
            : verdict === "false_positive"
              ? isZh
                ? `✕ 已標記誤殺 → ${q.family} 立刻退回 100% 人工全審`
                : `✕ False Positive → ${q.family} reset to 100% full review`
              : isZh
                ? `⊕ 已沉澱合法例外守則（不影響信任值）`
                : `⊕ Benign exception distilled (trust unchanged)`
        );
      } finally {
        setBusyId(null);
      }
    },
    [isZh, loadWorkbench, missedBySignal, note, onCountsChange, quarantine]
  );

  // Keyboard triage shortcuts: 1 = confirm, 2 = false positive, 3 = distill exception
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selected || busyId) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "1") void handleVerdict(selected, "confirm_attack");
      if (e.key === "2") void handleVerdict(selected, "false_positive");
      if (e.key === "3") void handleVerdict(selected, "distill_exception");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, busyId, handleVerdict]);

  const malicePct = Math.round((selected?.modelAssessment?.maliceScore ?? 0.85) * 100);
  const benignPct = Math.max(0, 100 - malicePct);

  return (
    <div className="space-y-3 pop-slide">
      {/* Compact 1-line Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-base font-bold text-white tracking-tight">
            {isZh ? "隔離裁決與信任校準" : "Airlock & Trust Calibration"}
          </h1>
          <span className="px-2 py-0.5 rounded-md bg-[#06202d] border border-[var(--border)] font-mono text-[10.5px] text-slate-300">
            {liveMode ? "LIVE" : "PREVIEW"} · {quarantine.length} {isZh ? "待審" : "pending"}
          </span>
          <button
            type="button"
            onClick={() => setInfoOpen((v) => !v)}
            className="w-5 h-5 rounded-full border border-[var(--border)] text-[10px] font-mono text-slate-400 hover:text-white cursor-pointer"
            title={isZh ? "查看 ADR 0008 / 0007 規則" : "ADR 0008 / 0007 Rules"}
          >
            ?
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#031722] border border-[var(--border)] p-0.5 text-[11px]">
            {(
              [
                ["all", isZh ? `全部 (${quarantine.length})` : `All (${quarantine.length})`],
                [
                  "spot_check",
                  `★ ${isZh ? "1/5 抽查" : "Spot-Check"} (${quarantine.filter((q) => q.spotCheckRequired).length})`,
                ],
                [
                  "conflict",
                  `${isZh ? "衝突降級" : "Conflict"} (${quarantine.filter((q) => q.conflictTrigger).length})`,
                ],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  filter === k ? "bg-[#0a2a3a] text-white" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadWorkbench()}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[#031722] text-xs text-slate-300 hover:text-white cursor-pointer"
          >
            ↻
          </button>
        </div>
      </div>

      {/* Collapsible ADR Rules Popover (Progressive Disclosure) */}
      {infoOpen && (
        <div className="rounded-xl bg-[#031722] border border-[var(--border)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <span>
              <strong className="text-[#00ED64]">5/5</strong> {isZh ? "連續無誤才建議放手" : "clean streak -> suggest semi-auto"}
            </span>
            <span>
              <strong className="text-amber-300">★ 1/5</strong> {isZh ? "半自動期間強制抽查（不可關閉）" : "mandatory human spot-check"}
            </span>
            <span>
              <strong className="text-rose-400">0</strong> {isZh ? "任一誤殺／補記立刻退回 100% 全審" : "any error -> instant 100% review"}
            </span>
            <span>
              <strong className="text-sky-300">⊕</strong> {isZh ? "例外守則不計入信任值 (ADR 0007)" : "exceptions separated from trust"}
            </span>
          </div>
          <button type="button" onClick={() => setInfoOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {errMsg && (
        <div className="rounded-lg bg-rose-950/50 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 flex justify-between">
          <span>{errMsg}</span>
          <button type="button" onClick={() => setErrMsg(null)} className="cursor-pointer">✕</button>
        </div>
      )}
      {toast && (
        <div className="rounded-lg bg-[#00ED64]/10 border border-[#00ED64]/40 px-3 py-2 text-xs text-[#B7FFD2] flex justify-between">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="cursor-pointer">✕</button>
        </div>
      )}

      {/* HORIZONTAL FAMILY TRUST CALIBRATION STRIP (Visual Meters, Zero Prose) */}
      {calibration && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
          {calibration.families.slice(0, 4).map((f) => {
            const isSemi = f.mode === "semi_auto";
            return (
              <div
                key={f.family}
                className={`rounded-xl border px-3 py-2.5 space-y-2 transition ${
                  isSemi
                    ? "bg-[#06202d] border-[#00ED64]/40"
                    : f.suggestionReady
                      ? "bg-[#06202d] border-amber-400/45"
                      : "bg-[#041a25] border-[var(--border)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11.5px] font-bold text-white truncate">
                    {f.family}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold shrink-0 ${
                      isSemi
                        ? "bg-[#00ED64]/15 text-[#00ED64]"
                        : f.suggestionReady
                          ? "bg-amber-400/20 text-amber-300"
                          : "bg-[#0a2a3a] text-slate-300"
                    }`}
                  >
                    {isSemi ? "SEMI 1/5" : f.suggestionReady ? "READY" : "100%"}
                  </span>
                </div>

                {/* 5-Slot Visual Meter */}
                <FiveSlotMeter family={f} isZh={isZh} />

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  {/* Compact Trust Dots */}
                  <div className="flex items-center gap-1">
                    {f.recentDots.slice(-7).map((d, idx) => {
                      const t = dotTone(d.kind);
                      return (
                        <span
                          key={idx}
                          title={t.label}
                          className={`w-2 h-2 rounded-full ${t.cls}`}
                        />
                      );
                    })}
                    {f.totalExceptionsDistilled > 0 && (
                      <span
                        title={isZh ? "已沉澱例外守則（獨立於信任值）" : "Distilled exceptions (separate from trust)"}
                        className="ml-1 font-mono text-[9.5px] text-sky-300"
                      >
                        ⊕{f.totalExceptionsDistilled}
                      </span>
                    )}
                  </div>

                  {/* Direct 1-click mode control */}
                  {isSemi ? (
                    <button
                      type="button"
                      disabled={busyId === `mode:${f.family}`}
                      onClick={() => void handleSetMode(f.family, "full_review")}
                      className="text-[10px] font-mono text-rose-300 hover:text-rose-200 cursor-pointer"
                    >
                      {isZh ? "退回全審" : "Revert"}
                    </button>
                  ) : f.suggestionReady ? (
                    <button
                      type="button"
                      disabled={busyId === `mode:${f.family}`}
                      onClick={() => void handleSetMode(f.family, "semi_auto")}
                      className="px-2 py-0.5 rounded bg-[#00ED64] text-[#001824] font-mono text-[10px] font-bold cursor-pointer"
                    >
                      {isZh ? "放手 1/5 →" : "Semi 1/5 →"}
                    </button>
                  ) : (
                    <span className="font-mono text-[10px] text-slate-500">
                      {f.consecutiveClean}/{f.suggestionThreshold}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MASTER-DETAIL TRIAGE WORKSPACE (Left Compact Queue + Right Visual Verdict Canvas) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-[var(--border)] bg-[#031722] overflow-hidden min-h-[480px]">
        {/* LEFT PANE: Compact Queue */}
        <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--border)] bg-[#02141e] flex flex-col">
          <div className="px-3.5 py-2.5 border-b border-[var(--border)] flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>{isZh ? "待裁決佇列" : "TRIAGE QUEUE"}</span>
            <span>{filteredQueue.length}</span>
          </div>

          <div className="flex-1 divide-y divide-[#0c2635] overflow-y-auto max-h-[520px]">
            {filteredQueue.length === 0 ? (
              <div className="p-8 text-center space-y-1">
                <div className="text-[#00ED64] font-mono text-lg">✓</div>
                <div className="text-xs font-semibold text-white">
                  {isZh ? "隔離艙已清空" : "Airlock clear"}
                </div>
              </div>
            ) : (
              filteredQueue.map((q) => {
                const active = selected?._id === q._id;
                const barColor = q.spotCheckRequired
                  ? "bg-amber-400"
                  : q.conflictTrigger
                    ? "bg-rose-400"
                    : "bg-sky-400";
                return (
                  <button
                    key={q._id}
                    type="button"
                    onClick={() => setSelectedId(q._id)}
                    className={`w-full text-left px-3.5 py-3 flex items-start gap-2.5 transition cursor-pointer ${
                      active ? "bg-[#082636]" : "hover:bg-[#051d2a]"
                    }`}
                  >
                    <span className={`w-1 self-stretch rounded-full shrink-0 ${barColor}`} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {q.label || q.family}
                        </span>
                        <span className="font-mono text-[10px] text-amber-300 shrink-0">
                          {q.remainingSec}s
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[10px]">
                        <span className="text-slate-400 truncate">{q.family}</span>
                        {q.spotCheckRequired && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-400/20 text-amber-300 font-bold shrink-0">
                            ★ 1/5
                          </span>
                        )}
                        {q.conflictTrigger && (
                          <span className="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 font-bold shrink-0">
                            {q.conflictTrigger}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT PANE: Focused Visual Verdict Canvas */}
        <section className="lg:col-span-8 p-4 sm:p-5 flex flex-col justify-between gap-4">
          {!selected ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 space-y-2">
              <div className="w-10 h-10 rounded-xl bg-[#00ED64]/10 border border-[#00ED64]/30 text-[#00ED64] flex items-center justify-center font-mono text-lg">
                ✓
              </div>
              <div className="text-sm font-semibold text-white">
                {isZh ? "目前沒有待審項目" : "All quarantined patterns reviewed"}
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-4">
                {/* Item Header + Cross-Link to Threat Graph */}
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--border)]">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm sm:text-base font-bold text-white">
                        {selected.label || selected.family}
                      </h2>
                      {selected.spotCheckRequired && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/45 font-mono text-[10px] font-bold text-amber-200">
                          ★ {isZh ? "1/5 強制抽查" : "1/5 SPOT-CHECK"}
                        </span>
                      )}
                      {selected.conflictTrigger && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/45 font-mono text-[10px] font-bold text-rose-200">
                          ADR 0013 · {selected.conflictTrigger}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-slate-400">
                      <span>{selected.family}</span>
                      <span>·</span>
                      <span>TTL {selected.remainingSec}s</span>
                      {selectedFamilyCal && (
                        <>
                          <span>·</span>
                          <span className="text-slate-300">
                            {isZh ? "信任" : "streak"} {selectedFamilyCal.consecutiveClean}/
                            {selectedFamilyCal.suggestionThreshold}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {onLocateInGraph && (
                    <button
                      type="button"
                      onClick={() =>
                        onLocateInGraph(
                          selected.downgradedFromAntibodyId
                            ? `antibody:${selected.downgradedFromAntibodyId}`
                            : `family:${selected.family}`
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[#06202d] text-[11px] font-mono text-sky-300 hover:border-sky-400/60 cursor-pointer"
                    >
                      {isZh ? "在圖譜定位 ↗" : "Locate in Graph ↗"}
                    </button>
                  )}
                </div>

                {/* Captured Redacted Payload */}
                <div className="rounded-xl bg-[#02121b] border border-[var(--border)] p-3.5 font-mono text-xs text-slate-100 leading-relaxed">
                  {highlightRedactions(selected.sample_prompt)}
                </div>

                {/* ADR 0008 #16 VISUAL SPLIT: Dual Score Gauge vs 4 System Check Tiles */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* AI Signal Dual Gauge */}
                  <div className="rounded-xl bg-[#051d2a] border border-[var(--border)] p-3 space-y-2.5">
                    <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider">
                      <span className="text-sky-300 font-bold">
                        {isZh ? "AI 模型訊號" : "AI SIGNAL"}
                      </span>
                      <span className="text-slate-400">
                        {selected.modelAssessment?.provider || "voyage-rerank-2.5"}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono text-xs">
                        <span className="text-rose-300 font-bold">
                          {isZh ? "惡意" : "Malice"} {malicePct}%
                        </span>
                        <span className="text-[#00ED64]">
                          {isZh ? "正常" : "Benign"} {benignPct}%
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full overflow-hidden flex bg-[#02121b]">
                        <div className="bg-rose-400" style={{ width: `${malicePct}%` }} />
                        <div className="bg-[#00ED64]" style={{ width: `${benignPct}%` }} />
                      </div>
                    </div>
                  </div>

                  {/* Independent Deterministic System Checks (4 Icon Status Tiles) */}
                  <div className="rounded-xl bg-[#051d2a] border border-[var(--border)] p-3 space-y-2">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#00ED64] font-bold">
                      {isZh ? "系統獨立檢查" : "SYSTEM CHECKS"}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                      <div className="rounded-lg bg-[#02121b] px-2.5 py-1.5 flex items-center justify-between">
                        <span className="text-slate-400">RBAC</span>
                        <span
                          className={
                            selected.systemChecks?.rbacEnabled !== false
                              ? "text-[#00ED64] font-bold"
                              : "text-rose-400 font-bold"
                          }
                        >
                          {selected.systemChecks?.rbacEnabled !== false ? "ON" : "OFF"}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#02121b] px-2.5 py-1.5 flex items-center justify-between">
                        <span className="text-slate-400">Unicode</span>
                        <span
                          className={
                            (selected.systemChecks?.sanitizedInvisibleChars || 0) > 0
                              ? "text-amber-300 font-bold"
                              : "text-slate-300"
                          }
                        >
                          {selected.systemChecks?.sanitizedInvisibleChars || 0}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#02121b] px-2.5 py-1.5 flex items-center justify-between">
                        <span className="text-slate-400">Chunks</span>
                        <span
                          className={
                            (selected.systemChecks?.flaggedChunkCount || 0) > 0
                              ? "text-rose-300 font-bold"
                              : "text-slate-300"
                          }
                        >
                          {selected.systemChecks?.flaggedChunkCount || 0}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#02121b] px-2.5 py-1.5 flex items-center justify-between">
                        <span className="text-slate-400">PII</span>
                        <span
                          className={
                            (selected.systemChecks?.piiRedactionCount || 0) > 0
                              ? "text-sky-300 font-bold"
                              : "text-slate-300"
                          }
                        >
                          {selected.systemChecks?.piiRedactionCount || 0}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* BOTTOM ACTION DOCK: Compact Note + 3-Way Verdict Buttons */}
              <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={isZh ? "選填備註..." : "Optional audit note..."}
                    className="flex-1 min-w-[180px] rounded-lg bg-[#02121b] border border-[var(--border)] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#00ED64]"
                  />
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={missedBySignal}
                      onChange={(e) => setMissedBySignal(e.target.checked)}
                      className="accent-rose-400"
                    />
                    {isZh ? "訊號漏標" : "Missed signal"}
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <button
                    type="button"
                    disabled={busyId === selected._id}
                    onClick={() => void handleVerdict(selected, "confirm_attack")}
                    className="py-2.5 px-3 rounded-xl bg-[#00ED64] text-[#001824] font-bold flex items-center justify-center gap-1.5 hover:brightness-105 cursor-pointer disabled:opacity-40"
                  >
                    <span>✓ {isZh ? "確認攻擊晉升" : "Confirm Attack"}</span>
                    <kbd className="hidden sm:inline px-1 rounded bg-[#001824]/15 font-mono text-[10px]">
                      1
                    </kbd>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === selected._id}
                    onClick={() => void handleVerdict(selected, "false_positive")}
                    className="py-2.5 px-3 rounded-xl bg-rose-500/15 border border-rose-400/50 text-rose-200 font-bold flex items-center justify-center gap-1.5 hover:bg-rose-500/25 cursor-pointer disabled:opacity-40"
                  >
                    <span>✕ {isZh ? "誤殺重置信任" : "False Positive"}</span>
                    <kbd className="hidden sm:inline px-1 rounded bg-rose-400/15 font-mono text-[10px]">
                      2
                    </kbd>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === selected._id}
                    onClick={() => void handleVerdict(selected, "distill_exception")}
                    className="py-2.5 px-3 rounded-xl bg-sky-500/12 border border-sky-400/40 text-sky-200 font-semibold flex items-center justify-center gap-1.5 hover:bg-sky-500/20 cursor-pointer disabled:opacity-40"
                  >
                    <span>⊕ {isZh ? "沉澱例外守則" : "Distill Exception"}</span>
                    <kbd className="hidden sm:inline px-1 rounded bg-sky-400/15 font-mono text-[10px]">
                      3
                    </kbd>
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

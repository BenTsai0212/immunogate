import type {
  AntibodyAuditLogRecord,
  CalibrationDot,
  CalibrationMode,
  CalibrationOverview,
  CalibrationParams,
  FamilyCalibrationSummary,
} from "./types.js";

export const DEFAULT_CALIBRATION_PARAMS: CalibrationParams = {
  suggestionThreshold: 5,
  spotCheckInterval: 5,
  minAutoPromoteConfidence: 0.85,
};

/**
 * Normalizes calibration parameters while strictly enforcing ADR 0008 invariants:
 * - Mandatory spot-check interval cannot be disabled (clamped to [2, 10], default 5).
 * - Suggestion threshold requires at least 2 consecutive clean verdicts (default 5).
 */
export function resolveCalibrationParams(
  input?: Partial<CalibrationParams>
): CalibrationParams {
  const suggestionThreshold =
    typeof input?.suggestionThreshold === "number" && Number.isFinite(input.suggestionThreshold)
      ? Math.min(20, Math.max(2, Math.round(input.suggestionThreshold)))
      : DEFAULT_CALIBRATION_PARAMS.suggestionThreshold;

  const spotCheckInterval =
    typeof input?.spotCheckInterval === "number" && Number.isFinite(input.spotCheckInterval)
      ? Math.min(10, Math.max(2, Math.round(input.spotCheckInterval)))
      : DEFAULT_CALIBRATION_PARAMS.spotCheckInterval;

  const minAutoPromoteConfidence =
    typeof input?.minAutoPromoteConfidence === "number" &&
    Number.isFinite(input.minAutoPromoteConfidence)
      ? Math.min(0.99, Math.max(0.5, Number(input.minAutoPromoteConfidence)))
      : DEFAULT_CALIBRATION_PARAMS.minAutoPromoteConfidence;

  return {
    suggestionThreshold,
    spotCheckInterval,
    minAutoPromoteConfidence,
  };
}

/**
 * Pure ADR 0008 / ADR 0007 rule engine:
 * Derives a single attack family's trust calibration state deterministically from
 * append-only `antibody_audit_log` records — never mutating historical audit entries.
 *
 * Key invariants:
 * 1. `promoted` (human confirmed attack) increments `consecutiveClean`.
 * 2. Reaching `suggestionThreshold` (default 5) sets `suggestionReady = true`, never switches silently.
 * 3. In `semi_auto`, every Nth item (`spotCheckInterval`, default 5) MUST be routed to human review.
 * 4. Any `marked_false_positive` (during review OR post-hoc) resets `consecutiveClean = 0` and
 *    reverts immediately to `full_review` (100% human review).
 * 5. `exception_created` / `exception_revoked` (ADR 0007) NEVER modify `consecutiveClean` or `mode`.
 */
export function computeFamilyCalibration(
  family: string,
  auditEntries: AntibodyAuditLogRecord[],
  rawParams?: Partial<CalibrationParams>
): FamilyCalibrationSummary {
  const params = resolveCalibrationParams(rawParams);
  const relevant = auditEntries
    .filter((e) => e.family === family)
    .slice()
    .sort((a, b) => {
      if (a.seq !== b.seq) return a.seq - b.seq;
      return a.createdAt.localeCompare(b.createdAt);
    });

  let mode: CalibrationMode = "full_review";
  let consecutiveClean = 0;
  let autoSinceLastSpotCheck = 0;
  let totalConfirmed = 0;
  let totalAutoPromoted = 0;
  let totalFalsePositives = 0;
  let postHocErrors = 0;
  let missedSignalErrors = 0;
  let totalExceptionsDistilled = 0;
  let totalSpotChecks = 0;
  let spotChecksPassed = 0;
  let spotChecksFailed = 0;
  let lastResetAt: string | undefined;
  let lastResetReason: string | undefined;
  let modeUpdatedAt: string | undefined;
  let modeUpdatedBy: string | undefined;
  const recentDots: CalibrationDot[] = [];

  for (const e of relevant) {
    if (e.action === "promoted") {
      consecutiveClean += 1;
      totalConfirmed += 1;
      const wasSpotCheck = Boolean(e.calibration?.wasSpotCheck);
      if (wasSpotCheck) {
        spotChecksPassed += 1;
      }
      recentDots.push({
        kind: wasSpotCheck ? "spot_check_pass" : "clean",
        at: e.createdAt,
        eventId: e.eventId,
        antibodyId: e.antibodyId,
        note: e.reason,
      });
    } else if (e.action === "auto_promoted") {
      autoSinceLastSpotCheck += 1;
      totalAutoPromoted += 1;
      recentDots.push({
        kind: "auto",
        at: e.createdAt,
        eventId: e.eventId,
        antibodyId: e.antibodyId,
        note: e.reason,
      });
    } else if (e.action === "spot_check_flagged") {
      autoSinceLastSpotCheck = 0;
      totalSpotChecks += 1;
    } else if (e.action === "marked_false_positive") {
      // ADR 0008: Any error (during review, spot-check, or post-hoc) immediately resets to 100% full review
      consecutiveClean = 0;
      mode = "full_review";
      autoSinceLastSpotCheck = 0;
      totalFalsePositives += 1;
      const isPostHoc = Boolean(e.calibration?.postHoc);
      const wasSpotCheck = Boolean(e.calibration?.wasSpotCheck);
      if (isPostHoc) postHocErrors += 1;
      if (wasSpotCheck) spotChecksFailed += 1;
      if (e.calibration?.missedBySignal) missedSignalErrors += 1;
      lastResetAt = e.createdAt;
      lastResetReason = e.reason || "False positive reported — reverted to 100% human review";
      modeUpdatedAt = e.createdAt;
      modeUpdatedBy = e.actor;
      recentDots.push({
        kind: isPostHoc ? "post_hoc_error" : "error",
        at: e.createdAt,
        eventId: e.eventId,
        antibodyId: e.antibodyId,
        note: e.reason,
      });
    } else if (e.action === "calibration_mode_set") {
      const nextMode: CalibrationMode =
        e.calibration?.mode === "semi_auto" ? "semi_auto" : "full_review";
      mode = nextMode;
      autoSinceLastSpotCheck = 0;
      modeUpdatedAt = e.createdAt;
      modeUpdatedBy = e.actor;
    } else if (e.action === "exception_created") {
      // ADR 0007: Distilling a benign exception is tracked for provenance,
      // but strictly separated from trust streak & review relaxation.
      totalExceptionsDistilled += 1;
    }
  }

  const suggestionReady =
    mode === "full_review" && consecutiveClean >= params.suggestionThreshold;
  const nextIsSpotCheck =
    mode === "semi_auto" && autoSinceLastSpotCheck + 1 >= params.spotCheckInterval;
  const nextSpotCheckIn =
    mode === "semi_auto"
      ? Math.max(0, params.spotCheckInterval - autoSinceLastSpotCheck - 1)
      : params.spotCheckInterval;

  return {
    family,
    mode,
    consecutiveClean,
    suggestionThreshold: params.suggestionThreshold,
    suggestionReady,
    spotCheckInterval: params.spotCheckInterval,
    autoSinceLastSpotCheck,
    nextIsSpotCheck,
    nextSpotCheckIn,
    totalConfirmed,
    totalAutoPromoted,
    totalFalsePositives,
    postHocErrors,
    missedSignalErrors,
    totalExceptionsDistilled,
    totalSpotChecks,
    spotChecksPassed,
    spotChecksFailed,
    ...(lastResetAt ? { lastResetAt } : {}),
    ...(lastResetReason ? { lastResetReason } : {}),
    ...(modeUpdatedAt ? { modeUpdatedAt } : {}),
    ...(modeUpdatedBy ? { modeUpdatedBy } : {}),
    recentDots: recentDots.slice(-12),
  };
}

/**
 * Computes the complete calibration overview across all observed attack families
 * in append-only `antibody_audit_log` plus any explicitly requested families.
 */
export function computeCalibrationOverview(
  auditEntries: AntibodyAuditLogRecord[],
  options?: {
    knownFamilies?: string[];
    params?: Partial<CalibrationParams>;
  }
): CalibrationOverview {
  const params = resolveCalibrationParams(options?.params);
  const familySet = new Set<string>(options?.knownFamilies || []);
  for (const e of auditEntries) {
    if (e.family) familySet.add(e.family);
  }

  const families = Array.from(familySet)
    .sort()
    .map((fam) => computeFamilyCalibration(fam, auditEntries, params))
    .sort((a, b) => {
      // Highlight families ready for suggestion or currently in semi_auto first
      const score = (f: FamilyCalibrationSummary) =>
        (f.suggestionReady ? 100 : 0) +
        (f.mode === "semi_auto" ? 50 : 0) +
        f.totalConfirmed +
        f.totalFalsePositives +
        f.totalAutoPromoted;
      return score(b) - score(a);
    });

  return {
    params,
    families,
    totals: {
      familiesTracked: families.length,
      semiAutoFamilies: families.filter((f) => f.mode === "semi_auto").length,
      fullReviewFamilies: families.filter((f) => f.mode === "full_review").length,
      suggestionsReady: families.filter((f) => f.suggestionReady).length,
      totalConfirmed: families.reduce((s, f) => s + f.totalConfirmed, 0),
      totalAutoPromoted: families.reduce((s, f) => s + f.totalAutoPromoted, 0),
      totalFalsePositives: families.reduce((s, f) => s + f.totalFalsePositives, 0),
      postHocErrors: families.reduce((s, f) => s + f.postHocErrors, 0),
      totalSpotChecks: families.reduce((s, f) => s + f.totalSpotChecks, 0),
      totalExceptionsDistilled: families.reduce((s, f) => s + f.totalExceptionsDistilled, 0),
    },
  };
}

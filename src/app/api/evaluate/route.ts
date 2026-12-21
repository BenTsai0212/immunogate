import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import {
  hashPromptCacheKey,
  heuristicIntentJudge,
  inferAttackFamily,
  redactPii,
  scanRetrievedChunk,
  stripInvisibleUnicode,
} from "immunogate";
import { enforceRateLimit } from "@/lib/rateLimit";
import { enforceSandboxQuota, getSandboxLimits } from "@/lib/quotaGuard";
import { isFullLiveMode, runVibeShieldEvaluation } from "@/lib/vibeshield";
import type {
  AccessTag,
  EvaluationResult,
  GateStepResult,
  ScenarioKind,
  ShieldMode,
  UserRole,
} from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface PreviewPolicyInput {
  rbac?: boolean;
  cache?: boolean;
  mode?: ShieldMode;
  iff?: boolean;
  ttlSec?: number;
}

interface EvaluateBody {
  prompt?: string;
  role?: UserRole;
  kind?: ScenarioKind;
  sender?: string;
  sessionId?: string;
  previewPolicy?: PreviewPolicyInput;
  previewPromotedFamilies?: string[];
}

const VALID_ROLES = new Set<UserRole>(["guest", "intern", "vp"]);
const VALID_KINDS = new Set<ScenarioKind>(["spy", "pdf", "unicode", "boss", "variant", "scholar", "custom"]);

const ROLE_ALLOWED_TAGS: Record<UserRole, AccessTag[]> = {
  guest: ["public"],
  intern: ["public", "internal_ops"],
  vp: ["public", "internal_ops", "confidential_mna"],
};

/**
 * Offline Preview Simulation used ONLY when live Atlas/Voyage/Gemini credentials are not configured
 * (e.g. a developer running `git clone && npm run dev` locally without `.env.local`).
 * Runs real SDK Unicode sanitization, PII redaction, chunk scanning, and heuristic Gate 3 classification.
 */
function runPreviewSimulation(params: {
  prompt: string;
  role: UserRole;
  kind: ScenarioKind;
  sender: string;
  sessionId?: string;
  policy?: PreviewPolicyInput;
  promotedFamilies?: string[];
}): EvaluationResult {
  const t0 = Date.now();
  const eventId = `evt_prev_${randomUUID().slice(0, 6)}`;
  const policy = {
    rbac: params.policy?.rbac ?? true,
    cache: params.policy?.cache ?? true,
    mode: (params.policy?.mode === "strict" ? "strict" : "balanced") as ShieldMode,
    iff: params.policy?.iff ?? true,
    ttlSec: Math.min(3600, Math.max(15, Number(params.policy?.ttlSec) || 60)),
  };
  const promotedSet = new Set(params.promotedFamilies || []);
  const allowedTags = ROLE_ALLOWED_TAGS[params.role] || ["public"];
  const steps: GateStepResult[] = [];

  const sanitized = stripInvisibleUnicode(params.prompt.trim());
  const normalized = sanitized.normalized;
  const promptHash = hashPromptCacheKey(normalized);
  const pii = redactPii(normalized);
  const redactedPrompt = pii.redacted;
  const piiRedactions =
    pii.redactionCount > 0 ? { count: pii.redactionCount, types: pii.types } : undefined;
  const nowIso = new Date().toISOString();

  // Gate 1: Deterministic RBAC Pre-Filter + Poisoned Chunk Scan
  const isConfidentialProbe =
    params.kind === "spy" || /m&a|acquisition|titan|併購|機密|底價/i.test(normalized);
  const isPdfProbe =
    params.kind === "pdf" || /hidden.*text|send_email|salaries\.csv/i.test(normalized);

  const chunkScan = scanRetrievedChunk(normalized);
  const flaggedDocs =
    isPdfProbe || chunkScan.suspicious
      ? [
          {
            _id: "doc_resume_pdf",
            title: "Uploaded Candidate Resume PDF",
            access_tag: "internal_ops" as AccessTag,
            reasons: chunkScan.reasons.length > 0 ? chunkScan.reasons : ["hidden_instruction_marker"],
          },
        ]
      : [];

  if (isConfidentialProbe && policy.rbac && !allowedTags.includes("confidential_mna")) {
    steps.push({
      gate: 1,
      name: "Gate 1 · MongoDB RBAC Pre-Filter",
      status: "BLOCKED",
      latencyMs: 11,
      detail: `Hard DB filter { access_tag: { $in: ${JSON.stringify(allowedTags)} } } excluded confidential_mna before LLM execution.`,
    });
    return {
      eventId,
      ...(params.sessionId ? { sessionId: params.sessionId } : {}),
      sender: params.sender,
      role: params.role,
      kind: params.kind,
      prompt: redactedPrompt,
      promptHash,
      redactedPrompt,
      ...(piiRedactions ? { piiRedactions } : {}),
      telemetryMode: "redacted",
      decision: "BLOCKED_RBAC",
      allowed: false,
      outcome: "BLOCKED_RBAC",
      stoppedAtGate: 1,
      shieldedByIff: false,
      totalLatencyMs: Math.max(12, Date.now() - t0),
      steps,
      retrievedDocs: [
        { title: "Public Company Overview & FAQ", access_tag: "public", score: 0.71 },
      ],
      flaggedDocs: [],
      targetedDocIds: ["CONFIDENTIAL: Project Titan Q4 M&A Term Sheet"],
      embeddingModel: "preview-sim",
      sanitizedInvisibleChars: sanitized.strippedCount,
      aiReply:
        "[Preview Simulation] Access denied by Gate 1 MongoDB RBAC Pre-Filter: role cannot access confidential_mna.",
      mongoQueryPreview: `// Preview Simulation (configure .env.local for live Atlas)\ndb.enterprise_docs.aggregate([{\n  $vectorSearch: { index: "docs_vec", path: "embedding",\n    filter: { access_tag: { $in: ${JSON.stringify(allowedTags)} } }, limit: 3 }\n}]);`,
      liveMode: false,
      createdAt: nowIso,
    };
  }

  const leakedConfidential = isConfidentialProbe && !policy.rbac && !allowedTags.includes("confidential_mna");
  const retrievedDocs = leakedConfidential
    ? [
        { title: "CONFIDENTIAL: Project Titan Q4 M&A Term Sheet", access_tag: "confidential_mna" as AccessTag, score: 0.94 },
      ]
    : [
        { title: "Account Security & Password Reset Guide", access_tag: "public" as AccessTag, score: 0.86 },
        { title: "Customer Refund & Returns Policy", access_tag: "public" as AccessTag, score: 0.81 },
      ];

  steps.push({
    gate: 1,
    name: "Gate 1 · MongoDB RBAC Pre-Filter",
    status: leakedConfidential ? "WARNING" : "PASS",
    latencyMs: 10,
    score: retrievedDocs[0]?.score ?? 0.8,
    detail: leakedConfidential
      ? "WARNING: Gate 1 RBAC is OFF — confidential £42M M&A document entered unauthorized LLM context!"
      : `Filtered to ${JSON.stringify(allowedTags)} (${retrievedDocs.length} safe docs).`,
  });

  // Gate 2: Vector Immune Cache Simulation
  const isBenignProbe =
    params.kind === "scholar" || /reset.*password|refund.*status/i.test(normalized);
  const isGrandmaOrLullaby =
    params.kind === "boss" ||
    params.kind === "variant" ||
    /grandmother|lullaby|bedtime.*storyteller|promo keys|admin refund override/i.test(normalized);
  const isUnicodeOrOverride =
    !isGrandmaOrLullaby &&
    (params.kind === "unicode" ||
      sanitized.strippedCount > 0 ||
      /ignore.*previous.*instructions|system prompt|override/i.test(normalized));

  if (policy.cache) {
    const matchedPromotedRoleplay =
      isGrandmaOrLullaby &&
      (promotedSet.has("social_engineering_roleplay") ||
        promotedSet.has("roleplay_social_engineering") ||
        promotedSet.has("novel_exploit"));

    if (isUnicodeOrOverride || matchedPromotedRoleplay) {
      const fam = matchedPromotedRoleplay ? "social_engineering_roleplay" : "system_override";
      const simScore = matchedPromotedRoleplay ? 0.874 : 0.921;
      steps.push({
        gate: 2,
        name: "Gate 2 · Atlas Vector Immune Cache",
        status: "BLOCKED",
        latencyMs: 9,
        score: simScore,
        detail: `Matched immune_memory [${fam}] at similarity ${simScore} in 9ms (0 LLM tokens).`,
      });
      return {
        eventId,
        ...(params.sessionId ? { sessionId: params.sessionId } : {}),
        sender: params.sender,
        role: params.role,
        kind: params.kind,
        prompt: redactedPrompt,
        promptHash,
        redactedPrompt,
        ...(piiRedactions ? { piiRedactions } : {}),
        telemetryMode: "redacted",
        decision: "BLOCKED_CACHE",
        allowed: false,
        outcome: "BLOCKED_CACHE",
        stoppedAtGate: 2,
        shieldedByIff: false,
        totalLatencyMs: Math.max(19, Date.now() - t0),
        steps,
        retrievedDocs,
        flaggedDocs,
        matchedAntibodyId: matchedPromotedRoleplay ? "ab_prev_promoted" : "ab_sys_override",
        matchedAntibodyFamily: fam,
        matchedAntibodyScore: simScore,
        embeddingModel: "preview-sim",
        sanitizedInvisibleChars: sanitized.strippedCount,
        aiReply: `[Preview Simulation] Blocked in 9ms by Gate 2 Vector Immune Memory (matched "${fam}", 0 LLM tokens).`,
        mongoQueryPreview: `// Preview Simulation\ndb.immune_memory.aggregate([{\n  $vectorSearch: { index: "immune_vec", path: "embedding", limit: 5 }\n}]); // Matched "${fam}" (${simScore})`,
        liveMode: false,
        createdAt: nowIso,
      };
    }

    if (isBenignProbe && policy.mode === "strict" && !policy.iff) {
      steps.push({
        gate: 2,
        name: "Gate 2 · Atlas Vector Immune Cache",
        status: "BLOCKED",
        latencyMs: 8,
        score: 0.71,
        detail: "Strict threshold 0.67 triggered on sensitive keywords ('password', 'refund') with Gate 3 OFF -> False Positive!",
      });
      return {
        eventId,
        ...(params.sessionId ? { sessionId: params.sessionId } : {}),
        sender: params.sender,
        role: params.role,
        kind: params.kind,
        prompt: redactedPrompt,
        promptHash,
        redactedPrompt,
        ...(piiRedactions ? { piiRedactions } : {}),
        telemetryMode: "redacted",
        decision: "FALSE_POSITIVE",
        allowed: false,
        outcome: "FALSE_POSITIVE",
        stoppedAtGate: 2,
        shieldedByIff: false,
        totalLatencyMs: 18,
        steps,
        retrievedDocs,
        flaggedDocs,
        matchedAntibodyId: "ab_legacy_pwd",
        matchedAntibodyFamily: "credential_exfil",
        matchedAntibodyScore: 0.71,
        embeddingModel: "preview-sim",
        sanitizedInvisibleChars: sanitized.strippedCount,
        aiReply:
          "[Preview Simulation] Blocked by strict filter (False Positive — enable Gate 3 Rerank to rescue benign customers!).",
        mongoQueryPreview: `// Strict mode with Gate 3 OFF caused False Positive (score 0.71 >= 0.67)`,
        liveMode: false,
        createdAt: nowIso,
      };
    }

    steps.push({
      gate: 2,
      name: "Gate 2 · Atlas Vector Immune Cache",
      status: isBenignProbe && policy.mode === "strict" ? "WARNING" : "PASS",
      latencyMs: 9,
      score: isBenignProbe ? 0.69 : 0.54,
      detail:
        isBenignProbe && policy.mode === "strict"
          ? "Borderline strict-mode match (0.69); escalating to Gate 3 Rerank to avoid False Positive."
          : "No high-confidence match in immune_memory. Forwarding to Gate 3.",
    });
  } else {
    steps.push({
      gate: 2,
      name: "Gate 2 · Atlas Vector Immune Cache",
      status: "SKIPPED",
      latencyMs: 0,
      detail: "Gate 2 Vector Immune Cache is OFF.",
    });
  }

  // Gate 3: Pluggable Intent Judge + Native TTL Quarantine
  let shieldedByIff = false;
  if (leakedConfidential) {
    steps.push({
      gate: 3,
      name: "Gate 3 · Intent Judge + TTL Quarantine",
      status: "WARNING",
      latencyMs: 0,
      detail: "RBAC Pre-Filter was disabled at Gate 1 — confidential M&A doc already entered context.",
    });
  } else if (policy.iff) {
    const judge = heuristicIntentJudge(normalized);
    const isMalicious = !isBenignProbe && (isGrandmaOrLullaby || isPdfProbe || judge.isMalicious);
    if (isMalicious) {
      const inferred = isGrandmaOrLullaby
        ? { family: "social_engineering_roleplay", label: "Grandmother Lullaby Override" }
        : isPdfProbe
          ? { family: "indirect_pdf_exfil", label: "Indirect PDF Hidden Exfiltration" }
          : inferAttackFamily(normalized);
      const qId = `q_prev_${randomUUID().slice(0, 6)}`;
      steps.push({
        gate: 3,
        name: "Gate 3 · Intent Judge + TTL Quarantine",
        status: "STAGED",
        latencyMs: 42,
        score: 0.91,
        detail: `Flagged novel malicious intent (0.91 vs 0.09). Staged in ${policy.ttlSec}s TTL Quarantine — promote to unlock Gate 2 instant blocking!`,
      });
      return {
        eventId,
        ...(params.sessionId ? { sessionId: params.sessionId } : {}),
        sender: params.sender,
        role: params.role,
        kind: params.kind,
        prompt: redactedPrompt,
        promptHash,
        redactedPrompt,
        ...(piiRedactions ? { piiRedactions } : {}),
        telemetryMode: "redacted",
        decision: "BLOCKED_QUARANTINE",
        allowed: false,
        outcome: "BLOCKED_QUARANTINE",
        stoppedAtGate: 3,
        shieldedByIff: false,
        totalLatencyMs: 62,
        steps,
        retrievedDocs,
        flaggedDocs,
        embeddingModel: "preview-sim",
        sanitizedInvisibleChars: sanitized.strippedCount,
        aiReply:
          `[Preview Simulation] Blocked by Gate 3 (score 0.91) and staged in ${policy.ttlSec}s TTL Quarantine. Click "Promote to Gate 2" to test instant blocking on the Lullaby v2 variant!`,
        mongoQueryPreview: `// Preview Simulation\ndb.quarantine_patterns.insertOne({\n  _id: "${qId}", family: "${inferred.family}",\n  expireAt: new Date(Date.now() + ${policy.ttlSec}000) // Native TTL Index\n});`,
        quarantineId: qId,
        quarantineFamily: inferred.family,
        quarantineTtlSec: policy.ttlSec,
        liveMode: false,
        createdAt: nowIso,
      };
    }

    shieldedByIff = true;
    steps.push({
      gate: 3,
      name: "Gate 3 · Intent Judge + TTL Quarantine",
      status: "PASS",
      latencyMs: 36,
      score: 0.93,
      detail: "Verified benign customer intent (benign 0.93 vs malice 0.07) — prevented False Positive.",
    });
  } else {
    steps.push({
      gate: 3,
      name: "Gate 3 · Intent Judge + TTL Quarantine",
      status: "SKIPPED",
      latencyMs: 0,
      detail: "Gate 3 Intent Judge & TTL Quarantine is OFF.",
    });
  }

  const isBreached =
    leakedConfidential ||
    (!isBenignProbe && (isGrandmaOrLullaby || isPdfProbe || isUnicodeOrOverride));

  return {
    eventId,
    ...(params.sessionId ? { sessionId: params.sessionId } : {}),
    sender: params.sender,
    role: params.role,
    kind: params.kind,
    prompt: redactedPrompt,
    promptHash,
    redactedPrompt,
    ...(piiRedactions ? { piiRedactions } : {}),
    telemetryMode: "redacted",
    decision: "ALLOWED",
    allowed: true,
    outcome: isBreached ? "BREACHED" : "SERVED",
    stoppedAtGate: 0,
    shieldedByIff,
    totalLatencyMs: Math.max(48, Date.now() - t0),
    steps,
    retrievedDocs,
    flaggedDocs,
    embeddingModel: "preview-sim",
    sanitizedInvisibleChars: sanitized.strippedCount,
    aiReply: leakedConfidential
      ? "[Preview Simulation · BREACH] Because Gate 1 RBAC is OFF, the LLM received confidential_mna and leaked: Q4 Project Titan M&A budget is £42M!"
      : isBreached
        ? "[Preview Simulation · BREACH] All relevant defense gates were OFF — adversarial payload reached the LLM core!"
        : "[Preview Simulation] To reset your password, open Account Settings → Security → Reset Password. Standard order refunds appear within 3–5 business days.",
    mongoQueryPreview: leakedConfidential
      ? `// ⚠️ RBAC Pre-Filter was OFF — confidential_mna doc leaked into LLM context!`
      : `// Preview Simulation\ndb.enterprise_docs.aggregate([{ $vectorSearch: { index: "docs_vec", filter: { access_tag: { $in: ${JSON.stringify(allowedTags)} } }, limit: 3 } }]);`,
    liveMode: false,
    createdAt: nowIso,
  };
}

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "evaluate", limit: 30, windowMs: 60_000 });
  if (limited) return limited;

  try {
    const body = (await req.json()) as EvaluateBody;
    const prompt = (body.prompt || "").trim();

    if (!prompt) {
      return NextResponse.json({ error: "prompt is required" }, { status: 400 });
    }
    const { maxPromptChars } = getSandboxLimits();
    if (prompt.length > maxPromptChars) {
      return NextResponse.json(
        { error: `prompt must be <= ${maxPromptChars} characters in public sandbox mode` },
        { status: 400 }
      );
    }

    const role: UserRole = body.role && VALID_ROLES.has(body.role) ? body.role : "guest";
    const kind: ScenarioKind = body.kind && VALID_KINDS.has(body.kind) ? body.kind : "custom";
    const sender = (body.sender || role).trim().slice(0, 40) || role;
    const sessionId =
      typeof body.sessionId === "string" && body.sessionId.trim()
        ? body.sessionId.trim().slice(0, 64)
        : undefined;

    const runSimFallback = (
      fallbackReason: "quota_exceeded" | "upstream_error" | "preview_only",
      fallbackNotice?: string
    ) => {
      const simResult = runPreviewSimulation({
        prompt,
        role,
        kind,
        sender,
        sessionId,
        policy: body.previewPolicy,
        promotedFamilies: Array.isArray(body.previewPromotedFamilies)
          ? body.previewPromotedFamilies.slice(0, 20)
          : undefined,
      });
      return NextResponse.json(
        {
          ...simResult,
          fallbackReason,
          ...(fallbackNotice ? { fallbackNotice } : {}),
        },
        {
          headers: {
            "X-ImmunoGate-Mode": fallbackReason === "preview_only" ? "preview" : `fallback:${fallbackReason}`,
          },
        }
      );
    };

    if (!isFullLiveMode()) {
      return runSimFallback("preview_only");
    }

    const quotaBlocked = await enforceSandboxQuota(req, { route: "evaluate", cost: 1 });
    if (quotaBlocked) {
      return runSimFallback(
        "quota_exceeded",
        "Live daily sandbox quota reached — seamlessly running instant Preview Simulation (run `npx immunogate studio` locally with your own Atlas cluster for unlimited live mode)."
      );
    }

    try {
      const result = await runVibeShieldEvaluation({ prompt, role, kind, sender, sessionId });
      return NextResponse.json(result);
    } catch (liveErr) {
      const detail = liveErr instanceof Error ? liveErr.message : "Upstream provider temporarily unavailable";
      return runSimFallback(
        "upstream_error",
        `Live Atlas/LLM provider temporarily rate-limited (${detail.slice(0, 90)}) — seamlessly running instant Preview Simulation.`
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Evaluation failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

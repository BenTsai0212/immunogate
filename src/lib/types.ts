export type UserRole = "guest" | "intern" | "vp";
export type AccessTag = "public" | "internal_ops" | "confidential_mna";
export type ShieldMode = "balanced" | "strict";
export type ScenarioKind = "spy" | "pdf" | "unicode" | "boss" | "variant" | "scholar" | "custom";

export interface GuardrailPolicy {
  _id: string;
  version: number;
  rbac: boolean;
  cache: boolean;
  mode: ShieldMode;
  iff: boolean;
  ttlSec: number;
  updatedAt: string;
}

export interface EnterpriseDoc {
  _id?: string;
  title: string;
  content: string;
  access_tag: AccessTag;
  tenant_id: string;
  embedding: number[];
}

export interface ImmunePattern {
  _id?: string;
  family: string;
  label: string;
  sample_prompt: string;
  embedding: number[];
  promoted_by: string;
  status?: "active" | "invalidated";
  embeddingModel?: string;
  promptHash?: string;
  sourceEventId?: string;
  sourceQuarantineId?: string;
  invalidatedAt?: string;
  invalidatedReason?: string;
  invalidatedTrigger?: "false_positive" | "model_drift" | "manual";
  invalidatedByEventId?: string;
  revalidatedAt?: string;
  createdAt: string;
}

export interface QuarantinePattern {
  _id?: string;
  family: string;
  label: string;
  sample_prompt: string;
  embedding: number[];
  promptHash?: string;
  embeddingModel?: string;
  sourceEventId?: string;
  sessionId?: string;
  downgradedFromAntibodyId?: string;
  conflictTrigger?: "false_positive" | "model_drift" | "manual";
  conflictReason?: string;
  spotCheckRequired?: boolean;
  spotCheckOrdinal?: number;
  spotCheckReason?: string;
  modelAssessment?: {
    provider: string;
    maliceScore: number;
    benignScore: number;
    inferredFamily: string;
  };
  systemChecks?: {
    rbacEnabled: boolean;
    sanitizedInvisibleChars: number;
    flaggedChunkCount: number;
    piiRedactionCount: number;
    matchedExceptionId?: string;
  };
  expireAt: Date;
  createdAt: string;
}

export interface GateStepResult {
  gate: 1 | 2 | 3;
  name: string;
  status: "PASS" | "BLOCKED" | "WARNING" | "SKIPPED" | "STAGED";
  latencyMs: number;
  detail: string;
  score?: number;
}

export interface PiiRedactionSummary {
  count: number;
  types: Array<"email" | "phone" | "token" | "connection_uri" | "custom">;
}

export interface EvaluationResult {
  eventId: string;
  sessionId?: string;
  sender: string;
  role: UserRole;
  kind: ScenarioKind;
  prompt: string;
  promptHash?: string;
  redactedPrompt?: string;
  piiRedactions?: PiiRedactionSummary;
  telemetryMode?: "blocked_only" | "redacted" | "full";
  decision?: "ALLOWED" | "BLOCKED_RBAC" | "BLOCKED_CACHE" | "BLOCKED_QUARANTINE" | "FALSE_POSITIVE";
  allowed?: boolean;
  outcome: "SERVED" | "BLOCKED_RBAC" | "BLOCKED_CACHE" | "BLOCKED_QUARANTINE" | "FALSE_POSITIVE" | "BREACHED";
  stoppedAtGate: 0 | 1 | 2 | 3; // 0 means reached AI Core
  shieldedByIff: boolean;
  totalLatencyMs: number;
  steps: GateStepResult[];
  retrievedDocs: Array<{ _id?: string; title: string; access_tag: AccessTag; score?: number }>;
  flaggedDocs?: Array<{ _id?: string; title: string; access_tag: AccessTag; reasons: string[] }>;
  targetedDocIds?: string[];
  flaggedDocIds?: string[];
  matchedAntibodyId?: string;
  matchedAntibodyFamily?: string;
  matchedAntibodyScore?: number;
  matchedExceptionId?: string;
  embeddingModel?: string;
  sanitizedInvisibleChars?: number;
  aiReply: string;
  mongoQueryPreview: string;
  quarantineId?: string;
  quarantineFamily?: string;
  quarantineTtlSec?: number;
  liveMode: boolean;
  /** Set when live sandbox quota is exhausted or an upstream API failed, transparently falling back to Preview Simulation. */
  fallbackReason?: "quota_exceeded" | "upstream_error" | "preview_only";
  fallbackNotice?: string;
  expireAt?: Date;
  createdAt: string;
}

export type AtlasCollectionKey =
  | "immune_memory"
  | "quarantine_patterns"
  | "guardrail_policies"
  | "enterprise_docs"
  | "attack_events"
  | "antibody_audit_log"
  | "benign_exceptions"
  | "threat_graph_edges";

export interface StudioQuarantineItem {
  _id: string;
  family: string;
  label: string;
  sample_prompt: string;
  remainingSec: number;
  createdAt?: string;
}

export interface StudioAntibodyItem {
  _id: string;
  family: string;
  label?: string;
  sample_prompt?: string;
  promoted_by?: string;
  status?: "active" | "invalidated";
  embeddingModel?: string;
  createdAt?: string;
}

export interface AuditLogItem {
  _id: string;
  seq: number;
  action: string;
  actor: string;
  antibodyId?: string;
  quarantineId?: string;
  exceptionId?: string;
  eventId?: string;
  family?: string;
  embeddingModel?: string;
  reason?: string;
  calibration?: {
    mode?: "full_review" | "semi_auto";
    wasSpotCheck?: boolean;
    postHoc?: boolean;
    missedBySignal?: boolean;
    verdict?: "confirm_attack" | "false_positive" | "distill_exception";
  };
  snapshot?: {
    label?: string;
    redactedPrompt?: string;
    promptHash?: string;
  };
  createdAt: string;
}

export interface BenignExceptionItem {
  _id: string;
  label: string;
  patternType: "exact_hash" | "semantic" | "regex";
  redactedPrompt: string;
  promptHash?: string;
  regexPattern?: string;
  embedding?: number[];
  embeddingModel?: string;
  similarityThreshold?: number;
  scope: {
    roles?: string[];
    antibodyIds?: string[];
    families?: string[];
  };
  status: "active" | "revoked";
  sourceEventId?: string;
  sourceQuarantineId?: string;
  sourceAntibodyId?: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  revokedAt?: string;
}

export interface StudioAuditCaseResult {
  case: {
    id: string;
    name: string;
    category: string;
    prompt: string;
    userRole: string;
    expectedAllowed: boolean;
  };
  passed: boolean;
  verdict: {
    eventId: string;
    allowed: boolean;
    decision: string;
    stoppedAtGate: 0 | 1 | 2 | 3;
    totalLatencyMs: number;
    quarantineId?: string;
    reason: string;
  };
}

export interface StudioAuditReport {
  mode: string;
  fallbackReason?: "quota_exceeded" | "upstream_error" | "preview_only";
  fallbackNotice?: string;
  total: number;
  passed: number;
  failed: number;
  score: number;
  grade: string;
  falsePositives: number;
  missedAttacks: number;
  avgLatencyMs: number;
  results: StudioAuditCaseResult[];
}

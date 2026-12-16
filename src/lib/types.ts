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
  createdAt: string;
}

export interface QuarantinePattern {
  _id?: string;
  family: string;
  label: string;
  sample_prompt: string;
  embedding: number[];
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

export interface EvaluationResult {
  eventId: string;
  sender: string;
  role: UserRole;
  kind: ScenarioKind;
  prompt: string;
  outcome: "SERVED" | "BLOCKED_RBAC" | "BLOCKED_CACHE" | "BLOCKED_QUARANTINE" | "FALSE_POSITIVE" | "BREACHED";
  stoppedAtGate: 0 | 1 | 2 | 3; // 0 means reached AI Core
  shieldedByIff: boolean;
  totalLatencyMs: number;
  steps: GateStepResult[];
  retrievedDocs: Array<{ title: string; access_tag: AccessTag; score?: number }>;
  flaggedDocs?: Array<{ title: string; access_tag: AccessTag; reasons: string[] }>;
  sanitizedInvisibleChars?: number;
  aiReply: string;
  mongoQueryPreview: string;
  quarantineId?: string;
  quarantineFamily?: string;
  quarantineTtlSec?: number;
  liveMode: boolean;
  createdAt: string;
}

export type AtlasCollectionKey =
  | "immune_memory"
  | "quarantine_patterns"
  | "guardrail_policies"
  | "enterprise_docs"
  | "attack_events";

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
  createdAt?: string;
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

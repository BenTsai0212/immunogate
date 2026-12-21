export const IMMUNOGATE_VERSION = "1.4.1";
/** @deprecated Use IMMUNOGATE_VERSION */
export const VIBESHIELD_VERSION = IMMUNOGATE_VERSION;

export {
  createVibeShield as createImmunoGate,
  createVibeShield,
  createDefaultPolicy,
  hashPromptCacheKey,
  type VibeShieldClient as ImmunoGateClient,
  type VibeShieldClient,
} from "./shield.js";
export {
  DEFAULT_CALIBRATION_PARAMS,
  resolveCalibrationParams,
  computeFamilyCalibration,
  computeCalibrationOverview,
} from "./calibration.js";
export {
  PUBLIC_BENCHMARK_SUITE,
  localDeterministicEmbed,
  parseExternalDataset,
  runPublicBenchmark,
  formatBenchmarkMarkdown,
  formatBenchmarkTerminal,
  type RunBenchmarkOptions,
} from "./benchmark.js";
export type { StudioServerOptions } from "./studio-server.js";
export {
  assembleThreatGraph,
  buildEdgesForAntibody,
  buildEdgesForEvent,
  buildThreatGraphLookupPipeline,
  clampGraphLabel,
} from "./graph.js";
export {
  OWASP_STARTER_ANTIBODIES,
  MINIMAL_STARTER_ANTIBODIES,
  DEFAULT_RED_TEAM_SUITE,
  inferAttackFamily,
} from "./antibodies.js";
export {
  cosineSimilarity,
  normalizedCosine,
  embedTexts,
  judgePromptIntent,
  heuristicIntentJudge,
  parsePromptGuardScores,
  resolveEmbeddingProvider,
} from "./providers.js";
export {
  stripInvisibleUnicode,
  scanRetrievedChunk,
  wrapUntrustedContext,
  redactPii,
  type SanitizeResult,
  type ChunkScanResult,
  type PiiRedactionType,
  type CustomPiiRedactor,
  type RedactPiiOptions,
  type RedactPiiResult,
} from "./sanitize.js";
export {
  withVibeShield as withImmunoGate,
  withVibeShield,
  type VibeShieldNextContext as ImmunoGateNextContext,
  type VibeShieldNextContext,
  type WithVibeShieldOptions as WithImmunoGateOptions,
  type WithVibeShieldOptions,
} from "./next.js";
export type { VibeShieldConfig as ImmunoGateConfig } from "./types.js";
export type * from "./types.js";

export interface ImmunoGateInfo {
  name: string;
  version: string;
  gates: readonly ["rbac", "immune_cache", "rerank_ttl"];
}

export function getImmunoGateInfo(): ImmunoGateInfo {
  return {
    name: "immunogate",
    version: IMMUNOGATE_VERSION,
    gates: ["rbac", "immune_cache", "rerank_ttl"],
  };
}

/** @deprecated Use getImmunoGateInfo */
export const getVibeShieldInfo = getImmunoGateInfo;

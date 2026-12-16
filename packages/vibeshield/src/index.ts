export const VIBESHIELD_VERSION = "1.0.0";

export { createVibeShield, createDefaultPolicy, type VibeShieldClient } from "./shield.js";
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
  resolveEmbeddingProvider,
} from "./providers.js";
export { withVibeShield, type VibeShieldNextContext, type WithVibeShieldOptions } from "./next.js";
export type * from "./types.js";

export interface VibeShieldInfo {
  name: string;
  version: string;
  gates: readonly ["rbac", "immune_cache", "rerank_ttl"];
}

export function getVibeShieldInfo(): VibeShieldInfo {
  return {
    name: "@benjamintsai0212/vibeshield",
    version: VIBESHIELD_VERSION,
    gates: ["rbac", "immune_cache", "rerank_ttl"],
  };
}

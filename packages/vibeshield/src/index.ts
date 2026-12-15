/**
 * VibeShield SDK — Self-healing MongoDB Atlas security layer for RAG & AI apps.
 * Core 3-gate implementation lands in Issue #2.
 */

export const VIBESHIELD_VERSION = "0.1.0";

export interface VibeShieldInfo {
  name: string;
  version: string;
  gates: readonly ["rbac", "immune_cache", "rerank_ttl"];
}

export function getVibeShieldInfo(): VibeShieldInfo {
  return {
    name: "vibeshield",
    version: VIBESHIELD_VERSION,
    gates: ["rbac", "immune_cache", "rerank_ttl"],
  };
}

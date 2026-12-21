import { createImmunoGate, type ImmunoGateClient } from "immunogate";

declare global {
  // eslint-disable-next-line no-var
  var _immunoGateSingleton: ImmunoGateClient | undefined;
}

/**
 * Shared ImmunoGate singleton reusing the underlying MongoDB Atlas connection pool.
 */
export const gate: ImmunoGateClient =
  global._immunoGateSingleton ||
  createImmunoGate({
    mongoUri: process.env.MONGODB_URI!,
    dbName: process.env.MONGODB_DB || "immunogate",
    // Embeddings (Gate 1 & Gate 2): auto-detects VOYAGE_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY
    embedding: { provider: "auto" },
    // Gate 3 Intent Judge: auto-prioritizes Prompt Guard 2 (HF_TOKEN) -> Gemini -> OpenAI -> Voyage fallback
    rerank: { provider: "auto" },
    roleMap: {
      guest: ["public"],
      intern: ["public", "internal_ops"],
      vp: ["public", "internal_ops", "confidential_mna"],
    },
  });

if (process.env.NODE_ENV !== "production") {
  global._immunoGateSingleton = gate;
}

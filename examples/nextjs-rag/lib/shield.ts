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
    // Auto-detects VOYAGE_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY
    embedding: { provider: "auto" },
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

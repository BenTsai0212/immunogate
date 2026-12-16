import { createVibeShield, type VibeShieldClient } from "@benjamintsai0212/vibeshield";

declare global {
  // eslint-disable-next-line no-var
  var _vibeShieldSingleton: VibeShieldClient | undefined;
}

/**
 * Shared VibeShield singleton reusing the underlying MongoDB Atlas connection pool.
 */
export const shield: VibeShieldClient =
  global._vibeShieldSingleton ||
  createVibeShield({
    mongoUri: process.env.MONGODB_URI!,
    dbName: process.env.MONGODB_DB || "vibeshield",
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
  global._vibeShieldSingleton = shield;
}

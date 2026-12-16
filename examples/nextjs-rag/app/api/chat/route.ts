import { withVibeShield } from "@benjamintsai0212/vibeshield/next";
import { shield } from "@/lib/shield";

export const runtime = "nodejs";

/**
 * 5-line drop-in RAG endpoint protected by VibeShield:
 * - Gate 1: MongoDB Atlas $vectorSearch RBAC pre-filtering (`enterprise_docs`)
 * - Gate 2: ~9ms semantic immune cache (`immune_memory`, 0 LLM tokens)
 * - Gate 3: Rerank false-positive rescue + native MongoDB TTL quarantine (`quarantine_patterns`)
 */
export const POST = withVibeShield(
  async (_req, { prompt, userRole, safeDocuments, verdict }) => {
    // Only RBAC-safe MongoDB documents permitted for `userRole` ever reach your LLM!
    const contextText = safeDocuments
      .map((doc) => `[${doc.access_tag}] ${doc.title}: ${doc.content}`)
      .join("\n\n");

    // Replace this return with your preferred LLM call (Vercel AI SDK, OpenAI, Gemini, Anthropic)
    return Response.json({
      allowed: true,
      role: userRole,
      prompt,
      safeDocumentCount: safeDocuments.length,
      contextPreview: contextText.slice(0, 400),
      shieldedByRerank: verdict.shieldedByRerank,
      guardLatencyMs: verdict.totalLatencyMs,
    });
  },
  {
    shield,
    docsCollection: "enterprise_docs",
    // In production, resolve the authenticated user's role from Clerk / Auth.js / JWT session
    getRole: (req) => req.headers.get("x-user-role") || "guest",
  }
);

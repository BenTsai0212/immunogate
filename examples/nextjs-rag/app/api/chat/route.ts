import { wrapUntrustedContext } from "immunogate";
import { withImmunoGate } from "immunogate/next";
import { gate } from "@/lib/shield";

export const runtime = "nodejs";

/**
 * 5-line drop-in RAG endpoint protected by ImmunoGate (for MongoDB Atlas):
 * - Gate 1: MongoDB Atlas $vectorSearch RBAC pre-filtering + indirect chunk scan
 * - Gate 2: ~9ms DB lookup semantic immune memory (`immune_memory`, 0 LLM tokens)
 * - Gate 3: Rerank false-positive rescue + native MongoDB TTL airlock (`quarantine_patterns`)
 */
export const POST = withImmunoGate(
  async (_req, { prompt, userRole, safeDocuments, verdict }) => {
    // Wrap RBAC-safe, sanitized MongoDB chunks in structural <untrusted_document> tags
    const context = wrapUntrustedContext(safeDocuments);

    // Pass `context` + `prompt` to your preferred LLM (Vercel AI SDK, OpenAI, Gemini, Anthropic)
    return Response.json({
      allowed: true,
      role: userRole,
      prompt,
      safeDocumentCount: safeDocuments.length,
      flaggedChunkCount: verdict.flaggedDocuments.length,
      contextPreview: context.slice(0, 400),
      shieldedByRerank: verdict.shieldedByRerank,
      guardLatencyMs: verdict.totalLatencyMs,
    });
  },
  {
    shield: gate,
    docsCollection: "enterprise_docs",
    // IMPORTANT: Always resolve roles from verified server-side auth (JWT / Clerk / Auth.js).
    // When omitted, ImmunoGate fails closed to "guest".
    getRole: (req) => req.headers.get("x-verified-user-role") || "guest",
  }
);

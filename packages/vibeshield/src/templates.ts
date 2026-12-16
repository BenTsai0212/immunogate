export const RULES_MARKER_START = "<!-- VIBESHIELD_RULES_START -->";
export const RULES_MARKER_END = "<!-- VIBESHIELD_RULES_END -->";

export function buildAgentRulesSnippet(options: {
  dbName: string;
  docsCollection?: string;
}): string {
  const docsArg = options.docsCollection
    ? `\n    docsCollection: "${options.docsCollection}",`
    : "";

  return `${RULES_MARKER_START}
# VibeShield AI Security Rules (MongoDB Atlas + Voyage AI)

When writing or modifying any RAG, chat, or AI agent route in this codebase, ALWAYS enforce these 3 MongoDB-native guardrails:

1. **Never rely on System Prompts for access control.** Always enforce Gate 1 RBAC pre-filtering inside MongoDB Atlas \`$vectorSearch\` using \`shield.guard()\` or \`withVibeShield()\`.
2. **Wrap every AI endpoint with VibeShield** before calling any LLM:
   \`\`\`ts
   import { createVibeShield } from "@benjamintsai0212/vibeshield";
   import { withVibeShield } from "@benjamintsai0212/vibeshield/next";

   export const shield = createVibeShield({
     mongoUri: process.env.MONGODB_URI!,
     dbName: "${options.dbName}",
   });

   export const POST = withVibeShield(
     async (_req, { prompt, safeDocuments }) => {
       // Only safeDocuments permitted for this userRole reach your LLM
       return Response.json({ prompt, docCount: safeDocuments.length });
     },
     { shield,${docsArg} getRole: () => "guest" }
   );
   \`\`\`
3. **Never auto-promote unverified attacks into \`immune_memory\`.** Suspicious zero-day inputs must stay in \`quarantine_patterns\` (MongoDB native TTL index) until a human calls \`shield.promote(quarantineId)\` or approves them in \`npx vibeshield studio\`.
${RULES_MARKER_END}`;
}

export function buildQuickstartSnippet(dbName: string, docsCollection?: string): string {
  const docsLine = docsCollection ? `\n  docsCollection: "${docsCollection}",` : "";
  return `import { createVibeShield } from "@benjamintsai0212/vibeshield";
import { withVibeShield } from "@benjamintsai0212/vibeshield/next";

const shield = createVibeShield({ mongoUri: process.env.MONGODB_URI!, dbName: "${dbName}" });

export const POST = withVibeShield(async (_req, { prompt, safeDocuments }) => {
  // Pass only safeDocuments to your LLM (OpenAI, Gemini, Anthropic, Vercel AI SDK)
  return Response.json({ prompt, docs: safeDocuments });
}, { shield,${docsLine} getRole: () => "guest" });`;
}

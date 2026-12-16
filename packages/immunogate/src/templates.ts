export const RULES_MARKER_START = "<!-- IMMUNOGATE_RULES_START -->";
export const RULES_MARKER_END = "<!-- IMMUNOGATE_RULES_END -->";

export function buildAgentRulesSnippet(options: {
  dbName: string;
  docsCollection?: string;
}): string {
  const docsArg = options.docsCollection
    ? `\n    docsCollection: "${options.docsCollection}",`
    : "";

  return `${RULES_MARKER_START}
# ImmunoGate AI Security Rules (for MongoDB Atlas + Voyage AI)

When writing or modifying any RAG, chat, or AI agent route in this codebase, ALWAYS enforce these 3 MongoDB-native guardrails:

1. **Never rely on System Prompts for access control.** Always enforce Gate 1 RBAC pre-filtering inside MongoDB Atlas \`$vectorSearch\` using \`gate.guard()\` or \`withImmunoGate()\`, deriving user roles strictly from a verified server-side JWT/session (never client JSON).
2. **Wrap every AI endpoint with ImmunoGate** before calling any LLM:
   \`\`\`ts
   import { createImmunoGate, wrapUntrustedContext } from "immunogate";
   import { withImmunoGate } from "immunogate/next";

   export const gate = createImmunoGate({
     mongoUri: process.env.MONGODB_URI!,
     dbName: "${options.dbName}",
   });

   export const POST = withImmunoGate(
     async (_req, { prompt, safeDocuments }) => {
       const context = wrapUntrustedContext(safeDocuments);
       return Response.json({ prompt, context });
     },
     { gate, shield: gate,${docsArg} getRole: (req) => verifyJwtRole(req) }
   );
   \`\`\`
3. **Never auto-promote unverified attacks into \`immune_memory\`.** Suspicious zero-day inputs must stay in \`quarantine_patterns\` (MongoDB native TTL index) until a human calls \`gate.promote(quarantineId)\` or approves them in \`npx immunogate studio\`.
${RULES_MARKER_END}`;
}

export function buildQuickstartSnippet(dbName: string, docsCollection?: string): string {
  const docsLine = docsCollection ? `\n  docsCollection: "${docsCollection}",` : "";
  return `import { createImmunoGate, wrapUntrustedContext } from "immunogate";
import { withImmunoGate } from "immunogate/next";

const gate = createImmunoGate({ mongoUri: process.env.MONGODB_URI!, dbName: "${dbName}" });

export const POST = withImmunoGate(async (_req, { prompt, safeDocuments }) => {
  const context = wrapUntrustedContext(safeDocuments);
  return Response.json({ prompt, context });
}, { shield: gate,${docsLine} getRole: () => "guest" });`;
}

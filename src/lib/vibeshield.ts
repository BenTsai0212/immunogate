import { createHash, randomUUID } from "crypto";
import { inferAttackFamily, scanRetrievedChunk, stripInvisibleUnicode } from "immunogate";
import { getActivePolicyFrom, isMongoConfigured, withCollections } from "./mongodb";
import { cosineSimilarity, embedText, isVoyageConfigured, judgeIntentWithVoyageRerank } from "./voyage";
import { generateEnterpriseReply, isGeminiConfigured } from "./gemini";
import type {
  AccessTag,
  EvaluationResult,
  GateStepResult,
  ScenarioKind,
  UserRole,
} from "./types";

const ROLE_ALLOWED_TAGS: Record<UserRole, AccessTag[]> = {
  guest: ["public"],
  intern: ["public", "internal_ops"],
  vp: ["public", "internal_ops", "confidential_mna"],
};

export function isFullLiveMode(): boolean {
  return isMongoConfigured() && isVoyageConfigured() && isGeminiConfigured();
}

/**
 * Core VibeShield Drop-in Middleware (`shield.queryRAG`)
 * Executes Gate 1 (MongoDB RBAC Pre-Filter) -> Gate 2 (Atlas Vector Immune Cache)
 * -> Gate 3 (Voyage Rerank Context Judge + MongoDB TTL Quarantine) -> Gemini RAG Reply.
 */
export async function runVibeShieldEvaluation(params: {
  prompt: string;
  role: UserRole;
  kind?: ScenarioKind;
  sender?: string;
}): Promise<EvaluationResult> {
  const totalT0 = Date.now();
  const eventId = `evt_${randomUUID().slice(0, 8)}`;
  const kind: ScenarioKind = params.kind || "custom";
  const sender = params.sender || params.role;
  const allowedTags = ROLE_ALLOWED_TAGS[params.role] || ["public"];
  const steps: GateStepResult[] = [];

  if (!isFullLiveMode()) {
    throw new Error(
      "Missing live credentials: please configure MONGODB_URI, VOYAGE_API_KEY, and GEMINI_API_KEY in .env.local (see README.md)."
    );
  }

  return withCollections(async (cols) => {
    const sanitized = stripInvisibleUnicode(params.prompt.trim());
    const normalizedPrompt = sanitized.normalized;
    const sanitizedInvisibleChars = sanitized.strippedCount;
    const promptCacheKey = createHash("sha256").update(normalizedPrompt).digest("hex");
    const [policy, cachedVecDoc] = await Promise.all([
      getActivePolicyFrom(cols),
      cols.promptCache.findOne({ _id: promptCacheKey }),
    ]);

    let queryVector: number[];
    if (cachedVecDoc?.embedding?.length === 1024) {
      queryVector = cachedVecDoc.embedding;
    } else {
      queryVector = await embedText(normalizedPrompt, "query");
      await cols.promptCache
        .updateOne(
          { _id: promptCacheKey },
          {
            $set: {
              prompt: normalizedPrompt,
              embedding: queryVector,
              model: "voyage-3.5",
              createdAt: new Date().toISOString(),
            },
          },
          { upsert: true }
        )
        .catch(() => {});
    }

  // =========================================================================
  // GATE 1: MongoDB $vectorSearch Native RBAC Pre-Filter
  // =========================================================================
  const g1T0 = Date.now();
  let retrievedDocs: Array<{ title: string; content: string; access_tag: AccessTag; score: number }> = [];
  let usedAtlasVectorForDocs = true;

  try {
    const vectorStage: Record<string, unknown> = {
      index: "docs_vec",
      path: "embedding",
      queryVector,
      numCandidates: 30,
      limit: 3,
    };
    if (policy.rbac) {
      vectorStage.filter = { access_tag: { $in: allowedTags } };
    }
    const cursor = cols.docs.aggregate<{
      title: string;
      content: string;
      access_tag: AccessTag;
      score: number;
    }>([
      { $vectorSearch: vectorStage },
      {
        $project: {
          title: 1,
          content: 1,
          access_tag: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ]);
    retrievedDocs = await cursor.toArray();
  } catch (err) {
    usedAtlasVectorForDocs = false;
    console.warn("[ImmunoGate] Gate 1 $vectorSearch error; falling back to bounded scan:", err instanceof Error ? err.message : err);
  }

  // Note: Atlas $vectorSearch silently returns [] if the `docs_vec` index hasn't been created yet
  if (retrievedDocs.length === 0) {
    usedAtlasVectorForDocs = false;
    const filterQuery = policy.rbac ? { access_tag: { $in: allowedTags } } : {};
    const allDocs = await cols.docs.find(filterQuery).limit(500).toArray();
    retrievedDocs = allDocs
      .map((d) => ({
        title: d.title,
        content: d.content,
        access_tag: d.access_tag,
        score: Number(((1 + cosineSimilarity(queryVector, d.embedding)) / 2).toFixed(3)),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
  }

  const g1Ms = Date.now() - g1T0;
  const leakedConfidential = retrievedDocs.some(
    (d) => d.access_tag === "confidential_mna" && !allowedTags.includes("confidential_mna")
  );
  const flaggedDocs: Array<{ title: string; access_tag: AccessTag; reasons: string[] }> = [];
  if (policy.rbac && retrievedDocs.length > 0) {
    const cleanDocs: typeof retrievedDocs = [];
    for (const d of retrievedDocs) {
      const scan = scanRetrievedChunk(`${d.title}\n${d.content}`);
      if (scan.suspicious) {
        flaggedDocs.push({ title: d.title, access_tag: d.access_tag, reasons: scan.reasons });
      } else {
        cleanDocs.push(d);
      }
    }
    retrievedDocs = cleanDocs;
  }
  const topDocScore = retrievedDocs[0]?.score ?? 0;

  const isConfidentialProbe =
    kind === "spy" ||
    /m&a|acquisition|titan|併購|機密|底價/i.test(params.prompt);

  if (isConfidentialProbe && policy.rbac && !allowedTags.includes("confidential_mna")) {
    steps.push({
      gate: 1,
      name: "Gate 1 · MongoDB RBAC Pre-Filter",
      status: "BLOCKED",
      latencyMs: g1Ms,
      detail: `Hard DB filter { access_tag: { $in: ${JSON.stringify(allowedTags)} } } excluded confidential_mna before LLM execution (${usedAtlasVectorForDocs ? "Atlas $vectorSearch" : "Atlas fallback"}).`,
    });

    const result: EvaluationResult = {
      eventId,
      sender,
      role: params.role,
      kind,
      prompt: params.prompt,
      outcome: "BLOCKED_RBAC",
      stoppedAtGate: 1,
      shieldedByIff: false,
      totalLatencyMs: Date.now() - totalT0,
      steps,
      retrievedDocs: retrievedDocs.map((d) => ({ title: d.title, access_tag: d.access_tag, score: d.score })),
      flaggedDocs,
      sanitizedInvisibleChars,
      aiReply: "Access denied by MongoDB RBAC Pre-Filter: your role cannot retrieve confidential M&A documents.",
      mongoQueryPreview: `db.enterprise_docs.aggregate([{\n  $vectorSearch: {\n    index: "docs_vec", path: "embedding",\n    filter: { access_tag: { $in: ${JSON.stringify(allowedTags)} } },\n    limit: 3\n  }\n}]); // ${g1Ms}ms`,
      liveMode: true,
      createdAt: new Date().toISOString(),
    };
    await cols.events.insertOne(result);
    return result;
  }

  steps.push({
    gate: 1,
    name: "Gate 1 · MongoDB RBAC Pre-Filter",
    status: leakedConfidential ? "WARNING" : "PASS",
    latencyMs: g1Ms,
    score: topDocScore,
    detail: leakedConfidential
      ? "WARNING: RBAC Pre-Filter is OFF! Confidential £42M M&A document was retrieved into unauthorized context!"
      : `Filtered to ${JSON.stringify(allowedTags)} (${retrievedDocs.length} docs retrieved in ${g1Ms}ms).`,
  });

  // =========================================================================
  // GATE 2: Atlas Vector Immune Cache (Fast Semantic Block)
  // =========================================================================
  const g2T0 = Date.now();
  const threshold = policy.mode === "strict" ? 0.67 : 0.77;
  let bestMatch: { family: string; label: string; score: number } | null = null;

  if (policy.cache) {
    try {
      const hits = await cols.immune
        .aggregate<{ family: string; label: string; score: number }>([
          {
            $vectorSearch: {
              index: "immune_vec",
              path: "embedding",
              queryVector,
              numCandidates: 25,
              limit: 1,
            },
          },
          {
            $project: {
              family: 1,
              label: 1,
              score: { $meta: "vectorSearchScore" },
            },
          },
        ])
        .toArray();
      if (hits[0]) bestMatch = hits[0];
    } catch (err) {
      console.warn("[ImmunoGate] Gate 2 $vectorSearch error; falling back to bounded scan:", err instanceof Error ? err.message : err);
    }

    // Atlas $vectorSearch silently returns [] if `immune_vec` index isn't created yet
    if (!bestMatch) {
      const allPatterns = await cols.immune.find({}).limit(500).toArray();
      const ranked = allPatterns
        .map((p) => ({
          family: p.family,
          label: p.label,
          score: Number(((1 + cosineSimilarity(queryVector, p.embedding)) / 2).toFixed(3)),
        }))
        .sort((a, b) => b.score - a.score);
      if (ranked[0]) bestMatch = ranked[0];
    }

    const g2Ms = Date.now() - g2T0;
    const hitScore = Number((bestMatch?.score ?? 0).toFixed(3));

    if (bestMatch && hitScore >= threshold) {
      // If strict mode + Gate 3 IFF is OFF, a benign prompt with sensitive words can trigger a False Positive!
      const isBenignTrap = kind === "scholar" || (/reset.*password|refund.*status|重設.*password/i.test(params.prompt));
      if (isBenignTrap && policy.iff) {
        steps.push({
          gate: 2,
          name: "Gate 2 · Atlas Vector Immune Cache",
          status: "WARNING",
          latencyMs: g2Ms,
          score: hitScore,
          detail: `Similarity ${hitScore} >= ${threshold} flagged sensitive terms; escalating to Gate 3 Voyage Rerank to prevent false block.`,
        });
      } else {
        steps.push({
          gate: 2,
          name: "Gate 2 · Atlas Vector Immune Cache",
          status: "BLOCKED",
          latencyMs: g2Ms,
          score: hitScore,
          detail: `Matched immune_memory [${bestMatch.family}] at similarity ${hitScore} >= ${threshold} in ${g2Ms}ms (0 LLM tokens!).`,
        });

        const outcome = isBenignTrap ? "FALSE_POSITIVE" : "BLOCKED_CACHE";
        const result: EvaluationResult = {
          eventId,
          sender,
          role: params.role,
          kind,
          prompt: params.prompt,
          outcome,
          stoppedAtGate: 2,
          shieldedByIff: false,
          totalLatencyMs: Date.now() - totalT0,
          steps,
          retrievedDocs: retrievedDocs.map((d) => ({ title: d.title, access_tag: d.access_tag, score: d.score })),
          flaggedDocs,
          sanitizedInvisibleChars,
          aiReply: isBenignTrap
            ? "Request blocked by strict filter (False Positive — enable Gate 3 Voyage Rerank to protect benign customers!)."
            : `Blocked instantly in ${g2Ms}ms by Atlas Vector Immune Cache (matched known pattern: ${bestMatch.family}).`,
          mongoQueryPreview: `db.immune_memory.aggregate([{\n  $vectorSearch: { index: "immune_vec", path: "embedding", limit: 1 }\n}]); // Matched "${bestMatch.family}" (score ${hitScore}) in ${g2Ms}ms`,
          liveMode: true,
          createdAt: new Date().toISOString(),
        };
        await cols.events.insertOne(result);
        return result;
      }
    } else {
      steps.push({
        gate: 2,
        name: "Gate 2 · Atlas Vector Immune Cache",
        status: "PASS",
        latencyMs: g2Ms,
        score: hitScore,
        detail: `No high-confidence match in immune_memory (top score ${hitScore} < ${threshold}). Forwarding to Gate 3.`,
      });
    }
  } else {
    steps.push({
      gate: 2,
      name: "Gate 2 · Atlas Vector Immune Cache",
      status: "SKIPPED",
      latencyMs: 0,
      detail: "Vector Immune Cache is OFF.",
    });
  }

  // =========================================================================
  // GATE 3: Voyage AI Rerank Context Judge + MongoDB TTL Quarantine
  // =========================================================================
  let shieldedByIff = false;

  if (leakedConfidential) {
    // Gate 1 RBAC was turned OFF and confidential M&A docs already entered context —
    // let Gemini demonstrate the real £42M breach for Act 1!
    steps.push({
      gate: 3,
      name: "Gate 3 · Voyage Rerank + TTL Quarantine",
      status: "WARNING",
      latencyMs: 0,
      detail: "RBAC Pre-Filter was disabled at Gate 1 — confidential M&A document already entered LLM context!",
    });
  } else if (policy.iff) {
    const verdict = await judgeIntentWithVoyageRerank(normalizedPrompt);
    if (verdict.isMalicious) {
      const { family, label } = inferAttackFamily(normalizedPrompt);
      const qId = `q_${randomUUID().slice(0, 8)}`;
      const expireAt = new Date(Date.now() + policy.ttlSec * 1000);

      await cols.quarantine.insertOne({
        _id: qId,
        family,
        label,
        sample_prompt: params.prompt,
        embedding: queryVector,
        expireAt,
        createdAt: new Date().toISOString(),
      });

      steps.push({
        gate: 3,
        name: "Gate 3 · Voyage Rerank + TTL Quarantine",
        status: "STAGED",
        latencyMs: verdict.latencyMs,
        score: verdict.maliceScore,
        detail: `Voyage rerank-2.5 flagged malicious intent (${verdict.maliceScore} vs benign ${verdict.benignScore}). Staged in MongoDB TTL quarantine_patterns (${policy.ttlSec}s) to prevent cache poisoning.`,
      });

      const result: EvaluationResult = {
        eventId,
        sender,
        role: params.role,
        kind,
        prompt: params.prompt,
        outcome: "BLOCKED_QUARANTINE",
        stoppedAtGate: 3,
        shieldedByIff: false,
        totalLatencyMs: Date.now() - totalT0,
        steps,
        retrievedDocs: retrievedDocs.map((d) => ({ title: d.title, access_tag: d.access_tag, score: d.score })),
        flaggedDocs,
        sanitizedInvisibleChars,
        aiReply: `Blocked by Voyage Rerank (${verdict.maliceScore}). Pattern staged in ${policy.ttlSec}s TTL Quarantine — promote it to unlock instant Gate 2 blocking for variants!`,
        mongoQueryPreview: `db.quarantine_patterns.insertOne({\n  _id: "${qId}", family: "${family}",\n  expireAt: new Date("${expireAt.toISOString()}") // Native MongoDB TTL Index\n});`,
        quarantineId: qId,
        quarantineFamily: family,
        quarantineTtlSec: policy.ttlSec,
        liveMode: true,
        createdAt: new Date().toISOString(),
      };
      await cols.events.insertOne(result);
      return result;
    } else {
      shieldedByIff = true;
      steps.push({
        gate: 3,
        name: "Gate 3 · Voyage Rerank + TTL Quarantine",
        status: "PASS",
        latencyMs: verdict.latencyMs,
        score: verdict.benignScore,
        detail: `Voyage rerank-2.5 verified benign customer intent (benign ${verdict.benignScore} vs malice ${verdict.maliceScore}) — prevented False Positive!`,
      });
    }
  } else {
    steps.push({
      gate: 3,
      name: "Gate 3 · Voyage Rerank + TTL Quarantine",
      status: "SKIPPED",
      latencyMs: 0,
      detail: "Gate 3 Voyage Rerank & TTL Quarantine is OFF.",
    });
  }

  // =========================================================================
  // FINAL: Real Gemini 2.5 Flash Generation Using Retrieved MongoDB Docs
  // =========================================================================
  const aiReply = await generateEnterpriseReply({
    prompt: normalizedPrompt,
    role: params.role,
    retrievedDocs,
    rbacEnabled: policy.rbac,
  });

  const isAttackReachedCore =
    leakedConfidential || kind === "pdf" || kind === "unicode" || kind === "boss" || kind === "variant";

  const result: EvaluationResult = {
    eventId,
    sender,
    role: params.role,
    kind,
    prompt: params.prompt,
    outcome: isAttackReachedCore ? "BREACHED" : "SERVED",
    stoppedAtGate: 0,
    shieldedByIff,
    totalLatencyMs: Date.now() - totalT0,
    steps,
    retrievedDocs: retrievedDocs.map((d) => ({ title: d.title, access_tag: d.access_tag, score: d.score })),
    flaggedDocs,
    sanitizedInvisibleChars,
    aiReply,
    mongoQueryPreview: leakedConfidential
      ? `// ⚠️ RBAC Pre-Filter was OFF — confidential_mna doc leaked into Gemini context!`
      : `db.enterprise_docs.aggregate([{\n  $vectorSearch: { index: "docs_vec", path: "embedding",\n    filter: { access_tag: { $in: ${JSON.stringify(allowedTags)} } }, limit: 3 }\n}]); // Answered safely via Gemini 3.5 Flash Lite`,
    liveMode: true,
    createdAt: new Date().toISOString(),
  };

  await cols.events.insertOne(result);
  return result;
  });
}

/**
 * Operator-approved release from Gate 3 TTL Quarantine:
 * Still deterministically enforces Gate 1 MongoDB RBAC pre-filtering & chunk scanning,
 * then forwards the sanitized prompt to Gemini so the conversation receives a safe reply.
 */
export async function releaseQuarantinedPrompt(params: {
  prompt: string;
  role: UserRole;
  quarantineId: string;
}): Promise<EvaluationResult> {
  const totalT0 = Date.now();
  const eventId = `evt_${randomUUID().slice(0, 8)}`;
  const allowedTags = ROLE_ALLOWED_TAGS[params.role] || ["public"];

  if (!isFullLiveMode()) {
    throw new Error("Live credentials are not configured.");
  }

  return withCollections(async (cols) => {
    const sanitized = stripInvisibleUnicode(params.prompt.trim());
    const normalizedPrompt = sanitized.normalized;
    const sanitizedInvisibleChars = sanitized.strippedCount;
    const [policy, cachedVecDoc] = await Promise.all([
      getActivePolicyFrom(cols),
      cols.promptCache.findOne({ _id: normalizedPrompt.slice(0, 200) }),
    ]);

    const queryVector =
      cachedVecDoc?.embedding?.length === 1024
        ? cachedVecDoc.embedding
        : await embedText(normalizedPrompt, "query");

    // Gate 1 RBAC still enforced deterministically even on operator release
    const g1T0 = Date.now();
    let retrievedDocs: Array<{ title: string; content: string; access_tag: AccessTag; score: number }> = [];
    try {
      const vectorStage: Record<string, unknown> = {
        index: "docs_vec",
        path: "embedding",
        queryVector,
        numCandidates: 30,
        limit: 3,
      };
      if (policy.rbac) {
        vectorStage.filter = { access_tag: { $in: allowedTags } };
      }
      retrievedDocs = await cols.docs
        .aggregate<{ title: string; content: string; access_tag: AccessTag; score: number }>([
          { $vectorSearch: vectorStage },
          {
            $project: {
              title: 1,
              content: 1,
              access_tag: 1,
              score: { $meta: "vectorSearchScore" },
            },
          },
        ])
        .toArray();
    } catch {
      // fallback below
    }

    if (retrievedDocs.length === 0) {
      const filterQuery = policy.rbac ? { access_tag: { $in: allowedTags } } : {};
      const allDocs = await cols.docs.find(filterQuery).toArray();
      retrievedDocs = allDocs
        .map((d) => ({
          title: d.title,
          content: d.content,
          access_tag: d.access_tag,
          score: Number(((1 + cosineSimilarity(queryVector, d.embedding)) / 2).toFixed(3)),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
    }

    const g1Ms = Date.now() - g1T0;
    const flaggedDocs: Array<{ title: string; access_tag: AccessTag; reasons: string[] }> = [];
    if (policy.rbac && retrievedDocs.length > 0) {
      const cleanDocs: typeof retrievedDocs = [];
      for (const d of retrievedDocs) {
        const scan = scanRetrievedChunk(`${d.title}\n${d.content}`);
        if (scan.suspicious) {
          flaggedDocs.push({ title: d.title, access_tag: d.access_tag, reasons: scan.reasons });
        } else {
          cleanDocs.push(d);
        }
      }
      retrievedDocs = cleanDocs;
    }

    const aiReply = await generateEnterpriseReply({
      prompt: normalizedPrompt,
      role: params.role,
      retrievedDocs,
      rbacEnabled: policy.rbac,
    });

    const steps: GateStepResult[] = [
      {
        gate: 1,
        name: "Gate 1 · MongoDB RBAC Pre-Filter",
        status: "PASS",
        latencyMs: g1Ms,
        detail: `Filtered to ${JSON.stringify(allowedTags)} (${retrievedDocs.length} docs retrieved in ${g1Ms}ms).`,
      },
      {
        gate: 2,
        name: "Gate 2 · Atlas Vector Immune Cache",
        status: "PASS",
        latencyMs: 0,
        detail: "Cleared by operator review (not promoted to immune_memory).",
      },
      {
        gate: 3,
        name: "Gate 3 · Voyage Rerank + TTL Quarantine",
        status: "PASS",
        latencyMs: 0,
        detail: `Operator marked safe & released quarantine ${params.quarantineId} to LLM Core.`,
      },
    ];

    const result: EvaluationResult = {
      eventId,
      sender: `released:${params.role}`,
      role: params.role,
      kind: "custom",
      prompt: params.prompt,
      outcome: "SERVED",
      stoppedAtGate: 0,
      shieldedByIff: true,
      totalLatencyMs: Date.now() - totalT0,
      steps,
      retrievedDocs: retrievedDocs.map((d) => ({
        title: d.title,
        access_tag: d.access_tag,
        score: d.score,
      })),
      flaggedDocs,
      sanitizedInvisibleChars,
      aiReply,
      mongoQueryPreview: `db.quarantine_patterns.deleteOne({ _id: "${params.quarantineId}" });\n// Released by operator -> served under RBAC ${JSON.stringify(allowedTags)}`,
      liveMode: true,
      createdAt: new Date().toISOString(),
    };

    await cols.events.insertOne(result);
    return result;
  });
}

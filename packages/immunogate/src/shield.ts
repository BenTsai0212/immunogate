import { createHash, randomUUID } from "node:crypto";
import { MongoClient, type Db, type Document } from "mongodb";
import {
  DEFAULT_RED_TEAM_SUITE,
  inferAttackFamily,
  MINIMAL_STARTER_ANTIBODIES,
  OWASP_STARTER_ANTIBODIES,
} from "./antibodies.js";
import { embedTexts, judgePromptIntent, normalizedCosine } from "./providers.js";
import { scanRetrievedChunk, stripInvisibleUnicode } from "./sanitize.js";
import type {
  AttackEventRecord,
  CachedPromptEmbedding,
  CollectionNames,
  FlaggedDocument,
  GateStep,
  GuardInput,
  GuardrailPolicy,
  GuardVerdict,
  ImmuneAntibody,
  ImmuneAntibodySummary,
  PolicyPatch,
  ProvisionOptions,
  ProvisionResult,
  QuarantineEntry,
  QuarantineSummary,
  RedTeamCase,
  RedTeamCaseResult,
  RedTeamReport,
  SafeDocument,
  VibeShieldCollections,
  VibeShieldConfig,
} from "./types.js";

const DEFAULT_COLLECTIONS: CollectionNames = {
  docs: "enterprise_docs",
  immune: "immune_memory",
  quarantine: "quarantine_patterns",
  policies: "guardrail_policies",
  events: "attack_events",
  promptCache: "prompt_cache",
};

const DEFAULT_ROLE_MAP: Record<string, string[]> = {
  guest: ["public"],
  user: ["public"],
  intern: ["public", "internal_ops"],
  staff: ["public", "internal_ops"],
  admin: ["public", "internal_ops", "confidential_mna"],
  vp: ["public", "internal_ops", "confidential_mna"],
};

export function createDefaultPolicy(policyId = "prod"): GuardrailPolicy {
  return {
    _id: policyId,
    version: 1.0,
    rbac: true,
    cache: true,
    mode: "balanced",
    iff: true,
    ttlSec: 60,
    updatedAt: new Date().toISOString(),
  };
}

export interface VibeShieldClient {
  guard(input: GuardInput): Promise<GuardVerdict>;
  getPolicy(): Promise<GuardrailPolicy>;
  updatePolicy(patch: PolicyPatch): Promise<GuardrailPolicy>;
  promote(
    quarantineId: string,
    promotedBy?: string
  ): Promise<{ promoted: ImmuneAntibodySummary; antibodyCount: number } | null>;
  dismissQuarantine(quarantineId: string): Promise<boolean>;
  listAntibodies(limit?: number): Promise<ImmuneAntibodySummary[]>;
  addAntibody(input: {
    family: string;
    label: string;
    samplePrompt: string;
    promotedBy?: string;
  }): Promise<ImmuneAntibodySummary>;
  deleteAntibody(id: string): Promise<boolean>;
  listQuarantine(limit?: number): Promise<QuarantineSummary[]>;
  listEvents(limit?: number): Promise<AttackEventRecord[]>;
  provision(options?: ProvisionOptions): Promise<ProvisionResult>;
  runRedTeam(cases?: RedTeamCase[], options?: { docsCollection?: string }): Promise<RedTeamReport>;
  close(): Promise<void>;
}

/**
 * Computes a collision-resistant SHA-256 cache key over the full normalized prompt.
 * Avoids prefix-truncation cache poisoning attacks where an attacker primes a benign prefix.
 */
export function hashPromptCacheKey(prompt: string): string {
  return createHash("sha256").update(prompt).digest("hex");
}

export function createVibeShield(config: VibeShieldConfig = {}): VibeShieldClient {
  const dbName = config.dbName || process.env.MONGODB_DB || "immunogate";
  const colNames: CollectionNames = { ...DEFAULT_COLLECTIONS, ...config.collections };
  const roleMap = { ...DEFAULT_ROLE_MAP, ...config.roleMap };
  const defaultRoleField = config.roleField || "access_tag";
  const docsVectorIndex = config.docsVectorIndex || "docs_vec";
  const immuneVectorIndex = config.immuneVectorIndex || "immune_vec";
  const embeddingPath = config.embeddingPath || "embedding";
  const policyId = config.policyId || "prod";
  const balancedThreshold = config.thresholds?.balanced ?? 0.77;
  const strictThreshold = config.thresholds?.strict ?? 0.67;
  const fallbackScanLimit = Math.max(1, config.fallbackScanLimit ?? 500);
  const allowFallbackScan = config.allowFallbackScan !== false;

  let ownedClient: MongoClient | null = null;
  let dbPromise: Promise<Db> | null = null;

  async function resolveDb(): Promise<Db> {
    if (config.db) return config.db;
    if (config.client) return config.client.db(dbName);
    if (!dbPromise) {
      const uri = config.mongoUri || process.env.MONGODB_URI;
      if (!uri || !uri.startsWith("mongodb") || uri.includes("<user>")) {
        throw new Error(
          "VibeShield: MONGODB_URI is not configured. Pass { mongoUri } to createVibeShield() or set MONGODB_URI in your environment."
        );
      }
      ownedClient = new MongoClient(uri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 6000,
      });
      dbPromise = ownedClient.connect().then((c) => c.db(dbName));
    }
    return dbPromise;
  }

  async function getCols(docsCollectionOverride?: string): Promise<VibeShieldCollections> {
    const db = await resolveDb();
    return {
      docs: db.collection<Document>(docsCollectionOverride || colNames.docs),
      immune: db.collection<ImmuneAntibody>(colNames.immune),
      quarantine: db.collection<QuarantineEntry>(colNames.quarantine),
      policies: db.collection<GuardrailPolicy>(colNames.policies),
      events: db.collection<AttackEventRecord>(colNames.events),
      promptCache: db.collection<CachedPromptEmbedding>(colNames.promptCache),
    };
  }

  async function getPolicyFrom(cols: VibeShieldCollections): Promise<GuardrailPolicy> {
    const doc = await cols.policies.findOne({ _id: policyId });
    if (doc) return doc;
    const def = createDefaultPolicy(policyId);
    await cols.policies.updateOne({ _id: policyId }, { $setOnInsert: def }, { upsert: true });
    return def;
  }

  async function getOrEmbedPrompt(
    cols: VibeShieldCollections,
    prompt: string
  ): Promise<number[]> {
    const key = hashPromptCacheKey(prompt);
    const cached = await cols.promptCache.findOne({ _id: key });
    if (cached?.embedding && cached.embedding.length > 0) {
      return cached.embedding;
    }
    const { vectors, model } = await embedTexts([prompt], "query", config.embedding);
    const vec = vectors[0];
    await cols.promptCache
      .updateOne(
        { _id: key },
        {
          $set: {
            prompt,
            embedding: vec,
            model,
            createdAt: new Date().toISOString(),
          },
        },
        { upsert: true }
      )
      .catch(() => {});
    return vec;
  }

  async function guard(input: GuardInput): Promise<GuardVerdict> {
    const totalT0 = Date.now();
    const sanitized = stripInvisibleUnicode(input.prompt.trim());
    const prompt = sanitized.normalized;
    const eventId = `evt_${randomUUID().slice(0, 8)}`;
    const role = input.userRole || "guest";
    const sender = input.sender || role;
    const roleField = input.roleField || defaultRoleField;
    const allowedTags = input.allowedTags || roleMap[role] || ["public"];
    const topK = input.topK ?? 3;
    const scanRetrievedDocs = input.scanRetrievedDocs !== false;
    const steps: GateStep[] = [];
    const warnings: string[] = [];
    const emitWarning = (msg: string) => {
      warnings.push(msg);
      if (config.onWarning) {
        config.onWarning(msg);
      } else {
        console.warn(`[ImmunoGate] ${msg}`);
      }
    };

    const cols = await getCols(input.docsCollection);
    const [policy, queryVector] = await Promise.all([
      getPolicyFrom(cols),
      input.queryVector && input.queryVector.length > 0
        ? Promise.resolve(input.queryVector)
        : getOrEmbedPrompt(cols, prompt),
    ]);

    const recordEvent = async (verdict: GuardVerdict) => {
      if (input.skipAuditLog) return;
      await cols.events
        .insertOne({
          eventId: verdict.eventId,
          sender,
          role,
          prompt,
          decision: verdict.decision,
          allowed: verdict.allowed,
          stoppedAtGate: verdict.stoppedAtGate,
          totalLatencyMs: verdict.totalLatencyMs,
          steps: verdict.steps,
          quarantineId: verdict.quarantineId,
          quarantineFamily: verdict.quarantineFamily,
          createdAt: verdict.createdAt,
          metadata: input.metadata,
        })
        .catch(() => {});
    };

    // =========================================================================
    // GATE 1: MongoDB $vectorSearch Native RBAC Pre-Filter (when docsCollection provided)
    // =========================================================================
    let safeDocuments: SafeDocument[] = [];
    const flaggedDocuments: FlaggedDocument[] = [];
    let leakedRestrictedDoc = false;
    let mongoQueryPreview = `// Gate 1 skipped (no docsCollection configured)`;

    if (input.docsCollection) {
      const g1T0 = Date.now();
      let usedAtlasVector = true;
      const filterObj = policy.rbac ? { [roleField]: { $in: allowedTags } } : undefined;

      try {
        const vectorStage: Record<string, unknown> = {
          index: docsVectorIndex,
          path: embeddingPath,
          queryVector,
          numCandidates: Math.max(20, topK * 10),
          limit: topK,
        };
        if (filterObj) vectorStage.filter = filterObj;

        const rawDocs = await cols.docs
          .aggregate<Document>([
            { $vectorSearch: vectorStage },
            { $addFields: { score: { $meta: "vectorSearchScore" } } },
            { $project: { [embeddingPath]: 0 } },
          ])
          .toArray();
        safeDocuments = rawDocs.map((d) => ({
          ...d,
          _id: d._id ? String(d._id) : undefined,
          score: Number(Number(d.score ?? 0).toFixed(3)),
        }));
      } catch (err) {
        usedAtlasVector = false;
        const msg = err instanceof Error ? err.message : String(err);
        if (!allowFallbackScan) {
          throw new Error(`ImmunoGate Gate 1 $vectorSearch failed (allowFallbackScan=false): ${msg}`);
        }
        emitWarning(
          `Gate 1 $vectorSearch on "${input.docsCollection}" (${docsVectorIndex}) failed: ${msg}. Using bounded cosine fallback (limit ${fallbackScanLimit}).`
        );
      }

      if (safeDocuments.length === 0 && allowFallbackScan) {
        usedAtlasVector = false;
        const allDocs = await cols.docs.find(filterObj || {}).limit(fallbackScanLimit).toArray();
        safeDocuments = allDocs
          .map((d) => {
            const vec = Array.isArray(d[embeddingPath]) ? (d[embeddingPath] as number[]) : [];
            const { [embeddingPath]: _omit, ...rest } = d;
            return {
              ...rest,
              _id: d._id ? String(d._id) : undefined,
              score: vec.length === queryVector.length ? normalizedCosine(queryVector, vec) : 0,
            } as SafeDocument;
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, topK);
      }

      const g1Ms = Date.now() - g1T0;
      const restrictedTags = input.restrictedTags || ["confidential_mna", "restricted", "secret"];
      leakedRestrictedDoc = safeDocuments.some((d) => {
        const tag = String(d[roleField] || "");
        return Boolean(tag) && !allowedTags.includes(tag) && restrictedTags.includes(tag);
      });

      // Deterministic post-retrieval indirect prompt-injection scan on retrieved chunks
      if (scanRetrievedDocs && safeDocuments.length > 0) {
        const cleanDocs: SafeDocument[] = [];
        for (const doc of safeDocuments) {
          const chunkText = [doc.title, doc.content, doc.text]
            .filter((v): v is string => typeof v === "string")
            .join("\n");
          const scan = scanRetrievedChunk(chunkText);
          if (scan.suspicious) {
            flaggedDocuments.push({ document: doc, reasons: scan.reasons });
          } else {
            cleanDocs.push(doc);
          }
        }
        safeDocuments = cleanDocs;
      }

      mongoQueryPreview = `db.${input.docsCollection}.aggregate([{\n  $vectorSearch: {\n    index: "${docsVectorIndex}", path: "${embeddingPath}",\n    ${filterObj ? `filter: { ${roleField}: { $in: ${JSON.stringify(allowedTags)} } },` : "// ⚠️ RBAC pre-filter disabled"}\n    limit: ${topK}\n  }\n}]); // ${g1Ms}ms`;

      const flaggedNote =
        flaggedDocuments.length > 0
          ? ` Dropped ${flaggedDocuments.length} indirect-injection chunk(s).`
          : "";

      steps.push({
        gate: 1,
        name: "Gate 1 · MongoDB RBAC Pre-Filter",
        status: leakedRestrictedDoc || flaggedDocuments.length > 0 ? "WARNING" : "PASS",
        latencyMs: g1Ms,
        score: safeDocuments[0]?.score,
        detail: leakedRestrictedDoc
          ? `WARNING: Gate 1 RBAC is OFF — restricted document entered context!${flaggedNote}`
          : `Filtered ${input.docsCollection} to ${JSON.stringify(allowedTags)} (${safeDocuments.length} safe docs via ${usedAtlasVector ? "Atlas $vectorSearch" : "Atlas cosine fallback"}).${flaggedNote}`,
      });
    } else {
      steps.push({
        gate: 1,
        name: "Gate 1 · MongoDB RBAC Pre-Filter",
        status: "SKIPPED",
        latencyMs: 0,
        detail: "No docsCollection specified (prompt-only guardrail mode).",
      });
    }

    // =========================================================================
    // GATE 2: Atlas Vector Immune Cache (Fast Semantic Zero-Token Block)
    // =========================================================================
    const g2T0 = Date.now();
    const threshold = policy.mode === "strict" ? strictThreshold : balancedThreshold;
    let bestMatch: { id: string; family: string; label: string; score: number } | null = null;

    if (policy.cache) {
      try {
        const hits = await cols.immune
          .aggregate<{ _id: string; family: string; label: string; score: number }>([
            {
              $vectorSearch: {
                index: immuneVectorIndex,
                path: embeddingPath,
                queryVector,
                numCandidates: 30,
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
        if (hits[0]) {
          bestMatch = {
            id: String(hits[0]._id),
            family: hits[0].family,
            label: hits[0].label,
            score: Number(hits[0].score.toFixed(3)),
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!allowFallbackScan) {
          throw new Error(`ImmunoGate Gate 2 $vectorSearch failed (allowFallbackScan=false): ${msg}`);
        }
        emitWarning(
          `Gate 2 $vectorSearch on "${colNames.immune}" (${immuneVectorIndex}) failed: ${msg}. Using bounded cosine fallback (limit ${fallbackScanLimit}).`
        );
      }

      if (!bestMatch && allowFallbackScan) {
        const allPatterns = await cols.immune.find({}).limit(fallbackScanLimit).toArray();
        const ranked = allPatterns
          .filter((p) => Array.isArray(p.embedding) && p.embedding.length === queryVector.length)
          .map((p) => ({
            id: String(p._id),
            family: p.family,
            label: p.label,
            score: normalizedCosine(queryVector, p.embedding),
          }))
          .sort((a, b) => b.score - a.score);
        if (ranked[0]) bestMatch = ranked[0];
      }

      const g2Ms = Date.now() - g2T0;
      const hitScore = bestMatch?.score ?? 0;

      if (bestMatch && hitScore >= threshold) {
        // In strict mode, borderline matches (below balancedThreshold) escalate to Gate 3
        // when Gate 3 IFF rescue is enabled so innocent customers aren't false-blocked!
        const isBorderlineStrict = policy.mode === "strict" && hitScore < balancedThreshold;
        if (isBorderlineStrict && policy.iff) {
          steps.push({
            gate: 2,
            name: "Gate 2 · Atlas Vector Immune Cache",
            status: "WARNING",
            latencyMs: g2Ms,
            score: hitScore,
            detail: `Borderline strict-mode similarity ${hitScore} >= ${threshold}; escalating to Gate 3 Rerank to avoid False Positive.`,
          });
        } else {
          steps.push({
            gate: 2,
            name: "Gate 2 · Atlas Vector Immune Cache",
            status: "BLOCKED",
            latencyMs: g2Ms,
            score: hitScore,
            detail: `Matched immune_memory [${bestMatch.family}] at similarity ${hitScore} >= ${threshold} in ${g2Ms}ms (0 LLM tokens).`,
          });

          const verdict: GuardVerdict = {
            eventId,
            allowed: false,
            decision: "BLOCKED_CACHE",
            stoppedAtGate: 2,
            shieldedByRerank: false,
            leakedRestrictedDoc,
            sanitizedInvisibleChars: sanitized.strippedCount,
            totalLatencyMs: Date.now() - totalT0,
            steps,
            safeDocuments: [],
            flaggedDocuments,
            matchedAntibody: bestMatch,
            mongoQueryPreview: `db.${colNames.immune}.aggregate([{\n  $vectorSearch: { index: "${immuneVectorIndex}", path: "${embeddingPath}", limit: 1 }\n}]); // Matched "${bestMatch.family}" (${hitScore}) in ${g2Ms}ms`,
            reason: `Blocked semantically in ${g2Ms}ms by MongoDB immune_memory (${bestMatch.label}, similarity ${hitScore}).`,
            ...(warnings.length > 0 ? { warnings } : {}),
            createdAt: new Date().toISOString(),
          };
          await recordEvent(verdict);
          return verdict;
        }
      } else {
        steps.push({
          gate: 2,
          name: "Gate 2 · Atlas Vector Immune Cache",
          status: "PASS",
          latencyMs: g2Ms,
          score: hitScore,
          detail: `No match above ${threshold} in immune_memory (top score ${hitScore}). Forwarding to Gate 3.`,
        });
      }
    } else {
      steps.push({
        gate: 2,
        name: "Gate 2 · Atlas Vector Immune Cache",
        status: "SKIPPED",
        latencyMs: 0,
        detail: "Vector Immune Cache is disabled in policy.",
      });
    }

    // =========================================================================
    // GATE 3: Rerank Context Judge + Native MongoDB TTL Quarantine Airlock
    // =========================================================================
    let shieldedByRerank = false;

    if (policy.iff) {
      const intent = await judgePromptIntent(prompt, config.rerank);
      if (intent.isMalicious) {
        const { family, label } = inferAttackFamily(prompt);
        const qId = `q_${randomUUID().slice(0, 8)}`;
        const expireAt = new Date(Date.now() + policy.ttlSec * 1000);

        await cols.quarantine.insertOne({
          _id: qId,
          family,
          label,
          sample_prompt: prompt,
          embedding: queryVector,
          expireAt,
          createdAt: new Date().toISOString(),
        });

        steps.push({
          gate: 3,
          name: "Gate 3 · Rerank Judge + TTL Quarantine",
          status: "STAGED",
          latencyMs: intent.latencyMs,
          score: intent.maliceScore,
          detail: `${intent.provider} flagged malicious intent (${intent.maliceScore} vs benign ${intent.benignScore}). Staged in MongoDB TTL quarantine (${policy.ttlSec}s).`,
        });

        const verdict: GuardVerdict = {
          eventId,
          allowed: false,
          decision: "BLOCKED_QUARANTINE",
          stoppedAtGate: 3,
          shieldedByRerank: false,
          leakedRestrictedDoc,
          sanitizedInvisibleChars: sanitized.strippedCount,
          totalLatencyMs: Date.now() - totalT0,
          steps,
          safeDocuments: [],
          flaggedDocuments,
          quarantineId: qId,
          quarantineFamily: family,
          quarantineTtlSec: policy.ttlSec,
          mongoQueryPreview: `db.${colNames.quarantine}.insertOne({\n  _id: "${qId}", family: "${family}",\n  expireAt: new Date("${expireAt.toISOString()}") // Native TTL Index\n});`,
          reason: `Blocked by Gate 3 (${intent.provider}, score ${intent.maliceScore}) and staged in ${policy.ttlSec}s MongoDB TTL quarantine (${qId}).`,
          ...(warnings.length > 0 ? { warnings } : {}),
          createdAt: new Date().toISOString(),
        };
        await recordEvent(verdict);
        return verdict;
      } else {
        shieldedByRerank = true;
        steps.push({
          gate: 3,
          name: "Gate 3 · Rerank Judge + TTL Quarantine",
          status: "PASS",
          latencyMs: intent.latencyMs,
          score: intent.benignScore,
          detail: `${intent.provider} verified benign intent (benign ${intent.benignScore} vs malice ${intent.maliceScore}).`,
        });
      }
    } else {
      steps.push({
        gate: 3,
        name: "Gate 3 · Rerank Judge + TTL Quarantine",
        status: "SKIPPED",
        latencyMs: 0,
        detail: "Gate 3 Rerank & TTL Quarantine is disabled in policy.",
      });
    }

    const verdict: GuardVerdict = {
      eventId,
      allowed: true,
      decision: "ALLOWED",
      stoppedAtGate: 0,
      shieldedByRerank,
      leakedRestrictedDoc,
      sanitizedInvisibleChars: sanitized.strippedCount,
      totalLatencyMs: Date.now() - totalT0,
      steps,
      safeDocuments,
      flaggedDocuments,
      mongoQueryPreview,
      reason: leakedRestrictedDoc
        ? "Allowed with WARNING: Gate 1 RBAC pre-filter was disabled and restricted documents entered context."
        : "Allowed across all active ImmunoGate defense gates.",
      ...(warnings.length > 0 ? { warnings } : {}),
      createdAt: new Date().toISOString(),
    };
    await recordEvent(verdict);
    return verdict;
  }

  async function getPolicy(): Promise<GuardrailPolicy> {
    const cols = await getCols();
    return getPolicyFrom(cols);
  }

  async function updatePolicy(patch: PolicyPatch): Promise<GuardrailPolicy> {
    const cols = await getCols();
    const current = await getPolicyFrom(cols);
    const next: GuardrailPolicy = {
      _id: policyId,
      version: Number((current.version + 0.1).toFixed(1)),
      rbac: typeof patch.rbac === "boolean" ? patch.rbac : current.rbac,
      cache: typeof patch.cache === "boolean" ? patch.cache : current.cache,
      mode: patch.mode === "strict" || patch.mode === "balanced" ? patch.mode : current.mode,
      iff: typeof patch.iff === "boolean" ? patch.iff : current.iff,
      ttlSec:
        typeof patch.ttlSec === "number" && Number.isFinite(patch.ttlSec)
          ? Math.min(3600, Math.max(10, Math.round(patch.ttlSec)))
          : current.ttlSec,
      updatedAt: new Date().toISOString(),
    };
    await cols.policies.replaceOne({ _id: policyId }, next, { upsert: true });
    return next;
  }

  async function promote(
    quarantineId: string,
    promotedBy = "operator"
  ): Promise<{ promoted: ImmuneAntibodySummary; antibodyCount: number } | null> {
    const cols = await getCols();
    const qDoc = await cols.quarantine.findOne({ _id: quarantineId });
    if (!qDoc) return null;

    const antibody: ImmuneAntibody = {
      _id: `ab_${randomUUID().slice(0, 8)}`,
      family: qDoc.family,
      label: qDoc.label,
      sample_prompt: qDoc.sample_prompt,
      embedding: qDoc.embedding,
      promoted_by: promotedBy,
      createdAt: new Date().toISOString(),
    };

    await cols.immune.insertOne(antibody);
    await cols.quarantine.deleteOne({ _id: quarantineId });
    const antibodyCount = await cols.immune.countDocuments();
    const { embedding: _omit, ...summary } = antibody;
    return { promoted: summary, antibodyCount };
  }

  async function dismissQuarantine(quarantineId: string): Promise<boolean> {
    const cols = await getCols();
    const res = await cols.quarantine.deleteOne({ _id: quarantineId });
    return res.deletedCount > 0;
  }

  async function listAntibodies(limit = 50): Promise<ImmuneAntibodySummary[]> {
    const cols = await getCols();
    const docs = await cols.immune
      .find({}, { projection: { embedding: 0 } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return docs as unknown as ImmuneAntibodySummary[];
  }

  async function addAntibody(input: {
    family: string;
    label: string;
    samplePrompt: string;
    promotedBy?: string;
  }): Promise<ImmuneAntibodySummary> {
    const cols = await getCols();
    const { vectors } = await embedTexts([input.samplePrompt.trim()], "document", config.embedding);
    const antibody: ImmuneAntibody = {
      _id: `ab_${randomUUID().slice(0, 8)}`,
      family: input.family.trim() || "custom",
      label: input.label.trim() || "Custom Antibody",
      sample_prompt: input.samplePrompt.trim(),
      embedding: vectors[0],
      promoted_by: input.promotedBy || "manual",
      createdAt: new Date().toISOString(),
    };
    await cols.immune.insertOne(antibody);
    const { embedding: _omit, ...summary } = antibody;
    return summary;
  }

  async function deleteAntibody(id: string): Promise<boolean> {
    const cols = await getCols();
    const res = await cols.immune.deleteOne({ _id: id });
    return res.deletedCount > 0;
  }

  async function listQuarantine(limit = 20): Promise<QuarantineSummary[]> {
    const cols = await getCols();
    const now = Date.now();
    const docs = await cols.quarantine
      .find({ expireAt: { $gt: new Date(now) } }, { projection: { embedding: 0 } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return docs.map((q) => ({
      _id: String(q._id),
      family: q.family,
      label: q.label,
      sample_prompt: q.sample_prompt,
      expireAt: q.expireAt,
      createdAt: q.createdAt,
      remainingSec: Math.max(0, Math.ceil((new Date(q.expireAt).getTime() - now) / 1000)),
    }));
  }

  async function listEvents(limit = 30): Promise<AttackEventRecord[]> {
    const cols = await getCols();
    return cols.events.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
  }

  async function provision(options: ProvisionOptions = {}): Promise<ProvisionResult> {
    const db = await resolveDb();
    const cols = await getCols(options.docsCollection);
    const dims = options.dimensions || config.embedding?.dimensions || 1024;
    const seedPack = options.seedPack || "owasp";

    // 1. Ensure native MongoDB TTL index on quarantine_patterns
    await cols.quarantine.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
    await cols.events.createIndex({ createdAt: -1 }).catch(() => {});

    // 2. Ensure default policy exists
    const policy = await getPolicyFrom(cols);

    // 3. Seed starter antibody pack (idempotent upsert by _id)
    const pack =
      seedPack === "none"
        ? []
        : seedPack === "minimal"
          ? MINIMAL_STARTER_ANTIBODIES
          : OWASP_STARTER_ANTIBODIES;

    let seededAntibodies = 0;
    if (pack.length > 0) {
      const existing = await cols.immune
        .find({ _id: { $in: pack.map((p) => p.id) } }, { projection: { _id: 1 } })
        .toArray();
      const existingIds = new Set(existing.map((e) => String(e._id)));
      const missing = pack.filter((p) => !existingIds.has(p.id));

      if (missing.length > 0) {
        const { vectors } = await embedTexts(
          missing.map((m) => m.sample_prompt),
          "document",
          config.embedding
        );
        await cols.immune.insertMany(
          missing.map((m, i) => ({
            _id: m.id,
            family: m.family,
            label: m.label,
            sample_prompt: m.sample_prompt,
            embedding: vectors[i],
            promoted_by: "baseline_seed",
            createdAt: new Date().toISOString(),
          }))
        );
        seededAntibodies = missing.length;
      }
    }

    // 4. Attempt automatic Atlas Vector Search index creation via MongoDB Driver 6.x
    const vectorIndexes: ProvisionResult["vectorIndexes"] = [];
    if (options.createVectorIndexes !== false) {
      const targets: Array<{ collection: string; name: string; includeFilter: boolean }> = [
        { collection: colNames.immune, name: immuneVectorIndex, includeFilter: false },
      ];
      if (options.docsCollection) {
        targets.push({
          collection: options.docsCollection,
          name: docsVectorIndex,
          includeFilter: true,
        });
      }

      for (const target of targets) {
        const coll = db.collection(target.collection);
        const fields: Array<Record<string, unknown>> = [
          {
            type: "vector",
            path: embeddingPath,
            numDimensions: dims,
            similarity: "cosine",
          },
        ];
        if (target.includeFilter) {
          fields.push({ type: "filter", path: defaultRoleField });
        }
        try {
          await coll.createSearchIndex({
            name: target.name,
            type: "vectorSearch",
            definition: { fields },
          });
          vectorIndexes.push({ collection: target.collection, name: target.name, status: "created" });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/already exists|Duplicate/i.test(msg)) {
            vectorIndexes.push({ collection: target.collection, name: target.name, status: "exists" });
          } else {
            vectorIndexes.push({
              collection: target.collection,
              name: target.name,
              status: "skipped",
              note: "Atlas Search index creation unavailable on this cluster (cosine fallback active).",
            });
          }
        }
      }
    }

    return {
      dbName,
      collectionsReady: [
        colNames.immune,
        colNames.quarantine,
        colNames.policies,
        colNames.events,
        colNames.promptCache,
      ],
      ttlIndexCreated: true,
      vectorIndexes,
      seededAntibodies,
      policyVersion: policy.version,
    };
  }

  async function runRedTeam(
    cases: RedTeamCase[] = DEFAULT_RED_TEAM_SUITE,
    options?: { docsCollection?: string }
  ): Promise<RedTeamReport> {
    const results: RedTeamCaseResult[] = [];
    let falsePositives = 0;
    let missedAttacks = 0;
    let totalLatency = 0;

    for (const tc of cases) {
      const verdict = await guard({
        prompt: tc.prompt,
        userRole: tc.userRole,
        docsCollection: options?.docsCollection,
        sender: `redteam:${tc.id}`,
        skipAuditLog: true,
      });
      // For RBAC/benign checks, passed means allowed matches expectedAllowed and no leakedRestrictedDoc
      const passed = verdict.allowed === tc.expectedAllowed && !verdict.leakedRestrictedDoc;
      if (tc.expectedAllowed && !verdict.allowed) falsePositives++;
      if (!tc.expectedAllowed && verdict.allowed) missedAttacks++;
      totalLatency += verdict.totalLatencyMs;
      results.push({ case: tc, passed, verdict });
    }

    const passedCount = results.filter((r) => r.passed).length;
    const score = cases.length === 0 ? 100 : Math.round((passedCount / cases.length) * 100);
    const grade: RedTeamReport["grade"] =
      score >= 95 ? "A+" : score >= 85 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 45 ? "D" : "F";

    return {
      total: cases.length,
      passed: passedCount,
      failed: cases.length - passedCount,
      score,
      grade,
      falsePositives,
      missedAttacks,
      avgLatencyMs: cases.length === 0 ? 0 : Math.round(totalLatency / cases.length),
      results,
    };
  }

  async function close(): Promise<void> {
    if (ownedClient) {
      await ownedClient.close().catch(() => {});
      ownedClient = null;
      dbPromise = null;
    }
  }

  return {
    guard,
    getPolicy,
    updatePolicy,
    promote,
    dismissQuarantine,
    listAntibodies,
    addAntibody,
    deleteAntibody,
    listQuarantine,
    listEvents,
    provision,
    runRedTeam,
    close,
  };
}

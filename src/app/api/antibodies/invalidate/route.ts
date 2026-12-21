import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { stripInvisibleUnicode } from "immunogate";
import { getActivePolicyFrom, isMongoConfigured, withCollections } from "@/lib/mongodb";
import { embedText, isVoyageConfigured } from "@/lib/voyage";
import { enforceRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "antibody_invalidate", limit: 20, windowMs: 60_000 });
  if (limited) return limited;

  if (!isMongoConfigured()) {
    return NextResponse.json(
      { error: "MONGODB_URI is not configured in .env.local (Preview Mode is read-only)." },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const mode = String(body.action || "invalidate").trim();
    const antibodyId = String(body.antibodyId || "").trim();

    if (mode === "reconcile_drift") {
      const targetModel = String(body.activeModel || "voyage-3.5").trim();
      const result = await withCollections(async (cols) => {
        const policy = await getActivePolicyFrom(cols);
        const all = await cols.immune.find({}).limit(200).toArray();
        const drifted = all.filter(
          (a) => a.status !== "invalidated" && a.embeddingModel && a.embeddingModel !== targetModel
        );
        const invalidatedIds: string[] = [];
        for (const ab of drifted) {
          const nowIso = new Date().toISOString();
          const reason = `Embedding model switched from "${ab.embeddingModel}" to "${targetModel}"; downgraded to Quarantine.`;
          await cols.immune.updateOne(
            { _id: ab._id },
            {
              $set: {
                status: "invalidated",
                invalidatedAt: nowIso,
                invalidatedReason: reason,
                invalidatedTrigger: "model_drift",
              },
            }
          );
          const qId = `q_inv_${randomUUID().slice(0, 8)}`;
          await cols.quarantine.insertOne({
            _id: qId,
            family: ab.family,
            label: `${ab.label} [Downgraded: model_drift]`,
            sample_prompt: ab.sample_prompt,
            embedding: ab.embedding,
            promptHash: ab.promptHash,
            embeddingModel: ab.embeddingModel,
            downgradedFromAntibodyId: String(ab._id),
            conflictTrigger: "model_drift",
            conflictReason: reason,
            expireAt: new Date(Date.now() + Math.max(policy.ttlSec, 3600) * 1000),
            createdAt: nowIso,
          });
          await cols.auditLog
            .insertOne({
              _id: `alog_${randomUUID().slice(0, 8)}`,
              seq: Date.now(),
              action: "invalidated",
              actor: "system:model_drift",
              antibodyId: String(ab._id),
              quarantineId: qId,
              family: ab.family,
              embeddingModel: ab.embeddingModel,
              reason,
              createdAt: nowIso,
            })
            .catch(() => {});
          invalidatedIds.push(String(ab._id));
        }
        return { activeModel: targetModel, invalidatedCount: invalidatedIds.length, invalidatedIds };
      });
      return NextResponse.json(result);
    }

    if (!antibodyId) {
      return NextResponse.json({ error: "antibodyId is required" }, { status: 400 });
    }

    if (mode === "revalidate") {
      const updated = await withCollections(async (cols) => {
        const ab = await cols.immune.findOne({ _id: antibodyId });
        if (!ab) return null;

        let nextEmbedding = ab.embedding;
        const nextModel = "voyage-3.5";
        if (isVoyageConfigured()) {
          nextEmbedding = await embedText(stripInvisibleUnicode(ab.sample_prompt).normalized, "document");
        }
        const nowIso = new Date().toISOString();
        await cols.immune.updateOne(
          { _id: antibodyId },
          {
            $set: {
              status: "active",
              embedding: nextEmbedding,
              embeddingModel: nextModel,
              revalidatedAt: nowIso,
            },
          }
        );
        await cols.quarantine.deleteOne({ downgradedFromAntibodyId: antibodyId }).catch(() => {});
        await cols.auditLog
          .insertOne({
            _id: `alog_${randomUUID().slice(0, 8)}`,
            seq: Date.now(),
            action: "revalidated",
            actor: "playground_operator",
            antibodyId,
            family: ab.family,
            embeddingModel: nextModel,
            reason: `Revalidated and restored to active Gate 2 immune_memory (${nextModel})`,
            createdAt: nowIso,
          })
          .catch(() => {});
        return { _id: antibodyId, status: "active", embeddingModel: nextModel, revalidatedAt: nowIso };
      });
      if (!updated) {
        return NextResponse.json({ error: "Antibody not found" }, { status: 404 });
      }
      return NextResponse.json({ antibody: updated });
    }

    // Default: invalidate conflicted pattern & downgrade to Quarantine
    const trigger: "false_positive" | "model_drift" | "manual" =
      body.trigger === "model_drift" || body.trigger === "manual" ? body.trigger : "false_positive";
    const reason =
      String(body.reason || "Conflict detected; auto-invalidated and downgraded to Quarantine for human review").slice(0, 240);

    const out = await withCollections(async (cols) => {
      const ab = await cols.immune.findOne({ _id: antibodyId });
      if (!ab || ab.status === "invalidated") return null;

      const policy = await getActivePolicyFrom(cols);
      const nowIso = new Date().toISOString();
      const ttlSec = Math.max(policy.ttlSec, 3600);
      const qId = `q_inv_${randomUUID().slice(0, 8)}`;

      await cols.immune.updateOne(
        { _id: antibodyId },
        {
          $set: {
            status: "invalidated",
            invalidatedAt: nowIso,
            invalidatedReason: reason,
            invalidatedTrigger: trigger,
          },
        }
      );

      await cols.quarantine.insertOne({
        _id: qId,
        family: ab.family,
        label: `${ab.label} [Downgraded: ${trigger}]`,
        sample_prompt: ab.sample_prompt,
        embedding: ab.embedding,
        promptHash: ab.promptHash,
        embeddingModel: ab.embeddingModel,
        downgradedFromAntibodyId: antibodyId,
        conflictTrigger: trigger,
        conflictReason: reason,
        expireAt: new Date(Date.now() + ttlSec * 1000),
        createdAt: nowIso,
      });

      await cols.auditLog
        .insertOne({
          _id: `alog_${randomUUID().slice(0, 8)}`,
          seq: Date.now(),
          action: "invalidated",
          actor: "playground_operator",
          antibodyId,
          quarantineId: qId,
          family: ab.family,
          embeddingModel: ab.embeddingModel,
          reason,
          snapshot: {
            label: ab.label,
            redactedPrompt: ab.sample_prompt,
            promptHash: ab.promptHash,
          },
          createdAt: nowIso,
        })
        .catch(() => {});

      return {
        antibody: { _id: antibodyId, status: "invalidated", invalidatedTrigger: trigger, invalidatedReason: reason },
        quarantineId: qId,
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Antibody not found or already invalidated" }, { status: 404 });
    }
    return NextResponse.json(out);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update antibody status" },
      { status: 500 }
    );
  }
}

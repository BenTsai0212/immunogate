import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import {
  buildEdgesForAntibody,
  hashPromptCacheKey,
  redactPii,
  stripInvisibleUnicode,
} from "immunogate";
import { isMongoConfigured, withCollections } from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface PromoteBody {
  quarantineId?: string;
  promotedBy?: string;
}

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "promote", limit: 15, windowMs: 60_000 });
  if (limited) return limited;

  try {
    const body = (await req.json()) as PromoteBody;
    const quarantineId = (body.quarantineId || "").trim();
    const promotedBy = (body.promotedBy || "commander").trim().slice(0, 40);

    if (!quarantineId) {
      return NextResponse.json({ error: "quarantineId is required" }, { status: 400 });
    }

    if (!isMongoConfigured()) {
      return NextResponse.json(
        { error: "MONGODB_URI is not configured in .env.local", persisted: false },
        { status: 503 }
      );
    }

    const out = await withCollections(async (cols) => {
      const qDoc = await cols.quarantine.findOne({ _id: quarantineId });
      if (!qDoc) return null;

      const antibodyId = `ab_${randomUUID().slice(0, 8)}`;
      const redactedSample = redactPii(qDoc.sample_prompt).redacted;
      const promptHash =
        qDoc.promptHash || hashPromptCacheKey(stripInvisibleUnicode(qDoc.sample_prompt).normalized);
      const nowIso = new Date().toISOString();

      const abDoc = {
        _id: antibodyId,
        family: qDoc.family,
        label: qDoc.label,
        sample_prompt: redactedSample,
        embedding: qDoc.embedding,
        promoted_by: promotedBy,
        status: "active" as const,
        embeddingModel: qDoc.embeddingModel || "voyage-3.5",
        promptHash,
        ...(qDoc.sourceEventId ? { sourceEventId: qDoc.sourceEventId } : {}),
        sourceQuarantineId: quarantineId,
        createdAt: nowIso,
      };
      await cols.immune.insertOne(abDoc);

      const abEdges = buildEdgesForAntibody(abDoc);
      if (abEdges.length > 0) {
        await cols.threatEdges
          .bulkWrite(
            abEdges.map((edge) => ({
              updateOne: {
                filter: { _id: edge._id },
                update: {
                  $set: {
                    fromId: edge.fromId,
                    fromType: edge.fromType,
                    fromLabel: edge.fromLabel,
                    toId: edge.toId,
                    toType: edge.toType,
                    toLabel: edge.toLabel,
                    relation: edge.relation,
                    updatedAt: edge.updatedAt,
                  },
                  $setOnInsert: { createdAt: edge.createdAt },
                  $inc: { weight: 1 },
                },
                upsert: true,
              },
            })),
            { ordered: false }
          )
          .catch(() => {});
      }

      await cols.quarantine.deleteOne({ _id: quarantineId });

      await cols.auditLog
        .insertOne({
          _id: `alog_${randomUUID().slice(0, 8)}`,
          seq: Date.now(),
          action: "promoted",
          actor: promotedBy,
          antibodyId,
          quarantineId,
          eventId: qDoc.sourceEventId,
          family: qDoc.family,
          embeddingModel: qDoc.embeddingModel || "voyage-3.5",
          reason: "Promoted from TTL Quarantine to Gate 2 immune_memory",
          snapshot: {
            label: qDoc.label,
            redactedPrompt: redactedSample,
            promptHash,
          },
          createdAt: nowIso,
        })
        .catch(() => {});

      const antibodies = await cols.immune
        .find({}, { projection: { embedding: 0 } })
        .sort({ createdAt: -1 })
        .limit(30)
        .toArray();

      return {
        promoted: {
          _id: antibodyId,
          family: qDoc.family,
          label: qDoc.label,
        },
        antibodyCount: antibodies.length,
        antibodies,
      };
    });

    if (!out) {
      return NextResponse.json(
        { error: "Quarantine pattern already expired (TTL) or was already promoted." },
        { status: 404 }
      );
    }

    return NextResponse.json(out);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to promote pattern";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

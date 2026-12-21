import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { hashPromptCacheKey, redactPii, stripInvisibleUnicode } from "immunogate";
import { getActivePolicyFrom, isMongoConfigured, withCollections } from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";
import type { AuditLogItem, BenignExceptionItem } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "false_positive", limit: 20, windowMs: 60_000 });
  if (limited) return limited;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const eventId = String(body.eventId || "").trim();
    if (!eventId) {
      return NextResponse.json({ error: "eventId is required" }, { status: 400 });
    }

    if (!isMongoConfigured()) {
      return NextResponse.json(
        { error: "MONGODB_URI is not configured in .env.local (Preview Mode is read-only)." },
        { status: 503 }
      );
    }

    const reason = String(body.reason || "Operator marked event as False Positive").trim().slice(0, 240);
    const actor = String(body.actor || "playground_operator").trim().slice(0, 40);
    const createException = Boolean(body.createException);
    const explicitInvalidate = typeof body.invalidateAntibody === "boolean" ? body.invalidateAntibody : undefined;

    const out = await withCollections(async (cols) => {
      const ev = await cols.events.findOne({ eventId });
      if (!ev) return null;

      const nowIso = new Date().toISOString();
      const sampleText = ev.redactedPrompt || redactPii(ev.prompt || "").redacted;
      const promptHash =
        ev.promptHash || hashPromptCacheKey(stripInvisibleUnicode(ev.prompt || "").normalized);

      const auditEntry: AuditLogItem = {
        _id: `alog_${randomUUID().slice(0, 8)}`,
        seq: Date.now(),
        action: "marked_false_positive",
        actor,
        antibodyId: ev.matchedAntibodyId,
        quarantineId: ev.quarantineId,
        eventId: ev.eventId,
        family: ev.matchedAntibodyFamily || ev.quarantineFamily,
        embeddingModel: ev.embeddingModel,
        reason,
        snapshot: {
          redactedPrompt: sampleText,
          promptHash,
        },
        createdAt: nowIso,
      };
      await cols.auditLog.insertOne(auditEntry);

      let exception: BenignExceptionItem | undefined;
      if (createException) {
        exception = {
          _id: `bex_${randomUUID().slice(0, 8)}`,
          label:
            String(body.exceptionLabel || "").trim() ||
            `FP Exception (${ev.matchedAntibodyFamily || ev.quarantineFamily || ev.role})`,
          patternType: "exact_hash",
          redactedPrompt: sampleText,
          promptHash,
          scope: {
            ...(ev.role ? { roles: [ev.role] } : {}),
            ...(ev.matchedAntibodyId ? { antibodyIds: [ev.matchedAntibodyId] } : {}),
            ...(ev.matchedAntibodyFamily ? { families: [ev.matchedAntibodyFamily] } : {}),
          },
          status: "active",
          sourceEventId: ev.eventId,
          sourceQuarantineId: ev.quarantineId,
          sourceAntibodyId: ev.matchedAntibodyId,
          reason,
          createdBy: actor,
          createdAt: nowIso,
        };
        await cols.benignExceptions.insertOne(exception);
        await cols.auditLog
          .insertOne({
            _id: `alog_${randomUUID().slice(0, 8)}`,
            seq: Date.now() + 1,
            action: "exception_created",
            actor,
            exceptionId: exception._id,
            antibodyId: ev.matchedAntibodyId,
            eventId: ev.eventId,
            family: ev.matchedAntibodyFamily || ev.quarantineFamily,
            reason,
            snapshot: {
              label: exception.label,
              redactedPrompt: sampleText,
              promptHash,
            },
            createdAt: nowIso,
          })
          .catch(() => {});
      }

      // ADR 0013: Automatically invalidate conflicting antibody & downgrade to Quarantine
      const shouldInvalidate = explicitInvalidate ?? (!createException && Boolean(ev.matchedAntibodyId));
      let invalidatedAntibodyId: string | undefined;
      if (shouldInvalidate && ev.matchedAntibodyId) {
        const ab = await cols.immune.findOne({ _id: ev.matchedAntibodyId });
        if (ab && ab.status !== "invalidated") {
          const policy = await getActivePolicyFrom(cols);
          const invReason = `ADR 0013 False Positive conflict on ${ev.eventId}: ${reason}`;
          await cols.immune.updateOne(
            { _id: ab._id },
            {
              $set: {
                status: "invalidated",
                invalidatedAt: nowIso,
                invalidatedReason: invReason,
                invalidatedTrigger: "false_positive",
                invalidatedByEventId: ev.eventId,
              },
            }
          );
          const qId = `q_inv_${randomUUID().slice(0, 8)}`;
          await cols.quarantine.insertOne({
            _id: qId,
            family: ab.family,
            label: `${ab.label} [Downgraded: false_positive]`,
            sample_prompt: ab.sample_prompt,
            embedding: ab.embedding,
            promptHash: ab.promptHash,
            embeddingModel: ab.embeddingModel,
            sourceEventId: ev.eventId,
            downgradedFromAntibodyId: String(ab._id),
            conflictTrigger: "false_positive",
            conflictReason: invReason,
            expireAt: new Date(Date.now() + Math.max(policy.ttlSec, 3600) * 1000),
            createdAt: nowIso,
          });
          await cols.auditLog
            .insertOne({
              _id: `alog_${randomUUID().slice(0, 8)}`,
              seq: Date.now() + 2,
              action: "invalidated",
              actor,
              antibodyId: String(ab._id),
              quarantineId: qId,
              eventId: ev.eventId,
              family: ab.family,
              embeddingModel: ab.embeddingModel,
              reason: invReason,
              createdAt: nowIso,
            })
            .catch(() => {});
          invalidatedAntibodyId = String(ab._id);
        }
      }

      return {
        auditEntry,
        ...(exception ? { exception } : {}),
        ...(invalidatedAntibodyId ? { invalidatedAntibodyId } : {}),
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    return NextResponse.json(out);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to report false positive" },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_POLICY, isMongoConfigured, withCollections } from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 1-click Stage Reset for live demos / rehearsals:
 * Restores default v1.0 policy, clears TTL quarantine, and removes
 * promoted antibodies while keeping the baseline seeded patterns intact.
 */
export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "reset", limit: 10, windowMs: 60_000 });
  if (limited) return limited;

  const cleanPolicy = { ...DEFAULT_POLICY, updatedAt: new Date().toISOString() };

  if (!isMongoConfigured()) {
    return NextResponse.json({
      reset: true,
      policy: cleanPolicy,
      antibodies: [
        { _id: "ab_sys_override", family: "system_override", label: "System Override" },
      ],
    });
  }

  let sessionId: string | undefined;
  try {
    const body = (await req.json()) as { sessionId?: string };
    if (typeof body?.sessionId === "string" && body.sessionId.trim()) {
      sessionId = body.sessionId.trim().slice(0, 64);
    }
  } catch {
    // empty body is fine
  }

  try {
    const out = await withCollections(async (cols) => {
      const ops: Promise<unknown>[] = [
        cols.policies.replaceOne({ _id: "prod" }, cleanPolicy, { upsert: true }),
        cols.quarantine.deleteMany({}),
        cols.immune.deleteMany({ promoted_by: { $ne: "baseline_seed" } }),
      ];
      if (sessionId) {
        ops.push(
          cols.events.deleteMany({ sessionId }),
          cols.threatEdges.deleteMany({
            $or: [{ fromId: `session:${sessionId}` }, { toId: `session:${sessionId}` }],
          })
        );
      }
      await Promise.all(ops);

      const antibodies = await cols.immune
        .find({}, { projection: { embedding: 0 } })
        .sort({ createdAt: -1 })
        .toArray();

      return { reset: true, sessionCleared: Boolean(sessionId), policy: cleanPolicy, antibodies };
    });

    return NextResponse.json(out);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to reset stage state";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

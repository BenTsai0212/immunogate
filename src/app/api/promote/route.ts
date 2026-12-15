import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getCollections, isMongoConfigured } from "@/lib/mongodb";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface PromoteBody {
  quarantineId?: string;
  promotedBy?: string;
}

export async function POST(req: NextRequest) {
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

    const cols = await getCollections();
    const qDoc = await cols.quarantine.findOne({ _id: quarantineId });
    if (!qDoc) {
      return NextResponse.json(
        { error: "Quarantine pattern already expired (TTL) or was already promoted." },
        { status: 404 }
      );
    }

    const antibodyId = `ab_${randomUUID().slice(0, 8)}`;
    await cols.immune.insertOne({
      _id: antibodyId,
      family: qDoc.family,
      label: qDoc.label,
      sample_prompt: qDoc.sample_prompt,
      embedding: qDoc.embedding,
      promoted_by: promotedBy,
      createdAt: new Date().toISOString(),
    });

    await cols.quarantine.deleteOne({ _id: quarantineId });

    const antibodies = await cols.immune
      .find({}, { projection: { embedding: 0 } })
      .sort({ createdAt: -1 })
      .limit(30)
      .toArray();

    return NextResponse.json({
      promoted: {
        _id: antibodyId,
        family: qDoc.family,
        label: qDoc.label,
      },
      antibodyCount: antibodies.length,
      antibodies,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to promote pattern";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

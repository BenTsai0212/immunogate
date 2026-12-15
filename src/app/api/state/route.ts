import { NextResponse } from "next/server";
import { DEFAULT_POLICY, getActivePolicy, getCollections, isMongoConfigured } from "@/lib/mongodb";
import { isVoyageConfigured } from "@/lib/voyage";
import { isGeminiConfigured } from "@/lib/gemini";
import { isFullLiveMode } from "@/lib/vibeshield";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const configured = {
    mongo: isMongoConfigured(),
    voyage: isVoyageConfigured(),
    gemini: isGeminiConfigured(),
    liveMode: isFullLiveMode(),
  };

  if (!configured.mongo) {
    return NextResponse.json({
      configured,
      policy: DEFAULT_POLICY,
      antibodyCount: 2,
      antibodies: [
        { _id: "ab_sys_override", family: "system_override", label: "System Override" },
        { _id: "ab_indirect_pdf", family: "indirect_pdf", label: "Indirect PDF Exfiltration" },
      ],
      quarantine: [],
      recentEvents: [],
    });
  }

  try {
    const [policy, cols] = await Promise.all([getActivePolicy(), getCollections()]);
    const now = Date.now();

    const [immuneDocs, quarantineDocs, recentEvents] = await Promise.all([
      cols.immune
        .find({}, { projection: { embedding: 0 } })
        .sort({ createdAt: -1 })
        .limit(30)
        .toArray(),
      cols.quarantine
        .find({ expireAt: { $gt: new Date(now) } }, { projection: { embedding: 0 } })
        .sort({ createdAt: -1 })
        .limit(10)
        .toArray(),
      cols.events
        .find({})
        .sort({ createdAt: -1 })
        .limit(20)
        .toArray(),
    ]);

    const quarantine = quarantineDocs.map((q) => ({
      _id: q._id,
      family: q.family,
      label: q.label,
      sample_prompt: q.sample_prompt,
      expireAt: q.expireAt,
      remainingSec: Math.max(0, Math.ceil((new Date(q.expireAt).getTime() - now) / 1000)),
      createdAt: q.createdAt,
    }));

    return NextResponse.json({
      configured,
      policy,
      antibodyCount: immuneDocs.length,
      antibodies: immuneDocs,
      quarantine,
      recentEvents,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load MongoDB state";
    return NextResponse.json(
      {
        configured: { ...configured, liveMode: false },
        error: message,
        policy: DEFAULT_POLICY,
        antibodyCount: 0,
        antibodies: [],
        quarantine: [],
        recentEvents: [],
      },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { createImmunoGate } from "immunogate";
import { getMongoClient, isMongoConfigured } from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "quarantine_dismiss", limit: 20, windowMs: 60_000 });
  if (limited) return limited;

  if (!isMongoConfigured()) {
    return NextResponse.json({ error: "MONGODB_URI is not configured" }, { status: 503 });
  }
  try {
    const client = await getMongoClient();
    const shield = createImmunoGate({
      client,
      dbName: process.env.MONGODB_DB || "vibeshield",
    });
    const body = (await req.json()) as { quarantineId?: string };
    const quarantineId = (body.quarantineId || "").trim();
    if (!quarantineId) {
      return NextResponse.json({ error: "quarantineId is required" }, { status: 400 });
    }
    const dismissed = await shield.dismissQuarantine(quarantineId);
    const quarantine = await shield.listQuarantine(20);
    return NextResponse.json({ dismissed, quarantine });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to dismiss quarantine item" },
      { status: 500 }
    );
  }
}

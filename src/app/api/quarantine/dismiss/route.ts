import { NextRequest, NextResponse } from "next/server";
import { createVibeShield } from "@benjamintsai0212/vibeshield";
import { getMongoClient, isMongoConfigured } from "@/lib/mongodb";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!isMongoConfigured()) {
    return NextResponse.json({ error: "MONGODB_URI is not configured" }, { status: 503 });
  }
  try {
    const client = await getMongoClient();
    const shield = createVibeShield({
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

import { NextRequest, NextResponse } from "next/server";
import { createImmunoGate, IMMUNOGATE_VERSION, runPublicBenchmark } from "immunogate";
import { getMongoClient, isMongoConfigured } from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "benchmark", limit: 15, windowMs: 60_000 });
  if (limited) return limited;

  const requestedMode = req.nextUrl.searchParams.get("mode") === "live" ? "live" : "local";

  try {
    if (requestedMode === "live") {
      if (!isMongoConfigured()) {
        return NextResponse.json(
          { error: "Live benchmark requires MONGODB_URI + VOYAGE_API_KEY in .env.local. Use mode=local for offline reproducible benchmark." },
          { status: 503 }
        );
      }
      const client = await getMongoClient();
      const shield = createImmunoGate({
        client,
        dbName: process.env.MONGODB_DB || "vibeshield",
      });
      const report = await runPublicBenchmark({
        mode: "live",
        shield,
        version: IMMUNOGATE_VERSION,
      });
      return NextResponse.json({ liveAvailable: true, ...report });
    }

    const report = await runPublicBenchmark({
      mode: "local",
      version: IMMUNOGATE_VERSION,
    });
    return NextResponse.json({ liveAvailable: isMongoConfigured(), ...report });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to run benchmark" },
      { status: 500 }
    );
  }
}

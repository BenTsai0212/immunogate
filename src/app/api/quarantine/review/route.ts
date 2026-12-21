import { NextRequest, NextResponse } from "next/server";
import { createImmunoGate, type BenignExceptionPatternType, type QuarantineVerdict } from "immunogate";
import { getMongoClient, isMongoConfigured } from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "quarantine_review", limit: 25, windowMs: 60_000 });
  if (limited) return limited;

  try {
    const body = (await req.json()) as {
      quarantineId?: string;
      verdict?: QuarantineVerdict;
      reason?: string;
      exceptionLabel?: string;
      exceptionPatternType?: BenignExceptionPatternType;
      exceptionRoles?: string[];
      missedBySignal?: boolean;
    };

    const quarantineId = (body.quarantineId || "").trim();
    const verdict = body.verdict;
    if (
      !quarantineId ||
      (verdict !== "confirm_attack" &&
        verdict !== "false_positive" &&
        verdict !== "distill_exception")
    ) {
      return NextResponse.json(
        {
          error:
            "quarantineId and verdict (confirm_attack | false_positive | distill_exception) are required",
        },
        { status: 400 }
      );
    }

    if (!isMongoConfigured()) {
      return NextResponse.json({
        live: false,
        persisted: false,
        quarantineId,
        verdict,
        note: "Preview Mode: verdict applied locally in browser workbench.",
      });
    }

    const client = await getMongoClient();
    const shield = createImmunoGate({
      client,
      dbName: process.env.MONGODB_DB || "vibeshield",
    });

    const out = await shield.reviewQuarantine({
      quarantineId,
      verdict,
      actor: "playground_operator",
      reason: body.reason?.trim() || undefined,
      exceptionLabel: body.exceptionLabel?.trim() || undefined,
      exceptionPatternType: body.exceptionPatternType,
      exceptionRoles: Array.isArray(body.exceptionRoles) ? body.exceptionRoles : undefined,
      missedBySignal: Boolean(body.missedBySignal),
    });

    if (!out) {
      return NextResponse.json(
        { error: "Quarantine item not found or already expired (Native TTL)." },
        { status: 404 }
      );
    }

    return NextResponse.json({ live: true, persisted: true, ...out });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process Quarantine verdict" },
      { status: 500 }
    );
  }
}

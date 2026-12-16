import { NextRequest, NextResponse } from "next/server";
import { createImmunoGate } from "immunogate";
import { getMongoClient, isMongoConfigured, withCollections } from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";
import { enforceSandboxQuota } from "@/lib/quotaGuard";
import { isFullLiveMode, releaseQuarantinedPrompt } from "@/lib/vibeshield";
import type { UserRole } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VALID_ROLES = new Set<UserRole>(["guest", "intern", "vp"]);

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "quarantine_dismiss", limit: 20, windowMs: 60_000 });
  if (limited) return limited;

  if (!isMongoConfigured()) {
    return NextResponse.json({ error: "MONGODB_URI is not configured" }, { status: 503 });
  }
  try {
    const body = (await req.json()) as {
      quarantineId?: string;
      release?: boolean;
      role?: UserRole;
      prompt?: string;
    };
    const quarantineId = (body.quarantineId || "").trim();
    if (!quarantineId) {
      return NextResponse.json({ error: "quarantineId is required" }, { status: 400 });
    }

    // Grab the quarantined prompt before deleting so we can optionally release & serve it
    const existingDoc = await withCollections((cols) =>
      cols.quarantine.findOne({ _id: quarantineId })
    );

    const client = await getMongoClient();
    const shield = createImmunoGate({
      client,
      dbName: process.env.MONGODB_DB || "vibeshield",
    });

    const dismissed = await shield.dismissQuarantine(quarantineId);
    const quarantine = await shield.listQuarantine(20);

    let releasedResult = undefined;
    const releasePrompt = (existingDoc?.sample_prompt || body.prompt || "").trim();
    if (body.release && releasePrompt && isFullLiveMode()) {
      const quotaBlocked = await enforceSandboxQuota(req, {
        route: "quarantine_release",
        cost: 1,
      });
      if (quotaBlocked) return quotaBlocked;

      const role: UserRole = body.role && VALID_ROLES.has(body.role) ? body.role : "guest";
      releasedResult = await releaseQuarantinedPrompt({
        prompt: releasePrompt,
        role,
        quarantineId,
      });
    }

    return NextResponse.json({ dismissed, quarantine, releasedResult });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to dismiss quarantine item" },
      { status: 500 }
    );
  }
}

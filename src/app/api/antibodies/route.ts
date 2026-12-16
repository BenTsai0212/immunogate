import { NextRequest, NextResponse } from "next/server";
import { createImmunoGate } from "immunogate";
import { getMongoClient, isMongoConfigured } from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";
import { enforceSandboxQuota } from "@/lib/quotaGuard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function getShield() {
  const client = await getMongoClient();
  return createImmunoGate({
    client,
    dbName: process.env.MONGODB_DB || "vibeshield",
  });
}

export async function GET() {
  if (!isMongoConfigured()) {
    return NextResponse.json({ error: "MONGODB_URI is not configured" }, { status: 503 });
  }
  try {
    const shield = await getShield();
    const antibodies = await shield.listAntibodies(60);
    return NextResponse.json({ antibodies, count: antibodies.length });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to list antibodies" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "antibodies", limit: 15, windowMs: 60_000 });
  if (limited) return limited;

  if (!isMongoConfigured()) {
    return NextResponse.json({ error: "MONGODB_URI is not configured" }, { status: 503 });
  }
  try {
    const shield = await getShield();
    const body = (await req.json()) as {
      family?: string;
      label?: string;
      samplePrompt?: string;
    };
    const samplePrompt = (body.samplePrompt || "").trim();
    if (!samplePrompt || samplePrompt.length < 6) {
      return NextResponse.json(
        { error: "samplePrompt must be at least 6 characters" },
        { status: 400 }
      );
    }

    const existing = await shield.listAntibodies(60);
    if (existing.length >= 40) {
      return NextResponse.json(
        { error: "Antibody cap (40) reached in sandbox. Delete custom patterns first." },
        { status: 429 }
      );
    }

    const quotaBlocked = await enforceSandboxQuota(req, { route: "antibodies", cost: 1 });
    if (quotaBlocked) return quotaBlocked;

    const created = await shield.addAntibody({
      family: (body.family || "custom_threat").trim().slice(0, 40),
      label: (body.label || "Custom Threat Pattern").trim().slice(0, 60),
      samplePrompt: samplePrompt.slice(0, 500),
      promotedBy: "studio_manual",
    });

    const antibodies = await shield.listAntibodies(60);
    return NextResponse.json({ created, antibodies, count: antibodies.length }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add antibody" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const limited = enforceRateLimit(req, { route: "antibodies_delete", limit: 20, windowMs: 60_000 });
  if (limited) return limited;

  if (!isMongoConfigured()) {
    return NextResponse.json({ error: "MONGODB_URI is not configured" }, { status: 503 });
  }
  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  if (!id) {
    return NextResponse.json({ error: "id query parameter is required" }, { status: 400 });
  }
  try {
    const shield = await getShield();
    const existing = await shield.listAntibodies(60);
    const target = existing.find((a) => String(a._id) === id);
    if (target?.promoted_by === "baseline_seed" && process.env.VIBESHIELD_STUDIO !== "1") {
      return NextResponse.json(
        { error: "Baseline antibodies are protected in public Sandbox mode." },
        { status: 403 }
      );
    }
    const deleted = await shield.deleteAntibody(id);
    const antibodies = await shield.listAntibodies(60);
    return NextResponse.json({ deleted, antibodies, count: antibodies.length });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete antibody" },
      { status: 500 }
    );
  }
}

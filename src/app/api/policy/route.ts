import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_POLICY, getActivePolicy, getCollections, isMongoConfigured } from "@/lib/mongodb";
import type { GuardrailPolicy, ShieldMode } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface PolicyPatchBody {
  rbac?: boolean;
  cache?: boolean;
  mode?: ShieldMode;
  iff?: boolean;
  ttlSec?: number;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as PolicyPatchBody;
    const current = isMongoConfigured() ? await getActivePolicy() : DEFAULT_POLICY;

    const nextMode: ShieldMode =
      body.mode === "strict" || body.mode === "balanced" ? body.mode : current.mode;

    const nextTtl =
      typeof body.ttlSec === "number" && Number.isFinite(body.ttlSec)
        ? Math.min(300, Math.max(10, Math.round(body.ttlSec)))
        : current.ttlSec;

    const nextVersion = Number((current.version + 0.1).toFixed(1));
    const updated: GuardrailPolicy = {
      _id: "prod",
      version: nextVersion,
      rbac: typeof body.rbac === "boolean" ? body.rbac : current.rbac,
      cache: typeof body.cache === "boolean" ? body.cache : current.cache,
      mode: nextMode,
      iff: typeof body.iff === "boolean" ? body.iff : current.iff,
      ttlSec: nextTtl,
      updatedAt: new Date().toISOString(),
    };

    if (!isMongoConfigured()) {
      return NextResponse.json({ policy: updated, persisted: false });
    }

    const { policies } = await getCollections();
    await policies.replaceOne({ _id: "prod" }, updated, { upsert: true });

    return NextResponse.json({ policy: updated, persisted: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update guardrail policy";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import {
  DEFAULT_POLICY,
  getActivePolicyFrom,
  isMongoConfigured,
  withCollections,
} from "@/lib/mongodb";
import { enforceRateLimit } from "@/lib/rateLimit";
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
  const limited = enforceRateLimit(req, { route: "policy", limit: 20, windowMs: 60_000 });
  if (limited) return limited;

  try {
    const body = (await req.json()) as PolicyPatchBody;

    if (!isMongoConfigured()) {
      const updated: GuardrailPolicy = {
        ...DEFAULT_POLICY,
        version: Number((DEFAULT_POLICY.version + 0.1).toFixed(1)),
        rbac: typeof body.rbac === "boolean" ? body.rbac : DEFAULT_POLICY.rbac,
        cache: typeof body.cache === "boolean" ? body.cache : DEFAULT_POLICY.cache,
        mode: body.mode === "strict" || body.mode === "balanced" ? body.mode : DEFAULT_POLICY.mode,
        iff: typeof body.iff === "boolean" ? body.iff : DEFAULT_POLICY.iff,
        updatedAt: new Date().toISOString(),
      };
      return NextResponse.json({ policy: updated, persisted: false });
    }

    const updated = await withCollections(async (cols) => {
      const current = await getActivePolicyFrom(cols);
      const nextMode: ShieldMode =
        body.mode === "strict" || body.mode === "balanced" ? body.mode : current.mode;
      const nextTtl =
        typeof body.ttlSec === "number" && Number.isFinite(body.ttlSec)
          ? Math.min(300, Math.max(10, Math.round(body.ttlSec)))
          : current.ttlSec;

      const nextDoc: GuardrailPolicy = {
        _id: "prod",
        version: Number((current.version + 0.1).toFixed(1)),
        rbac: typeof body.rbac === "boolean" ? body.rbac : current.rbac,
        cache: typeof body.cache === "boolean" ? body.cache : current.cache,
        mode: nextMode,
        iff: typeof body.iff === "boolean" ? body.iff : current.iff,
        ttlSec: nextTtl,
        updatedAt: new Date().toISOString(),
      };

      await cols.policies.replaceOne({ _id: "prod" }, nextDoc, { upsert: true });
      return nextDoc;
    });

    return NextResponse.json({ policy: updated, persisted: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update guardrail policy";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

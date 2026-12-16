import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb, isMongoConfigured } from "./mongodb";

export interface SandboxQuotaDoc {
  _id: string;
  kind: "global" | "ip";
  date: string;
  count: number;
  limit: number;
  expireAt: Date;
  updatedAt: string;
}

export interface SandboxQuotaSnapshot {
  enforced: boolean;
  date: string;
  used: number;
  limit: number;
  remaining: number;
  ipDailyLimit: number;
  resetsAt: string;
}

declare global {
  // eslint-disable-next-line no-var
  var _sandboxQuotaTtlReady: boolean | undefined;
}

const DEFAULT_GLOBAL_DAILY_LIMIT = 300;
const DEFAULT_IP_DAILY_LIMIT = 60;
const DEFAULT_MAX_PROMPT_CHARS = 800;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

export function isQuotaEnforced(): boolean {
  if (process.env.VIBESHIELD_STUDIO === "1") return false;
  if (process.env.IMMUNOGATE_DISABLE_QUOTA === "1") return false;
  return isMongoConfigured();
}

export function getSandboxLimits() {
  return {
    globalDailyLimit: parsePositiveInt(
      process.env.PLAYGROUND_DAILY_LIMIT,
      DEFAULT_GLOBAL_DAILY_LIMIT
    ),
    ipDailyLimit: parsePositiveInt(
      process.env.PLAYGROUND_IP_DAILY_LIMIT,
      DEFAULT_IP_DAILY_LIMIT
    ),
    maxPromptChars:
      process.env.VIBESHIELD_STUDIO === "1"
        ? 4000
        : parsePositiveInt(
            process.env.PLAYGROUND_MAX_PROMPT_CHARS,
            DEFAULT_MAX_PROMPT_CHARS
          ),
  };
}

function getUtcDayWindow(): { date: string; resetsAt: string; expireAt: Date } {
  const now = new Date();
  const date = now.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
  const nextMidnight = new Date(`${date}T00:00:00.000Z`);
  nextMidnight.setUTCDate(nextMidnight.getUTCDate() + 1);
  // Keep daily counters for 7 days then auto-purge via MongoDB TTL index
  const expireAt = new Date(nextMidnight.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    date,
    resetsAt: nextMidnight.toISOString(),
    expireAt,
  };
}

function getHashedClientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  const rawIp =
    (xff ? xff.split(",")[0]?.trim() : "") ||
    req.headers.get("x-real-ip")?.trim() ||
    "local";
  return createHash("sha256").update(`immunogate:${rawIp}`).digest("hex").slice(0, 16);
}

async function getQuotaCollection() {
  const db = await getDb();
  const col = db.collection<SandboxQuotaDoc>("sandbox_quotas");
  if (!global._sandboxQuotaTtlReady) {
    global._sandboxQuotaTtlReady = true;
    await col
      .createIndex({ expireAt: 1 }, { expireAfterSeconds: 0, name: "sandbox_quotas_ttl" })
      .catch(() => {
        // Ignore if index already exists with same spec
      });
  }
  return col;
}

async function tryAtomicConsume(params: {
  id: string;
  kind: "global" | "ip";
  date: string;
  limit: number;
  cost: number;
  expireAt: Date;
}): Promise<{ allowed: boolean; count: number }> {
  const col = await getQuotaCollection();
  const nowIso = new Date().toISOString();

  // Ensure the daily counter doc exists without racing on upsert
  try {
    await col.updateOne(
      { _id: params.id },
      {
        $setOnInsert: {
          kind: params.kind,
          date: params.date,
          count: 0,
          limit: params.limit,
          expireAt: params.expireAt,
          updatedAt: nowIso,
        },
      },
      { upsert: true }
    );
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code !== 11000) throw err;
  }

  // Atomic conditional increment: succeeds ONLY if count + cost <= limit
  const updated = await col.findOneAndUpdate(
    { _id: params.id, count: { $lte: params.limit - params.cost } },
    {
      $inc: { count: params.cost },
      $set: { limit: params.limit, updatedAt: nowIso },
    },
    { returnDocument: "after" }
  );

  if (updated) {
    return { allowed: true, count: updated.count };
  }

  const current = await col.findOne({ _id: params.id });
  return { allowed: false, count: current?.count ?? params.limit };
}

/**
 * Distributed, MongoDB-backed daily quota guard for the public Vercel Playground.
 * Prevents unexpected Voyage AI / Gemini API spend across Serverless cold starts.
 * Automatically bypassed when VIBESHIELD_STUDIO=1 (local CLI studio).
 */
export async function enforceSandboxQuota(
  req: NextRequest,
  opts: { route: string; cost?: number }
): Promise<NextResponse | null> {
  if (!isQuotaEnforced()) return null;

  const cost = Math.max(1, Math.floor(opts.cost ?? 1));
  const { globalDailyLimit, ipDailyLimit } = getSandboxLimits();
  const { date, resetsAt, expireAt } = getUtcDayWindow();
  const ipHash = getHashedClientIp(req);
  const ipKey = `ip:${date}:${ipHash}`;
  const globalKey = `global:${date}`;

  try {
    // 1. Per-IP daily cap first so a single heavy visitor cannot exhaust the global pool
    const ipResult = await tryAtomicConsume({
      id: ipKey,
      kind: "ip",
      date,
      limit: ipDailyLimit,
      cost,
      expireAt,
    });

    if (!ipResult.allowed) {
      return NextResponse.json(
        {
          error: `Daily sandbox limit reached for your session (${ipDailyLimit} units/day). Resets at 00:00 UTC — or run \`npx immunogate studio\` locally with your own MongoDB Atlas cluster for unlimited testing!`,
          quotaExceeded: true,
          scope: "ip",
          limit: ipDailyLimit,
          used: ipResult.count,
          resetsAt,
        },
        {
          status: 429,
          headers: {
            "X-Sandbox-Quota-Scope": "ip",
            "X-Sandbox-Quota-Limit": String(ipDailyLimit),
            "X-Sandbox-Quota-Remaining": "0",
            "X-Sandbox-Quota-Reset": resetsAt,
          },
        }
      );
    }

    // 2. Global daily cap across all public sandbox visitors
    const globalResult = await tryAtomicConsume({
      id: globalKey,
      kind: "global",
      date,
      limit: globalDailyLimit,
      cost,
      expireAt,
    });

    if (!globalResult.allowed) {
      // Roll back the IP counter since global quota rejected this request
      const col = await getQuotaCollection();
      await col.updateOne({ _id: ipKey }, { $inc: { count: -cost } }).catch(() => {});

      return NextResponse.json(
        {
          error: `Public sandbox daily quota reached (${globalDailyLimit} units/day across all visitors to keep this free demo sustainable). Resets at 00:00 UTC — or run \`npx immunogate studio\` locally with your own MongoDB Atlas cluster!`,
          quotaExceeded: true,
          scope: "global",
          limit: globalDailyLimit,
          used: globalResult.count,
          resetsAt,
        },
        {
          status: 429,
          headers: {
            "X-Sandbox-Quota-Scope": "global",
            "X-Sandbox-Quota-Limit": String(globalDailyLimit),
            "X-Sandbox-Quota-Remaining": "0",
            "X-Sandbox-Quota-Reset": resetsAt,
          },
        }
      );
    }

    return null;
  } catch (err) {
    // Fail closed so external AI API calls never execute unchecked if quota DB errors
    const detail = err instanceof Error ? err.message : "Quota storage unavailable";
    return NextResponse.json(
      {
        error: `Sandbox quota guard temporarily unavailable (${detail}). Please retry shortly.`,
      },
      { status: 503 }
    );
  }
}

export async function getSandboxQuotaSnapshot(): Promise<SandboxQuotaSnapshot> {
  const { globalDailyLimit, ipDailyLimit } = getSandboxLimits();
  const { date, resetsAt } = getUtcDayWindow();

  if (!isQuotaEnforced()) {
    return {
      enforced: false,
      date,
      used: 0,
      limit: globalDailyLimit,
      remaining: globalDailyLimit,
      ipDailyLimit,
      resetsAt,
    };
  }

  try {
    const col = await getQuotaCollection();
    const doc = await col.findOne({ _id: `global:${date}` });
    const used = Math.max(0, doc?.count ?? 0);
    return {
      enforced: true,
      date,
      used,
      limit: globalDailyLimit,
      remaining: Math.max(0, globalDailyLimit - used),
      ipDailyLimit,
      resetsAt,
    };
  } catch {
    return {
      enforced: true,
      date,
      used: 0,
      limit: globalDailyLimit,
      remaining: globalDailyLimit,
      ipDailyLimit,
      resetsAt,
    };
  }
}

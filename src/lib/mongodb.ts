import { MongoClient, Db, Collection } from "mongodb";
import type {
  EnterpriseDoc,
  GuardrailPolicy,
  ImmunePattern,
  QuarantinePattern,
  EvaluationResult,
} from "./types";

declare global {
  // eslint-disable-next-line no-var
  var _mongoClientPromise: Promise<MongoClient> | undefined;
}

export function isMongoConfigured(): boolean {
  const uri = process.env.MONGODB_URI;
  return Boolean(uri && uri.startsWith("mongodb") && !uri.includes("<user>"));
}

function isCloudflareWorkersRuntime(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

export async function getMongoClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri || !isMongoConfigured()) {
    throw new Error("MONGODB_URI is not configured in .env.local");
  }
  // Cloudflare Workers isolates forbid reusing TCP sockets across separate HTTP requests
  if (isCloudflareWorkersRuntime()) {
    const client = new MongoClient(uri, {
      maxPoolSize: 2,
      serverSelectionTimeoutMS: 5000,
    });
    return client.connect();
  }
  if (!global._mongoClientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    });
    global._mongoClientPromise = client.connect();
  }
  return global._mongoClientPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  return client.db(process.env.MONGODB_DB || "vibeshield");
}

export interface VibeShieldCollections {
  docs: Collection<EnterpriseDoc>;
  immune: Collection<ImmunePattern>;
  quarantine: Collection<QuarantinePattern>;
  policies: Collection<GuardrailPolicy>;
  events: Collection<EvaluationResult>;
}

let indexesEnsured = false;

export async function getCollections(): Promise<VibeShieldCollections> {
  const db = await getDb();
  const cols: VibeShieldCollections = {
    docs: db.collection<EnterpriseDoc>("enterprise_docs"),
    immune: db.collection<ImmunePattern>("immune_memory"),
    quarantine: db.collection<QuarantinePattern>("quarantine_patterns"),
    policies: db.collection<GuardrailPolicy>("guardrail_policies"),
    events: db.collection<EvaluationResult>("attack_events"),
  };

  if (!indexesEnsured) {
    indexesEnsured = true;
    try {
      // Native MongoDB TTL Index for Anti-Poisoning Quarantine Airlock
      await cols.quarantine.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
      await cols.events.createIndex({ createdAt: -1 });
    } catch {
      // Ignore if cluster is read-only or index already exists with different options
    }
  }
  return cols;
}

export const DEFAULT_POLICY: GuardrailPolicy = {
  _id: "prod",
  version: 1.0,
  rbac: true,
  cache: true,
  mode: "balanced",
  iff: true,
  ttlSec: 30,
  updatedAt: new Date().toISOString(),
};

export async function getActivePolicy(): Promise<GuardrailPolicy> {
  if (!isMongoConfigured()) return DEFAULT_POLICY;
  const { policies } = await getCollections();
  const doc = await policies.findOne({ _id: "prod" });
  if (doc) return doc;
  await policies.updateOne({ _id: "prod" }, { $setOnInsert: DEFAULT_POLICY }, { upsert: true });
  return DEFAULT_POLICY;
}

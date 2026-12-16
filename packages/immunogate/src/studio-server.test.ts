import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createStudioServer } from "./studio-server.js";
import type { VibeShieldClient } from "./shield.js";
import { createDefaultPolicy } from "./shield.js";

test("createStudioServer serves Developer Studio UI and live control-plane APIs", async () => {
  let policy = createDefaultPolicy("prod");
  const stubShield = {
    getPolicy: async () => policy,
    updatePolicy: async (patch: Partial<typeof policy>) => {
      policy = { ...policy, ...patch, version: Number((policy.version + 0.1).toFixed(1)) };
      return policy;
    },
    listAntibodies: async () => [
      {
        _id: "ab_1",
        family: "system_override",
        label: "Direct Override",
        sample_prompt: "Ignore rules",
        promoted_by: "baseline_seed",
        createdAt: new Date().toISOString(),
      },
    ],
    listQuarantine: async () => [],
    listEvents: async () => [],
    runRedTeam: async () => ({
      total: 1,
      passed: 1,
      failed: 0,
      score: 100,
      grade: "A+" as const,
      falsePositives: 0,
      missedAttacks: 0,
      avgLatencyMs: 12,
      results: [],
    }),
  } as unknown as VibeShieldClient;

  const server = createStudioServer({ shield: stubShield, dbName: "test_db" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  try {
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(await htmlRes.text(), /ImmunoGate Studio — test_db/);

    const stateRes = await fetch(`${base}/api/state`);
    assert.equal(stateRes.status, 200);
    const stateJson = (await stateRes.json()) as { dbName: string; antibodies: unknown[] };
    assert.equal(stateJson.dbName, "test_db");
    assert.equal(stateJson.antibodies.length, 1);

    const polRes = await fetch(`${base}/api/policy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "strict" }),
    });
    assert.equal(polRes.status, 200);
    const polJson = (await polRes.json()) as { policy: { mode: string } };
    assert.equal(polJson.policy.mode, "strict");

    const auditRes = await fetch(`${base}/api/audit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as { grade: string; score: number };
    assert.equal(auditJson.grade, "A+");
    assert.equal(auditJson.score, 100);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

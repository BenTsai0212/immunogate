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
    queryEvents: async (filter?: Record<string, unknown>) => ({
      items: [
        {
          eventId: "evt_hist1",
          sessionId: "sess_1",
          sender: "intern",
          role: "intern",
          promptHash: "abc123",
          redactedPrompt: "Reset password for [REDACTED_EMAIL]",
          piiRedactions: { count: 1, types: ["email" as const] },
          decision: "BLOCKED_CACHE" as const,
          allowed: false,
          stoppedAtGate: 2 as const,
          totalLatencyMs: 9,
          steps: [],
          createdAt: new Date().toISOString(),
        },
      ],
      total: 1,
      limit: Number(filter?.limit ?? 50),
      offset: 0,
      facets: { allowed: 0, blocked: 1, quarantined: 0, falsePositive: 0, piiRedacted: 1 },
    }),
    listAuditLogs: async () => [
      {
        _id: "alog_1",
        seq: 1,
        action: "promoted" as const,
        actor: "studio_local",
        antibodyId: "ab_1",
        createdAt: new Date().toISOString(),
      },
    ],
    listBenignExceptions: async () => [
      {
        _id: "bex_1",
        label: "Password Reset FAQ",
        patternType: "exact_hash" as const,
        redactedPrompt: "How do I reset my password?",
        scope: { roles: ["guest"] },
        status: "active" as const,
        reason: "Benign customer query",
        createdBy: "studio_local",
        createdAt: new Date().toISOString(),
      },
    ],
    addBenignException: async (input: Record<string, unknown>) => ({
      _id: "bex_new",
      label: String(input.label),
      patternType: "exact_hash" as const,
      redactedPrompt: String(input.samplePrompt),
      scope: {},
      status: "active" as const,
      reason: String(input.reason),
      createdBy: "studio_local",
      createdAt: new Date().toISOString(),
    }),
    revokeBenignException: async () => true,
    reportFalsePositive: async (input: { eventId: string }) => ({
      auditEntry: {
        _id: "alog_fp",
        seq: 2,
        action: "marked_false_positive" as const,
        actor: "studio_local",
        eventId: input.eventId,
        createdAt: new Date().toISOString(),
      },
    }),
    getThreatGraph: async () => ({
      nodes: [
        { id: "family:system_override", type: "family" as const, label: "system_override", shortLabel: "system_override", degree: 1 },
        { id: "antibody:ab_1", type: "antibody" as const, label: "Direct Override", shortLabel: "Direct Override", degree: 1, status: "active" as const },
      ],
      edges: [
        { id: "e1", source: "family:system_override", target: "antibody:ab_1", relation: "HAS_ANTIBODY" as const, weight: 1 },
      ],
      timeline: [],
      stats: { families: 1, antibodies: 1, invalidatedAntibodies: 0, events: 0, docs: 0, sessions: 0, usedNativeGraphLookup: true },
      mongoPipelinePreview: "db.threat_graph_edges.aggregate([{$graphLookup: {}}]);",
    }),
    rebuildThreatGraph: async () => ({ edgesUpserted: 2 }),
    invalidateAntibody: async (input: { antibodyId: string }) => ({
      antibody: { _id: input.antibodyId, family: "system_override", label: "Direct Override", sample_prompt: "Ignore", promoted_by: "seed", status: "invalidated" as const, createdAt: new Date().toISOString() },
      quarantineEntry: { _id: "q_inv_1", family: "system_override", label: "Downgraded", sample_prompt: "Ignore", expireAt: new Date(Date.now() + 3600000), remainingSec: 3600, downgradedFromAntibodyId: input.antibodyId, conflictTrigger: "false_positive" as const, createdAt: new Date().toISOString() },
      auditEntry: { _id: "alog_inv", seq: 3, action: "invalidated" as const, actor: "studio_local", antibodyId: input.antibodyId, createdAt: new Date().toISOString() },
    }),
    revalidateAntibody: async (id: string) => ({
      _id: id, family: "system_override", label: "Direct Override", sample_prompt: "Ignore", promoted_by: "seed", status: "active" as const, createdAt: new Date().toISOString(),
    }),
    getCalibrationSummary: async () => ({
      params: { suggestionThreshold: 5, spotCheckInterval: 5, minAutoPromoteConfidence: 0.85 },
      families: [
        {
          family: "system_override",
          mode: "full_review" as const,
          consecutiveClean: 5,
          suggestionThreshold: 5,
          suggestionReady: true,
          spotCheckInterval: 5,
          autoSinceLastSpotCheck: 0,
          nextIsSpotCheck: false,
          nextSpotCheckIn: 5,
          totalConfirmed: 5,
          totalAutoPromoted: 0,
          totalFalsePositives: 0,
          postHocErrors: 0,
          missedSignalErrors: 0,
          totalExceptionsDistilled: 0,
          totalSpotChecks: 0,
          spotChecksPassed: 0,
          spotChecksFailed: 0,
          recentDots: [],
        },
      ],
      totals: {
        familiesTracked: 1,
        semiAutoFamilies: 0,
        fullReviewFamilies: 1,
        suggestionsReady: 1,
        totalConfirmed: 5,
        totalAutoPromoted: 0,
        totalFalsePositives: 0,
        postHocErrors: 0,
        totalSpotChecks: 0,
        totalExceptionsDistilled: 0,
      },
    }),
    setCalibrationMode: async (input: { family: string; mode: "full_review" | "semi_auto" }) => ({
      family: input.family,
      mode: input.mode,
      consecutiveClean: 5,
      suggestionThreshold: 5,
      suggestionReady: false,
      spotCheckInterval: 5,
      autoSinceLastSpotCheck: 0,
      nextIsSpotCheck: false,
      nextSpotCheckIn: 4,
      totalConfirmed: 5,
      totalAutoPromoted: 0,
      totalFalsePositives: 0,
      postHocErrors: 0,
      missedSignalErrors: 0,
      totalExceptionsDistilled: 0,
      totalSpotChecks: 0,
      spotChecksPassed: 0,
      spotChecksFailed: 0,
      recentDots: [],
    }),
    reviewQuarantine: async (input: { quarantineId: string; verdict: "confirm_attack" | "false_positive" | "distill_exception" }) => ({
      quarantineId: input.quarantineId,
      family: "system_override",
      verdict: input.verdict,
      auditEntry: { _id: "alog_rev", seq: 4, action: "promoted" as const, actor: "studio_local", createdAt: new Date().toISOString() },
      calibration: {
        family: "system_override",
        mode: "full_review" as const,
        consecutiveClean: 1,
        suggestionThreshold: 5,
        suggestionReady: false,
        spotCheckInterval: 5,
        autoSinceLastSpotCheck: 0,
        nextIsSpotCheck: false,
        nextSpotCheckIn: 5,
        totalConfirmed: 1,
        totalAutoPromoted: 0,
        totalFalsePositives: 0,
        postHocErrors: 0,
        missedSignalErrors: 0,
        totalExceptionsDistilled: 0,
        totalSpotChecks: 0,
        spotChecksPassed: 0,
        spotChecksFailed: 0,
        recentDots: [],
      },
    }),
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
    const html = await htmlRes.text();
    assert.match(html, /ImmunoGate Studio — test_db/);
    assert.match(html, /Prompt History/);
    assert.match(html, /Threat Graph/);
    assert.match(html, /Calibrated Quarantine Workbench/);
    assert.match(html, /Benchmark/);

    const stateRes = await fetch(`${base}/api/state`);
    assert.equal(stateRes.status, 200);
    const stateJson = (await stateRes.json()) as { dbName: string; antibodies: unknown[]; calibration: { totals: { suggestionsReady: number } } };
    assert.equal(stateJson.dbName, "test_db");
    assert.equal(stateJson.antibodies.length, 1);
    assert.equal(stateJson.calibration.totals.suggestionsReady, 1);

    const calRes = await fetch(`${base}/api/calibration`);
    assert.equal(calRes.status, 200);

    const modeRes = await fetch(`${base}/api/calibration/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ family: "system_override", mode: "semi_auto" }),
    });
    assert.equal(modeRes.status, 200);
    const modeJson = (await modeRes.json()) as { calibration: { mode: string } };
    assert.equal(modeJson.calibration.mode, "semi_auto");

    const revQRes = await fetch(`${base}/api/quarantine/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quarantineId: "q_1", verdict: "confirm_attack" }),
    });
    assert.equal(revQRes.status, 200);

    const benchRes = await fetch(`${base}/api/benchmark?mode=local`);
    assert.equal(benchRes.status, 200);
    const benchJson = (await benchRes.json()) as { total: number; metrics: { precision: number } };
    assert.equal(benchJson.total, 48);
    assert.ok(benchJson.metrics.precision >= 0.95);

    const graphRes = await fetch(`${base}/api/graph`);
    assert.equal(graphRes.status, 200);
    const graphJson = (await graphRes.json()) as { nodes: unknown[]; stats: { usedNativeGraphLookup: boolean } };
    assert.equal(graphJson.nodes.length, 2);
    assert.equal(graphJson.stats.usedNativeGraphLookup, true);

    const invRes = await fetch(`${base}/api/antibodies/invalidate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ antibodyId: "ab_1", reason: "FP test" }),
    });
    assert.equal(invRes.status, 200);
    const invJson = (await invRes.json()) as { antibody: { status: string } };
    assert.equal(invJson.antibody.status, "invalidated");

    const revRes = await fetch(`${base}/api/antibodies/revalidate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ antibodyId: "ab_1" }),
    });
    assert.equal(revRes.status, 200);
    const revJson = (await revRes.json()) as { antibody: { status: string } };
    assert.equal(revJson.antibody.status, "active");

    const evRes = await fetch(`${base}/api/events?decision=BLOCKED&q=REDACTED_EMAIL`);
    assert.equal(evRes.status, 200);
    const evJson = (await evRes.json()) as { total: number; items: Array<{ eventId: string }> };
    assert.equal(evJson.total, 1);
    assert.equal(evJson.items[0].eventId, "evt_hist1");

    const alRes = await fetch(`${base}/api/audit-log`);
    assert.equal(alRes.status, 200);
    const alJson = (await alRes.json()) as { logs: Array<{ action: string }> };
    assert.equal(alJson.logs[0].action, "promoted");

    const exRes = await fetch(`${base}/api/exceptions?status=all`);
    assert.equal(exRes.status, 200);
    const exJson = (await exRes.json()) as { exceptions: Array<{ _id: string }> };
    assert.equal(exJson.exceptions[0]._id, "bex_1");

    const exPost = await fetch(`${base}/api/exceptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "FAQ", samplePrompt: "How do I reset password?", reason: "Safe" }),
    });
    assert.equal(exPost.status, 201);

    const fpPost = await fetch(`${base}/api/false-positive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId: "evt_hist1", reason: "Benign", createException: true }),
    });
    assert.equal(fpPost.status, 200);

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

test("createStudioServer enforces authToken and custom authorize hook (fail-closed) on /api/*", async () => {
  const minimalShield = {
    getPolicy: async () => createDefaultPolicy("prod"),
    listAntibodies: async () => [],
    listQuarantine: async () => [],
    listEvents: async () => [],
    getCalibrationSummary: async () => ({
      params: { suggestionThreshold: 5, spotCheckInterval: 5, minAutoPromoteConfidence: 0.85 },
      families: [],
      totals: {
        familiesTracked: 0,
        semiAutoFamilies: 0,
        fullReviewFamilies: 0,
        suggestionsReady: 0,
        totalConfirmed: 0,
        totalAutoPromoted: 0,
        totalFalsePositives: 0,
        postHocErrors: 0,
        totalSpotChecks: 0,
        totalExceptionsDistilled: 0,
      },
    }),
  } as unknown as VibeShieldClient;

  // 1. Static authToken enforcement
  const tokenServer = createStudioServer({
    shield: minimalShield,
    dbName: "auth_test_db",
    authToken: "super-secret-studio-token",
  });
  await new Promise<void>((resolve) => tokenServer.listen(0, "127.0.0.1", () => resolve()));
  const tokenBase = `http://127.0.0.1:${(tokenServer.address() as AddressInfo).port}`;

  try {
    const noAuth = await fetch(`${tokenBase}/api/state`);
    assert.equal(noAuth.status, 401);
    assert.equal(noAuth.headers.get("x-content-type-options"), "nosniff");

    const wrongAuth = await fetch(`${tokenBase}/api/state`, {
      headers: { Authorization: "Bearer wrong-token" },
    });
    assert.equal(wrongAuth.status, 401);

    const bearerOk = await fetch(`${tokenBase}/api/state`, {
      headers: { Authorization: "Bearer super-secret-studio-token" },
    });
    assert.equal(bearerOk.status, 200);

    const headerOk = await fetch(`${tokenBase}/api/state`, {
      headers: { "x-immunogate-token": "super-secret-studio-token" },
    });
    assert.equal(headerOk.status, 200);
  } finally {
    await new Promise<void>((resolve) => tokenServer.close(() => resolve()));
  }

  // 2. Custom authorize hook (including fail-closed when hook throws)
  let throwOnAuth = false;
  const hookServer = createStudioServer({
    shield: minimalShield,
    dbName: "auth_hook_db",
    authorize: (req) => {
      if (throwOnAuth) throw new Error("OIDC verifier offline");
      return req.headers["x-team-role"] === "secops";
    },
  });
  await new Promise<void>((resolve) => hookServer.listen(0, "127.0.0.1", () => resolve()));
  const hookBase = `http://127.0.0.1:${(hookServer.address() as AddressInfo).port}`;

  try {
    const denied = await fetch(`${hookBase}/api/state`, { headers: { "x-team-role": "guest" } });
    assert.equal(denied.status, 401);

    const allowed = await fetch(`${hookBase}/api/state`, { headers: { "x-team-role": "secops" } });
    assert.equal(allowed.status, 200);

    throwOnAuth = true;
    const failedClosed = await fetch(`${hookBase}/api/state`, { headers: { "x-team-role": "secops" } });
    assert.equal(failedClosed.status, 401);
  } finally {
    await new Promise<void>((resolve) => hookServer.close(() => resolve()));
  }
});



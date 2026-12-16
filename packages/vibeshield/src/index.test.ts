import test from "node:test";
import assert from "node:assert/strict";
import { getVibeShieldInfo, VIBESHIELD_VERSION } from "./index.js";

test("getVibeShieldInfo exposes package metadata and 3 defense gates", () => {
  const info = getVibeShieldInfo();
  assert.equal(info.name, "@benjamintsai0212/vibeshield");
  assert.equal(info.version, VIBESHIELD_VERSION);
  assert.deepEqual(info.gates, ["rbac", "immune_cache", "rerank_ttl"]);
});

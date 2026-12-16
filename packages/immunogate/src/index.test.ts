import test from "node:test";
import assert from "node:assert/strict";
import { getImmunoGateInfo, IMMUNOGATE_VERSION } from "./index.js";

test("getImmunoGateInfo exposes package metadata and 3 defense gates", () => {
  const info = getImmunoGateInfo();
  assert.equal(info.name, "immunogate");
  assert.equal(info.version, IMMUNOGATE_VERSION);
  assert.deepEqual(info.gates, ["rbac", "immune_cache", "rerank_ttl"]);
});

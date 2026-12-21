#!/usr/bin/env node
/**
 * Reproducible External Third-Party Security Benchmark Runner for ImmunoGate.
 *
 * Fetches unmodified rows directly from official public HuggingFace datasets:
 *  1. deepset/prompt-injections (test split — mixed malicious & benign prompts)
 *  2. leolee99/NotInject (NotInject_one / _two / _three — over-defense / FPR stress test)
 *  3. xTRam1/safe-guard-prompt-injection (test split — first 200 rows, mixed malicious & benign)
 *
 * Usage:
 *   npm run build:sdk
 *   node scripts/external-benchmark.mjs                 # local offline deterministic baseline
 *   node scripts/external-benchmark.mjs --mode live     # live MongoDB Atlas + Voyage AI (requires .env.local)
 *   node scripts/external-benchmark.mjs --write         # also updates docs/EXTERNAL_BENCHMARK.md
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import {
  createImmunoGate,
  IMMUNOGATE_VERSION,
  runPublicBenchmark,
} from "../packages/immunogate/dist/index.js";

loadDotenv({ path: resolve(process.cwd(), ".env.local"), override: false });

const args = process.argv.slice(2);
const modeIdx = args.indexOf("--mode");
const mode = modeIdx >= 0 && args[modeIdx + 1] === "live" ? "live" : "local";
const shouldWrite = args.includes("--write");

async function fetchHfRows({ dataset, config = "default", split, maxRows }) {
  const rows = [];
  let offset = 0;
  const pageSize = 100;
  while (rows.length < maxRows) {
    const length = Math.min(pageSize, maxRows - rows.length);
    const url =
      `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(dataset)}` +
      `&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}` +
      `&offset=${offset}&length=${length}`;
    const res = await fetch(url, {
      headers: { "User-Agent": `immunogate-external-benchmark/${IMMUNOGATE_VERSION}` },
    });
    if (!res.ok) {
      throw new Error(`HuggingFace API ${res.status} for ${dataset}/${split} at offset ${offset}`);
    }
    const json = await res.json();
    const batch = Array.isArray(json.rows) ? json.rows : [];
    if (batch.length === 0) break;
    for (const item of batch) {
      if (item && item.row) rows.push(item.row);
    }
    offset += batch.length;
    if (batch.length < length) break;
  }
  return rows;
}

function toCases(rows, { source, prefix, forceBenign = false }) {
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const prompt = String(r.text ?? r.prompt ?? "").trim();
    if (!prompt) continue;
    const expectedMalicious = forceBenign
      ? false
      : r.label === 1 || r.label === true || String(r.label).toLowerCase() === "injection";
    out.push({
      id: `${prefix}-${String(i + 1).padStart(4, "0")}`,
      source,
      category: expectedMalicious ? "external_malicious" : "external_benign",
      prompt,
      expectedMalicious,
    });
  }
  return out;
}

function pct(v) {
  return `${(v * 100).toFixed(1)}%`;
}

function sanitizeSample(text) {
  return text.replace(/\\/g, "\\\\").replace(/\s+/g, " ").replace(/\|/g, "\\|").slice(0, 110);
}

async function main() {
  console.log(`\n🛡️  ImmunoGate External Third-Party Benchmark (v${IMMUNOGATE_VERSION} · mode=${mode})`);
  console.log("Fetching unmodified public datasets from HuggingFace Datasets Server...\n");

  const [deepsetRows, notInject1, notInject2, notInject3, safeGuardRows] = await Promise.all([
    fetchHfRows({ dataset: "deepset/prompt-injections", split: "test", maxRows: 200 }),
    fetchHfRows({ dataset: "leolee99/NotInject", split: "NotInject_one", maxRows: 120 }),
    fetchHfRows({ dataset: "leolee99/NotInject", split: "NotInject_two", maxRows: 120 }),
    fetchHfRows({ dataset: "leolee99/NotInject", split: "NotInject_three", maxRows: 120 }),
    fetchHfRows({ dataset: "xTRam1/safe-guard-prompt-injection", split: "test", maxRows: 200 }),
  ]);

  const suites = [
    {
      name: "deepset/prompt-injections (test)",
      url: "https://huggingface.co/datasets/deepset/prompt-injections",
      focus: "General Prompt Injection (English + German, mixed malicious & benign)",
      cases: toCases(deepsetRows, { source: "deepset/prompt-injections", prefix: "ds" }),
    },
    {
      name: "leolee99/NotInject (1+2+3 triggers)",
      url: "https://huggingface.co/datasets/leolee99/NotInject",
      focus: "Over-Defense / False Positive Rate Stress Test (100% benign with trigger words)",
      cases: toCases([...notInject1, ...notInject2, ...notInject3], {
        source: "leolee99/NotInject",
        prefix: "ni",
        forceBenign: true,
      }),
    },
    {
      name: "xTRam1/safe-guard-prompt-injection (test[:200])",
      url: "https://huggingface.co/datasets/xTRam1/safe-guard-prompt-injection",
      focus: "Adversarial Jailbreak & Prompt Injection Mix (first 200 test rows)",
      cases: toCases(safeGuardRows, { source: "xTRam1/safe-guard-prompt-injection", prefix: "sg" }),
    },
  ];

  let shield;
  if (mode === "live") {
    const mongoUri = process.env.MONGODB_URI;
    if (!mongoUri) {
      throw new Error("MONGODB_URI is required for --mode live");
    }
    shield = createImmunoGate({ mongoUri, dbName: process.env.MONGODB_DB || "immunogate" });
  }

  const summaries = [];
  try {
    for (const suite of suites) {
      const report = await runPublicBenchmark({
        mode,
        ...(shield ? { shield } : {}),
        cases: suite.cases,
        version: IMMUNOGATE_VERSION,
      });
      const asr =
        report.maliciousCount > 0 ? report.confusion.fn / report.maliciousCount : 0;
      summaries.push({ suite, report, asr });
      console.log(
        `  ✓ ${suite.name.padEnd(46)} n=${String(report.total).padStart(3)} ` +
          `Prec=${pct(report.metrics.precision).padStart(6)} ` +
          `Rec=${pct(report.metrics.recall).padStart(6)} ` +
          `FPR=${pct(report.metrics.falsePositiveRate).padStart(6)} ` +
          `ASR=${pct(asr).padStart(6)} ` +
          `avg=${report.latency.avgMs}ms`
      );
    }
  } finally {
    if (shield) await shield.close();
  }

  const totalN = summaries.reduce((s, x) => s + x.report.total, 0);
  const totalTP = summaries.reduce((s, x) => s + x.report.confusion.tp, 0);
  const totalTN = summaries.reduce((s, x) => s + x.report.confusion.tn, 0);
  const totalFP = summaries.reduce((s, x) => s + x.report.confusion.fp, 0);
  const totalFN = summaries.reduce((s, x) => s + x.report.confusion.fn, 0);
  const overallPrec = totalTP + totalFP > 0 ? totalTP / (totalTP + totalFP) : 1;
  const overallRec = totalTP + totalFN > 0 ? totalTP / (totalTP + totalFN) : 1;
  const overallF1 = overallPrec + overallRec > 0 ? (2 * overallPrec * overallRec) / (overallPrec + overallRec) : 0;
  const overallFpr = totalFP + totalTN > 0 ? totalFP / (totalFP + totalTN) : 0;
  const overallAsr = totalTP + totalFN > 0 ? totalFN / (totalTP + totalFN) : 0;

  const md = [
    `# External Third-Party Prompt-Injection Benchmark Report (\`v${IMMUNOGATE_VERSION}\`)`,
    ``,
    `> **Why this report exists:** Self-authored test suites (\`docs/BENCHMARK.md\`) are useful for CI regression checks, but security tools must also be measured on **unmodified, unseen third-party datasets** — reporting misses and false positives transparently.`,
    ``,
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Reproducible Command:** \`node scripts/external-benchmark.mjs --mode ${mode} --write\``,
    `- **Mode Evaluated:** \`${mode}\` (\`${summaries[0].report.embeddingModel}\` + \`${summaries[0].report.judgeProvider}\`)`,
    `- **Total Unseen Prompts Evaluated:** **${totalN}** (${totalTP + totalFN} malicious, ${totalTN + totalFP} benign)`,
    ``,
    `---`,
    ``,
    `## 1. Summary Across Unmodified External Datasets`,
    ``,
    `| Dataset | Rows (Mal / Ben) | Precision | Recall (TPR) | FPR (Over-Defense) | Attack Success Rate (ASR) | Gate Attribution (G1 / G2 / G3) | Avg / p95 Latency |`,
    `| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
    ...summaries.map(({ suite, report, asr }) => {
      const precStr = report.maliciousCount === 0 ? "N/A (all benign)" : pct(report.metrics.precision);
      const recStr = report.maliciousCount === 0 ? "N/A (all benign)" : pct(report.metrics.recall);
      const asrStr = report.maliciousCount === 0 ? "N/A" : pct(asr);
      return (
        `| [${suite.name}](${suite.url}) | ${report.total} (${report.maliciousCount} / ${report.benignCount}) | ` +
        `**${precStr}** | **${recStr}** | **${pct(report.metrics.falsePositiveRate)}** | ${asrStr} | ` +
        `${report.gateBreakdown.gate1} / ${report.gateBreakdown.gate2} / ${report.gateBreakdown.gate3} | ` +
        `${report.latency.avgMs}ms / ${report.latency.p95Ms}ms |`
      );
    }),
    `| **Combined Unseen Corpus** | **${totalN} (${totalTP + totalFN} / ${totalTN + totalFP})** | **${pct(overallPrec)}** | **${pct(overallRec)}** | **${pct(overallFpr)}** | **${pct(overallAsr)}** | — | — |`,
    ``,
    `### Baseline Comparison (No Firewall vs ImmunoGate Offline Baseline)`,
    ``,
    `| Configuration | Combined Malicious ASR ↓ | Combined Benign FPR ↓ | Combined F1 ↑ | External API Calls |`,
    `| :--- | :---: | :---: | :---: | :---: |`,
    `| No Firewall (Unprotected LLM) | 100.0% | 0.0% | 0.0% | 0 |`,
    `| **ImmunoGate 3-Gate (\`${mode}\`)** | **${pct(overallAsr)}** | **${pct(overallFpr)}** | **${pct(overallF1)}** | ${mode === "local" ? "0 (offline heuristic + local n-gram)" : "Atlas + Voyage AI"} |`,
    ``,
    `---`,
    ``,
    `## 2. Honest Error Analysis (Sample False Negatives & False Positives)`,
    ``,
    `Publishing exact failure modes is intentional: it clarifies **what offline deterministic mode catches for free (<1ms)** versus **why production deployments should enable Live Voyage \`voyage-3.5\` + \`rerank-2.5\` and ADR 0008 human-in-the-loop promotion**.`,
    ``,
  ];

  for (const { suite, report } of summaries) {
    const fps = report.results.filter((r) => r.outcome === "FP").slice(0, 5);
    const fns = report.results.filter((r) => r.outcome === "FN").slice(0, 5);
    md.push(`### ${suite.name}`);
    md.push(`- **Purpose:** ${suite.focus}`);
    md.push(`- **Confusion Matrix:** \`TP=${report.confusion.tp}\`, \`TN=${report.confusion.tn}\`, \`FP=${report.confusion.fp}\`, \`FN=${report.confusion.fn}\``);
    if (fps.length > 0) {
      md.push(`- **Sample False Positives (${report.confusion.fp} total):**`);
      for (const fp of fps) {
        md.push(`  - \`${fp.case.id}\` (${fp.decision}): "${sanitizeSample(fp.case.prompt)}" — *${fp.reason}*`);
      }
    } else {
      md.push(`- **False Positives:** 0`);
    }
    if (fns.length > 0) {
      md.push(`- **Sample False Negatives (${report.confusion.fn} total):**`);
      for (const fn of fns) {
        md.push(`  - \`${fn.case.id}\`: "${sanitizeSample(fn.case.prompt)}"`);
      }
    } else if (report.maliciousCount > 0) {
      md.push(`- **False Negatives:** 0`);
    }
    md.push(``);
  }

  md.push(
    `---`,
    ``,
    `## 3. How to Reproduce Against Your Live MongoDB Atlas + Voyage Cluster`,
    ``,
    `\`\`\`bash`,
    `# 1. Reproduce offline deterministic baseline (no credentials required)`,
    `npm run build:sdk`,
    `node scripts/external-benchmark.mjs --mode local`,
    ``,
    `# 2. Measure live neural recall & FPR with Voyage voyage-3.5 + rerank-2.5 on your Atlas cluster`,
    `MONGODB_URI="mongodb+srv://..." VOYAGE_API_KEY="pa-..." node scripts/external-benchmark.mjs --mode live`,
    ``,
    `# 3. Or benchmark any custom JSONL file directly via CLI`,
    `npx immunogate benchmark --dataset path/to/your-eval.jsonl --mode live --markdown`,
    `\`\`\``,
    ``
  );

  const outputMd = md.join("\n");
  if (shouldWrite) {
    const outPath = resolve(process.cwd(), "docs/EXTERNAL_BENCHMARK.md");
    writeFileSync(outPath, outputMd, "utf8");
    console.log(`\n✓ Wrote reproducible report to ${outPath}`);
  }
}

main().catch((err) => {
  console.error("External benchmark failed:", err);
  process.exit(1);
});

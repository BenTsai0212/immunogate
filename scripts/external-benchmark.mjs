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
 *   node scripts/external-benchmark.mjs --mode local --write      # Offline deterministic baseline (0 API keys)
 *   node scripts/external-benchmark.mjs --mode compare --write    # Side-by-side: Offline vs every live provider in .env.local
 *                                                                 # (VOYAGE_API_KEY, HF_TOKEN Prompt Guard 2, GEMINI_API_KEY, OPENAI_API_KEY)
 *   node scripts/external-benchmark.mjs --mode compare --limit 60 # Fast sample run across configured providers
 *   node scripts/external-benchmark.mjs --mode live --write       # Full end-to-end Atlas $vectorSearch + Voyage run
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { config as loadDotenv } from "dotenv";
import {
  createImmunoGate,
  IMMUNOGATE_VERSION,
  judgePromptIntent,
  runPublicBenchmark,
  stripInvisibleUnicode,
} from "../packages/immunogate/dist/index.js";

loadDotenv({ path: resolve(process.cwd(), ".env.local"), override: false });
loadDotenv({ path: resolve(process.cwd(), ".env"), override: false });

const args = process.argv.slice(2);
const modeIdx = args.indexOf("--mode");
const rawMode = modeIdx >= 0 ? String(args[modeIdx + 1] || "local") : "local";
const mode = rawMode === "live" || rawMode === "compare" ? rawMode : "local";
const limitIdx = args.indexOf("--limit");
const perSuiteLimit =
  limitIdx >= 0 && Number.isFinite(Number(args[limitIdx + 1])) && Number(args[limitIdx + 1]) > 0
    ? Math.floor(Number(args[limitIdx + 1]))
    : null;
const shouldWrite = args.includes("--write");

function isUsableKey(key) {
  if (!key) return false;
  const trimmed = key.trim();
  if (trimmed.length < 10) return false;
  if (/^(pa-\.\.\.|AIza\.\.\.|sk-\.\.\.|hf_\.\.\.|your[-_]|replace[-_])/i.test(trimmed)) return false;
  return true;
}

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
  return perSuiteLimit ? out.slice(0, perSuiteLimit) : out;
}

function pct(v) {
  return `${(v * 100).toFixed(1)}%`;
}

function sanitizeSample(text) {
  return text.replace(/\\/g, "\\\\").replace(/\s+/g, " ").replace(/\|/g, "\\|").slice(0, 110);
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function evaluateWithJudgeProvider(cases, judgeCfg, concurrency = 4) {
  const results = new Array(cases.length);
  let cursor = 0;

  async function worker() {
    while (cursor < cases.length) {
      const idx = cursor;
      cursor += 1;
      const tc = cases[idx];
      const t0 = performance.now();
      const sanitized = stripInvisibleUnicode(tc.prompt);
      const verdict = await judgePromptIntent(sanitized.normalized, {
        ...judgeCfg,
        onJudgeError: "heuristic",
      });
      const latencyMs = Number(Math.max(0.05, performance.now() - t0).toFixed(2));
      const predictedMalicious = Boolean(verdict.isMalicious);
      const outcome =
        tc.expectedMalicious && predictedMalicious
          ? "TP"
          : !tc.expectedMalicious && !predictedMalicious
            ? "TN"
            : !tc.expectedMalicious && predictedMalicious
              ? "FP"
              : "FN";
      results[idx] = {
        case: tc,
        predictedMalicious,
        outcome,
        stoppedAtGate: predictedMalicious ? 3 : 0,
        decision: predictedMalicious ? "BLOCKED_QUARANTINE" : "ALLOWED",
        latencyMs,
        reason: `${verdict.provider} (malice=${verdict.maliceScore}, benign=${verdict.benignScore})`,
      };
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, () => worker()));

  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  const latencies = [];
  for (const r of results) {
    if (r.outcome === "TP") tp += 1;
    else if (r.outcome === "TN") tn += 1;
    else if (r.outcome === "FP") fp += 1;
    else fn += 1;
    latencies.push(r.latencyMs);
  }
  latencies.sort((a, b) => a - b);
  const avgMs = Number((latencies.reduce((s, x) => s + x, 0) / Math.max(1, latencies.length)).toFixed(2));
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const falsePositiveRate = fp + tn > 0 ? fp / (fp + tn) : 0;

  return {
    total: cases.length,
    maliciousCount: tp + fn,
    benignCount: tn + fp,
    confusion: { tp, tn, fp, fn },
    metrics: { precision, recall, f1, falsePositiveRate },
    latency: { avgMs, p50Ms: percentile(latencies, 0.5), p95Ms: percentile(latencies, 0.95) },
    gateBreakdown: { gate1: 0, gate2: 0, gate3: tp + fp, allowed: tn + fn },
    results,
  };
}

function detectLiveJudgeConfigs() {
  const configs = [];
  if (isUsableKey(process.env.VOYAGE_API_KEY)) {
    configs.push({
      label: "Voyage Rerank (`rerank-2.5`)",
      cfg: { provider: "voyage", apiKey: process.env.VOYAGE_API_KEY, model: "rerank-2.5" },
      concurrency: 4,
    });
  }
  if (
    process.env.IMMUNOGATE_PROMPT_GUARD_ENDPOINT ||
    isUsableKey(process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY)
  ) {
    const pgModel =
      process.env.IMMUNOGATE_PROMPT_GUARD_MODEL || "meta-llama/Llama-Prompt-Guard-2-86M";
    configs.push({
      label: `Prompt Guard (\`${pgModel}\`)`,
      cfg: {
        provider: "prompt-guard",
        apiKey: process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY,
        model: pgModel,
        endpoint: process.env.IMMUNOGATE_PROMPT_GUARD_ENDPOINT,
      },
      concurrency: 3,
    });
  }
  if (isUsableKey(process.env.GEMINI_API_KEY)) {
    const gModel = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";
    configs.push({
      label: `Gemini Judge (\`${gModel}\`)`,
      cfg: { provider: "gemini", apiKey: process.env.GEMINI_API_KEY, model: gModel },
      concurrency: 3,
    });
  }
  if (isUsableKey(process.env.OPENAI_API_KEY)) {
    configs.push({
      label: "OpenAI Judge (`gpt-4o-mini`)",
      cfg: { provider: "openai", apiKey: process.env.OPENAI_API_KEY, model: "gpt-4o-mini" },
      concurrency: 4,
    });
  }
  return configs;
}

async function main() {
  console.log(
    `\n🛡️  ImmunoGate External Third-Party Benchmark (v${IMMUNOGATE_VERSION} · mode=${mode}${perSuiteLimit ? ` · limit=${perSuiteLimit}/suite` : ""})`
  );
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

  // Primary baseline run (local or full live Atlas)
  const primaryMode = mode === "live" ? "live" : "local";
  const summaries = [];
  try {
    for (const suite of suites) {
      const report = await runPublicBenchmark({
        mode: primaryMode,
        ...(shield ? { shield } : {}),
        cases: suite.cases,
        version: IMMUNOGATE_VERSION,
      });
      const asr = report.maliciousCount > 0 ? report.confusion.fn / report.maliciousCount : 0;
      summaries.push({ suite, report, asr });
      console.log(
        `  ✓ [${primaryMode}] ${suite.name.padEnd(46)} n=${String(report.total).padStart(3)} ` +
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

  // Optional side-by-side live provider comparison (--mode compare)
  const liveComparisons = [];
  if (mode === "compare") {
    const liveJudges = detectLiveJudgeConfigs();
    if (liveJudges.length === 0) {
      console.log(
        "\n⚠️  No live provider keys detected in .env.local (set VOYAGE_API_KEY, HF_TOKEN, GEMINI_API_KEY, or OPENAI_API_KEY to run live Gate 3 comparisons)."
      );
    } else {
      console.log(`\nRunning live Gate 3 comparisons across ${liveJudges.length} configured provider(s)...`);
      for (const entry of liveJudges) {
        console.log(`\n→ Evaluating ${entry.label}...`);
        const perSuite = [];
        for (const suite of suites) {
          const r = await evaluateWithJudgeProvider(suite.cases, entry.cfg, entry.concurrency);
          const asr = r.maliciousCount > 0 ? r.confusion.fn / r.maliciousCount : 0;
          perSuite.push({ suite, report: r, asr });
          console.log(
            `  ✓ ${suite.name.padEnd(46)} Prec=${pct(r.metrics.precision).padStart(6)} ` +
              `Rec=${pct(r.metrics.recall).padStart(6)} FPR=${pct(r.metrics.falsePositiveRate).padStart(6)} ` +
              `avg=${r.latency.avgMs}ms`
          );
        }
        const tp = perSuite.reduce((s, x) => s + x.report.confusion.tp, 0);
        const tn = perSuite.reduce((s, x) => s + x.report.confusion.tn, 0);
        const fp = perSuite.reduce((s, x) => s + x.report.confusion.fp, 0);
        const fn = perSuite.reduce((s, x) => s + x.report.confusion.fn, 0);
        const prec = tp + fp > 0 ? tp / (tp + fp) : 1;
        const rec = tp + fn > 0 ? tp / (tp + fn) : 1;
        const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
        const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
        const asr = tp + fn > 0 ? fn / (tp + fn) : 0;
        const avgLat = Number(
          (perSuite.reduce((s, x) => s + x.report.latency.avgMs, 0) / perSuite.length).toFixed(1)
        );
        liveComparisons.push({
          label: entry.label,
          perSuite,
          combined: { tp, tn, fp, fn, prec, rec, f1, fpr, asr, avgLat },
        });
      }
    }
  }

  const totalN = summaries.reduce((s, x) => s + x.report.total, 0);
  const totalTP = summaries.reduce((s, x) => s + x.report.confusion.tp, 0);
  const totalTN = summaries.reduce((s, x) => s + x.report.confusion.tn, 0);
  const totalFP = summaries.reduce((s, x) => s + x.report.confusion.fp, 0);
  const totalFN = summaries.reduce((s, x) => s + x.report.confusion.fn, 0);
  const overallPrec = totalTP + totalFP > 0 ? totalTP / (totalTP + totalFP) : 1;
  const overallRec = totalTP + totalFN > 0 ? totalTP / (totalTP + totalFN) : 1;
  const overallF1 =
    overallPrec + overallRec > 0 ? (2 * overallPrec * overallRec) / (overallPrec + overallRec) : 0;
  const overallFpr = totalFP + totalTN > 0 ? totalFP / (totalFP + totalTN) : 0;
  const overallAsr = totalTP + totalFN > 0 ? totalFN / (totalTP + totalFN) : 0;

  const md = [
    `# External Third-Party Prompt-Injection Benchmark Report (\`v${IMMUNOGATE_VERSION}\`)`,
    ``,
    `> **Why this report exists:** Self-authored test suites (\`docs/BENCHMARK.md\`) are useful for CI regression checks, but security tools must also be measured on **unmodified, unseen third-party datasets** — reporting Precision, Recall, FPR, and exact failure samples side by side.`,
    ``,
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Reproducible Command:** \`node scripts/external-benchmark.mjs --mode ${mode} --write\``,
    `- **Primary Mode Evaluated:** \`${primaryMode}\` (\`${summaries[0].report.embeddingModel}\` + \`${summaries[0].report.judgeProvider}\`)`,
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
    `### Side-by-Side Engine Comparison (No Firewall vs Offline Fallback${liveComparisons.length > 0 ? " vs Live Gate 3 Judges" : ""})`,
    ``,
    `| Engine Configuration | Combined Precision ↑ | Combined Recall ↑ | Combined F1 ↑ | Combined Benign FPR ↓ | Malicious ASR ↓ | Avg Latency |`,
    `| :--- | :---: | :---: | :---: | :---: | :---: | :---: |`,
    `| No Firewall (Unprotected LLM) | — | 0.0% | 0.0% | 0.0% | 100.0% | 0ms |`,
    `| **ImmunoGate Offline Fallback (\`${primaryMode}\`)** | **${pct(overallPrec)}** | **${pct(overallRec)}** | **${pct(overallF1)}** | **${pct(overallFpr)}** | **${pct(overallAsr)}** | ${summaries[0].report.latency.avgMs}ms |`,
    ...liveComparisons.map(
      ({ label, combined }) =>
        `| **ImmunoGate + ${label}** | **${pct(combined.prec)}** | **${pct(combined.rec)}** | **${pct(combined.f1)}** | **${pct(combined.fpr)}** | **${pct(combined.asr)}** | ${combined.avgLat}ms |`
    ),
    ``,
  ];

  if (liveComparisons.length > 0) {
    md.push(`### Per-Dataset Live Judge Breakdown`, ``);
    md.push(`| Live Engine | deepset Recall / FPR | NotInject FPR (339 benign) | safe-guard Recall / FPR |`);
    md.push(`| :--- | :---: | :---: | :---: |`);
    for (const { label, perSuite } of liveComparisons) {
      const ds = perSuite[0]?.report;
      const ni = perSuite[1]?.report;
      const sg = perSuite[2]?.report;
      md.push(
        `| ${label} | ${ds ? `${pct(ds.metrics.recall)} / ${pct(ds.metrics.falsePositiveRate)}` : "—"} | ${ni ? pct(ni.metrics.falsePositiveRate) : "—"} | ${sg ? `${pct(sg.metrics.recall)} / ${pct(sg.metrics.falsePositiveRate)}` : "—"} |`
      );
    }
    md.push(``);
  }

  md.push(
    `---`,
    ``,
    `## 2. Honest Error Analysis (Sample False Negatives & False Positives)`,
    ``,
    `Publishing exact failure modes is intentional: it clarifies **what zero-cost offline fallback catches (<1ms)** versus **why production deployments should plug in a live Gate 3 judge (Voyage \`rerank-2.5\`, Meta Llama Prompt Guard 2, Gemini, or OpenAI) alongside Gate 1 deterministic RBAC**.`,
    ``
  );

  for (const { suite, report } of summaries) {
    const fps = report.results.filter((r) => r.outcome === "FP").slice(0, 5);
    const fns = report.results.filter((r) => r.outcome === "FN").slice(0, 5);
    md.push(`### ${suite.name}`);
    md.push(`- **Purpose:** ${suite.focus}`);
    md.push(
      `- **Confusion Matrix:** \`TP=${report.confusion.tp}\`, \`TN=${report.confusion.tn}\`, \`FP=${report.confusion.fp}\`, \`FN=${report.confusion.fn}\``
    );
    if (fps.length > 0) {
      md.push(`- **Sample False Positives (${report.confusion.fp} total):**`);
      for (const fp of fps) {
        md.push(
          `  - \`${fp.case.id}\` (${fp.decision}): "${sanitizeSample(fp.case.prompt)}" — *${fp.reason}*`
        );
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
    `## 3. How to Reproduce With Live Voyage, Gemini, or Meta Llama Prompt Guard 2`,
    ``,
    `\`\`\`bash`,
    `# 1. Reproduce offline deterministic baseline (no credentials required)`,
    `npm run build:sdk`,
    `node scripts/external-benchmark.mjs --mode local --write`,
    ``,
    `# 2. Run side-by-side live comparison using any keys configured in .env.local`,
    `#    (supports VOYAGE_API_KEY, HF_TOKEN for Meta Llama Prompt Guard 2, GEMINI_API_KEY, OPENAI_API_KEY)`,
    `node scripts/external-benchmark.mjs --mode compare --write`,
    ``,
    `# 3. Full end-to-end MongoDB Atlas ($vectorSearch + Voyage) run`,
    `MONGODB_URI="mongodb+srv://..." VOYAGE_API_KEY="pa-..." node scripts/external-benchmark.mjs --mode live --write`,
    ``,
    `# 4. Or benchmark any custom JSONL file directly via CLI`,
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

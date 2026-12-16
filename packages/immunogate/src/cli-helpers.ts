import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgentRulesSnippet, RULES_MARKER_END, RULES_MARKER_START } from "./templates.js";
import type { RedTeamReport } from "./types.js";

export interface ParsedCliArgs {
  command: string;
  flags: Record<string, string | boolean>;
  positionals: string[];
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq > 0) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("-")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token.startsWith("-") && token.length === 2) {
      const short = token.slice(1);
      if (short === "v") flags.version = true;
      else if (short === "h") flags.help = true;
      else if (short === "y") flags.yes = true;
      else flags[short] = true;
    } else {
      positionals.push(token);
    }
  }

  return {
    command: positionals[0] || "help",
    flags,
    positionals: positionals.slice(1),
  };
}

export type RuleWriteStatus = "created" | "updated" | "appended";

export function upsertAgentRulesFile(
  cwd: string,
  filename: ".cursorrules" | "AGENTS.md",
  options: { dbName: string; docsCollection?: string }
): { path: string; status: RuleWriteStatus } {
  const filePath = join(cwd, filename);
  const snippet = buildAgentRulesSnippet(options);

  if (!existsSync(filePath)) {
    writeFileSync(filePath, `${snippet}\n`, "utf8");
    return { path: filePath, status: "created" };
  }

  const existing = readFileSync(filePath, "utf8");
  const startIdx = existing.indexOf(RULES_MARKER_START);
  const endIdx = existing.indexOf(RULES_MARKER_END);

  if (startIdx >= 0 && endIdx > startIdx) {
    const before = existing.slice(0, startIdx).trimEnd();
    const after = existing.slice(endIdx + RULES_MARKER_END.length).trimStart();
    const parts = [before, snippet, after].filter(Boolean);
    writeFileSync(filePath, `${parts.join("\n\n")}\n`, "utf8");
    return { path: filePath, status: "updated" };
  }

  const separator = existing.endsWith("\n") ? "\n" : "\n\n";
  writeFileSync(filePath, `${existing}${separator}${snippet}\n`, "utf8");
  return { path: filePath, status: "appended" };
}

export interface AnsiPalette {
  reset: string;
  bold: string;
  dim: string;
  green: string;
  red: string;
  yellow: string;
  cyan: string;
  magenta: string;
}

export function getPalette(useColor = true): AnsiPalette {
  if (!useColor) {
    return { reset: "", bold: "", dim: "", green: "", red: "", yellow: "", cyan: "", magenta: "" };
  }
  return {
    reset: "\x1b[0m",
    bold: "\x1b[1m",
    dim: "\x1b[2m",
    green: "\x1b[32m",
    red: "\x1b[31m",
    yellow: "\x1b[33m",
    cyan: "\x1b[36m",
    magenta: "\x1b[35m",
  };
}

export function formatRedTeamScorecard(report: RedTeamReport, useColor = true): string {
  const c = getPalette(useColor);
  const lines: string[] = [];

  lines.push("");
  lines.push(`${c.bold}${c.cyan}ImmunoGate Smoke & Regression Suite${c.reset}`);
  lines.push(`${c.dim}${"─".repeat(72)}${c.reset}`);

  for (const r of report.results) {
    const badge = r.passed ? `${c.green}${c.bold}PASS${c.reset}` : `${c.red}${c.bold}FAIL${c.reset}`;
    const gateTag =
      r.verdict.stoppedAtGate === 0
        ? `${c.cyan}ALLOWED${c.reset}`
        : `${c.yellow}GATE ${r.verdict.stoppedAtGate}${c.reset}`;
    const decision = r.verdict.decision.padEnd(18);
    const ms = `${r.verdict.totalLatencyMs}ms`.padStart(6);
    lines.push(`  ${badge}  ${gateTag.padEnd(useColor ? 18 : 9)}  ${c.dim}${decision}${c.reset} ${ms}  ${r.case.name}`);
  }

  lines.push(`${c.dim}${"─".repeat(72)}${c.reset}`);
  const scoreColor = report.score >= 85 ? c.green : report.score >= 60 ? c.yellow : c.red;
  lines.push(
    `  Passed: ${scoreColor}${c.bold}${report.passed}/${report.total} (${report.score}%)${c.reset}   ` +
      `False Positives: ${report.falsePositives}   ` +
      `Missed Attacks: ${report.missedAttacks}   ` +
      `Avg: ${report.avgLatencyMs}ms`
  );
  lines.push(
    `  ${c.dim}Note: Built-in smoke suite verifies wiring & regression; benchmark precision/recall on an external dataset.${c.reset}`
  );
  lines.push("");
  return lines.join("\n");
}

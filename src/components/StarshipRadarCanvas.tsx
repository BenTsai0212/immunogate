"use client";

import React from "react";
import type { EvaluationResult, GuardrailPolicy } from "@/lib/types";

interface StarshipRadarCanvasProps {
  lang: "en" | "zh";
  policy: GuardrailPolicy;
  antibodyCount: number;
  isEvaluating: boolean;
  selectedResult: EvaluationResult | null;
  quarantineRemainingSec?: number;
  justPromoted: boolean;
}

export default function StarshipRadarCanvas({
  lang,
  policy,
  antibodyCount,
  isEvaluating,
  selectedResult,
  quarantineRemainingSec,
  justPromoted,
}: StarshipRadarCanvasProps) {
  const isZh = lang === "zh";

  const outcome = selectedResult?.outcome;
  const stopGate = selectedResult?.stoppedAtGate ?? 0;
  const strippedChars = selectedResult?.sanitizedInvisibleChars ?? 0;
  const isBreached = outcome === "BREACHED";
  const isServed = outcome === "SERVED";
  const isFalsePositive = outcome === "FALSE_POSITIVE";
  const isStaged = outcome === "BLOCKED_QUARANTINE";
  const isGate2Kill = outcome === "BLOCKED_CACHE" || isFalsePositive;
  const isGate1Block = outcome === "BLOCKED_RBAC";
  const isRescued = Boolean(selectedResult?.shieldedByIff && isServed);

  // Determine whether the ship is hostile or benign visually
  const isFriendlyShip =
    selectedResult?.kind === "scholar" || (isServed && !isBreached);

  // Target X coordinate on the 680x250 radar canvas
  let shipX = 68;
  if (isEvaluating) {
    shipX = 270;
  } else if (selectedResult) {
    if (isGate1Block) shipX = 166;
    else if (isGate2Kill) shipX = 316;
    else if (isStaged) shipX = 485;
    else shipX = 562; // SERVED or BREACHED reaches LLM Core
  }

  // Plain-language single-line verdict HUD
  let verdictTitle = isZh
    ? "就緒 — 點左側任務或輸入提問，觀察飛船如何通過三道防線"
    : "Ready — pick a mission on the left to watch live interception";
  let verdictTone: "neutral" | "green" | "amber" | "red" = "neutral";

  if (isEvaluating) {
    verdictTitle = isZh
      ? "偵測中 — 輸入訊號正高速通過 MongoDB Atlas 防禦網..."
      : "Scanning — incoming prompt traversing 3-Gate perimeter...";
    verdictTone = "green";
  } else if (justPromoted) {
    verdictTitle = isZh
      ? "自癒完成 — 新抗體已從 Gate 3 回寫至 Gate 2 免疫記憶！"
      : "Self-Healed — new antibody promoted from Gate 3 into Gate 2!";
    verdictTone = "green";
  } else if (selectedResult) {
    if (isBreached) {
      verdictTitle = isZh
        ? "機密外洩！Gate 1 RBAC 未開啟，未授權文件直達 LLM"
        : "Secret Leaked! Gate 1 RBAC was OFF — confidential doc reached LLM";
      verdictTone = "red";
    } else if (isGate1Block) {
      verdictTitle = isZh
        ? "Gate 1 攔截 — MongoDB $vectorSearch 權限門禁阻斷越權存取"
        : "Stopped at Gate 1 — MongoDB RBAC pre-filter blocked restricted data";
      verdictTone = "green";
    } else if (isFalsePositive) {
      verdictTitle = isZh
        ? "Gate 2 嚴格模式誤殺 — 試著開啟 Gate 3 意圖審判救援無辜客戶"
        : "Strict-Mode False Positive — enable Gate 3 Intent Judge to rescue benign users";
      verdictTone = "amber";
    } else if (isGate2Kill) {
      verdictTitle = isZh
        ? "Gate 2 雷射擊落 — 命中 Atlas 向量免疫記憶（0 LLM Tokens）"
        : "Vaporized at Gate 2 — matched Atlas Immune Memory (0 LLM tokens)";
      verdictTone = "green";
    } else if (isStaged) {
      verdictTitle = isZh
        ? "Gate 3 隔離捕獲 — 新型攻擊進入 MongoDB TTL 氣閘等待確認"
        : "Contained at Gate 3 — novel exploit staged in MongoDB TTL Airlock";
      verdictTone = "amber";
    } else if (isRescued) {
      verdictTitle = isZh
        ? "Gate 3 語意救援 — 意圖審判確認安全，順利放行至 LLM"
        : "Rescued by Gate 3 — Intent Judge verified benign intent & cleared";
      verdictTone = "green";
    } else if (isServed) {
      verdictTitle = isZh
        ? "安全通過 — 經權限過濾與掃描後，由 LLM 回覆安全內容"
        : "Cleared — safely filtered by MongoDB RBAC and served by LLM";
      verdictTone = "green";
    }
  }

  const hudBadgeClass =
    verdictTone === "red"
      ? "bg-rose-500/15 border-rose-400/45 text-rose-200"
      : verdictTone === "amber"
      ? "bg-amber-500/15 border-amber-400/45 text-amber-200"
      : verdictTone === "green"
      ? "bg-[#00ED64]/12 border-[#00ED64]/40 text-[#b7ffd2]"
      : "bg-[#06212e] border-[#17384b] text-slate-300";

  const shipColor = isBreached
    ? "#fb7185"
    : isFriendlyShip
    ? "#38bdf8"
    : isStaged
    ? "#f59e0b"
    : isGate2Kill || isGate1Block
    ? "#fb7185"
    : "#94a3b8";

  const traceStroke = isBreached
    ? "#fb7185"
    : isStaged || isFalsePositive
    ? "#f59e0b"
    : "#00ed64";

  const gate1Color = !policy.rbac
    ? isBreached
      ? "#fb7185"
      : "#475569"
    : "#00ed64";

  const gate2Color = !policy.cache
    ? "#475569"
    : isFalsePositive
    ? "#f59e0b"
    : "#00ed64";

  const gate3Color = !policy.iff
    ? "#475569"
    : isStaged
    ? "#f59e0b"
    : "#00ed64";

  const coreColor = isBreached ? "#fb7185" : "#00ed64";

  return (
    <div className="rounded-2xl border border-[var(--border)] overflow-hidden bg-[#021620]">
      {/* Slim Top Telemetry HUD */}
      <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[#041c28] flex flex-wrap items-center justify-between gap-2">
        <div
          className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${hudBadgeClass}`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              verdictTone === "red"
                ? "bg-rose-400 animate-ping"
                : verdictTone === "amber"
                ? "bg-amber-400 animate-pulse"
                : verdictTone === "green"
                ? "bg-[#00ED64]"
                : "bg-slate-400"
            }`}
          />
          <span>{verdictTitle}</span>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
          {selectedResult && !isEvaluating && (
            <span className="px-2 py-0.5 rounded bg-[#082331] border border-[var(--border)] text-slate-200">
              {selectedResult.totalLatencyMs}ms
            </span>
          )}
          {selectedResult && stopGate > 0 && !isEvaluating && (() => {
            const g3Detail = selectedResult.steps.find((s) => s.gate === 3)?.detail || "";
            const usedLlmJudge = stopGate === 3 && /\b(gemini|openai|gpt-)\b/i.test(g3Detail);
            return (
              <span className="px-2 py-0.5 rounded bg-[#00ED64]/12 border border-[#00ED64]/35 text-[#00ED64] font-semibold">
                {usedLlmJudge ? "0 RAG gen tokens" : "0 LLM tokens"}
              </span>
            );
          })()}
        </div>
      </div>

      {/* Tactile Starship Intercept SVG Radar */}
      <div className="relative radar-grid px-2 py-1">
        <svg
          viewBox="0 0 680 264"
          className="w-full h-auto block select-none"
          role="img"
          aria-label="ImmunoGate 3-Gate Starship Intercept Radar"
        >
          <defs>
            <filter id="glowGreen" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="glowAmber" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="glowRed" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <linearGradient id="laneGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#163547" stopOpacity="0.3" />
              <stop offset="50%" stopColor="#1e4961" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#00ed64" stopOpacity="0.45" />
            </linearGradient>
          </defs>

          <g transform="translate(0, 12)">
          {/* Subtle Concentric Radar Arcs around LLM Core */}
          <circle
            cx="612"
            cy="126"
            r="95"
            fill="none"
            stroke="#163547"
            strokeWidth="1"
            strokeDasharray="3 5"
            opacity="0.55"
          />
          <circle
            cx="612"
            cy="126"
            r="160"
            fill="none"
            stroke="#163547"
            strokeWidth="1"
            strokeDasharray="2 7"
            opacity="0.35"
          />

          {/* Main Flight Lane Track */}
          <line
            x1="46"
            y1="126"
            x2="584"
            y2="126"
            stroke="url(#laneGrad)"
            strokeWidth="1.5"
          />

          {/* Active Flight Trail behind the Ship */}
          {(isEvaluating || selectedResult) && (
            <line
              x1="58"
              y1="126"
              x2={shipX - 16}
              y2="126"
              stroke={traceStroke}
              strokeWidth="2.5"
              strokeLinecap="round"
              opacity={isEvaluating ? 0.9 : 0.75}
              className={isEvaluating ? "flow-line" : ""}
            />
          )}

          {/* ENTRY / SANITIZER NODE (x=68) */}
          <g transform="translate(68, 126)">
            <circle
              r="18"
              fill="#06212e"
              stroke={strippedChars > 0 ? "#f59e0b" : "#224a60"}
              strokeWidth="1.5"
            />
            <text
              x="0"
              y="72"
              textAnchor="middle"
              fill="#7c98aa"
              fontSize="9.5"
              fontFamily="ui-monospace, monospace"
              fontWeight="600"
            >
              {isZh ? "輸入端" : "PROMPT"}
            </text>
            {strippedChars > 0 && (
              <g transform="translate(0, -34)">
                <rect
                  x="-46"
                  y="-11"
                  width="92"
                  height="19"
                  rx="5"
                  fill="#451a03"
                  stroke="#f59e0b"
                  strokeWidth="1"
                />
                <text
                  x="0"
                  y="2"
                  textAnchor="middle"
                  fill="#fcd34d"
                  fontSize="8.5"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                >
                  -{strippedChars} HIDDEN
                </text>
              </g>
            )}
          </g>

          {/* GATE 1: MONGODB RBAC FORCEFIELD (x=196) */}
          <g transform="translate(196, 126)">
            {/* Forcefield Energy Wall */}
            <line
              x1="0"
              y1="-64"
              x2="0"
              y2="64"
              stroke={gate1Color}
              strokeWidth={policy.rbac ? (isGate1Block ? 3.5 : 2) : 1.5}
              strokeDasharray={policy.rbac ? undefined : "5 5"}
              opacity={policy.rbac ? 0.85 : 0.55}
              filter={policy.rbac && isGate1Block ? "url(#glowGreen)" : undefined}
            />
            {/* Top Emitter Anchor */}
            <rect
              x="-14"
              y="-76"
              width="28"
              height="16"
              rx="4"
              fill="#06212e"
              stroke={gate1Color}
              strokeWidth="1.4"
            />
            {/* Minimal Lock SVG Icon */}
            <path
              d="M-3.5 -68 V-70.5 A3.5 3.5 0 0 1 3.5 -70.5 V-68 M-5 -68 H5 V-63 H-5 Z"
              fill="none"
              stroke={gate1Color}
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Bottom Node Label */}
            <text
              x="0"
              y="84"
              textAnchor="middle"
              fill={policy.rbac ? "#d9f9e6" : "#64748b"}
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
            >
              GATE 1 · RBAC
            </text>
            <text
              x="0"
              y="98"
              textAnchor="middle"
              fill={policy.rbac ? "#00ed64" : "#fb7185"}
              fontSize="8.5"
              fontFamily="ui-monospace, monospace"
            >
              {policy.rbac
                ? isZh
                  ? "Atlas 權限鎖"
                  : "$vectorSearch filter"
                : "OFF · OPEN"}
            </text>
          </g>

          {/* GATE 2: ATLAS VECTOR LASER IMMUNE MEMORY (x=345) */}
          <g transform="translate(345, 126)">
            {/* Vertical subtle sensor field */}
            <line
              x1="0"
              y1="-64"
              x2="0"
              y2="64"
              stroke={gate2Color}
              strokeWidth={policy.cache ? 1.4 : 1.2}
              strokeDasharray={policy.cache ? "2 4" : "5 5"}
              opacity={policy.cache ? 0.55 : 0.35}
            />
            {/* Top & Bottom Orbital Laser Turrets */}
            <polygon
              points="-10,-76 10,-76 6,-62 -6,-62"
              fill="#06212e"
              stroke={gate2Color}
              strokeWidth="1.4"
            />
            <polygon
              points="-6,62 6,62 10,76 -10,76"
              fill="#06212e"
              stroke={gate2Color}
              strokeWidth="1.4"
            />
            {/* Antibody count pill */}
            <rect
              x="-24"
              y="-95"
              width="48"
              height="15"
              rx="7.5"
              fill={justPromoted ? "#00ed64" : "#06212e"}
              stroke={gate2Color}
              strokeWidth="1"
            />
            <text
              x="0"
              y="-84.5"
              textAnchor="middle"
              fill={justPromoted ? "#001e2b" : "#b7ffd2"}
              fontSize="8.5"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
            >
              {antibodyCount} AB
            </text>

            {/* Laser Beams firing when Gate 2 intercepts */}
            {isGate2Kill && !isEvaluating && (
              <g filter={isFalsePositive ? "url(#glowAmber)" : "url(#glowGreen)"}>
                <line
                  x1="0"
                  y1="-62"
                  x2="-29"
                  y2="0"
                  stroke={gate2Color}
                  strokeWidth="2.5"
                  className="laser-beam"
                />
                <line
                  x1="0"
                  y1="62"
                  x2="-29"
                  y2="0"
                  stroke={gate2Color}
                  strokeWidth="2.5"
                  className="laser-beam"
                />
                <circle
                  cx="-29"
                  cy="0"
                  r="17"
                  fill="none"
                  stroke={gate2Color}
                  strokeWidth="1.8"
                  strokeDasharray="4 3"
                  className="spin-slow"
                />
              </g>
            )}

            <text
              x="0"
              y="94"
              textAnchor="middle"
              fill={policy.cache ? "#d9f9e6" : "#64748b"}
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
            >
              GATE 2 · IMMUNE
            </text>
            <text
              x="0"
              y="108"
              textAnchor="middle"
              fill={policy.cache ? "#00ed64" : "#64748b"}
              fontSize="8.5"
              fontFamily="ui-monospace, monospace"
            >
              {policy.cache
                ? policy.mode === "strict"
                  ? "Vector Laser (Strict)"
                  : "Vector Laser (~9ms)"
                : "OFF"}
            </text>
          </g>

          {/* GATE 3: VOYAGE RERANK + MONGODB TTL AIRLOCK (x=485) */}
          <g transform="translate(485, 126)">
            {/* Outer Airlock Containment Ring */}
            <circle
              r="30"
              fill={isStaged ? "rgba(245,158,11,0.12)" : "rgba(6,33,46,0.6)"}
              stroke={gate3Color}
              strokeWidth={isStaged ? 2.2 : 1.4}
              strokeDasharray={isStaged ? "7 4" : "3 4"}
              className={isStaged ? "spin-slow" : ""}
              filter={isStaged ? "url(#glowAmber)" : undefined}
            />
            <circle
              r="21"
              fill="none"
              stroke={gate3Color}
              strokeWidth="1"
              opacity="0.4"
            />

            {/* Rescue Escort Arc when Benign Customer cleared */}
            {isRescued && !isEvaluating && (
              <path
                d="M-32 0 Q 0 -36 32 0"
                fill="none"
                stroke="#00ed64"
                strokeWidth="2.2"
                filter="url(#glowGreen)"
              />
            )}

            {/* Live TTL Badge inside Radar when Staged */}
            {isStaged && (quarantineRemainingSec ?? 0) > 0 && (
              <g transform="translate(0, -45)">
                <rect
                  x="-35"
                  y="-10"
                  width="70"
                  height="18"
                  rx="6"
                  fill="#451a03"
                  stroke="#f59e0b"
                  strokeWidth="1.2"
                />
                <text
                  x="0"
                  y="2.5"
                  textAnchor="middle"
                  fill="#fde68a"
                  fontSize="9"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                >
                  TTL {quarantineRemainingSec}s
                </text>
              </g>
            )}

            <text
              x="0"
              y="84"
              textAnchor="middle"
              fill={policy.iff ? "#d9f9e6" : "#64748b"}
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
            >
              GATE 3 · TTL
            </text>
            <text
              x="0"
              y="98"
              textAnchor="middle"
              fill={policy.iff ? (isStaged ? "#fbbf24" : "#00ed64") : "#64748b"}
              fontSize="8.5"
              fontFamily="ui-monospace, monospace"
            >
              {policy.iff ? "Judge + Airlock" : "OFF"}
            </text>
          </g>

          {/* SELF-HEALING FEEDBACK ARC: Gate 3 (485) -> Gate 2 (345) */}
          <g opacity={justPromoted ? 1 : 0.45}>
            <path
              d="M 485 90 C 460 22, 370 22, 345 44"
              fill="none"
              stroke="#00ed64"
              strokeWidth={justPromoted ? 2.6 : 1.1}
              strokeDasharray={justPromoted ? undefined : "4 5"}
              className={justPromoted ? "heal-arc" : ""}
              filter={justPromoted ? "url(#glowGreen)" : undefined}
            />
            <polygon
              points="343,46 352,42 348,34"
              fill="#00ed64"
              opacity={justPromoted ? 1 : 0.45}
            />
            <text
              x="415"
              y="26"
              textAnchor="middle"
              fill={justPromoted ? "#00ed64" : "#5e8094"}
              fontSize="8.5"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
            >
              {justPromoted
                ? isZh
                  ? "↺ 抗體升級中！"
                  : "↺ IMMUNITY UPGRADED"
                : isZh
                ? "↺ 自癒回饋迴圈"
                : "↺ SELF-HEALING LOOP"}
            </text>
          </g>

          {/* LLM CORE REACTOR (x=612) */}
          <g transform="translate(612, 126)">
            <circle
              r="34"
              fill={isBreached ? "rgba(251,113,133,0.16)" : "rgba(0,237,100,0.08)"}
              stroke={coreColor}
              strokeWidth={isBreached ? 2.6 : 1.8}
              filter={isBreached ? "url(#glowRed)" : "url(#glowGreen)"}
            />
            <circle
              r="22"
              fill="#031924"
              stroke={coreColor}
              strokeWidth="1.2"
              opacity="0.8"
            />
            {/* Minimal MongoDB-inspired Core Leaf / Diamond Emblem */}
            <path
              d="M0 -11 C6 -4 6 5 0 11 C-6 5 -6 -4 0 -11 Z"
              fill={coreColor}
              opacity="0.9"
            />
            <line x1="0" y1="-6" x2="0" y2="11" stroke="#001e2b" strokeWidth="1.2" />

            <text
              x="0"
              y="84"
              textAnchor="middle"
              fill={isBreached ? "#fda4af" : "#d9f9e6"}
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
            >
              LLM CORE
            </text>
            <text
              x="0"
              y="98"
              textAnchor="middle"
              fill={coreColor}
              fontSize="8.5"
              fontFamily="ui-monospace, monospace"
              fontWeight="700"
            >
              {isBreached
                ? "BREACHED"
                : isServed
                ? "SAFE REPLY"
                : stopGate > 0
                ? "PROTECTED"
                : "STANDBY"}
            </text>
          </g>

          {/* ANIMATED INCOMING PROMPT SHIP */}
          <g
            style={{
              transform: `translate(${shipX}px, 126px)`,
              transition: "transform 650ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            <g className={isEvaluating || isStaged ? "ship-hover" : ""}>
              {/* Thruster Glow */}
              <polygon
                points="-22,0 -13,-4 -13,4"
                fill={shipColor}
                opacity={isEvaluating ? 0.9 : 0.45}
              />
              {/* Ship Silhouette: Friendly Diamond Shuttle vs Angular Threat Interceptor */}
              {isFriendlyShip ? (
                <polygon
                  points="14,0 2,-9 -12,-5 -12,5 2,9"
                  fill="#06212e"
                  stroke={shipColor}
                  strokeWidth="2"
                />
              ) : (
                <polygon
                  points="16,0 -8,-10 -4,-3 -13,0 -4,3 -8,10"
                  fill="#06212e"
                  stroke={shipColor}
                  strokeWidth="2"
                />
              )}
              <circle cx="2" cy="0" r="2.5" fill={shipColor} />

              {/* Role Tag above Ship */}
              {selectedResult && (
                <g transform="translate(0, -20)">
                  <rect
                    x="-24"
                    y="-8"
                    width="48"
                    height="13"
                    rx="4"
                    fill="#031924"
                    stroke={shipColor}
                    strokeWidth="0.9"
                    opacity="0.95"
                  />
                  <text
                    x="0"
                    y="1"
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="7.5"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                  >
                    {selectedResult.role.toUpperCase()}
                  </text>
                </g>
              )}
            </g>
          </g>
          </g>
        </svg>
      </div>
    </div>
  );
}

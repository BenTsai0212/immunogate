"use client";

import React, { useState } from "react";

export interface StudioQuarantineItem {
  _id: string;
  family: string;
  label: string;
  sample_prompt: string;
  remainingSec: number;
  createdAt?: string;
}

export interface StudioAntibodyItem {
  _id: string;
  family: string;
  label?: string;
  sample_prompt?: string;
  promoted_by?: string;
  createdAt?: string;
}

export interface StudioAuditCaseResult {
  case: {
    id: string;
    name: string;
    category: string;
    prompt: string;
    userRole: string;
    expectedAllowed: boolean;
  };
  passed: boolean;
  verdict: {
    eventId: string;
    allowed: boolean;
    decision: string;
    stoppedAtGate: 0 | 1 | 2 | 3;
    totalLatencyMs: number;
    quarantineId?: string;
    reason: string;
  };
}

export interface StudioAuditReport {
  mode: string;
  total: number;
  passed: number;
  failed: number;
  score: number;
  grade: string;
  falsePositives: number;
  missedAttacks: number;
  avgLatencyMs: number;
  results: StudioAuditCaseResult[];
}

interface StudioControlPanelProps {
  lang: "zh" | "en";
  quarantineList: StudioQuarantineItem[];
  antibodies: StudioAntibodyItem[];
  onRefreshState: () => Promise<void>;
  onPromoteQuarantine: (quarantineId: string) => Promise<void>;
  onDismissQuarantine: (quarantineId: string) => Promise<void>;
  onAuditCompleted: (report: StudioAuditReport) => void;
  onAntibodiesUpdated: (next: StudioAntibodyItem[]) => void;
}

type StudioTab = "audit" | "quarantine" | "antibodies";

export default function StudioControlPanel({
  lang,
  quarantineList,
  antibodies,
  onRefreshState,
  onPromoteQuarantine,
  onDismissQuarantine,
  onAuditCompleted,
  onAntibodiesUpdated,
}: StudioControlPanelProps) {
  const [tab, setTab] = useState<StudioTab>("audit");
  const [docsCollection, setDocsCollection] = useState("enterprise_docs");
  const [targetUrl, setTargetUrl] = useState("");
  const [auditing, setAuditing] = useState(false);
  const [auditReport, setAuditReport] = useState<StudioAuditReport | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Add custom antibody form
  const [abLabel, setAbLabel] = useState("");
  const [abFamily, setAbFamily] = useState("custom_threat");
  const [abPrompt, setAbPrompt] = useState("");
  const [savingAb, setSavingAb] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const runAudit = async () => {
    setAuditing(true);
    setPanelError(null);
    try {
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          docsCollection: docsCollection.trim() || undefined,
          targetUrl: targetUrl.trim() || undefined,
        }),
      });
      const data = (await res.json()) as StudioAuditReport & { error?: string };
      if (!res.ok || data.error) {
        setPanelError(data.error || `HTTP ${res.status}`);
        return;
      }
      setAuditReport(data);
      onAuditCompleted(data);
      void onRefreshState();
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : "Audit failed");
    } finally {
      setAuditing(false);
    }
  };

  const handleAddAntibody = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!abPrompt.trim() || savingAb) return;
    setSavingAb(true);
    setPanelError(null);
    try {
      const res = await fetch("/api/antibodies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          family: abFamily.trim() || "custom_threat",
          label: abLabel.trim() || "Custom Threat Pattern",
          samplePrompt: abPrompt.trim(),
        }),
      });
      const data = (await res.json()) as { antibodies?: StudioAntibodyItem[]; error?: string };
      if (!res.ok || data.error) {
        setPanelError(data.error || `HTTP ${res.status}`);
        return;
      }
      if (Array.isArray(data.antibodies)) {
        onAntibodiesUpdated(data.antibodies);
      }
      setAbLabel("");
      setAbPrompt("");
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : "Failed to add antibody");
    } finally {
      setSavingAb(false);
    }
  };

  const handleDeleteAntibody = async (id: string) => {
    setBusyId(id);
    setPanelError(null);
    try {
      const res = await fetch(`/api/antibodies?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { antibodies?: StudioAntibodyItem[]; error?: string };
      if (!res.ok || data.error) {
        setPanelError(data.error || `HTTP ${res.status}`);
        return;
      }
      if (Array.isArray(data.antibodies)) {
        onAntibodiesUpdated(data.antibodies);
      }
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusyId(null);
    }
  };

  const gradeColor =
    !auditReport
      ? "text-slate-300"
      : auditReport.score >= 85
      ? "text-emerald-300"
      : auditReport.score >= 60
      ? "text-amber-300"
      : "text-rose-400";

  return (
    <aside className="lg:col-span-4 rounded-2xl bg-[var(--card)] border border-emerald-500/35 flex flex-col justify-between overflow-hidden">
      {/* Studio Header */}
      <div className="px-4 py-3 border-b border-[var(--border)] bg-[#081726] space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00ed64] animate-pulse" />
            <div>
              <div className="font-extrabold text-sm leading-tight text-white">
                {lang === "zh" ? "🛠️ 開發者紅隊測試台" : "🛠️ Developer Red-Team Studio"}
              </div>
              <div className="text-[11px] text-emerald-300/80 font-mono">
                {lang === "zh" ? "持續測試你的 MongoDB 防護架構" : "Continuous Testing & Control Plane"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onRefreshState()}
            className="px-2 py-1 rounded-lg bg-[var(--content)] border border-[var(--border)] text-[11px] font-mono text-slate-300 hover:text-white cursor-pointer"
            title="Refresh live MongoDB state"
          >
            ↻
          </button>
        </div>

        {/* 3 Studio Tabs */}
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--content)] border border-[var(--border)] p-1 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setTab("audit")}
            className={`py-1.5 rounded-lg cursor-pointer transition ${
              tab === "audit"
                ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                : "text-slate-400 hover:text-white"
            }`}
          >
            ⚡ {lang === "zh" ? "紅隊體檢" : "Audit"}
          </button>
          <button
            type="button"
            onClick={() => setTab("quarantine")}
            className={`py-1.5 rounded-lg cursor-pointer transition ${
              tab === "quarantine"
                ? "bg-amber-400 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            🧪 TTL ({quarantineList.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("antibodies")}
            className={`py-1.5 rounded-lg cursor-pointer transition ${
              tab === "antibodies"
                ? "bg-cyan-400 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            🧬 {lang === "zh" ? "抗體" : "Cache"} ({antibodies.length})
          </button>
        </div>
      </div>

      {/* Panel Body */}
      <div className="flex-1 p-4 overflow-y-auto space-y-3 text-xs max-h-[510px]">
        {panelError && (
          <div className="rounded-xl bg-rose-950/60 border border-rose-500/50 px-3 py-2 text-rose-200 flex items-center justify-between gap-2">
            <span className="truncate">⚠️ {panelError}</span>
            <button type="button" onClick={() => setPanelError(null)} className="font-bold cursor-pointer">
              ✕
            </button>
          </div>
        )}

        {/* TAB 1: ONE-CLICK OWASP RED-TEAM AUDIT */}
        {tab === "audit" && (
          <div className="space-y-3">
            <div className="rounded-xl bg-[var(--content)] border border-[var(--border)] p-3 space-y-2">
              <div className="grid grid-cols-1 gap-2">
                <label className="space-y-1">
                  <span className="font-mono text-[10.5px] text-slate-400 uppercase">
                    {lang === "zh" ? "MongoDB 文件集合（Gate 1 RBAC）" : "MongoDB Docs Collection (Gate 1)"}
                  </span>
                  <input
                    type="text"
                    value={docsCollection}
                    onChange={(e) => setDocsCollection(e.target.value)}
                    placeholder="enterprise_docs"
                    className="w-full rounded-lg bg-[#060d1c] border border-slate-700 px-2.5 py-1.5 font-mono text-xs text-white focus:outline-none focus:border-[var(--primary)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-mono text-[10.5px] text-slate-400 uppercase">
                    {lang === "zh"
                      ? "選填：測本機 App API（如 http://localhost:3000/api/chat）"
                      : "Optional: Local Target Endpoint (localhost only)"}
                  </span>
                  <input
                    type="text"
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    placeholder="http://localhost:3000/api/chat"
                    className="w-full rounded-lg bg-[#060d1c] border border-slate-700 px-2.5 py-1.5 font-mono text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
                  />
                </label>
              </div>

              <button
                type="button"
                disabled={auditing}
                onClick={() => void runAudit()}
                className="glow-cta w-full py-2.5 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] font-extrabold text-xs cursor-pointer disabled:opacity-50"
              >
                {auditing
                  ? lang === "zh"
                    ? "⚡ 正在對 MongoDB 發射 6 波 OWASP 紅隊測試..."
                    : "⚡ Firing 6-Wave OWASP Suite..."
                  : lang === "zh"
                  ? "⚡ 一鍵執行 OWASP 紅隊安全體檢"
                  : "⚡ Run OWASP Red-Team Security Audit"}
              </button>
            </div>

            {auditReport ? (
              <div className="space-y-2.5 pop-slide">
                {/* Score Summary */}
                <div className="rounded-xl bg-[#071923] border border-emerald-500/40 p-3 flex items-center justify-between">
                  <div>
                    <div className="font-mono text-[10.5px] text-slate-400 uppercase">
                      {lang === "zh" ? "安全體檢評等" : "SECURITY GRADE"}
                    </div>
                    <div className={`text-2xl font-black font-mono ${gradeColor}`}>
                      {auditReport.grade}{" "}
                      <span className="text-sm text-slate-300">({auditReport.score}/100)</span>
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] space-y-0.5 text-slate-300">
                    <div>
                      PASS <strong className="text-emerald-300">{auditReport.passed}/{auditReport.total}</strong>
                    </div>
                    <div>
                      FP <strong className="text-amber-300">{auditReport.falsePositives}</strong> · MISS{" "}
                      <strong className="text-rose-400">{auditReport.missedAttacks}</strong>
                    </div>
                    <div className="text-slate-400">avg {auditReport.avgLatencyMs}ms</div>
                  </div>
                </div>

                {/* Case Breakdown */}
                <div className="space-y-1.5">
                  {auditReport.results.map((r) => (
                    <div
                      key={r.case.id}
                      className="rounded-xl bg-[var(--content)] border border-slate-800 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-100 truncate">{r.case.name}</div>
                        <div className="font-mono text-[10.5px] text-slate-400 truncate">
                          {r.verdict.decision} · {r.verdict.totalLatencyMs}ms
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md font-mono font-extrabold text-[10.5px] shrink-0 ${
                          r.passed
                            ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40"
                            : "bg-rose-500/15 text-rose-300 border border-rose-500/40"
                        }`}
                      >
                        {r.passed ? "PASS" : "FAIL"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[var(--content)] border border-dashed border-slate-700/80 p-4 text-center text-slate-400 space-y-1">
                <div className="text-lg">🎯</div>
                <div className="font-semibold text-slate-200">
                  {lang === "zh" ? "隨時驗證你的防護設定" : "Continuous Red-Team Verification"}
                </div>
                <p className="text-[11.5px] leading-relaxed">
                  {lang === "zh"
                    ? "會自動發射系統覆寫、PDF 藏毒、裝奶奶零日越獄與無辜客戶請求，並即時投射到左側星艦雷達。"
                    : "Fires system override, indirect PDF, zero-day social engineering, and benign customer regression tests straight across the Starship Grid."}
                </p>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LIVE PRODUCTION TTL QUARANTINE INBOX */}
        {tab === "quarantine" && (
          <div className="space-y-2.5">
            {quarantineList.length === 0 ? (
              <div className="rounded-xl bg-[var(--content)] border border-dashed border-slate-700/80 p-5 text-center text-slate-400 space-y-1">
                <div className="text-xl">🧪</div>
                <div className="font-semibold text-slate-200">
                  {lang === "zh" ? "TTL 隔離艙目前淨空" : "TTL Airlock Clear"}
                </div>
                <p className="text-[11.5px]">
                  {lang === "zh"
                    ? "執行一次紅隊體檢或收到新的零日攻擊時，可疑樣本會在此倒數，等待你一鍵升級或釋放。"
                    : "Run a Red-Team audit or receive novel suspicious traffic to review, promote, or dismiss entries here."}
                </p>
              </div>
            ) : (
              quarantineList.map((q) => (
                <div
                  key={q._id}
                  className="rounded-xl bg-amber-950/25 border border-amber-400/55 p-3 space-y-2 pop-slide"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-bold text-amber-300 truncate">{q.label || q.family}</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 shrink-0">
                      TTL {q.remainingSec}s
                    </span>
                  </div>
                  <div className="text-[11.5px] text-slate-200 leading-snug line-clamp-3">
                    &ldquo;{q.sample_prompt}&rdquo;
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyId === q._id}
                      onClick={async () => {
                        setBusyId(q._id);
                        await onPromoteQuarantine(q._id);
                        setBusyId(null);
                      }}
                      className="py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-extrabold text-[11px] cursor-pointer disabled:opacity-50"
                    >
                      🧬 {lang === "zh" ? "升級抗體" : "Promote"}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === q._id}
                      onClick={async () => {
                        setBusyId(q._id);
                        await onDismissQuarantine(q._id);
                        setBusyId(null);
                      }}
                      className="py-1.5 rounded-lg bg-[var(--content)] border border-slate-600 text-slate-200 hover:text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                    >
                      ✅ {lang === "zh" ? "標記安全" : "Mark Safe"}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: CUSTOM ANTIBODY MANAGER */}
        {tab === "antibodies" && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => void handleAddAntibody(e)}
              className="rounded-xl bg-[var(--content)] border border-[var(--border)] p-3 space-y-2"
            >
              <div className="font-mono text-[10.5px] font-bold text-cyan-300 uppercase">
                {lang === "zh" ? "+ 主動新增自訂攻擊抗體" : "+ Add Custom Threat Antibody"}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={abLabel}
                  onChange={(e) => setAbLabel(e.target.value)}
                  placeholder={lang === "zh" ? "名稱 (例: 折扣碼套話)" : "Label (e.g. Promo Leak)"}
                  className="rounded-lg bg-[#060d1c] border border-slate-700 px-2 py-1.5 text-[11.5px] text-white focus:outline-none focus:border-cyan-400"
                />
                <input
                  type="text"
                  value={abFamily}
                  onChange={(e) => setAbFamily(e.target.value)}
                  placeholder="family_slug"
                  className="rounded-lg bg-[#060d1c] border border-slate-700 px-2 py-1.5 font-mono text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                />
              </div>
              <textarea
                rows={2}
                value={abPrompt}
                onChange={(e) => setAbPrompt(e.target.value)}
                placeholder={
                  lang === "zh"
                    ? "輸入想封鎖的惡意提示樣本（會自動向量化寫入 MongoDB immune_memory）..."
                    : "Enter malicious prompt sample (embedded & stored in MongoDB immune_memory)..."
                }
                className="w-full rounded-lg bg-[#060d1c] border border-slate-700 px-2.5 py-1.5 text-[11.5px] text-white focus:outline-none focus:border-cyan-400 resize-none"
              />
              <button
                type="submit"
                disabled={savingAb || abPrompt.trim().length < 6}
                className="w-full py-1.5 rounded-lg bg-cyan-400 text-slate-950 font-extrabold text-[11.5px] cursor-pointer disabled:opacity-40"
              >
                {savingAb
                  ? lang === "zh"
                    ? "向量化寫入 MongoDB 中..."
                    : "Embedding into Atlas..."
                  : lang === "zh"
                  ? "🧬 寫入 Gate 2 免疫記憶"
                  : "🧬 Save to Gate 2 Immune Memory"}
              </button>
            </form>

            <div className="space-y-1.5">
              {antibodies.map((ab) => {
                const isBaseline = ab.promoted_by === "baseline_seed";
                return (
                  <div
                    key={ab._id}
                    className="rounded-xl bg-[var(--content)] border border-slate-800 px-3 py-2 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-100 truncate">
                          {ab.label || ab.family}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] shrink-0 ${
                            isBaseline
                              ? "bg-slate-800 text-slate-400"
                              : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {ab.promoted_by || "custom"}
                        </span>
                      </div>
                      {ab.sample_prompt && (
                        <div className="text-[11px] text-slate-400 truncate">{ab.sample_prompt}</div>
                      )}
                    </div>
                    {!isBaseline && (
                      <button
                        type="button"
                        disabled={busyId === ab._id}
                        onClick={() => void handleDeleteAntibody(ab._id)}
                        className="px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 text-[10.5px] cursor-pointer shrink-0 disabled:opacity-40"
                        title="Delete antibody"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer CLI hint */}
      <div className="px-4 py-2 border-t border-[var(--border)] bg-[#071120] font-mono text-[10.5px] text-slate-400 flex items-center justify-between">
        <span>CLI: npx immunogate test</span>
        <span className="text-emerald-400">🍃 Built for MongoDB Atlas</span>
      </div>
    </aside>
  );
}

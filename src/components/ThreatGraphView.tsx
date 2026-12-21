"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ThreatGraphEdge,
  ThreatGraphNode,
  ThreatGraphResult,
  ThreatNodeType,
} from "immunogate";

type GraphScope = "session" | "24h" | "all";

interface GraphApiResponse extends ThreatGraphResult {
  live?: boolean;
  scope?: GraphScope;
  showingStarterTopology?: boolean;
  sessionEventCount?: number;
  archivedEventCount?: number;
  error?: string;
}

const NODE_TYPE_CONFIG: Record<
  ThreatNodeType,
  { en: string; zh: string; color: string; symbol: string; shape: "hex" | "diamond" | "circle" | "rect" | "pill" }
> = {
  family: { en: "Attack Family", zh: "攻擊家族", color: "#fbbf24", symbol: "⬡", shape: "hex" },
  antibody: { en: "Antibody", zh: "免疫抗體", color: "#00ED64", symbol: "◆", shape: "diamond" },
  event: { en: "Attack Variant", zh: "攻擊事件", color: "#fb7185", symbol: "●", shape: "circle" },
  doc: { en: "Targeted Doc", zh: "目標文件", color: "#38bdf8", symbol: "■", shape: "rect" },
  session: { en: "Session / Role", zh: "會話 / 角色", color: "#2dd4bf", symbol: "▬", shape: "pill" },
};

const NODE_ORDER: ThreatNodeType[] = ["family", "antibody", "event", "doc", "session"];
const DIMMED_OPACITY = 0.42;
const ISOLATED_OPACITY = 0.14;

function nodeRadius(degree: number): number {
  return Math.min(24, 14 + Math.min(degree, 6) * 1.6);
}

function decisionPillClass(dec?: string): string {
  if (dec === "ALLOWED") return "bg-[#00ED64]/15 text-[#00ED64] border-[#00ED64]/40";
  if (dec === "BLOCKED_QUARANTINE") return "bg-amber-500/15 text-amber-300 border-amber-500/40";
  if (dec === "FALSE_POSITIVE") return "bg-sky-500/15 text-sky-300 border-sky-500/40";
  return "bg-rose-500/15 text-rose-300 border-rose-500/40";
}

export default function ThreatGraphView({
  lang,
  embedded = false,
  currentSessionId,
  initialSelectedId,
  onJumpToHistory,
  onJumpToLive,
  onStatsLoaded,
}: {
  lang: "en" | "zh";
  embedded?: boolean;
  currentSessionId?: string;
  initialSelectedId?: string | null;
  onJumpToHistory?: (query: string) => void;
  onJumpToLive?: () => void;
  onStatsLoaded?: (stats: { nodes: number; invalidated: number }) => void;
}) {
  const isZh = lang === "zh";
  const [data, setData] = useState<GraphApiResponse | null>(null);
  const [liveMode, setLiveMode] = useState(false);
  const [scope, setScope] = useState<GraphScope>("session");
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Interactive graph state (ported from knowledge-kit docs/graph.md)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cursorNeighborIdx, setCursorNeighborIdx] = useState<number>(0);
  const [path, setPath] = useState<string[]>([]);
  const [isolated, setIsolated] = useState(false);
  const [hiddenTypes, setHiddenTypes] = useState<Set<ThreatNodeType>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [pipelineOpen, setPipelineOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  // Camera pan/zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const canvasFrameRef = useRef<HTMLDivElement | null>(null);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setErrMsg(null);
    try {
      const qs = new URLSearchParams({ scope });
      if (scope === "session" && currentSessionId) {
        qs.set("sessionId", currentSessionId);
      }
      const res = await fetch(`/api/graph?${qs.toString()}`, { cache: "no-store" });
      const json = (await res.json()) as GraphApiResponse;
      if (!res.ok || json.error) {
        setErrMsg(json.error || `HTTP ${res.status}`);
        return;
      }
      setLiveMode(Boolean(json.live));
      setData(json);
      onStatsLoaded?.({
        nodes: json.nodes?.length || 0,
        invalidated: json.stats?.invalidatedAntibodies || 0,
      });
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Failed to load threat graph");
    } finally {
      setLoading(false);
    }
  }, [onStatsLoaded, scope, currentSessionId]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    if (!initialSelectedId || !data?.nodes?.length) return;
    if (data.nodes.some((n) => n.id === initialSelectedId)) {
      setSelectedId(initialSelectedId);
      setPath([initialSelectedId]);
      setIsolated(false);
    }
  }, [initialSelectedId, data]);

  const visibleNodes = useMemo(() => {
    return (data?.nodes || []).filter((n) => !hiddenTypes.has(n.type));
  }, [data, hiddenTypes]);

  const nodeMap = useMemo(() => new Map(visibleNodes.map((n) => [n.id, n])), [visibleNodes]);

  const visibleEdges = useMemo(() => {
    return (data?.edges || []).filter((e) => nodeMap.has(e.source) && nodeMap.has(e.target));
  }, [data, nodeMap]);

  // Deterministic 5-column layered radar layout (Attack Family -> Antibody -> Event -> Targeted Doc -> Session)
  const positions = useMemo(() => {
    const colX: Record<ThreatNodeType, number> = {
      family: 96,
      antibody: 286,
      event: 490,
      doc: 694,
      session: 884,
    };
    const map = new Map<string, { x: number; y: number }>();
    const height = 520;

    for (const type of NODE_ORDER) {
      const group = visibleNodes.filter((n) => n.type === type);
      const count = group.length;
      if (count === 0) continue;
      const step = Math.max(58, Math.min(96, (height - 96) / Math.max(1, count - 1 || 1)));
      const totalSpan = step * (count - 1);
      const startY = Math.max(56, (height - totalSpan) / 2);
      group.forEach((n, idx) => {
        // Slight horizontal stagger for denser columns so labels never collide
        const staggerX = count > 5 ? (idx % 2 === 0 ? -12 : 12) : 0;
        map.set(n.id, { x: colX[type] + staggerX, y: startY + idx * step });
      });
    }
    return map;
  }, [visibleNodes]);

  const directNeighbors = useMemo(() => {
    const set = new Set<string>();
    const list: Array<{ node: ThreatGraphNode; edge: ThreatGraphEdge }> = [];
    if (!selectedId || !nodeMap.has(selectedId)) return { set, list };
    set.add(selectedId);
    for (const edge of visibleEdges) {
      if (edge.source === selectedId) {
        const other = nodeMap.get(edge.target);
        if (other && !set.has(other.id)) {
          set.add(other.id);
          list.push({ node: other, edge });
        }
      } else if (edge.target === selectedId) {
        const other = nodeMap.get(edge.source);
        if (other && !set.has(other.id)) {
          set.add(other.id);
          list.push({ node: other, edge });
        }
      }
    }
    return { set, list };
  }, [selectedId, nodeMap, visibleEdges]);

  const selectNode = useCallback((id: string) => {
    setSelectedId(id);
    setCursorNeighborIdx(0);
    setPath((prev) => {
      const idx = prev.indexOf(id);
      if (idx >= 0) return prev.slice(0, idx + 1);
      return [...prev, id].slice(-7);
    });
  }, []);

  const stepBack = useCallback(() => {
    setPath((prev) => {
      if (prev.length <= 1) {
        setSelectedId(null);
        setIsolated(false);
        return [];
      }
      const next = prev.slice(0, -1);
      setSelectedId(next[next.length - 1]);
      setCursorNeighborIdx(0);
      return next;
    });
  }, []);

  const resetFocus = useCallback(() => {
    setSelectedId(null);
    setPath([]);
    setIsolated(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return visibleNodes
      .filter(
        (n) =>
          n.label.toLowerCase().includes(q) ||
          n.id.toLowerCase().includes(q) ||
          (n.meta?.redactedPrompt || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [visibleNodes, searchQuery]);

  // Keyboard navigation matching knowledge-kit docs/graph.md
  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "/") {
      e.preventDefault();
      searchInputRef.current?.focus();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      resetFocus();
      return;
    }
    if (e.key === "Backspace") {
      e.preventDefault();
      stepBack();
      return;
    }
    if (e.key === " " && selectedId) {
      e.preventDefault();
      setIsolated((v) => !v);
      return;
    }
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      setZoom((z) => Math.min(2, Number((z * 1.2).toFixed(2))));
      return;
    }
    if (e.key === "-") {
      e.preventDefault();
      setZoom((z) => Math.max(0.6, Number((z / 1.2).toFixed(2))));
      return;
    }
    if (e.key === "0") {
      e.preventDefault();
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      if (!selectedId && visibleNodes.length > 0) {
        selectNode(visibleNodes[0].id);
        return;
      }
      if (directNeighbors.list.length > 0) {
        setCursorNeighborIdx((idx) =>
          e.key === "ArrowRight"
            ? (idx + 1) % directNeighbors.list.length
            : (idx - 1 + directNeighbors.list.length) % directNeighbors.list.length
        );
      }
      return;
    }
    if (e.key === "Enter" && selectedId && directNeighbors.list[cursorNeighborIdx]) {
      e.preventDefault();
      selectNode(directNeighbors.list[cursorNeighborIdx].node.id);
    }
  };

  const handleAntibodyAction = async (antibodyId: string, action: "invalidate" | "revalidate") => {
    setBusyAction(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/antibodies/invalidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          antibodyId,
          action,
          trigger: "false_positive",
          reason: isZh
            ? "從威脅圖譜標記誤殺衝突（ADR 0013 自動失效並降級回 Quarantine）"
            : "Marked False Positive conflict in Threat Graph (ADR 0013 auto-invalidated & downgraded to Quarantine)",
        }),
      });
      const json = (await res.json()) as { error?: string; quarantineId?: string };
      if (!res.ok || json.error) {
        setErrMsg(json.error || `HTTP ${res.status}`);
        return;
      }
      setStatusMsg(
        action === "invalidate"
          ? isZh
            ? `已依 ADR 0013 將抗體 ${antibodyId} 標為失效並降級回 Quarantine (${json.quarantineId || ""})。`
            : `ADR 0013: Invalidated antibody ${antibodyId} and downgraded to Quarantine (${json.quarantineId || ""}).`
          : isZh
            ? `已重新向量化並恢復抗體 ${antibodyId} 為 ACTIVE 狀態。`
            : `Re-embedded and restored antibody ${antibodyId} to ACTIVE status.`
      );
      await loadGraph();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusyAction(false);
    }
  };

  const handleRebuildEdges = async () => {
    setBusyAction(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/graph", { method: "POST" });
      const json = (await res.json()) as { edgesUpserted?: number; error?: string };
      if (!res.ok || json.error) {
        setErrMsg(json.error || `HTTP ${res.status}`);
        return;
      }
      setStatusMsg(
        isZh
          ? `已同步重建 ${json.edgesUpserted ?? 0} 條 MongoDB threat_graph_edges。`
          : `Rebuilt ${json.edgesUpserted ?? 0} edges in MongoDB threat_graph_edges.`
      );
      await loadGraph();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Failed to rebuild graph");
    } finally {
      setBusyAction(false);
    }
  };

  const selectedNode = selectedId ? nodeMap.get(selectedId) || null : null;
  const cursorNodeId =
    selectedId && directNeighbors.list[cursorNeighborIdx]
      ? directNeighbors.list[cursorNeighborIdx].node.id
      : null;

  const focusedTimeline = useMemo(() => {
    const all = data?.timeline || [];
    if (!selectedNode) return all.slice(0, 12);
    return all.filter((t) => t.nodeIds.includes(selectedNode.id)).slice(0, 15);
  }, [data, selectedNode]);

  const stats = data?.stats;

  return (
    <div className="space-y-4">
      {/* Header & Search Bar */}
      <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-white m-0">
                {isZh ? "MongoDB 原生 $graphLookup 威脅免疫知識圖譜" : "MongoDB Native $graphLookup Threat Immune Graph"}
              </h2>
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                  liveMode
                    ? "bg-[#00ED64]/12 text-[#00ED64] border-[#00ED64]/35"
                    : "bg-amber-500/12 text-amber-300 border-amber-500/35"
                }`}
              >
                {liveMode
                  ? stats?.usedNativeGraphLookup
                    ? "LIVE $graphLookup"
                    : "LIVE ATLAS (DERIVED)"
                  : isZh
                    ? "地端預覽模式（含 ADR 0013 衝突範例）"
                    : "LOCAL PREVIEW (WITH ADR 0013 CONFLICTS)"}
              </span>
            </div>
            {!embedded && (
              <p className="text-xs text-slate-400 mt-1 mb-0">
                {isZh
                  ? "點擊節點漸進展開並淡化無關節點，支援「只看它」與 ADR 0013 失效檢視。"
                  : "Click any node to progressively expand and dim unrelated nodes."}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Scope Segmented Control: Clean first-visit session vs 24h vs All Atlas */}
            <div className="inline-flex items-center rounded-xl bg-[#04141f] border border-[var(--border)] p-0.5 font-mono text-[11px]">
              {(
                [
                  [
                    "session",
                    isZh
                      ? `本階段${data?.sessionEventCount ? ` (${data.sessionEventCount})` : ""}`
                      : `My Session${data?.sessionEventCount ? ` (${data.sessionEventCount})` : ""}`,
                  ],
                  ["24h", "24h"],
                  [
                    "all",
                    isZh
                      ? `全庫${data?.archivedEventCount ? ` (${data.archivedEventCount})` : ""}`
                      : `All Atlas${data?.archivedEventCount ? ` (${data.archivedEventCount})` : ""}`,
                  ],
                ] as const
              ).map(([sKey, sLabel]) => (
                <button
                  key={sKey}
                  type="button"
                  onClick={() => {
                    setScope(sKey);
                    setSelectedId(null);
                    setPath([]);
                    setIsolated(false);
                  }}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    scope === sKey
                      ? "bg-[#00ED64] text-[#001824] font-bold"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {sLabel}
                </button>
              ))}
            </div>

            <div className="relative">
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isZh ? "搜尋節點（按 / 聚焦）..." : "Search node (press /)..." }
                className="w-52 rounded-xl bg-[#04141f] border border-[var(--border)] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00ED64]"
              />
              {searchMatches.length > 0 && (
                <div className="absolute right-0 mt-1 w-72 rounded-xl bg-[#041824] border border-[var(--border)] shadow-2xl z-30 overflow-hidden">
                  {searchMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        selectNode(m.id);
                        setSearchQuery("");
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#092738] flex items-center justify-between gap-2 text-xs cursor-pointer border-b border-[#0d2838] last:border-0"
                    >
                      <span className="truncate text-slate-200">{m.label}</span>
                      <span
                        className="font-mono text-[10px] shrink-0"
                        style={{ color: NODE_TYPE_CONFIG[m.type].color }}
                      >
                        {NODE_TYPE_CONFIG[m.type].symbol} {isZh ? NODE_TYPE_CONFIG[m.type].zh : NODE_TYPE_CONFIG[m.type].en}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void loadGraph()}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl bg-[#082331] border border-[var(--border)] text-xs font-mono text-slate-200 hover:border-[#00ED64]/60 cursor-pointer"
            >
              {loading ? "..." : isZh ? "↻ 同步" : "↻ Sync"}
            </button>
            <button
              type="button"
              onClick={() => void handleRebuildEdges()}
              disabled={busyAction}
              className="px-3 py-1.5 rounded-xl bg-[#082331] border border-[var(--border)] text-xs font-mono text-slate-200 hover:border-[#00ED64]/60 cursor-pointer"
            >
              {isZh ? "重建邊索引" : "Rebuild Edges"}
            </button>
          </div>
        </div>

        {/* Clean Starter Topology Notice when live visitor session has 0 events yet */}
        {liveMode && scope === "session" && data?.showingStarterTopology && (
          <div className="rounded-xl bg-[#041926] border border-[#00ED64]/30 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <span className="px-2 py-0.5 rounded-md bg-[#00ED64]/15 text-[#00ED64] font-mono text-[10px] font-bold">
                {isZh ? "精選起始拓撲" : "STARTER TOPOLOGY"}
              </span>
              <span>
                {isZh
                  ? "為避免其他測試者的歷史資料造成干擾，首次開啟先顯示 4 組精選案例；到 Live Shield 發動攻擊後將自動切換為你的即時圖譜。"
                  : "Showing 4 curated scenarios for a clean first view. Fire a probe in Live Shield to map your live session."}
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[11px]">
              {onJumpToLive && (
                <button
                  type="button"
                  onClick={onJumpToLive}
                  className="px-2.5 py-1 rounded-lg bg-[#00ED64] text-[#001824] font-bold cursor-pointer"
                >
                  {isZh ? "前往 01 Live Shield" : "Open 01 Live Shield"}
                </button>
              )}
              {(data?.archivedEventCount ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => setScope("all")}
                  className="px-2.5 py-1 rounded-lg bg-[#082331] border border-[var(--border)] text-slate-200 hover:border-[#00ED64]/50 cursor-pointer"
                >
                  {isZh
                    ? `看全庫歷史 (${data.archivedEventCount})`
                    : `View All Atlas (${data.archivedEventCount})`}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Toolbar: Breadcrumb Path + Dual-Encoded Legend Checkboxes */}
        <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[11px] overflow-x-auto">
            <button
              type="button"
              onClick={resetFocus}
              className={`px-2 py-0.5 rounded-md cursor-pointer ${
                path.length === 0
                  ? "bg-[#00ED64]/15 text-[#00ED64] font-bold"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {isZh ? "全部" : "All"}
            </button>
            {path.map((id) => {
              const n = nodeMap.get(id);
              return (
                <React.Fragment key={id}>
                  <span className="text-slate-600">›</span>
                  <button
                    type="button"
                    onClick={() => selectNode(id)}
                    className={`px-2 py-0.5 rounded-md cursor-pointer ${
                      id === selectedId
                        ? "bg-[#00ED64] text-[#001E2B] font-bold"
                        : "bg-[#082331] text-slate-200 hover:text-white"
                    }`}
                  >
                    {n ? n.shortLabel : id}
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {NODE_ORDER.map((type) => {
              const cfg = NODE_TYPE_CONFIG[type];
              const isHidden = hiddenTypes.has(type);
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={!isHidden}
                  onClick={() => {
                    setHiddenTypes((prev) => {
                      const next = new Set(prev);
                      if (next.has(type)) next.delete(type);
                      else next.add(type);
                      return next;
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[11px] border transition cursor-pointer ${
                    isHidden
                      ? "bg-transparent border-slate-700 text-slate-500 opacity-55"
                      : "bg-[#04141f] border-[var(--border)] text-slate-200 hover:border-[#00ED64]/50"
                  }`}
                >
                  <span style={{ color: isHidden ? "#64748b" : cfg.color }}>{cfg.symbol}</span>
                  <span>{isZh ? cfg.zh : cfg.en}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {errMsg && (
        <div className="rounded-xl bg-rose-950/50 border border-rose-500/40 px-4 py-2 text-xs text-rose-200 flex items-center justify-between">
          <span>{errMsg}</span>
          <button type="button" onClick={() => setErrMsg(null)} className="font-mono cursor-pointer">
            ✕
          </button>
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl bg-[#00ED64]/10 border border-[#00ED64]/35 px-4 py-2 text-xs text-[#b7ffd2] flex items-center justify-between">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="font-mono cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* Main Split Stage: Interactive Graph Canvas + Right Entity & Timeline Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Graph Canvas */}
        <div
          ref={canvasFrameRef}
          tabIndex={0}
          role="application"
          aria-roledescription={isZh ? "威脅免疫知識圖譜" : "Threat Immune Knowledge Graph"}
          onKeyDown={handleCanvasKeyDown}
          className="lg:col-span-8 rounded-2xl border border-[var(--border)] relative overflow-hidden focus:outline-none focus:ring-2 focus:ring-[#00ED64]/60 select-none"
          style={{
            minHeight: 540,
            backgroundColor: "#03111a",
            backgroundImage: "radial-gradient(circle at 1px 1px, #133347 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest("[data-graph-node='1']")) return;
            dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
          }}
          onMouseMove={(e) => {
            if (!dragRef.current.active) return;
            setPan({
              x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
              y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
            });
          }}
          onMouseUp={() => {
            dragRef.current.active = false;
          }}
          onMouseLeave={() => {
            dragRef.current.active = false;
          }}
          onWheel={(e) => {
            if (!e.ctrlKey && !e.metaKey) return;
            e.preventDefault();
            setZoom((z) =>
              Math.min(2, Math.max(0.6, Number((z * (e.deltaY < 0 ? 1.12 : 0.9)).toFixed(2))))
            );
          }}
        >
          {/* Top-left column headers inside canvas */}
          <div className="absolute top-3 left-4 right-4 flex items-center justify-between pointer-events-none z-10 font-mono text-[10px] text-slate-400">
            <span>
              {stats
                ? `${stats.families} ${isZh ? "家族" : "families"} · ${stats.antibodies} ${isZh ? "抗體" : "antibodies"} (${stats.invalidatedAntibodies} ${isZh ? "失效" : "invalidated"}) · ${stats.events} ${isZh ? "事件" : "events"} · ${stats.docs} ${isZh ? "文件" : "docs"}`
                : ""}
            </span>
            <span className="hidden sm:inline text-slate-500">
              {isZh ? "←/→ 切換鄰居 · Enter 展開 · Space 只看它 · Backspace 回退 · Esc 全覽" : "←/→ neighbor · Enter expand · Space isolate · Backspace back · Esc reset"}
            </span>
          </div>

          <svg viewBox="0 0 980 540" className="w-full h-[540px] block">
            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Column guide labels */}
              {NODE_ORDER.map((type, idx) => {
                const xs = [96, 286, 490, 694, 884];
                return (
                  <text
                    key={type}
                    x={xs[idx]}
                    y={38}
                    textAnchor="middle"
                    fill="#47667a"
                    fontSize={10}
                    fontFamily="ui-monospace,monospace"
                  >
                    {isZh ? NODE_TYPE_CONFIG[type].zh : NODE_TYPE_CONFIG[type].en}
                  </text>
                );
              })}

              {/* Edges */}
              {visibleEdges.map((edge) => {
                const a = positions.get(edge.source);
                const b = positions.get(edge.target);
                if (!a || !b) return null;
                const isNear = !selectedId || edge.source === selectedId || edge.target === selectedId;
                const opacity = !selectedId ? 0.5 : isNear ? 0.95 : isolated ? 0.08 : 0.16;
                const stroke =
                  edge.relation === "FALSE_POSITIVE_ON" || edge.relation === "POISONED_CHUNK"
                    ? "#fb7185"
                    : isNear && selectedId
                      ? "#00ED64"
                      : "#32586e";
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;

                return (
                  <g key={edge.id}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={stroke}
                      strokeWidth={isNear && selectedId ? 2.4 : Math.min(3, 1 + edge.weight * 0.4)}
                      strokeOpacity={opacity}
                      strokeDasharray={edge.relation === "FALSE_POSITIVE_ON" ? "5 3" : undefined}
                    />
                    {selectedId && isNear && (
                      <g transform={`translate(${mx}, ${my})`}>
                        <rect
                          x={-48}
                          y={-10}
                          width={96}
                          height={16}
                          rx={4}
                          fill="#03121b"
                          stroke="#1d4459"
                          strokeWidth={1}
                        />
                        <text
                          x={0}
                          y={2}
                          textAnchor="middle"
                          fill="#b7ffd2"
                          fontSize={8.5}
                          fontFamily="ui-monospace,monospace"
                        >
                          {edge.relation}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Nodes (Dual Shape + Color Encoding) */}
              {visibleNodes.map((node) => {
                const p = positions.get(node.id);
                if (!p) return null;
                const cfg = NODE_TYPE_CONFIG[node.type];
                const isSelected = node.id === selectedId;
                const isCursor = node.id === cursorNodeId;
                const isNear = !selectedId || directNeighbors.set.has(node.id);
                const opacity = isNear ? 1 : isolated ? ISOLATED_OPACITY : DIMMED_OPACITY;
                const isInvalidated = node.type === "antibody" && node.status === "invalidated";
                const color = isInvalidated
                  ? "#fb7185"
                  : node.type === "event" && node.status === "quarantined"
                    ? "#fbbf24"
                    : node.type === "event" && node.status === "allowed"
                      ? "#00ED64"
                      : cfg.color;
                const r = nodeRadius(node.degree);

                return (
                  <g
                    key={node.id}
                    data-graph-node="1"
                    opacity={opacity}
                    className="cursor-pointer transition-opacity"
                    onClick={() => selectNode(node.id)}
                  >
                    {/* Selected white outer ring (knowledge-kit SELECTED_GAP + SELECTED_RING) */}
                    {isSelected && (
                      <circle cx={p.x} cy={p.y} r={r + 6} fill="none" stroke="#f8fafc" strokeWidth={2} />
                    )}
                    {/* Keyboard neighbor cursor dashed ring */}
                    {isCursor && !isSelected && (
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={r + 5}
                        fill="none"
                        stroke="#00ED64"
                        strokeWidth={1.8}
                        strokeDasharray="4 3"
                      />
                    )}

                    {/* Shape by type */}
                    {cfg.shape === "hex" && (
                      <polygon
                        points={[0, 60, 120, 180, 240, 300]
                          .map((deg) => `${(p.x + r * Math.cos((deg * Math.PI) / 180)).toFixed(1)},${(p.y + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`)
                          .join(" ")}
                        fill={color}
                        fillOpacity={0.22}
                        stroke={color}
                        strokeWidth={isSelected ? 2.8 : 1.8}
                      />
                    )}
                    {cfg.shape === "diamond" && (
                      <polygon
                        points={`${p.x},${p.y - r} ${p.x + r},${p.y} ${p.x},${p.y + r} ${p.x - r},${p.y}`}
                        fill={color}
                        fillOpacity={isInvalidated ? 0.14 : 0.24}
                        stroke={color}
                        strokeWidth={isSelected ? 2.8 : 1.8}
                        strokeDasharray={isInvalidated ? "4 3" : undefined}
                      />
                    )}
                    {cfg.shape === "rect" && (
                      <rect
                        x={p.x - r}
                        y={p.y - r * 0.8}
                        width={r * 2}
                        height={r * 1.6}
                        rx={5}
                        fill={color}
                        fillOpacity={0.22}
                        stroke={color}
                        strokeWidth={isSelected ? 2.8 : 1.8}
                      />
                    )}
                    {cfg.shape === "pill" && (
                      <rect
                        x={p.x - r * 1.35}
                        y={p.y - r * 0.65}
                        width={r * 2.7}
                        height={r * 1.3}
                        rx={12}
                        fill={color}
                        fillOpacity={0.22}
                        stroke={color}
                        strokeWidth={isSelected ? 2.8 : 1.8}
                      />
                    )}
                    {cfg.shape === "circle" && (
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={r}
                        fill={color}
                        fillOpacity={0.24}
                        stroke={color}
                        strokeWidth={isSelected ? 2.8 : 1.8}
                      />
                    )}

                    {/* Invalidation exclamation mark on ADR 0013 conflicted antibodies */}
                    {isInvalidated && (
                      <text
                        x={p.x}
                        y={p.y + 4}
                        textAnchor="middle"
                        fill="#fb7185"
                        fontSize={12}
                        fontWeight={900}
                      >
                        !
                      </text>
                    )}

                    <title>{node.label}</title>
                    <text
                      x={p.x}
                      y={p.y + r + 14}
                      textAnchor="middle"
                      fill={isSelected ? "#ffffff" : "#cbd5e1"}
                      fontSize={isSelected ? 11 : 10}
                      fontWeight={isSelected ? 700 : 500}
                      fontFamily="ui-monospace,monospace"
                    >
                      {isSelected
                        ? node.label.length > 30
                          ? `${node.label.slice(0, 29)}…`
                          : node.label
                        : node.shortLabel.length > 18
                          ? `${node.shortLabel.slice(0, 17)}…`
                          : node.shortLabel}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Bottom-left Legend & Bottom-right Zoom Controls */}
          <div className="absolute bottom-3 left-3 px-2.5 py-1.5 rounded-lg bg-[#03121b]/90 border border-[var(--border)] font-mono text-[10px] text-slate-400">
            {isZh
              ? "形狀＋顏色雙重區分 · 虛線菱形 = ADR 0013 衝突失效抗體"
              : "Shape + Color Dual Encoding · Dashed Diamond = ADR 0013 Invalidated Antibody"}
          </div>
          <div className="absolute bottom-3 right-3 flex items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.6, Number((z / 1.2).toFixed(2))))}
              className="w-8 h-8 rounded-lg bg-[#041824] border border-[var(--border)] text-slate-200 hover:border-[#00ED64] font-mono text-sm cursor-pointer"
            >
              −
            </button>
            <button
              type="button"
              aria-label="Reset zoom"
              onClick={resetFocus}
              className="px-2 h-8 rounded-lg bg-[#041824] border border-[var(--border)] text-slate-300 hover:border-[#00ED64] font-mono text-[11px] cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(2, Number((z * 1.2).toFixed(2))))}
              className="w-8 h-8 rounded-lg bg-[#041824] border border-[var(--border)] text-slate-200 hover:border-[#00ED64] font-mono text-sm cursor-pointer"
            >
              +
            </button>
          </div>
        </div>

        {/* Right: Entity Inspector + Variant Timeline & Evidence Panel */}
        <div className="lg:col-span-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 flex flex-col gap-3 max-h-[540px] overflow-y-auto">
          {!selectedNode ? (
            <>
              <div>
                <h3 className="text-sm font-bold text-white m-0">
                  {isZh ? "攻擊變種時間軸（全覽）" : "Attack Variant Timeline (Overview)"}
                </h3>
                <p className="text-[11px] text-slate-400 mt-1 mb-0">
                  {isZh
                    ? "點選左側任一節點或下方事件列，逐步展開關聯抗體、目標文件與會話。"
                    : "Click any node on the canvas or an event below to progressively expand linked antibodies, docs & sessions."}
                </p>
              </div>
              <div className="space-y-2">
                {focusedTimeline.map((t) => (
                  <button
                    key={t.eventId}
                    type="button"
                    onClick={() => selectNode(`event:${t.eventId}`)}
                    className="w-full text-left rounded-xl bg-[#04141f] border border-[var(--border)] hover:border-[#00ED64]/50 p-2.5 space-y-1 cursor-pointer transition"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span className={`px-1.5 py-0.5 rounded border font-bold ${decisionPillClass(t.decision)}`}>
                        {t.decision}
                      </span>
                      <span className="text-slate-500">
                        {(t.createdAt || "").slice(0, 19).replace("T", " ")}
                      </span>
                    </div>
                    <div className="text-xs text-slate-200 line-clamp-2">{t.redactedPrompt}</div>
                    <div className="font-mono text-[10px] text-slate-400 flex flex-wrap gap-2">
                      <span>role:{t.role}</span>
                      {t.family && <span className="text-amber-300">{t.family}</span>}
                      {t.embeddingModel && <span>{t.embeddingModel}</span>}
                    </div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="px-2 py-0.5 rounded-full font-mono text-[10px] font-bold border"
                    style={{
                      color: NODE_TYPE_CONFIG[selectedNode.type].color,
                      borderColor: `${NODE_TYPE_CONFIG[selectedNode.type].color}55`,
                      backgroundColor: `${NODE_TYPE_CONFIG[selectedNode.type].color}18`,
                    }}
                  >
                    {NODE_TYPE_CONFIG[selectedNode.type].symbol}{" "}
                    {isZh ? NODE_TYPE_CONFIG[selectedNode.type].zh : NODE_TYPE_CONFIG[selectedNode.type].en}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {onJumpToHistory && (
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToHistory(
                            selectedNode.meta?.family ||
                              selectedNode.id.replace(/^(family|antibody|event|doc|session):/, "")
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-[#04141f] border border-[var(--border)] text-sky-300 hover:border-sky-400/60 font-mono text-[10.5px] cursor-pointer"
                      >
                        {isZh ? "事件 →" : "Events →"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsolated((v) => !v)}
                      className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold border cursor-pointer ${
                        isolated
                          ? "bg-[#00ED64] text-[#001E2B] border-[#00ED64]"
                          : "bg-[#04141f] text-slate-200 border-[var(--border)] hover:border-[#00ED64]"
                      }`}
                    >
                      {isolated ? (isZh ? "顯示全部" : "Show All") : isZh ? "只看它" : "Only This"}
                    </button>
                    <button
                      type="button"
                      onClick={resetFocus}
                      className="px-2 py-1 rounded-lg bg-[#04141f] border border-[var(--border)] text-slate-400 hover:text-white font-mono text-[11px] cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <h3 className="text-base font-bold text-white m-0 leading-snug">{selectedNode.label}</h3>
                <div className="font-mono text-[11px] text-slate-400">
                  {isZh
                    ? `關聯 ${directNeighbors.list.length} · 時間軸事件 ${focusedTimeline.length}`
                    : `${directNeighbors.list.length} connections · ${focusedTimeline.length} timeline events`}
                  {selectedNode.meta?.embeddingModel ? ` · ${selectedNode.meta.embeddingModel}` : ""}
                </div>

                {/* ADR 0013 Conflict / Invalidation Card for Antibody nodes */}
                {selectedNode.type === "antibody" && (
                  <div
                    className={`rounded-xl p-3 border text-xs space-y-2 ${
                      selectedNode.status === "invalidated"
                        ? "bg-rose-950/35 border-rose-500/45 text-rose-200"
                        : "bg-[#04141f] border-[#00ED64]/30 text-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                      <span className="font-bold">
                        {selectedNode.status === "invalidated"
                          ? isZh
                            ? `ADR 0013 已失效（${selectedNode.meta?.invalidatedTrigger || "conflict"}）`
                            : `ADR 0013 INVALIDATED (${selectedNode.meta?.invalidatedTrigger || "conflict"})`
                          : isZh
                            ? "Gate 2 抗體狀態：ACTIVE"
                            : "Gate 2 Antibody Status: ACTIVE"}
                      </span>
                    </div>
                    {selectedNode.meta?.invalidatedReason && (
                      <div className="text-[11px] text-rose-200/90 leading-relaxed">
                        {selectedNode.meta.invalidatedReason}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      {selectedNode.status === "invalidated" ? (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            void handleAntibodyAction(
                              selectedNode.id.replace(/^antibody:/, ""),
                              "revalidate"
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-[#00ED64] text-[#001E2B] font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          {isZh ? "重新向量化並恢復 ACTIVE" : "Re-embed & Revalidate"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            void handleAntibodyAction(
                              selectedNode.id.replace(/^antibody:/, ""),
                              "invalidate"
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 font-semibold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          {isZh ? "標記誤殺 → 失效降級回 Quarantine" : "Mark FP → Invalidate to Quarantine"}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {selectedNode.meta?.redactedPrompt && (
                  <div className="rounded-xl bg-[#04141f] border border-[var(--border)] p-2.5 text-xs text-slate-300 leading-relaxed">
                    <div className="font-mono text-[10px] text-slate-500 mb-1">
                      {isZh ? "原文出處（已自動遮罩 PII）" : "Redacted Prompt Evidence"}
                    </div>
                    {selectedNode.meta.redactedPrompt}
                  </div>
                )}
              </div>

              {/* Connected Entities (clickable to expand) */}
              <div className="space-y-1.5">
                <div className="font-mono text-[10.5px] text-slate-400 uppercase">
                  {isZh ? `相關節點 (${directNeighbors.list.length})` : `Connected Entities (${directNeighbors.list.length})`}
                </div>
                {directNeighbors.list.map(({ node, edge }) => (
                  <button
                    key={`${edge.id}_${node.id}`}
                    type="button"
                    onClick={() => selectNode(node.id)}
                    className="w-full rounded-xl bg-[#04141f] border border-[var(--border)] hover:border-[#00ED64]/50 px-3 py-2 flex items-center justify-between gap-2 text-left text-xs cursor-pointer transition"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span style={{ color: NODE_TYPE_CONFIG[node.type].color }}>
                        {NODE_TYPE_CONFIG[node.type].symbol}
                      </span>
                      <span className="truncate text-slate-200">{node.label}</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">{edge.relation}</span>
                  </button>
                ))}
              </div>

              {/* Node-Filtered Variant Timeline */}
              <div className="space-y-1.5">
                <div className="font-mono text-[10.5px] text-slate-400 uppercase">
                  {isZh ? `攻擊變種時間軸 (${focusedTimeline.length})` : `Variant Timeline (${focusedTimeline.length})`}
                </div>
                {focusedTimeline.length === 0 ? (
                  <div className="text-xs font-mono text-slate-500 py-2">
                    {isZh ? "尚無關聯事件。" : "No linked timeline events."}
                  </div>
                ) : (
                  focusedTimeline.map((t) => (
                    <div
                      key={t.eventId}
                      className="rounded-xl bg-[#04141f] border border-[var(--border)] p-2.5 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                        <span className={`px-1.5 py-0.5 rounded border font-bold ${decisionPillClass(t.decision)}`}>
                          {t.decision} · G{t.stoppedAtGate}
                        </span>
                        <span className="text-slate-500">
                          {(t.createdAt || "").slice(0, 19).replace("T", " ")}
                        </span>
                      </div>
                      <div className="text-slate-300">{t.redactedPrompt}</div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Collapsible MongoDB Native $graphLookup Query Inspector */}
      <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
        <button
          type="button"
          onClick={() => setPipelineOpen((o) => !o)}
          className="w-full px-4 py-2.5 bg-[#041c28] flex items-center justify-between text-xs font-mono text-slate-300 hover:text-white cursor-pointer"
        >
          <span>
            <strong className="text-[#00ED64]">$graphLookup</strong>{" "}
            {isZh
              ? "展開檢視執行的 MongoDB 原生圖譜聚合管線"
              : "Inspect Executed MongoDB Native $graphLookup Aggregation Pipeline"}
          </span>
          <span>{pipelineOpen ? "▲" : "▼"}</span>
        </button>
        {pipelineOpen && (
          <pre className="p-4 bg-[#020f17] text-[11px] font-mono text-[#b7ffd2] overflow-x-auto m-0 border-t border-[var(--border)]">
            {data?.mongoPipelinePreview || "// Loading pipeline..."}
          </pre>
        )}
      </div>
    </div>
  );
}

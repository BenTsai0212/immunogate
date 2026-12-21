import type {
  AttackEventRecord,
  ImmuneAntibodySummary,
  ThreatEdgeRelation,
  ThreatGraphEdge,
  ThreatGraphEdgeDoc,
  ThreatGraphNode,
  ThreatGraphQuery,
  ThreatGraphResult,
  ThreatNodeType,
  ThreatTimelineEntry,
} from "./types.js";

/**
 * Truncates long graph labels for clean canvas rendering while keeping full labels in `label`.
 */
export function clampGraphLabel(label: string, maxLen = 28): string {
  const clean = label.trim().replace(/\s+/g, " ");
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

/**
 * Builds canonical edge documents for MongoDB `threat_graph_edges` so native `$graphLookup`
 * can traverse Attack Family <-> Antibody <-> Attack Events <-> Targeted Docs <-> Session/Role
 * in both directions within a single Atlas collection.
 */
export function buildEdgesForAntibody(ab: ImmuneAntibodySummary): ThreatGraphEdgeDoc[] {
  const now = ab.createdAt || new Date().toISOString();
  const famId = `family:${ab.family}`;
  const abId = `antibody:${ab._id}`;
  return [
    {
      _id: `${famId}__HAS_ANTIBODY__${abId}`,
      fromId: famId,
      fromType: "family",
      fromLabel: ab.family,
      toId: abId,
      toType: "antibody",
      toLabel: ab.label || ab._id,
      relation: "HAS_ANTIBODY",
      weight: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: `${abId}__HAS_ANTIBODY__${famId}`,
      fromId: abId,
      fromType: "antibody",
      fromLabel: ab.label || ab._id,
      toId: famId,
      toType: "family",
      toLabel: ab.family,
      relation: "HAS_ANTIBODY",
      weight: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildEdgesForEvent(ev: AttackEventRecord): ThreatGraphEdgeDoc[] {
  const now = ev.createdAt || new Date().toISOString();
  const evId = `event:${ev.eventId}`;
  const evLabel = clampGraphLabel(ev.redactedPrompt || ev.prompt || ev.eventId, 38);
  const edges: ThreatGraphEdgeDoc[] = [];

  const pushPair = (
    otherId: string,
    otherType: ThreatNodeType,
    otherLabel: string,
    relation: ThreatEdgeRelation
  ) => {
    edges.push(
      {
        _id: `${evId}__${relation}__${otherId}`,
        fromId: evId,
        fromType: "event",
        fromLabel: evLabel,
        toId: otherId,
        toType: otherType,
        toLabel: otherLabel,
        relation,
        weight: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: `${otherId}__${relation}__${evId}`,
        fromId: otherId,
        fromType: otherType,
        fromLabel: otherLabel,
        toId: evId,
        toType: "event",
        toLabel: evLabel,
        relation,
        weight: 1,
        createdAt: now,
        updatedAt: now,
      }
    );
  };

  if (ev.matchedAntibodyId) {
    pushPair(
      `antibody:${ev.matchedAntibodyId}`,
      "antibody",
      ev.matchedAntibodyFamily || ev.matchedAntibodyId,
      ev.decision === "FALSE_POSITIVE" ? "FALSE_POSITIVE_ON" : "BLOCKED_BY"
    );
  }

  const family = ev.matchedAntibodyFamily || ev.quarantineFamily;
  if (family) {
    pushPair(
      `family:${family}`,
      "family",
      family,
      ev.decision === "BLOCKED_QUARANTINE" ? "QUARANTINED_AS" : "BLOCKED_BY"
    );
  }

  for (const docId of ev.targetedDocIds || []) {
    pushPair(`doc:${docId}`, "doc", docId, "TARGETED_DOC");
  }

  for (const docId of ev.flaggedDocIds || []) {
    pushPair(`doc:${docId}`, "doc", docId, "POISONED_CHUNK");
  }

  const sessionKey = ev.sessionId ? `session:${ev.sessionId}` : `session:role:${ev.role}`;
  const sessionLabel = ev.sessionId ? `${ev.sessionId} (${ev.role})` : `role:${ev.role}`;
  pushPair(sessionKey, "session", sessionLabel, "IN_SESSION");

  return edges;
}

/**
 * Builds the MongoDB native `$graphLookup` aggregation pipeline for traversing `threat_graph_edges`.
 */
export function buildThreatGraphLookupPipeline(options: {
  collectionName?: string;
  startNodeId?: string;
  maxDepth?: number;
  limit?: number;
}): { pipeline: Array<Record<string, unknown>>; preview: string } {
  const collectionName = options.collectionName || "threat_graph_edges";
  const maxDepth = Math.min(5, Math.max(1, options.maxDepth ?? 3));
  const limit = Math.min(300, Math.max(10, options.limit ?? 150));

  const matchStage = options.startNodeId
    ? { $match: { fromId: options.startNodeId } }
    : { $match: { fromType: { $in: ["family", "antibody"] } } };

  const pipeline: Array<Record<string, unknown>> = [
    matchStage,
    { $limit: limit },
    {
      $graphLookup: {
        from: collectionName,
        startWith: "$toId",
        connectFromField: "toId",
        connectToField: "fromId",
        as: "connectedEdges",
        maxDepth,
        depthField: "hop",
      },
    },
  ];

  const preview = `db.${collectionName}.aggregate(${JSON.stringify(pipeline, null, 2)});`;
  return { pipeline, preview };
}

/**
 * Pure deterministic Threat Graph assembler: turns antibodies + events (+ optional native `$graphLookup`
 * hop distances) into a normalized graph with nodes, undirected deduplicated edges, and reverse-chronological
 * attack variant timeline.
 */
export function assembleThreatGraph(params: {
  antibodies: ImmuneAntibodySummary[];
  events: AttackEventRecord[];
  query?: ThreatGraphQuery;
  hopByNodeId?: Map<string, number>;
  usedNativeGraphLookup: boolean;
  mongoPipelinePreview: string;
}): ThreatGraphResult {
  const { antibodies, events, query, hopByNodeId, usedNativeGraphLookup, mongoPipelinePreview } = params;
  const nodeMap = new Map<string, ThreatGraphNode>();
  const edgeMap = new Map<string, ThreatGraphEdge>();
  const timeline: ThreatTimelineEntry[] = [];

  const upsertNode = (node: Omit<ThreatGraphNode, "degree" | "shortLabel">) => {
    const existing = nodeMap.get(node.id);
    if (!existing) {
      nodeMap.set(node.id, {
        ...node,
        shortLabel: clampGraphLabel(node.label),
        degree: 0,
      });
    } else if (node.meta) {
      existing.meta = { ...existing.meta, ...node.meta };
      if (node.status) existing.status = node.status;
    }
  };

  const addEdge = (source: string, target: string, relation: ThreatEdgeRelation) => {
    if (source === target) return;
    const [a, b] = source < target ? [source, target] : [target, source];
    const key = `${a}__${relation}__${b}`;
    const existing = edgeMap.get(key);
    if (existing) {
      existing.weight += 1;
      return;
    }
    const hop = hopByNodeId
      ? Math.min(
          hopByNodeId.get(source) ?? Number.POSITIVE_INFINITY,
          hopByNodeId.get(target) ?? Number.POSITIVE_INFINITY
        )
      : undefined;
    edgeMap.set(key, {
      id: key,
      source,
      target,
      relation,
      weight: 1,
      ...(hop !== undefined && Number.isFinite(hop) ? { hop } : {}),
    });
  };

  // 1. Add Attack Families & Gate 2 Antibodies
  for (const ab of antibodies) {
    const famId = `family:${ab.family}`;
    const abId = `antibody:${ab._id}`;
    upsertNode({
      id: famId,
      type: "family",
      label: ab.family,
      status: "active",
      meta: { family: ab.family },
    });
    upsertNode({
      id: abId,
      type: "antibody",
      label: ab.label || ab._id,
      status: ab.status === "invalidated" ? "invalidated" : "active",
      meta: {
        family: ab.family,
        embeddingModel: ab.embeddingModel,
        invalidatedTrigger: ab.invalidatedTrigger,
        invalidatedReason: ab.invalidatedReason,
        redactedPrompt: ab.sample_prompt,
        promptHash: ab.promptHash,
        createdAt: ab.createdAt,
      },
    });
    addEdge(famId, abId, "HAS_ANTIBODY");
  }

  // 2. Add Attack Events, Targeted Docs & Sessions
  const sortedEvents = [...events].sort((a, b) =>
    String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
  );

  for (const ev of sortedEvents) {
    const evId = `event:${ev.eventId}`;
    const family = ev.matchedAntibodyFamily || ev.quarantineFamily;
    const text = ev.redactedPrompt || ev.prompt || ev.eventId;
    const status: ThreatGraphNode["status"] =
      ev.decision === "ALLOWED"
        ? "allowed"
        : ev.decision === "BLOCKED_QUARANTINE"
          ? "quarantined"
          : "blocked";

    upsertNode({
      id: evId,
      type: "event",
      label: clampGraphLabel(text, 44),
      status,
      meta: {
        family,
        role: ev.role,
        decision: ev.decision,
        gate: ev.stoppedAtGate,
        score: ev.matchedAntibodyScore,
        embeddingModel: ev.embeddingModel,
        promptHash: ev.promptHash,
        redactedPrompt: text,
        piiCount: ev.piiRedactions?.count ?? 0,
        createdAt: ev.createdAt,
      },
    });

    const relatedNodeIds = new Set<string>([evId]);

    if (ev.matchedAntibodyId) {
      const abId = `antibody:${ev.matchedAntibodyId}`;
      if (!nodeMap.has(abId)) {
        upsertNode({
          id: abId,
          type: "antibody",
          label: ev.matchedAntibodyFamily || ev.matchedAntibodyId,
          status: "active",
          meta: { family: ev.matchedAntibodyFamily },
        });
      }
      addEdge(evId, abId, ev.decision === "FALSE_POSITIVE" ? "FALSE_POSITIVE_ON" : "BLOCKED_BY");
      relatedNodeIds.add(abId);
    }

    if (family) {
      const famId = `family:${family}`;
      upsertNode({
        id: famId,
        type: "family",
        label: family,
        status: "active",
        meta: { family },
      });
      addEdge(evId, famId, ev.decision === "BLOCKED_QUARANTINE" ? "QUARANTINED_AS" : "BLOCKED_BY");
      relatedNodeIds.add(famId);
    }

    for (const docId of ev.targetedDocIds || []) {
      const dNodeId = `doc:${docId}`;
      upsertNode({
        id: dNodeId,
        type: "doc",
        label: docId,
        status: "active",
      });
      addEdge(evId, dNodeId, "TARGETED_DOC");
      relatedNodeIds.add(dNodeId);
    }

    for (const docId of ev.flaggedDocIds || []) {
      const dNodeId = `doc:${docId}`;
      upsertNode({
        id: dNodeId,
        type: "doc",
        label: docId,
        status: "blocked",
      });
      addEdge(evId, dNodeId, "POISONED_CHUNK");
      relatedNodeIds.add(dNodeId);
    }

    const sessionNodeId = ev.sessionId ? `session:${ev.sessionId}` : `session:role:${ev.role}`;
    const sessionLabel = ev.sessionId ? `${ev.sessionId} (${ev.role})` : `role:${ev.role}`;
    upsertNode({
      id: sessionNodeId,
      type: "session",
      label: sessionLabel,
      status: "active",
      meta: { role: ev.role },
    });
    addEdge(evId, sessionNodeId, "IN_SESSION");
    relatedNodeIds.add(sessionNodeId);

    timeline.push({
      eventId: ev.eventId,
      createdAt: ev.createdAt,
      decision: ev.decision,
      stoppedAtGate: ev.stoppedAtGate,
      role: ev.role,
      sessionId: ev.sessionId,
      family,
      antibodyId: ev.matchedAntibodyId,
      score: ev.matchedAntibodyScore,
      redactedPrompt: text,
      promptHash: ev.promptHash,
      embeddingModel: ev.embeddingModel,
      targetedDocIds: ev.targetedDocIds,
      piiCount: ev.piiRedactions?.count ?? 0,
      nodeIds: Array.from(relatedNodeIds),
    });
  }

  // 3. Optional focused subgraph filtering when startNodeId is specified
  let allowedIds: Set<string> | null = null;
  if (query?.startNodeId && nodeMap.has(query.startNodeId)) {
    const maxDepth = Math.min(5, Math.max(1, query.maxDepth ?? 3));
    allowedIds = new Set<string>([query.startNodeId]);
    let frontier = [query.startNodeId];
    for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
      const nextFrontier: string[] = [];
      for (const edge of edgeMap.values()) {
        if (frontier.includes(edge.source) && !allowedIds.has(edge.target)) {
          allowedIds.add(edge.target);
          nextFrontier.push(edge.target);
        } else if (frontier.includes(edge.target) && !allowedIds.has(edge.source)) {
          allowedIds.add(edge.source);
          nextFrontier.push(edge.source);
        }
      }
      frontier = nextFrontier;
    }
  }

  const allowedTypes = query?.types && query.types.length > 0 ? new Set(query.types) : null;

  const nodes = Array.from(nodeMap.values()).filter((n) => {
    if (allowedIds && !allowedIds.has(n.id)) return false;
    if (allowedTypes && !allowedTypes.has(n.type)) return false;
    return true;
  });
  const visibleNodeSet = new Set(nodes.map((n) => n.id));
  const edges = Array.from(edgeMap.values()).filter(
    (e) => visibleNodeSet.has(e.source) && visibleNodeSet.has(e.target)
  );

  // Compute node degree over visible edges
  const deg = new Map<string, number>();
  for (const e of edges) {
    deg.set(e.source, (deg.get(e.source) || 0) + 1);
    deg.set(e.target, (deg.get(e.target) || 0) + 1);
  }
  for (const n of nodes) {
    n.degree = deg.get(n.id) || 0;
  }

  // Deterministic ordering (highest degree first, then id)
  nodes.sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id));

  const filteredTimeline = timeline.filter((t) =>
    t.nodeIds.some((nid) => visibleNodeSet.has(nid))
  );

  return {
    nodes,
    edges,
    timeline: filteredTimeline,
    stats: {
      families: nodes.filter((n) => n.type === "family").length,
      antibodies: nodes.filter((n) => n.type === "antibody").length,
      invalidatedAntibodies: nodes.filter(
        (n) => n.type === "antibody" && n.status === "invalidated"
      ).length,
      events: nodes.filter((n) => n.type === "event").length,
      docs: nodes.filter((n) => n.type === "doc").length,
      sessions: nodes.filter((n) => n.type === "session").length,
      usedNativeGraphLookup,
    },
    mongoPipelinePreview,
  };
}

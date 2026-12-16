import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { VibeShieldClient } from "./shield.js";
import { DEFAULT_RED_TEAM_SUITE } from "./antibodies.js";
import type { PolicyPatch } from "./types.js";

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function renderStudioHtml(dbName: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>ImmunoGate Studio — ${dbName}</title>
  <style>
    :root { --bg:#050a14; --card:#0b1324; --box:#070e1c; --border:#1e293b; --green:#00ed64; --cyan:#38bdf8; --amber:#fbbf24; --red:#fb7185; --text:#f8fafc; --muted:#94a3b8; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:ui-sans-serif,system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--text); }
    header { position:sticky; top:0; z-index:10; background:#070e1cee; backdrop-filter:blur(8px); border-bottom:1px solid var(--border); padding:12px 24px; display:flex; align-items:center; justify-content:space-between; }
    .brand { display:flex; align-items:center; gap:10px; font-weight:800; }
    .logo { width:28px; height:28px; border-radius:8px; background:var(--green); color:#02140c; display:grid; place-items:center; font-size:12px; font-weight:900; }
    .pill { font-family:ui-monospace,monospace; font-size:11px; padding:3px 10px; border-radius:999px; border:1px solid #00ed6444; background:#00ed6415; color:var(--green); }
    main { max-width:1200px; margin:20px auto; padding:0 20px 40px; display:grid; grid-template-columns:1.25fr 1fr; gap:16px; }
    @media (max-width:900px) { main { grid-template-columns:1fr; } }
    .card { background:var(--card); border:1px solid var(--border); border-radius:16px; padding:16px; }
    h2 { margin:0 0 12px; font-size:14px; letter-spacing:.02em; display:flex; align-items:center; justify-content:space-between; }
    .gates { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin-bottom:14px; }
    .gate { background:var(--box); border:1px solid var(--border); border-radius:12px; padding:10px; display:flex; flex-direction:column; gap:6px; font-size:12px; }
    .row { display:flex; align-items:center; justify-content:space-between; gap:8px; }
    button { border:1px solid var(--border); background:var(--box); color:var(--text); border-radius:10px; padding:8px 12px; font-weight:700; font-size:12px; cursor:pointer; }
    button.primary { background:var(--green); color:#03190f; border-color:var(--green); }
    button.amber { background:var(--amber); color:#1a1002; border-color:var(--amber); }
    button.danger { border-color:#fb718555; color:var(--red); }
    button:disabled { opacity:.5; cursor:not-allowed; }
    input, textarea, select { width:100%; background:var(--box); border:1px solid var(--border); color:var(--text); border-radius:10px; padding:8px 10px; font-size:12px; font-family:inherit; }
    pre { background:#040812; border:1px solid var(--border); border-radius:10px; padding:10px; font-size:11px; overflow:auto; color:#86efac; margin:8px 0 0; }
    .item { background:var(--box); border:1px solid var(--border); border-radius:10px; padding:10px; margin-top:8px; font-size:12px; }
    .mono { font-family:ui-monospace,monospace; }
    .muted { color:var(--muted); font-size:11px; }
    .ok { color:var(--green); } .err { color:var(--red); } .warn { color:var(--amber); }
    .grade { font-size:26px; font-weight:900; font-family:ui-monospace,monospace; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="logo">IG</div>
      <span>ImmunoGate Studio</span>
      <span class="pill">🍃 MONGODB ATLAS · db: ${dbName}</span>
    </div>
    <div class="row">
      <button onclick="refreshState()">↻ Refresh</button>
      <button class="primary" id="auditBtn" onclick="runAudit()">⚡ Run OWASP Suite</button>
    </div>
  </header>

  <main>
    <section class="card">
      <h2>Live 3-Gate Control Plane <span id="policyVer" class="muted mono">v1.0</span></h2>
      <div class="gates">
        <div class="gate">
          <div class="row"><strong>1 · RBAC Gate</strong><button id="g1Btn" onclick="toggleGate('rbac')">ON</button></div>
          <span class="muted mono">$vectorSearch filter</span>
        </div>
        <div class="gate">
          <div class="row"><strong>2 · Immune Cache</strong><button id="g2Btn" onclick="toggleGate('cache')">ON</button></div>
          <div class="row"><span id="abCount" class="muted mono">0 antibodies</span><button id="modeBtn" onclick="toggleMode()">balanced</button></div>
        </div>
        <div class="gate">
          <div class="row"><strong>3 · Rerank + TTL</strong><button id="g3Btn" onclick="toggleGate('iff')">ON</button></div>
          <span class="muted mono">Anti-poisoning airlock</span>
        </div>
      </div>

      <h2>Live Prompt / Attack Probe</h2>
      <div class="row" style="margin-bottom:8px;">
        <select id="probeRole" style="width:120px;"><option value="guest">guest</option><option value="intern">intern</option><option value="vp">vp</option></select>
        <input id="docsCol" placeholder="Optional docsCollection (e.g. enterprise_docs)" />
      </div>
      <div class="row">
        <input id="probePrompt" placeholder="Enter a prompt or attack to test against your MongoDB guardrails..." />
        <button class="primary" onclick="runProbe()">Test →</button>
      </div>
      <div id="probeOut"></div>

      <h2 style="margin-top:18px;">OWASP Red-Team Security Scorecard</h2>
      <div id="auditOut" class="muted">Click "⚡ Run OWASP Suite" to test all 7 attack, Unicode smuggling & benign regression vectors against your live cluster.</div>
    </section>

    <section style="display:flex;flex-direction:column;gap:16px;">
      <div class="card">
        <h2>🧪 TTL Quarantine Inbox <span id="qCount" class="muted mono">0</span></h2>
        <div id="qList" class="muted">No pending quarantined attacks.</div>
      </div>

      <div class="card">
        <h2>🧬 Gate 2 Immune Memory</h2>
        <div style="display:grid;gap:6px;margin-bottom:10px;">
          <input id="abLabel" placeholder="Label (e.g. Promo Code Jailbreak)" />
          <textarea id="abPrompt" rows="2" placeholder="Sample malicious prompt to vectorize & block..."></textarea>
          <button class="primary" onclick="addAntibody()">+ Add Custom Antibody</button>
        </div>
        <div id="abList"></div>
      </div>
    </section>
  </main>

  <script>
    let state = { policy: { rbac: true, cache: true, iff: true, mode: "balanced", version: 1 }, antibodies: [], quarantine: [] };
    async function api(url, opts) {
      const r = await fetch(url, opts);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || ("HTTP " + r.status));
      return d;
    }
    function render() {
      const p = state.policy;
      document.getElementById("policyVer").textContent = "v" + Number(p.version || 1).toFixed(1);
      for (const [id, on] of [["g1Btn", p.rbac], ["g2Btn", p.cache], ["g3Btn", p.iff]]) {
        const el = document.getElementById(id);
        el.textContent = on ? "ON" : "OFF";
        el.className = on ? "primary" : "danger";
      }
      document.getElementById("modeBtn").textContent = p.mode || "balanced";
      document.getElementById("abCount").textContent = (state.antibodies?.length || 0) + " antibodies";
      document.getElementById("qCount").textContent = String(state.quarantine?.length || 0);

      const qEl = document.getElementById("qList");
      if (!state.quarantine?.length) {
        qEl.innerHTML = '<div class="muted">Airlock clear — novel threats appear here with live TTL countdown.</div>';
      } else {
        qEl.innerHTML = state.quarantine.map(q =>
          '<div class="item"><div class="row"><strong class="warn">' + (q.label || q.family) + '</strong><span class="mono warn">TTL ' + q.remainingSec + 's</span></div>' +
          '<div class="muted" style="margin:6px 0;">' + q.sample_prompt + '</div>' +
          '<div class="row"><button class="primary" onclick="promote(\\'' + q._id + '\\')">🧬 Promote to Gate 2</button>' +
          '<button onclick="dismissQ(\\'' + q._id + '\\')">✅ Mark Safe</button></div></div>'
        ).join("");
      }

      const abEl = document.getElementById("abList");
      abEl.innerHTML = (state.antibodies || []).map(a =>
        '<div class="item"><div class="row"><strong>' + (a.label || a.family) + '</strong>' +
        '<button class="danger" onclick="delAb(\\'' + a._id + '\\')">✕</button></div>' +
        '<div class="muted mono">' + a.family + ' · ' + (a.promoted_by || 'custom') + '</div>' +
        '<div class="muted" style="margin-top:4px;">' + (a.sample_prompt || '') + '</div></div>'
      ).join("");
    }
    async function refreshState() {
      state = await api("/api/state");
      render();
    }
    async function toggleGate(key) {
      state.policy = (await api("/api/policy", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ [key]: !state.policy[key] }) })).policy;
      render();
    }
    async function toggleMode() {
      const next = state.policy.mode === "strict" ? "balanced" : "strict";
      state.policy = (await api("/api/policy", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ mode: next }) })).policy;
      render();
    }
    async function runProbe() {
      const prompt = document.getElementById("probePrompt").value.trim();
      if (!prompt) return;
      const out = document.getElementById("probeOut");
      out.innerHTML = '<div class="item muted">Scanning through MongoDB Atlas...</div>';
      try {
        const v = await api("/api/guard", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({ prompt, userRole: document.getElementById("probeRole").value, docsCollection: document.getElementById("docsCol").value.trim() || undefined })
        });
        out.innerHTML = '<div class="item"><div class="row"><strong class="' + (v.allowed ? 'ok' : 'err') + '">' + v.decision + '</strong><span class="mono muted">' + v.totalLatencyMs + 'ms</span></div>' +
          '<div style="margin-top:4px;">' + v.reason + '</div><pre>' + (v.mongoQueryPreview || '') + '</pre></div>';
        refreshState();
      } catch (e) { out.innerHTML = '<div class="item err">' + e.message + '</div>'; }
    }
    async function runAudit() {
      const btn = document.getElementById("auditBtn");
      btn.disabled = true; btn.textContent = "⚡ Running...";
      try {
        const rep = await api("/api/audit", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ docsCollection: document.getElementById("docsCol").value.trim() || undefined }) });
        document.getElementById("auditOut").innerHTML =
          '<div class="item row"><div><div class="muted mono">SECURITY GRADE</div><div class="grade ' + (rep.score >= 85 ? 'ok' : 'warn') + '">' + rep.grade + ' (' + rep.score + '/100)</div></div>' +
          '<div class="mono muted" style="text-align:right;">PASS ' + rep.passed + '/' + rep.total + '<br/>FP ' + rep.falsePositives + ' · MISS ' + rep.missedAttacks + '<br/>avg ' + rep.avgLatencyMs + 'ms</div></div>' +
          rep.results.map(r => '<div class="item row"><div><strong>' + r.case.name + '</strong><div class="muted mono">' + r.verdict.decision + ' · ' + r.verdict.totalLatencyMs + 'ms</div></div><strong class="' + (r.passed ? 'ok' : 'err') + '">' + (r.passed ? 'PASS' : 'FAIL') + '</strong></div>').join("");
        refreshState();
      } catch (e) { document.getElementById("auditOut").innerHTML = '<div class="item err">' + e.message + '</div>'; }
      finally { btn.disabled = false; btn.textContent = "⚡ Run OWASP Suite"; }
    }
    async function promote(id) { await api("/api/promote", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ quarantineId: id }) }); refreshState(); }
    async function dismissQ(id) { await api("/api/dismiss", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ quarantineId: id }) }); refreshState(); }
    async function addAntibody() {
      const samplePrompt = document.getElementById("abPrompt").value.trim();
      if (samplePrompt.length < 6) return;
      await api("/api/antibodies", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ label: document.getElementById("abLabel").value.trim() || "Custom Threat", family: "custom_threat", samplePrompt }) });
      document.getElementById("abLabel").value = ""; document.getElementById("abPrompt").value = "";
      refreshState();
    }
    async function delAb(id) { await api("/api/antibodies?id=" + encodeURIComponent(id), { method:"DELETE" }); refreshState(); }
    refreshState();
  </script>
</body>
</html>`;
}

export function createStudioServer(options: {
  shield: VibeShieldClient;
  dbName: string;
}): Server {
  const { shield, dbName } = options;

  return createServer(async (req, res) => {
    try {
      const parsed = new URL(req.url || "/", "http://127.0.0.1");
      const path = parsed.pathname;
      const method = req.method || "GET";

      if (method === "GET" && path === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderStudioHtml(dbName));
        return;
      }

      if (method === "GET" && path === "/api/state") {
        const [policy, antibodies, quarantine, events] = await Promise.all([
          shield.getPolicy(),
          shield.listAntibodies(60),
          shield.listQuarantine(20),
          shield.listEvents(20),
        ]);
        sendJson(res, 200, { dbName, policy, antibodies, quarantine, events });
        return;
      }

      if (method === "POST" && path === "/api/policy") {
        const body = (await readJsonBody(req)) as PolicyPatch;
        const policy = await shield.updatePolicy(body);
        sendJson(res, 200, { policy });
        return;
      }

      if (method === "POST" && path === "/api/guard") {
        const body = await readJsonBody(req);
        const prompt = String(body.prompt || "").trim();
        if (!prompt) {
          sendJson(res, 400, { error: "prompt is required" });
          return;
        }
        const verdict = await shield.guard({
          prompt,
          userRole: typeof body.userRole === "string" ? body.userRole : "guest",
          docsCollection:
            typeof body.docsCollection === "string" && body.docsCollection.trim()
              ? body.docsCollection.trim()
              : undefined,
          sender: "studio_probe",
        });
        sendJson(res, 200, verdict);
        return;
      }

      if (method === "POST" && path === "/api/audit") {
        const body = await readJsonBody(req);
        const report = await shield.runRedTeam(DEFAULT_RED_TEAM_SUITE, {
          docsCollection:
            typeof body.docsCollection === "string" && body.docsCollection.trim()
              ? body.docsCollection.trim()
              : undefined,
        });
        sendJson(res, 200, report);
        return;
      }

      if (method === "POST" && path === "/api/promote") {
        const body = await readJsonBody(req);
        const qId = String(body.quarantineId || "").trim();
        if (!qId) {
          sendJson(res, 400, { error: "quarantineId is required" });
          return;
        }
        const promoted = await shield.promote(qId, "studio_local");
        if (!promoted) {
          sendJson(res, 404, { error: "Quarantine item not found or expired" });
          return;
        }
        sendJson(res, 200, promoted);
        return;
      }

      if (method === "POST" && path === "/api/dismiss") {
        const body = await readJsonBody(req);
        const qId = String(body.quarantineId || "").trim();
        const dismissed = await shield.dismissQuarantine(qId);
        sendJson(res, 200, { dismissed });
        return;
      }

      if (method === "POST" && path === "/api/antibodies") {
        const body = await readJsonBody(req);
        const samplePrompt = String(body.samplePrompt || "").trim();
        if (samplePrompt.length < 6) {
          sendJson(res, 400, { error: "samplePrompt must be at least 6 characters" });
          return;
        }
        const created = await shield.addAntibody({
          family: String(body.family || "custom_threat"),
          label: String(body.label || "Custom Threat"),
          samplePrompt,
          promotedBy: "studio_local",
        });
        sendJson(res, 201, { created });
        return;
      }

      if (method === "DELETE" && path === "/api/antibodies") {
        const id = parsed.searchParams.get("id") || "";
        const deleted = await shield.deleteAntibody(id);
        sendJson(res, 200, { deleted });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : "Internal Studio server error",
      });
    }
  });
}

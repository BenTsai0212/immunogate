# Security Policy & Threat Model — ImmunoGate

ImmunoGate is an open-source, MongoDB Atlas–native **3-Gate RAG Security & Governance Layer**. We believe security tooling earns trust through **transparent threat modeling, honest boundaries, and independently reproducible evaluations** — never by claiming 100% protection.

---

## 1. Supported Versions

| Version | Status | Security Fixes |
| :--- | :--- | :--- |
| `1.4.x` / `main` | Active | Supported |
| `1.0.x` – `1.3.x` | Maintenance | Upgrade to latest `1.4.x` |
| `0.1.0-buildathon` | Archived prototype | Not supported |

---

## 2. Reporting a Vulnerability

Please **do not** open public GitHub issues for undisclosed security vulnerabilities (such as RBAC pre-filter bypasses, Studio authentication bypasses, ReDoS in sanitizers/regex exceptions, or cache-poisoning flaws).

1. Report privately via **GitHub Security Advisories** (`Security` → `Advisories` → `Report a vulnerability` on `BenTsai0212/immunogate`).
2. Include reproduction steps, affected SDK version (`immunogate`), MongoDB / Node.js version, and expected vs actual behavior.
3. We aim to acknowledge reports within **72 hours** and publish a coordinated fix + advisory once verified.

---

## 3. Security Architecture & Trust Boundaries

ImmunoGate explicitly separates **deterministic security controls** from **probabilistic defense-in-depth**:

### A. Deterministic Controls (Hard Guarantees — Enforced in Code / Database)

| Control | Mechanism | Guarantee & Precondition |
| :--- | :--- | :--- |
| **Gate 1 RBAC Pre-Filter** | MongoDB Atlas `$vectorSearch` `filter: { [roleField]: { $in: allowedTags } }` | Unauthorized documents are excluded inside MongoDB before retrieval returns to Node.js. **Precondition:** caller supplies verified server-side roles via `getRole(req)` and documents carry accurate access tags. |
| **Fail-Closed Middleware (`withImmunoGate`)** | Ignores client-supplied `body.role`; defaults to `"guest"` if `getRole` is missing or throws | Prevents horizontal/vertical privilege escalation via tampered request bodies. |
| **Collision-Resistant Cache Keys** | Full-prompt model-scoped **SHA-256** digest in `prompt_cache` | Prevents prefix-truncation cache poisoning and cross-model vector reuse; raw plaintext prompts are never stored in `prompt_cache`. |
| **Deterministic Unicode Stripping** | Strips invisible zero-width chars, bidirectional overrides, and Unicode Tag smuggling (`U+E0000–U+E007F`) | Removes hidden ASCII tag payloads prior to embedding, scanning, and LLM execution. |
| **Fail-Closed Judge & Bounded Fallback** | `onJudgeError: "block"` and `allowFallbackScan: false` / `fallbackScanLimit` | Prevents silent fail-open on upstream judge outages or Atlas `$vectorSearch` index misconfigurations. |
| **Privacy-First Telemetry & Tiered TTL** | `redactPii()` before persistence; native MongoDB TTL on `ALLOWED` events (`expireAfterSeconds: 0`) | Minimizes sensitive PII retention while preserving blocked/quarantined threats for audit. |
| **Append-Only Governance & Calibration** | Insert-only `antibody_audit_log`, automatic invalidation on FP/model drift, and non-disableable 1-in-5 human spot-check | Prevents silent antibody poisoning, cross-model vector drift, and unreviewed auto-promotion. |

### B. Probabilistic & Heuristic Defense-in-Depth (Risk Reduction, Not Hard Guarantees)

| Control | Mechanism | Known Limitations |
| :--- | :--- | :--- |
| **Post-Retrieval Chunk Scanner** | Pattern scanning for override phrases, ChatML delimiters, and markdown exfiltration beacons + `wrapUntrustedContext()` | Effective against known explicit indirect payloads; cannot guarantee detection of subtle semantic or novel encoded document hijacks alone. |
| **Gate 2 Semantic Immune Memory** | `$vectorSearch` similarity against promoted `immune_memory` patterns (using `voyage-3.5` or configured embeddings) | Vulnerable to novel unseen paraphrases, adaptive evasion, low-resource languages, or encoding obfuscation until detected by Gate 3 and promoted. Similarity thresholds (`0.77` / `0.67`) depend on the chosen embedding model. |
| **Gate 3 Pluggable Intent Judge + TTL Airlock** | Dedicated classifier (`prompt-guard`: Meta Llama Prompt Guard 2 / ProtectAI DeBERTa) → LLM Judge (`gemini` / `openai`) → `voyage-rerank` / offline heuristic fallback | Offline heuristic mode is a sub-millisecond baseline (`0.0%` FPR, lower recall on unseen paraphrases). Retrieval rerankers (`voyage-rerank`) exhibit high FPR on benign trigger-word prompts (`64.7%` on `NotInject`), which is why `auto` mode prioritizes dedicated classifiers and LLM judges. All neural judges still have non-zero FN/FP rates — hence mandatory human-in-the-loop calibration. |

---

## 4. OWASP Top 10 for LLM Applications (2025) Coverage Matrix

| OWASP LLM ID | Risk | ImmunoGate Posture | Notes / What to Pair With |
| :--- | :--- | :--- | :--- |
| **LLM01:2025** | Prompt Injection (Direct & Indirect) | **Primary Defense** (Gates 1, 2, 3 + Unicode Strip + `wrapUntrustedContext`) | Plug in a dedicated classifier (`prompt-guard`) or live LLM judge (`gemini` / `openai`) in production; see transparent external results in [`docs/EXTERNAL_BENCHMARK.md`](./docs/EXTERNAL_BENCHMARK.md). |
| **LLM02:2025** | Sensitive Information Disclosure | **Partial (Retrieval & Telemetry)** | Gate 1 RBAC prevents unauthorized doc retrieval; `redactPii()` masks stored telemetry. **Not covered:** LLM output DLP scanning (pair with an output guardrail). |
| **LLM03:2025** | Supply Chain | **AppSec Hygiene** | CodeQL SAST + `npm audit` in CI; zero-lock-in BYO-Atlas architecture. Does not audit third-party model weights. |
| **LLM04:2025** | Data and Model Poisoning | **Primary Governance** (TTL Airlock + Calibrated Trust + Auto-Invalidation) | Prevents unverified attacks from poisoning `immune_memory`; 1-in-5 mandatory human spot-check & instant FP rollback. |
| **LLM05:2025** | Improper Output Handling | **Out of Scope** | Sanitize/encode LLM outputs before rendering HTML, SQL, or shell commands in your app. |
| **LLM06:2025** | Excessive Agency | **Partial (Input Gate)** | Blocks known tool-hijack prompts before LLM execution; **always** enforce server-side tool authorization and human approval on destructive actions. |
| **LLM07:2025** | System Prompt Leakage | **Primary Defense** (Gate 2 + Gate 3) | Detects direct/roleplay prompt extraction attempts; never store real secrets inside system prompts. |
| **LLM08:2025** | Vector and Embedding Weaknesses | **Primary Defense** (Gate 1 RBAC + Model-Drift Auto-Invalidation) | Pre-filters vectors by access tag in Atlas and auto-invalidates patterns on embedding model changes. |
| **LLM09:2025** | Misinformation | **Out of Scope** | Use grounded citation checks and domain evals. |
| **LLM10:2025** | Unbounded Consumption | **Partial (Gate 2 Zero-Token Short-Circuit)** | Stops repeat/paraphrased attacks in ~9ms with 0 LLM tokens; pair with API gateway rate limiting and per-tenant token budgets. |

---

## 5. Explicit Non-Goals

ImmunoGate is **not** a drop-in replacement for:
- **Server-side Authentication / Identity Management** (JWT verification, OAuth/SSO, session security).
- **LLM Output Guardrails / Response DLP** (scanning model completions for PII, toxicity, or XSS).
- **Multi-turn Conversation State Firewalls** (current `withImmunoGate` evaluates the current prompt + retrieved chunks; split-turn crescendo attacks require conversation-window inspection).
- **Database Network Security** (Atlas IP access lists, TLS, least-privilege MongoDB users).

---

## 6. Hardening Control-Plane & Studio Deployments

- **Local Developer Studio (`npx immunogate studio`)** binds strictly to `127.0.0.1` by default.
- **Team / Internal Network Deployments**: Always configure authentication when exposing Studio or custom control-plane endpoints beyond localhost:
  - CLI: `npx immunogate studio --token "$IMMUNOGATE_STUDIO_TOKEN"` (or `IMMUNOGATE_STUDIO_TOKEN` env var) enforces constant-time Bearer / `x-immunogate-token` authentication on all `/api/*` endpoints and prompts for the token in the Studio UI.
  - Programmatic API: pass `authToken` or a custom `authorize(req)` hook into `createStudioServer({ shield, dbName, authToken, authorize })`.
- **Hosted Public Playground (`immunogate.vercel.app`)**: Intentionally leaves demo toggles unauthenticated for zero-friction evaluation, mitigated by per-IP rate limiting, daily sandbox quota caps, session-scoped graph/history views, and non-sensitive demo documents. Never reuse unauthenticated demo routes in production apps.

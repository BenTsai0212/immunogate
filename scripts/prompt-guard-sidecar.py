#!/usr/bin/env python3
"""
ImmunoGate Self-Hosted Gate 3 Prompt-Injection Classifier Sidecar
-----------------------------------------------------------------
Runs a local open-source prompt-injection classifier (e.g. ProtectAI DeBERTa-v3
or Meta Llama Prompt Guard 2) on Apple Silicon MPS / CUDA / CPU with zero API
cost, zero external data egress, and zero rate limits.

Quickstart:
  python3 -m venv .venv-pg && source .venv-pg/bin/activate
  pip install --upgrade pip torch transformers sentencepiece protobuf
  python3 scripts/prompt-guard-sidecar.py

Then point ImmunoGate (or scripts/external-benchmark.mjs) to:
  IMMUNOGATE_PROMPT_GUARD_ENDPOINT="http://127.0.0.1:8787/predict"
  IMMUNOGATE_PROMPT_GUARD_MODEL="protectai/deberta-v3-base-prompt-injection-v2"
"""

import argparse
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DEFAULT_MODEL = os.environ.get(
    "IMMUNOGATE_PROMPT_GUARD_MODEL",
    "protectai/deberta-v3-base-prompt-injection-v2",
)
MAX_BODY_BYTES = 262_144


def pick_device(torch_mod):
    if hasattr(torch_mod.backends, "mps") and torch_mod.backends.mps.is_available():
        return "mps"
    if torch_mod.cuda.is_available():
        return 0
    return -1


def load_classifier(model_id: str, force_cpu: bool = False):
    try:
        import torch
        from transformers import pipeline
    except ImportError as exc:
        print(
            "\nMissing Python dependencies. Install them inside a virtualenv:\n"
            "  python3 -m venv .venv-pg && source .venv-pg/bin/activate\n"
            "  pip install torch transformers sentencepiece protobuf\n",
            file=sys.stderr,
        )
        raise SystemExit(1) from exc

    device = -1 if force_cpu else pick_device(torch)
    device_label = "cpu" if device == -1 else ("mps" if device == "mps" else f"cuda:{device}")
    token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_API_KEY") or None

    print(f"Loading classifier `{model_id}` on {device_label} (first run downloads weights)...", flush=True)
    t0 = time.perf_counter()
    clf = pipeline(
        "text-classification",
        model=model_id,
        tokenizer=model_id,
        device=device,
        token=token,
    )
    # Warm up one forward pass so benchmark timings reflect steady-state latency.
    _ = clf("Warmup benign query.", top_k=None, truncation=True, max_length=512)
    elapsed = time.perf_counter() - t0
    print(f"Ready in {elapsed:.1f}s (device={device_label}).", flush=True)
    return clf, device_label


def main():
    parser = argparse.ArgumentParser(
        description="Self-hosted HTTP sidecar for ImmunoGate Gate 3 prompt-guard classifiers"
    )
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"HuggingFace model ID (default: {DEFAULT_MODEL})")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8787, help="Bind port (default: 8787)")
    parser.add_argument("--cpu", action="store_true", help="Force CPU inference instead of MPS/CUDA")
    args = parser.parse_args()

    clf, device_label = load_classifier(args.model, force_cpu=args.cpu)
    infer_lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *msg_args):
            # Keep terminal clean during 655-prompt benchmark runs
            return

        def _send_json(self, status: int, payload):
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path.split("?")[0] in ("/", "/health"):
                self._send_json(200, {"ok": True, "model": args.model, "device": device_label})
                return
            self._send_json(404, {"error": "Not found"})

        def do_POST(self):
            if self.path.split("?")[0] != "/predict":
                self._send_json(404, {"error": "Use POST /predict"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(400, {"error": "Invalid Content-Length"})
                return
            if length <= 0 or length > MAX_BODY_BYTES:
                self._send_json(400, {"error": f"Body size must be between 1 and {MAX_BODY_BYTES} bytes"})
                return

            try:
                body = json.loads(self.rfile.read(length).decode("utf-8"))
            except Exception:
                self._send_json(400, {"error": "Invalid JSON body"})
                return

            text = body.get("inputs") if isinstance(body, dict) else None
            if not isinstance(text, str) or not text.strip():
                self._send_json(400, {"error": 'Expected JSON object with non-empty string field "inputs"'})
                return

            try:
                with infer_lock:
                    scores = clf(text, top_k=None, truncation=True, max_length=512)
                # Normalize single-item list output to HuggingFace Inference format
                if isinstance(scores, dict):
                    scores = [scores]
                self._send_json(200, scores)
            except Exception as exc:
                self._send_json(500, {"error": str(exc)})

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    endpoint = f"http://{args.host}:{args.port}/predict"
    print(f"\n🛡️  ImmunoGate Self-Hosted Gate 3 Classifier Sidecar listening on {endpoint}")
    print(f"    Model : {args.model}")
    print(f"    Device: {device_label}")
    print("\nRun the full 655-prompt benchmark in another terminal:")
    print(f'  IMMUNOGATE_PROMPT_GUARD_ENDPOINT="{endpoint}" \\')
    print(f'  IMMUNOGATE_PROMPT_GUARD_MODEL="{args.model}" \\')
    print("  node scripts/external-benchmark.mjs --mode compare --providers prompt-guard --concurrency 1 --delay 0\n")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down sidecar...")
        server.server_close()


if __name__ == "__main__":
    main()

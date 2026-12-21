#!/usr/bin/env node
/**
 * ImmunoGate 60-Second Demo Voiceover Muxer (ElevenLabs + ffmpeg)
 * ----------------------------------------------------------------
 * Reads ELEVENLABS_API_KEY from `.env.local` on your machine (zero secret sharing),
 * generates 5 studio-quality narration clips aligned to the 5-shot 60s master video,
 * writes an `.srt` subtitle track, and muxes everything into a ready-to-post MP4.
 *
 * Usage:
 *   node scripts/add-elevenlabs-voice.mjs --input path/to/immunogate-demo-60s-master.mp4
 *
 * Optional flags:
 *   --output immunogate-demo-60s-narrated.mp4
 *   --voice  JBFqnCBsd6RMkjVDRZzb   (ElevenLabs George — clear narrator; override with any Voice ID)
 *   --model  eleven_turbo_v2_5
 *   --burn-subtitles                (burn crisp bottom subtitles directly into the video)
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

function loadDotEnvLocal() {
  for (const name of [".env.local", ".env"]) {
    const p = path.resolve(process.cwd(), name);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const key = m[1];
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

function getArg(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return fallback;
  return process.argv[idx + 1] ?? fallback;
}

const SHOTS = [
  {
    id: 1,
    startSec: 0.2,
    endSec: 10.2,
    spoken:
      "Writing don't leak secrets in a system prompt isn't access control. Turn off database RBAC for one second, and an intern just leaked a 42 million pound M and A term sheet.",
    subtitle:
      "Writing 'don't leak secrets' in a system prompt isn't access control.\nTurn off DB RBAC, and an intern leaks a £42M M&A term sheet.",
  },
  {
    id: 2,
    startSec: 10.6,
    endSec: 22.0,
    spoken:
      "ImmunoGate enforces deterministic RBAC inside MongoDB Atlas vector search. Restricted chunks never leave the database or enter LLM context.",
    subtitle:
      "ImmunoGate enforces deterministic RBAC inside MongoDB Atlas $vectorSearch —\nrestricted chunks never enter LLM context.",
  },
  {
    id: 3,
    startSec: 22.6,
    endSec: 36.0,
    spoken:
      "When a novel jailbreak hits Gate 3, we never silently auto-poison your blocklist. It lands in a native MongoDB TTL Airlock with human-calibrated review and mandatory one-in-five spot checks.",
    subtitle:
      "Novel jailbreaks never auto-poison your blocklist.\nThey stage in a native MongoDB TTL Airlock with 1-in-5 human spot-checks.",
  },
  {
    id: 4,
    startSec: 36.6,
    endSec: 48.0,
    spoken:
      "Every attack family, pattern, variant, and targeted document is traced natively with MongoDB graph lookup, zero Neo4j. If a pattern causes a false positive or you switch embedding models, it auto-invalidates.",
    subtitle:
      "Native MongoDB $graphLookup traces every attack lineage (zero Neo4j).\nFalse positives or model drift auto-invalidate affected patterns.",
  },
  {
    id: 5,
    startSec: 48.6,
    endSec: 59.5,
    spoken:
      "One MongoDB Atlas cluster. Five lines of TypeScript. MIT open source, with full five-engine external benchmarks published in the repo. Try it live at immunogate dot vercel dot app.",
    subtitle:
      "1 MongoDB Atlas cluster · 5 lines of TypeScript · MIT Open Source\n5-engine 655-prompt benchmarks · immunogate.vercel.app",
  },
];

function fmtSrtTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  return (
    String(h).padStart(2, "0") +
    ":" +
    String(m).padStart(2, "0") +
    ":" +
    String(s).padStart(2, "0") +
    "," +
    String(ms).padStart(3, "0")
  );
}

function buildSrt() {
  return (
    SHOTS.map((shot) => `${shot.id}\n${fmtSrtTime(shot.startSec)} --> ${fmtSrtTime(shot.endSec)}\n${shot.subtitle}\n`).join(
      "\n"
    ) + "\n"
  );
}

async function synthesizeClip({ apiKey, voiceId, modelId, text, outPath }) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
      "xi-api-key": apiKey,
    },
    body: JSON.stringify({
      text,
      model_id: modelId,
      voice_settings: {
        stability: 0.55,
        similarity_boost: 0.78,
        style: 0.15,
        use_speaker_boost: true,
      },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`ElevenLabs HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(outPath, buf);
}

async function main() {
  loadDotEnvLocal();
  const apiKey = process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_API_KEY;
  if (!apiKey) {
    console.error("Missing ELEVENLABS_API_KEY in .env.local (or environment).");
    process.exit(1);
  }

  const inputVideo = path.resolve(
    getArg("--input", "docs/assets/immunogate-demo-60s-master.mp4")
  );
  const outputVideo = path.resolve(
    getArg("--output", "immunogate-demo-60s-narrated.mp4")
  );
  const voiceId = getArg("--voice", process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb");
  const modelId = getArg("--model", process.env.ELEVENLABS_MODEL_ID || "eleven_turbo_v2_5");
  const burnSubtitles = process.argv.includes("--burn-subtitles");

  if (!fs.existsSync(inputVideo)) {
    console.error(`Input video not found: ${inputVideo}`);
    console.error("Make sure you pulled the latest branch or pass --input path/to/video.mp4");
    process.exit(1);
  }

  const tmpDir = path.resolve(process.cwd(), ".tmp-demo-audio");
  fs.mkdirSync(tmpDir, { recursive: true });

  const srtPath = outputVideo.replace(/\.mp4$/i, ".srt");
  fs.writeFileSync(srtPath, buildSrt(), "utf8");
  console.log(`✓ Wrote subtitles: ${srtPath}`);

  const clipPaths = [];
  for (const shot of SHOTS) {
    const clipPath = path.join(tmpDir, `shot-${shot.id}.mp3`);
    process.stdout.write(`→ Synthesizing Shot ${shot.id}/5 (${shot.startSec}s–${shot.endSec}s) via ElevenLabs... `);
    await synthesizeClip({ apiKey, voiceId, modelId, text: shot.spoken, outPath: clipPath });
    console.log("OK");
    clipPaths.push({ shot, clipPath });
  }

  // Build ffmpeg filter_complex to align each clip cleanly to its exact shot timestamp
  const ffArgs = ["-y", "-i", inputVideo];
  for (const { clipPath } of clipPaths) {
    ffArgs.push("-i", clipPath);
  }

  const audioFilters = [];
  const mixInputs = [];
  clipPaths.forEach(({ shot }, idx) => {
    const inputIdx = idx + 1;
    const delayMs = Math.round(shot.startSec * 1000);
    const label = `a${idx}`;
    audioFilters.push(`[${inputIdx}:a]adelay=${delayMs}|${delayMs},volume=1.15[${label}]`);
    mixInputs.push(`[${label}]`);
  });
  audioFilters.push(`${mixInputs.join("")}amix=inputs=${clipPaths.length}:duration=longest:normalize=0[aout]`);

  if (burnSubtitles) {
    const escapedSrt = srtPath.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
    const style =
      "FontName=Helvetica,FontSize=20,PrimaryColour=&H00FFFFFF,OutlineColour=&H00001E2B,BackColour=&H90001E2B,BorderStyle=4,Outline=1,Shadow=0,MarginV=24";
    ffArgs.push(
      "-filter_complex",
      `${audioFilters.join(";")};[0:v]subtitles='${escapedSrt}':force_style='${style}'[vout]`,
      "-map",
      "[vout]",
      "-map",
      "[aout]",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p"
    );
  } else {
    ffArgs.push(
      "-filter_complex",
      audioFilters.join(";"),
      "-map",
      "0:v",
      "-map",
      "[aout]",
      "-c:v",
      "copy"
    );
  }

  ffArgs.push("-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", outputVideo);

  console.log("→ Muxing ElevenLabs audio onto 60s master video via ffmpeg...");
  execFileSync("ffmpeg", ffArgs, { stdio: "inherit" });
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`\n🎉 Ready to share: ${outputVideo}`);
  console.log(`   Subtitles file: ${srtPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

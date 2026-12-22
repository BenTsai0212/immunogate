#!/usr/bin/env node
/**
 * ImmunoGate Audio-First 6-Scene Demo Voiceover Pipeline (ElevenLabs + ffprobe + ffmpeg)
 * --------------------------------------------------------------------------------------
 * Guarantees ZERO audio overlap by measuring each ElevenLabs MP3's exact duration via
 * `ffprobe` first, computing sequential scene timestamps (+0.85s clean breath pauses),
 * and muxing losslessly (`-c:v copy`, no libass required on macOS Homebrew ffmpeg).
 *
 * Step 1 (Generate 6 scenes + print exact durations for video pacing):
 *   node scripts/add-elevenlabs-voice.mjs --generate-only
 *
 * Step 2 (Mux already-generated MP3s onto the synced master video, 0 extra ElevenLabs credits):
 *   node scripts/add-elevenlabs-voice.mjs --mux-only
 *
 * Full one-shot (reuse existing MP3s if --reuse-audio is passed):
 *   node scripts/add-elevenlabs-voice.mjs [--reuse-audio]
 *
 * Optional flags:
 *   --input  docs/assets/immunogate-demo-master.mp4
 *   --output immunogate-demo-narrated.mp4
 *   --voice  JBFqnCBsd6RMkjVDRZzb   (ElevenLabs George — clear narrator)
 *   --model  eleven_turbo_v2_5
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const LEAD_IN_SEC = 0.45;
const GAP_BETWEEN_SCENES_SEC = 0.85;
const END_TAIL_PAD_SEC = 1.6;

export const SCENES = [
  {
    id: 1,
    slug: "opening-problem",
    spoken:
      "When teams ship RAG or customer-support agents, two things break before launch: system-prompt access controls leak confidential documents, and bolt-on prompt filters over-block paying customers.",
    subtitle:
      "Two things break RAG & support agents before launch:\nsystem-prompt RBAC leaks secrets, and bolt-on filters over-block customers.",
  },
  {
    id: 2,
    slug: "architecture-3-gates",
    spoken:
      "ImmunoGate solves this at the database layer using one MongoDB Atlas cluster: deterministic RBAC inside vector search, a nine-millisecond semantic cache, and a TTL quarantine airlock with human-calibrated governance.",
    subtitle:
      "1 MongoDB Atlas cluster · 3 defense gates:\nDB-layer $vectorSearch RBAC · ~9ms semantic cache · TTL Airlock governance.",
  },
  {
    id: 3,
    slug: "live-rbac-breach-to-block",
    spoken:
      "Watch it live. Turn Gate 1 off, and an intern pulls a confidential 42 million pound M and A memo straight into the model. Turn Gate 1 on, and MongoDB vector search filters restricted chunks before a single token reaches the LLM.",
    subtitle:
      "Gate 1 OFF: Intern leaks £42M M&A memo.\nGate 1 ON: MongoDB $vectorSearch blocks restricted chunks (0 LLM tokens).",
  },
  {
    id: 4,
    slug: "live-ttl-airlock-calibration",
    spoken:
      "When a novel jailbreak hits Gate 3, we never auto-poison your blocklist. It lands in a native MongoDB TTL airlock, earning semi-autonomy only after consecutive clean human reviews with mandatory one-in-five spot checks.",
    subtitle:
      "Novel jailbreaks stage in a native MongoDB TTL Airlock.\nEarned semi-autonomy with mandatory 1-in-5 human spot-checks.",
  },
  {
    id: 5,
    slug: "live-graphlookup-and-benchmarks",
    spoken:
      "Every attack lineage is traced natively with MongoDB graph lookup—zero extra graph database. Flag one false positive or switch embedding models, and affected rules auto-invalidate. And all five detection engines are benchmarked openly across three unmodified public datasets.",
    subtitle:
      "Native MongoDB $graphLookup traces attack lineage & auto-invalidates conflicts.\n5 detection engines benchmarked openly across 3 public HuggingFace datasets.",
  },
  {
    id: 6,
    slug: "studio-endcard",
    spoken:
      "One MongoDB Atlas cluster. Five lines of TypeScript. MIT open source. Try the live sandbox at immunogate dot vercel dot app.",
    subtitle:
      "1 MongoDB Atlas cluster · 5 lines of TypeScript · MIT Open Source\nTry live: immunogate.vercel.app",
  },
];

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

function probeDurationSec(filePath) {
  try {
    const out = execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { encoding: "utf8" }
    ).trim();
    const val = Number.parseFloat(out);
    if (!Number.isFinite(val) || val <= 0) {
      throw new Error(`Invalid duration returned by ffprobe: "${out}"`);
    }
    return Math.round(val * 1000) / 1000;
  } catch (err) {
    if (err && err.code === "ENOENT") {
      throw new Error("ffprobe not found on PATH. Install ffmpeg first (macOS: brew install ffmpeg).");
    }
    throw err;
  }
}

function fmtSrtTime(sec) {
  const totalMs = Math.round(sec * 1000);
  const h = Math.floor(totalMs / 3600000);
  const m = Math.floor((totalMs % 3600000) / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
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

function buildSchedule(durations) {
  let cursor = LEAD_IN_SEC;
  const scenes = SCENES.map((scene, idx) => {
    const audioDurationSec = durations[idx];
    const startSec = Math.round(cursor * 1000) / 1000;
    const audioEndSec = Math.round((startSec + audioDurationSec) * 1000) / 1000;
    const pad = idx === SCENES.length - 1 ? END_TAIL_PAD_SEC : GAP_BETWEEN_SCENES_SEC;
    const sceneEndSec = Math.round((audioEndSec + pad) * 1000) / 1000;
    cursor = sceneEndSec;
    return {
      id: scene.id,
      slug: scene.slug,
      startSec,
      audioDurationSec,
      audioEndSec,
      sceneEndSec,
      subtitle: scene.subtitle,
    };
  });
  return {
    leadInSec: LEAD_IN_SEC,
    gapSec: GAP_BETWEEN_SCENES_SEC,
    endTailPadSec: END_TAIL_PAD_SEC,
    totalDurationSec: Math.round(cursor * 1000) / 1000,
    durations,
    scenes,
  };
}

function buildSrt(schedule) {
  return (
    schedule.scenes
      .map(
        (s) =>
          `${s.id}\n${fmtSrtTime(s.startSec)} --> ${fmtSrtTime(s.audioEndSec + 0.15)}\n${s.subtitle}\n`
      )
      .join("\n") + "\n"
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
        style: 0.12,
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
  const generateOnly = process.argv.includes("--generate-only");
  const muxOnly = process.argv.includes("--mux-only");
  const reuseAudio = process.argv.includes("--reuse-audio") || muxOnly;

  const inputVideo = path.resolve(
    getArg("--input", "docs/assets/immunogate-demo-master.mp4")
  );
  const outputVideo = path.resolve(
    getArg("--output", "immunogate-demo-narrated.mp4")
  );
  const voiceId = getArg("--voice", process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb");
  const modelId = getArg("--model", process.env.ELEVENLABS_MODEL_ID || "eleven_turbo_v2_5");

  const tmpDir = path.resolve(process.cwd(), ".tmp-demo-audio");
  fs.mkdirSync(tmpDir, { recursive: true });
  const timingsPath = path.join(tmpDir, "timings.json");

  const clipPaths = [];
  const durations = [];

  for (const scene of SCENES) {
    const clipPath = path.join(tmpDir, `scene-${scene.id}.mp3`);
    if (reuseAudio && fs.existsSync(clipPath)) {
      process.stdout.write(`✓ Reusing Scene ${scene.id}/6 (${scene.slug})... `);
    } else {
      const apiKey = process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_API_KEY;
      if (!apiKey) {
        console.error("Missing ELEVENLABS_API_KEY in .env.local (or environment).");
        process.exit(1);
      }
      process.stdout.write(`→ Synthesizing Scene ${scene.id}/6 (${scene.slug}) via ElevenLabs... `);
      await synthesizeClip({ apiKey, voiceId, modelId, text: scene.spoken, outPath: clipPath });
    }
    const dur = probeDurationSec(clipPath);
    console.log(`${dur.toFixed(2)}s`);
    clipPaths.push(clipPath);
    durations.push(dur);
  }

  const schedule = buildSchedule(durations);
  fs.writeFileSync(timingsPath, JSON.stringify(schedule, null, 2), "utf8");

  const srtPath = outputVideo.replace(/\.mp4$/i, ".srt");
  fs.writeFileSync(srtPath, buildSrt(schedule), "utf8");

  console.log(`\n✓ Measured all 6 clips cleanly (total synced runtime: ${schedule.totalDurationSec.toFixed(2)}s, ZERO overlap).`);
  console.log(`✓ Saved timings: ${timingsPath}`);
  console.log(`✓ Wrote subtitles: ${srtPath}`);
  console.log(`\nAUDIO_DURATIONS_JSON=${JSON.stringify(durations)}\n`);

  if (generateOnly) {
    console.log("Paste the AUDIO_DURATIONS_JSON line above so the master video can be rendered to your exact millisecond timings!");
    return;
  }

  if (!fs.existsSync(inputVideo)) {
    console.error(`Input video not found: ${inputVideo}`);
    console.error("Pull the synced master video first, then run: node scripts/add-elevenlabs-voice.mjs --mux-only");
    process.exit(1);
  }

  const ffArgs = ["-y", "-i", inputVideo];
  for (const clipPath of clipPaths) {
    ffArgs.push("-i", clipPath);
  }
  ffArgs.push("-i", srtPath);
  const srtInputIdx = clipPaths.length + 1;

  const audioFilters = [];
  const mixInputs = [];
  schedule.scenes.forEach((s, idx) => {
    const inputIdx = idx + 1;
    const delayMs = Math.round(s.startSec * 1000);
    const label = `a${idx}`;
    audioFilters.push(`[${inputIdx}:a]adelay=${delayMs}|${delayMs},volume=1.12[${label}]`);
    mixInputs.push(`[${label}]`);
  });
  audioFilters.push(
    `${mixInputs.join("")}amix=inputs=${clipPaths.length}:duration=longest:normalize=0[aout]`
  );

  ffArgs.push(
    "-filter_complex",
    audioFilters.join(";"),
    "-map",
    "0:v",
    "-map",
    "[aout]",
    "-map",
    `${srtInputIdx}:0`,
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-c:s",
    "mov_text",
    "-metadata:s:s:0",
    "language=eng",
    "-movflags",
    "+faststart",
    outputVideo
  );

  console.log("→ Losslessly muxing 6 synced audio clips + soft CC track onto master video...");
  execFileSync("ffmpeg", ffArgs, { stdio: "inherit" });
  console.log(`\n🎉 Ready to watch & share: ${outputVideo}`);
  console.log(`   Soft CC subtitles file: ${srtPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

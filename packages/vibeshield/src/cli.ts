#!/usr/bin/env node
import { VIBESHIELD_VERSION } from "./index.js";

const args = process.argv.slice(2);
const cmd = args[0];

if (cmd === "--version" || cmd === "-v") {
  console.log(`vibeshield v${VIBESHIELD_VERSION}`);
  process.exit(0);
}

console.log(`VibeShield CLI v${VIBESHIELD_VERSION}`);
console.log("Commands (landing in #3 & #4): init | test | studio");

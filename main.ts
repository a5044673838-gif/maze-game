// The Cartographer's Vault — hand-in program (Node 22, standard library only).
//
// The game itself is the static site under game/ (index.html plus ES modules,
// no build step, no network). This program's whole job is delivery: copy
// game/ and screenshots/ beside this file into /output — or into
// MAKEFUN_OUTPUT_DIR when running outside the grader — and write
// /output/dossier.json with buildDossier from the vendored make.fun library,
// so the judge's summary matches the files byte for byte. It runs twice in
// grading and both runs write identical bytes: copies are verbatim and the
// dossier is a pure function of the copied tree.
//
// Play locally with `node serve.ts`, then open the printed address.
// Check the hand-in locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps. Only text_max_bytes shapes the dossier bytes; the rest
// make buildDossier refuse anything the gate would refuse (more than four
// screenshots or one over 256 KiB, an oversized game tree), so a bad entry
// fails here, where the message can be read, instead of in grading.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true });
}

mkdirSync(outputDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`main.ts: game/, screenshots/ and dossier.json (${dossier.length} bytes) written to ${outputDir}`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    console.error('main.ts: check screenshots/ holds 3-4 PNG/JPEG images, each at most 256 KiB,');
    console.error('main.ts: and game/ holds plain files with index.html at its root.');
    process.exitCode = 1;
  } else {
    throw err;
  }
}

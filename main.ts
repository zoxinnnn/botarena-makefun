// BotArena entrypoint (Node 22, standard library only).
//
// Hands the entry in: copies game/ (static files, game/index.html at its root,
// no build step, no network request) to /output, decodes the four embedded
// JPEG screenshots from screenshots-data.ts into /output/screenshots/ (the
// first by name is the cover; embedding keeps the repository pushable through
// text-only tooling without corrupting binary files), then writes
// /output/dossier.json with
// buildDossier from the vendored make.fun game library, unchanged. The gate
// rebuilds the dossier with the same library and compares byte for byte, so
// the caps below are the bounty's gate caps, exactly as the kit's starter
// passes them.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR (or a first argument)
// stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//   node main.ts ./out
//
// The run is deterministic: the same repository writes the same bytes twice.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError, type DossierCaps } from "./vendor/makefun-game.ts";
import { SCREENSHOTS } from "./screenshots-data.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.argv[2] ?? process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
for (const shot of SCREENSHOTS) {
  writeFileSync(join(out, "screenshots", shot.name), Buffer.from(shot.base64, "base64"));
}

// The bounty's gate caps (kit.json: dossier_max_bytes 1572864,
// dossier_screenshots {max 4, max_bytes 262144},
// dossier_screenshot_limits {min 3, max_long_side 1280, min_short_side 480}).
// Only text_max_bytes shapes the dossier bytes; the rest refuse an entry the
// gate would refuse, so a local run fails here instead of at submission.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, "dossier.json"), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}

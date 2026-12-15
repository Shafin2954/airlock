// Build the unpacked extension into dist/airlock-extension (load it via chrome://extensions →
// Developer mode → Load unpacked). Copies the shared engines so there is one source of truth.
//   node extension/build.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "extension");
const OUT = path.join(ROOT, "dist", "airlock-extension");

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "lib"), { recursive: true });
for (const f of fs.readdirSync(SRC)) {
  if (f === "build.mjs" || f === "make-icons.mjs" || f === "README.md") continue;
  fs.cpSync(path.join(SRC, f), path.join(OUT, f), { recursive: true });
}
const copies = { "scrub/core.js": "lib/scrub-core.js", "footprint/core.js": "lib/footprint-core.js", "assets/airlock.css": "lib/airlock.css" };
for (const [from, to] of Object.entries(copies)) fs.copyFileSync(path.join(ROOT, from), path.join(OUT, to));

// keep the version in step with package.json
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const man = JSON.parse(fs.readFileSync(path.join(OUT, "manifest.json"), "utf8"));
man.version = pkg.version;
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(man, null, 2) + "\n");
console.log("built", path.relative(ROOT, OUT), "v" + man.version);

// Copies the shared design system (frontend/shared/src) into a portal's
// src/shared, so each portal builds on its own (no path outside its folder).
//   node ../shared/sync.mjs            (run from frontend/STUDENT or frontend/ADMIN)
//   node ../shared/sync.mjs --check    (exit 1 if the copy differs: nothing written)
// Every copied file starts with a "generated" header: edit frontend/shared/src instead.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), 'src');
const DEST = join(process.cwd(), 'src', 'shared');
const check = process.argv.includes('--check');

const header = (name) =>
  name.endsWith('.css')
    ? '/* GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here. */\n'
    : '// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.\n';

const files = readdirSync(SRC).filter((f) => /\.(tsx?|css)$/.test(f));
let differ = 0;
if (!check) {
  rmSync(DEST, { recursive: true, force: true });
  mkdirSync(DEST, { recursive: true });
}
for (const f of files) {
  const body = header(f) + readFileSync(join(SRC, f), 'utf8');
  const target = join(DEST, f);
  if (check) {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== body) {
      differ += 1;
      console.error(`differs: src/shared/${f}`);
    }
  } else {
    writeFileSync(target, body);
  }
}
if (check) {
  const extra = existsSync(DEST) ? readdirSync(DEST).filter((f) => !files.includes(f)) : [];
  for (const f of extra) console.error(`not in frontend/shared/src: src/shared/${f}`);
  if (differ || extra.length) process.exit(1);
  console.log(`src/shared matches frontend/shared/src (${files.length} files)`);
} else {
  console.log(`copied ${files.length} files to ${DEST}`);
}

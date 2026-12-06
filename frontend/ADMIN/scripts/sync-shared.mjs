// Copies frontend/shared/src into src/shared (see frontend/shared/sync.mjs).
// When this portal is built on its own (no ../shared folder), the committed
// copy in src/shared is used as it is.
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const sync = resolve(process.cwd(), '..', 'shared', 'sync.mjs');
if (existsSync(sync)) await import(pathToFileURL(sync).href);
else console.log('frontend/shared not found: using the committed src/shared');

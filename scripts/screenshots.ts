// Captures the screenshots the promo site syncs into docs/screenshots/: seeds a demo league
// through the CLI, runs the `screenshots` Playwright project (e2e/screenshots.spec.ts) in the
// `e2e` service, and writes the images there only once every one of them passes the check.
// The test stack must already be up, built from the commit being captured:
//   npm run stack -- up -d --wait db mailpit migrate api worker web
// Check every image by eye before committing it: no emails, no run ids, fictional names only.
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  commissionerEmail,
  DEMO,
  DEMO_COMMISSIONER,
  DEMO_LEAGUE,
  SCREENSHOT_DIR,
  SCREENSHOT_SCALE,
  SCREENSHOT_VIEWPORT,
  type Screenshot,
  SCREENSHOTS,
} from '../e2e/seed.ts';
import { createLeague, playwright, resetAddressBudgets, SCREENSHOTS_PROJECT } from './e2e-stack.ts';

const OUT = 'docs/screenshots';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// What the promo site's sync accepts.
const MAX_BYTES = 2 * 1024 * 1024;
// Chromium's screenshots have only these. Anything else (text, metadata) would ship unseen.
const CHUNKS = new Set(['IHDR', 'IDAT', 'IEND']);

// The container wrote these files, so a path is never followed: a link, a FIFO, or a device
// is refused, and the bytes checked are the bytes copied.
function readRegular(path: string, file: string): Buffer | string {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return `${file} is missing`;
    if (code === 'ELOOP') return `${file} is not a regular file`;
    throw err;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return `${file} is not a regular file`;
    if (stat.size > MAX_BYTES) return `${file} is over 2 MB`;
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

// What is wrong with a capture's bytes, or null: the signature, IHDR first with the phone's
// size, only the allowed chunks, and nothing after IEND.
function pngProblem(bytes: Buffer, file: string): string | null {
  const width = SCREENSHOT_VIEWPORT.width * SCREENSHOT_SCALE;
  const height = SCREENSHOT_VIEWPORT.height * SCREENSHOT_SCALE;
  const notPng = `${file} is not a PNG`;
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return notPng;
  for (let at = 8; ;) {
    if (at + 12 > bytes.length) return notPng;
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const end = at + 12 + length;
    if (end > bytes.length || !/^[A-Za-z]{4}$/.test(type)) return notPng;
    if ((at === 8) !== (type === 'IHDR')) return notPng;
    if (!CHUNKS.has(type)) return `${file} has a ${type} chunk`;
    if (type === 'IHDR') {
      if (length !== 13) return notPng;
      const [w, h] = [bytes.readUInt32BE(at + 8), bytes.readUInt32BE(at + 12)];
      if (w !== width || h !== height) return `${file} is ${w}×${h}, not ${width}×${height}`;
    }
    if (type === 'IEND') return end === bytes.length ? null : `${file} has bytes after IEND`;
    at = end;
  }
}

// The captures in `dir`, and what is wrong with them, one line per image. Only when there are
// no problems does `images` hold all of them.
export function checkScreenshots(dir: string): {
  problems: string[];
  images: Map<Screenshot, Buffer>;
} {
  const images = new Map<Screenshot, Buffer>();
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    return { problems: [`${dir} is not a directory`], images };
  }
  const problems: string[] = [];
  for (const name of SCREENSHOTS) {
    const file = `${name}.png`;
    const bytes = readRegular(join(dir, file), file);
    const problem = typeof bytes === 'string' ? bytes : pngProblem(bytes, file);
    if (problem !== null) problems.push(problem);
    else if (typeof bytes !== 'string') images.set(name, bytes);
  }
  return { problems, images };
}

if (import.meta.main) {
  const run = randomBytes(4).toString('hex');
  const leagueId = createLeague(DEMO_LEAGUE, commissionerEmail(DEMO, run), DEMO_COMMISSIONER);
  console.log(`seeded ${DEMO}: league ${leagueId}`);
  resetAddressBudgets();

  // So an image left by an earlier run can't stand in for one this run failed to take.
  rmSync(SCREENSHOT_DIR, { recursive: true, force: true });
  const status = playwright(run, [SCREENSHOTS_PROJECT]);
  const { problems, images } =
    status === 0
      ? checkScreenshots(SCREENSHOT_DIR)
      : { problems: [`playwright exited with ${status}`], images: new Map() };

  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    console.error(`${OUT}/ is unchanged.`);
    process.exitCode = 1;
  } else {
    mkdirSync(OUT, { recursive: true });
    for (const [name, bytes] of images) writeFileSync(join(OUT, `${name}.png`), bytes);
    console.log(`wrote ${SCREENSHOTS.map((n) => `${n}.png`).join(', ')} to ${OUT}/`);
  }
}

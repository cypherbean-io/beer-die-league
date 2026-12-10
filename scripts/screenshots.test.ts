import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SCREENSHOTS } from '../e2e/seed.ts';
import { E2E_PROJECT, SCREENSHOTS_PROJECT } from './e2e-stack.ts';
import { checkScreenshots } from './screenshots.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// The spec files Playwright would run with `args`, by name, without running them.
function listed(...args: string[]): Set<string> {
  const out = execFileSync(
    process.execPath,
    // The list reporter only: the configured HTML one would replace the last E2E report.
    ['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=list', ...args],
    { cwd: ROOT, encoding: 'utf8' },
  );
  return new Set([...out.matchAll(/^\s*\[[^\]]+\] › ([^:\s]+):\d+/gm)].map((m) => m[1]!));
}

describe('the Playwright projects', () => {
  it('npm run e2e runs every spec except the screenshots', () => {
    const specs = readdirSync(join(ROOT, 'e2e')).filter((f) => f.endsWith('.spec.ts'));

    expect(listed(E2E_PROJECT)).toEqual(new Set(specs.filter((f) => f !== 'screenshots.spec.ts')));
  });

  it('npm run screenshots runs the screenshots spec alone', () => {
    expect(listed(SCREENSHOTS_PROJECT)).toEqual(new Set(['screenshots.spec.ts']));
  });
});

// A PNG's structure, enough for the check: its signature, then chunks, each its length, type,
// data, and a CRC (not checked, so left zero).
function chunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, data, Buffer.alloc(4)]);
}

function png(width: number, height: number, extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...extra,
    chunk('IDAT', Buffer.alloc(16)),
    chunk('IEND'),
  ]);
}

describe('the captures a screenshots run leaves', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'screenshots-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const capture = (name: string, bytes: Buffer) => writeFileSync(join(dir, `${name}.png`), bytes);
  const allButOne = (skip: string) => {
    for (const name of SCREENSHOTS) if (name !== skip) capture(name, png(780, 1688));
  };

  it('pass when all six are PNGs of 390×844 at scale 2, and are the bytes that were checked', () => {
    for (const name of SCREENSHOTS) capture(name, png(780, 1688));

    const { problems, images } = checkScreenshots(dir);

    expect(problems).toEqual([]);
    expect([...images.keys()]).toEqual([...SCREENSHOTS]);
    expect(images.get('home')).toEqual(png(780, 1688));
  });

  it('fail when one is missing, so a partial run replaces nothing', () => {
    allButOne('inbox');

    expect(checkScreenshots(dir).problems).toEqual(['inbox.png is missing']);
  });

  it('fail when one is another size', () => {
    allButOne('game');
    capture('game', png(1280, 1688));

    expect(checkScreenshots(dir).problems).toEqual(['game.png is 1280×1688, not 780×1688']);
  });

  it('fail when one is not a PNG', () => {
    allButOne('home');
    capture('home', Buffer.from('GIF89a, not a PNG at all'));

    expect(checkScreenshots(dir).problems).toEqual(['home.png is not a PNG']);
  });

  // The container writes these files; the host must not follow a link it planted elsewhere.
  it('fail when one is a symlink, without following it', () => {
    allButOne('player');
    const elsewhere = join(dir, 'elsewhere.bin');
    writeFileSync(elsewhere, png(780, 1688));
    symlinkSync(elsewhere, join(dir, 'player.png'));

    expect(checkScreenshots(dir).problems).toEqual(['player.png is not a regular file']);
  });

  it('fail when the directory itself is a symlink', () => {
    for (const name of SCREENSHOTS) capture(name, png(780, 1688));
    const link = `${dir}-link`;
    symlinkSync(dir, link);
    try {
      expect(checkScreenshots(link).problems).toEqual([`${link} is not a directory`]);
    } finally {
      rmSync(link);
    }
  });

  it('fail when one is over 2 MB, the most the promo site will sync', () => {
    allButOne('standings');
    capture('standings', png(780, 1688, [chunk('IDAT', Buffer.alloc(2 * 1024 * 1024))]));

    expect(checkScreenshots(dir).problems).toEqual(['standings.png is over 2 MB']);
  });

  // Text or other metadata would ship to the public site unseen by the eye check.
  it('fail when one carries a chunk other than IHDR, IDAT, and IEND', () => {
    allButOne('inbox');
    capture('inbox', png(780, 1688, [chunk('tEXt', Buffer.from('Comment\0hidden', 'latin1'))]));

    expect(checkScreenshots(dir).problems).toEqual(['inbox.png has a tEXt chunk']);
  });

  it('fail when one has bytes after its end', () => {
    allButOne('record-game');
    capture('record-game', Buffer.concat([png(780, 1688), Buffer.from('trailing')]));

    expect(checkScreenshots(dir).problems).toEqual(['record-game.png has bytes after IEND']);
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// Advisories that Dependabot raised against the lockfile, each with its vulnerable ranges as
// GitHub states them. All were in build tooling (Expo's CLI and config packages, ESLint), and
// none had a fix on the major line in use. Expo 58.1's packages dropped glob and zod 3, ESLint and
// typescript-eslint moved to minimatch 11, and the root `overrides` moves @expo/fingerprint (which
// still asks for minimatch ^10) to 11. Drop that override once @expo/fingerprint asks for ^11
// itself. This test reads only the lockfile, so if the override is dropped too early, the
// minimatch cases below fail once `npm install` regenerates it.
const ADVISORIES = [
  { id: 'GHSA-mrhx-c7xc-m3w5', name: 'zod', ranges: ['< 4.6.6'] },
  { id: 'GHSA-c6wh-w8c3-cv3g', name: 'glob', ranges: ['<= 14.0.5'] },
  {
    id: 'GHSA-3g3m-2fjr-6pw4',
    name: 'glob',
    ranges: ['>= 14.0.0, <= 14.0.1', '>= 9.0.0, < 13.0.7'],
  },
  { id: 'GHSA-qxr8-q827-836c', name: 'glob', ranges: ['>= 13.0.5, <= 14.0.5'] },
  { id: 'GHSA-c859-jr93-m5j4', name: 'minimatch', ranges: ['>= 7.4.0, <= 11.0.7'] },
  { id: 'GHSA-g3hv-75wg-m249', name: 'minimatch', ranges: ['>= 7.0.0, < 11.0.1'] },
];

type Version = { release: [number, number, number]; pre: string | undefined };

function parse(version: string): Version {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
  if (!m) throw new Error(`not a version: ${version}`);
  return { release: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] };
}

function compare(a: Version, b: Version): number {
  for (const i of [0, 1, 2] as const) {
    if (a.release[i] !== b.release[i]) return a.release[i] < b.release[i] ? -1 : 1;
  }
  if (a.pre === b.pre) return 0;
  // A prerelease sorts before its release.
  if (a.pre === undefined) return 1;
  if (b.pre === undefined) return -1;
  return Math.sign(a.pre.localeCompare(b.pre, 'en', { numeric: true }));
}

const OPERATORS: Record<string, (order: number) => boolean> = {
  '<': (order) => order < 0,
  '<=': (order) => order <= 0,
  '>': (order) => order > 0,
  '>=': (order) => order >= 0,
  '=': (order) => order === 0,
};

// Whether `version` is in a range as GitHub states it: comparators joined by commas, all of
// which must hold.
function inRange(version: string, range: string): boolean {
  return range.split(',').every((comparator) => {
    const m = /^\s*(<=|>=|<|>|=)\s*(\S+)\s*$/.exec(comparator);
    if (!m) throw new Error(`not a comparator: ${comparator}`);
    return OPERATORS[m[1]!]!(compare(parse(version), parse(m[2]!)));
  });
}

type Lockfile = {
  packages: Record<string, { name?: string; version?: string; link?: boolean }>;
};

const lockfile = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')) as Lockfile;

// Every installed copy of the package `name`, including nested ones and npm aliases of it.
function installed(name: string): { path: string; version: string }[] {
  const marker = 'node_modules/';
  return Object.entries(lockfile.packages).flatMap(([path, entry]) => {
    const at = path.lastIndexOf(marker);
    if (at === -1 || entry.link || entry.version === undefined) return [];
    const installedName = entry.name ?? path.slice(at + marker.length);
    return installedName === name ? [{ path, version: entry.version }] : [];
  });
}

describe('an advisory range', () => {
  it('includes its bounds only where it says so', () => {
    expect(inRange('14.0.5', '<= 14.0.5')).toBe(true);
    expect(inRange('14.0.6', '<= 14.0.5')).toBe(false);
    expect(inRange('13.0.6', '>= 9.0.0, < 13.0.7')).toBe(true);
    expect(inRange('13.0.7', '>= 9.0.0, < 13.0.7')).toBe(false);
    expect(inRange('7.3.9', '>= 7.4.0, <= 11.0.7')).toBe(false);
  });

  it('puts a prerelease before its release', () => {
    expect(inRange('4.6.6-beta.1', '< 4.6.6')).toBe(true);
  });
});

describe('the lockfile', () => {
  it("lists the API's own zod, so the checks below read real entries", () => {
    expect(installed('zod').map(({ path }) => path)).toContain('node_modules/zod');
  });

  it.each(ADVISORIES)('resolves no $name version that $id affects', ({ name, ranges }) => {
    const affected = installed(name).filter(({ version }) =>
      ranges.some((range) => inRange(version, range)),
    );

    expect(affected.map(({ path, version }) => `${path}@${version}`)).toEqual([]);
  });
});

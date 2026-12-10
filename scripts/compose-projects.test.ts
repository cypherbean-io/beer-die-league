import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TEST_PROJECT } from './e2e-stack.ts';

const ROOT = new URL('..', import.meta.url);

function read(file: string): string {
  return readFileSync(new URL(file, ROOT), 'utf8');
}

// A compose file's top-level `name`, which every one of ours sets.
function projectName(file: string): string {
  const name = /^name:\s*(\S+)\s*$/m.exec(read(file))?.[1];
  if (!name) throw new Error(`${file} sets no project name`);
  return name;
}

function images(file: string): string[] {
  return [...read(file).matchAll(/^\s+image:\s*(\S+)\s*$/gm)].map((m) => m[1]!);
}

const PRODUCTION = projectName('compose.yaml');
const DEV_AND_TEST = ['compose.override.yaml', 'compose.test.yaml'];

describe('the Compose projects', () => {
  it("keeps dev and the test stack out of production's project", () => {
    for (const file of DEV_AND_TEST) expect(projectName(file), file).not.toBe(PRODUCTION);
  });

  it("never tags a dev or test image under production's name", () => {
    for (const file of DEV_AND_TEST) {
      expect(images(file), file).not.toContainEqual(expect.stringMatching(`^${PRODUCTION}/`));
    }
  });

  it("points the E2E scripts at the test stack's project", () => {
    expect(TEST_PROJECT).toBe(projectName('compose.test.yaml'));
  });
});

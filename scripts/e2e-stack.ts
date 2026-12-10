// What scripts/e2e.ts and scripts/screenshots.ts share: Compose on the test stack, which must
// already be up (`npm run stack -- up -d --wait db mailpit migrate api worker web`), and the
// Playwright container that runs against it.
// Compose is called directly, not through scripts/stack.ts, so the running services keep the
// throwaway secrets they were started with.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

// The Playwright projects (playwright.config.ts). `npm run e2e` never runs the screenshots.
export const E2E_PROJECT = '--project=e2e';
export const SCREENSHOTS_PROJECT = '--project=screenshots';

// The test stack's project (compose.test.yaml's `name`), passed by name so
// COMPOSE_PROJECT_NAME can never point this at production.
export const TEST_PROJECT = 'beer-die-league-dev';
const COMPOSE = ['compose', '-f', 'compose.yaml', '-f', 'compose.test.yaml', '-p', TEST_PROJECT];

function compose(...args: string[]): string {
  return execFileSync('docker', [...COMPOSE, ...args], { encoding: 'utf8' });
}

// Bootstraps a league through the CLI, which the Playwright container can't run, and returns
// its id.
export function createLeague(name: string, commissionerEmail: string, displayName: string) {
  const out = compose(
    'exec',
    '-T',
    'api',
    'node',
    'src/cli.ts',
    'create-league',
    '--name',
    name,
    '--commissioner-email',
    commissionerEmail,
    '--display-name',
    displayName,
  );
  const { leagueId } = JSON.parse(out.trim().split('\n').at(-1)!) as { leagueId: string };
  return leagueId;
}

// Every browser in a run signs in from one address. Its per-address budgets would carry over
// between runs within the hour, so each run starts with them fresh.
export function resetAddressBudgets(): void {
  compose(
    'exec',
    '-T',
    'db',
    'psql',
    '-U',
    'postgres',
    '-d',
    'beerdie',
    '-c',
    "delete from rate_limits where key like 'ip:%' or key like 'verify-ip:%'",
  );
}

// Runs `playwright test` with `args` in the `e2e` service, as the run `run`, and returns its
// exit status.
export function playwright(run: string, args: string[]): number {
  // Made here, as the host user: Docker would create a missing bind-mount source as root.
  mkdirSync('playwright-report', { recursive: true });
  const { status } = spawnSync(
    'docker',
    [
      ...COMPOSE,
      'run',
      '--rm',
      '--no-deps',
      'e2e',
      'node',
      'node_modules/@playwright/test/cli.js',
      'test',
      ...args,
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        E2E_RUN: run,
        E2E_UID: String(process.getuid?.() ?? 1000),
        E2E_GID: String(process.getgid?.() ?? 1000),
      },
    },
  );
  return status ?? 1;
}

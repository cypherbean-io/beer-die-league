// The Playwright suite (e2e/) against the test stack, which must already be up:
//   npm run stack -- up -d --wait db mailpit migrate api worker web
// Pass spec files to run only those: `npm run e2e -- e2e/xss.spec.ts`.
// The Playwright container can't run the CLI, so this bootstraps a league per spec first,
// with emails unique to the run, then runs the suite in the `e2e` service (compose.test.yaml).
// The screenshots are a separate project, run by `npm run screenshots` only.
import { randomBytes } from 'node:crypto';
import { COMMISSIONER_NAME, commissionerEmail, leagueName, SPECS } from '../e2e/seed.ts';
import { createLeague, E2E_PROJECT, playwright, resetAddressBudgets } from './e2e-stack.ts';

const run = randomBytes(4).toString('hex');

for (const spec of SPECS) {
  const leagueId = createLeague(
    leagueName(spec, run),
    commissionerEmail(spec, run),
    COMMISSIONER_NAME,
  );
  console.log(`seeded ${spec}: league ${leagueId}`);
}

resetAddressBudgets();

// Any arguments go to `playwright test`.
process.exitCode = playwright(run, [E2E_PROJECT, ...process.argv.slice(2)]);

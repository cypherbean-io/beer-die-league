// What scripts/e2e.ts creates before the suite runs, and the specs then sign in as. The
// Playwright container can't run the CLI, so each spec's league is bootstrapped from the
// host, with emails unique to the run: the stack's database outlives a run.
export const SPECS = ['season-flow', 'offline-retry', 'override', 'xss', 'navigation'] as const;
export type Spec = (typeof SPECS)[number];

// `npm run screenshots` (scripts/screenshots.ts) seeds one more league the same way, for
// e2e/screenshots.spec.ts. Its names appear in the images, so they are fixed and obviously
// fictional: no run id, no email.
export const DEMO = 'screenshots';
export const DEMO_LEAGUE = 'Basement Die League';
export const DEMO_COMMISSIONER = 'Captain Plunk';

// The images e2e/screenshots.spec.ts captures, which scripts/screenshots.ts copies to
// docs/screenshots/ once all of them are there. The promo site syncs them by these names.
export const SCREENSHOTS = ['home', 'record-game', 'inbox', 'game', 'standings', 'player'] as const;
export type Screenshot = (typeof SCREENSHOTS)[number];
// A phone, captured at twice its CSS size: each image is 780×1688.
export const SCREENSHOT_VIEWPORT = { width: 390, height: 844 };
export const SCREENSHOT_SCALE = 2;
// Under playwright-report/, the one directory the e2e service may write.
export const SCREENSHOT_DIR = 'playwright-report/screenshots';

export const COMMISSIONER_NAME = 'Commish';

export function runId(): string {
  const run = process.env.E2E_RUN;
  if (!run || !/^[a-z0-9]{1,16}$/.test(run)) {
    throw new Error('E2E_RUN is not set; run with `npm run e2e` or `npm run screenshots`');
  }
  return run;
}

export const leagueName = (spec: Spec, run: string) => `E2E ${spec} ${run}`;

export const emailFor = (spec: Spec | typeof DEMO, who: string, run: string) =>
  `${who}-${spec}-${run}@e2e.example.com`;

export const commissionerEmail = (spec: Spec | typeof DEMO, run: string) =>
  emailFor(spec, 'commish', run);

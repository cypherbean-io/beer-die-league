// The app's screenshots for the promo site, run by `npm run screenshots` (scripts/screenshots.ts)
// and never by `npm run e2e`. It plays out a season in the demo league the script seeded: three
// approved teams, three confirmed games, and a fourth waiting on one player, whose phone the
// images are taken from. Names are fictional; emails, run ids, and the member-approval screen
// never appear in an image.
import { expect, type Page, test } from '@playwright/test';
import { resolve } from 'node:path';
import {
  commissionerEmail,
  DEMO,
  DEMO_COMMISSIONER,
  emailFor,
  runId,
  SCREENSHOT_DIR,
  SCREENSHOT_SCALE,
  SCREENSHOT_VIEWPORT,
  type Screenshot,
} from './seed.ts';
import {
  approve,
  confirmFromInbox,
  inviteUrl,
  join,
  newPlayer,
  onTeam,
  type Player,
  proposeTeam,
  seatOf,
  signIn,
  step,
} from './support.ts';

const SEASON = 'Fall Season';
const NAMES = ['Sir Sinksalot', 'Dee Fence', 'Lefty Lobster', 'Tossing Tess', 'Dicey Dan'];

// One player's line: name, points (sink points included), sinks.
type Line = [string, number, number];

// From the recorder's phone: a season game against `opponent`, their own team being side A.
async function fillSeasonGame(page: Page, opponent: string, lines: Line[], winner: 'A' | 'B') {
  await page.goto('/record-game');
  await page.getByTestId('kind-season').click();
  await page.getByTestId('choose-opponent').click();
  await page.getByTestId('team-picker').getByRole('button', { name: opponent }).click();
  for (const [name, points, sinks] of lines) {
    const i = await seatOf(page, name);
    await step(page, `seat-${i}-points`, points);
    await step(page, `seat-${i}-sinks`, sinks);
  }
  await page.getByTestId(`winner-${winner}`).click();
}

// Records the game and returns its page's path.
async function recordSeasonGame(
  recorder: Player,
  opponent: string,
  lines: Line[],
  winner: 'A' | 'B',
): Promise<string> {
  await fillSeasonGame(recorder.page, opponent, lines, winner);
  await recorder.page.getByTestId('submit-game').click();
  await expect(recorder.page.getByTestId('game-recorded')).toBeVisible();
  const href = await recorder.page.getByTestId('recorded-game-link').getAttribute('href');
  expect(href).toMatch(/^\/games\//);
  return href!;
}

// Saves what the page shows now as `name`, once it holds nothing private, at the phone size.
async function capture(page: Page, name: Screenshot): Promise<void> {
  // No email, run id, or invite link, in the page's text or in any field's value.
  const privates = ['@', runId(), '/join/'];
  for (const text of privates) await expect(page.locator('body')).not.toContainText(text);
  const values = await page
    .locator('input, textarea')
    .evaluateAll((fields) => fields.map((f) => (f as HTMLInputElement).value));
  for (const value of values) for (const text of privates) expect(value).not.toContain(text);
  expect(page.viewportSize()).toEqual(SCREENSHOT_VIEWPORT);
  expect(await page.evaluate(() => window.devicePixelRatio)).toBe(SCREENSHOT_SCALE);
  // Fonts loaded, nothing focused or hovered, and scrolled back to the top.
  await page.evaluate(async () => {
    await document.fonts.ready;
    (document.activeElement as HTMLElement | null)?.blur();
    for (const el of document.querySelectorAll('*')) el.scrollTop = 0;
  });
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: resolve(SCREENSHOT_DIR, `${name}.png`),
    animations: 'disabled',
  });
}

test('captures home, record game, inbox, game, standings, and player', async ({ browser }) => {
  const run = runId();
  const slug = (name: string) => name.toLowerCase().replaceAll(' ', '-');

  const c = await newPlayer(browser, DEMO_COMMISSIONER, commissionerEmail(DEMO, run));
  await c.page.goto('/sign-in');
  await signIn(c.page, c.email);
  await expect(c.page.getByTestId('league-name')).toBeVisible();
  const url = await inviteUrl(c);
  const players: Player[] = [];
  for (const name of NAMES) {
    const player = await newPlayer(browser, name, emailFor(DEMO, slug(name), run));
    await join(player, url);
    players.push(player);
  }
  await approve(c, NAMES);
  const [sir, dee, lefty, tess, dan] = players as [Player, Player, Player, Player, Player];

  await test.step('three approved teams, and the season started', async () => {
    await c.page.goto('/seasons');
    await c.page.getByTestId('season-name-input').fill(SEASON);
    await c.page.getByTestId('create-season').click();
    const card = c.page.getByTestId('season').filter({ hasText: SEASON });
    await card.getByTestId('season-teams-link').click();
    await expect(c.page).toHaveURL(/\/teams\//);
    const teams = new URL(c.page.url()).pathname;

    await proposeTeam(c.page, 'Plunk Squad', sir.name);
    await dee.page.goto(teams);
    await proposeTeam(dee.page, 'Snake Eyes', lefty.name);
    await tess.page.goto(teams);
    await proposeTeam(tess.page, 'Table Sharks', dan.name);
    for (const [partner, team] of [
      [sir, 'Plunk Squad'],
      [lefty, 'Snake Eyes'],
      [dan, 'Table Sharks'],
    ] as const) {
      await partner.page.goto(teams);
      await onTeam(partner.page, team, 'accept');
    }
    await c.page.goto(teams);
    for (const team of ['Plunk Squad', 'Snake Eyes', 'Table Sharks']) {
      await onTeam(c.page, team, 'approve');
    }
    await c.page.goto('/seasons');
    await card.getByTestId('start-season').click();
    await expect(card.getByTestId('season-status')).toHaveText(/active/i);
  });

  let closeGame = '';
  await test.step('three confirmed games', async () => {
    await recordSeasonGame(
      sir,
      'Snake Eyes',
      [
        [sir.name, 6, 1],
        [c.name, 5, 0],
        [dee.name, 4, 0],
        [lefty.name, 3, 0],
      ],
      'A',
    );
    for (const p of [c, dee, lefty]) await confirmFromInbox(p);

    await recordSeasonGame(
      tess,
      'Snake Eyes',
      [
        [tess.name, 5, 0],
        [dan.name, 6, 2],
        [dee.name, 5, 0],
        [lefty.name, 4, 1],
      ],
      'A',
    );
    for (const p of [dan, dee, lefty]) await confirmFromInbox(p);

    closeGame = await recordSeasonGame(
      c,
      'Table Sharks',
      [
        [c.name, 5, 0],
        [sir.name, 7, 2],
        [tess.name, 6, 1],
        [dan.name, 4, 0],
      ],
      'A',
    );
    for (const p of [sir, tess, dan]) await confirmFromInbox(p);
  });

  await test.step('a fourth game, waiting on Sir Sinksalot alone', async () => {
    await recordSeasonGame(
      lefty,
      'Plunk Squad',
      [
        [lefty.name, 5, 0],
        [dee.name, 3, 0],
        [c.name, 4, 0],
        [sir.name, 7, 1],
      ],
      'B',
    );
    for (const p of [c, dee]) await confirmFromInbox(p);
  });

  const page = sir.page;

  await test.step('home', async () => {
    await page.goto('/');
    await expect(page.getByTestId('my-team')).toContainText('Plunk Squad');
    await expect(page.getByTestId('inbox-badge')).toHaveText('1');
    await expect(page.getByTestId(/^snapshot-row-/)).toHaveCount(3);
    await expect(page.getByTestId('league-rules')).toBeVisible();
    await capture(page, 'home');
  });

  await test.step('record game', async () => {
    await fillSeasonGame(
      page,
      'Table Sharks',
      [
        [sir.name, 6, 1],
        [c.name, 5, 0],
        [tess.name, 5, 0],
        [dan.name, 4, 0],
      ],
      'A',
    );
    await expect(page.getByTestId('submit-game')).toBeEnabled();
    await capture(page, 'record-game');
  });

  await test.step('inbox', async () => {
    await page.goto('/inbox');
    await expect(page.getByTestId('inbox-game')).toHaveCount(1);
    await capture(page, 'inbox');
  });

  await test.step('game', async () => {
    await page.goto(closeGame);
    await expect(page.getByTestId('game-counted')).toBeVisible();
    await capture(page, 'game');
  });

  await test.step('standings', async () => {
    await page.goto('/');
    await page.getByTestId('standings-link').click();
    await expect(page.getByTestId(/^standings-row-/)).toHaveCount(3);
    await capture(page, 'standings');
  });

  await test.step('player', async () => {
    const me = await page.request.get('/api/me');
    expect(me.ok()).toBe(true);
    const { memberships } = (await me.json()) as { memberships: Array<{ id: string }> };
    await page.goto(`/players/${memberships[0]!.id}`);
    await expect(page.getByTestId('profile-stats')).toContainText('Games played');
    await capture(page, 'player');
  });
});

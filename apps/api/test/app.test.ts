import { ErrorBody } from '@beer-die/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { createThrottle } from '../src/auth/throttle.ts';
import { FixedClock } from '../src/clock.ts';
import { freshDatabase } from './support/db.ts';
import { client, signIn } from './support/league.ts';
import { APP_ORIGIN, startApi, type TestApi } from './support/server.ts';

let database: Awaited<ReturnType<typeof freshDatabase>>;
let api: TestApi;
let call: ReturnType<typeof client>;
const clock = new FixedClock('2026-10-18T12:00:00.000Z');

beforeAll(async () => {
  database = await freshDatabase();
  api = await startApi(database.url, { clock });
  call = client(api.baseUrl);
});

afterAll(async () => {
  await api.stop();
  await database.drop();
});

describe('unknown routes', () => {
  it('answers with 404 NOT_FOUND in the error body', async () => {
    const res = await fetch(`${api.baseUrl}/api/no-such-route`);

    expect(res.status).toBe(404);
    expect(ErrorBody.parse(await res.json())).toEqual({
      error: { code: 'NOT_FOUND', message: 'Not found' },
    });
  });
});

describe('request ids', () => {
  it('returns the id the access log records in an X-Request-Id header', async () => {
    const res = await fetch(`${api.baseUrl}/api/health`);

    const requestId = res.headers.get('x-request-id');
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(api.logs).toContainEqual(
      expect.objectContaining({ msg: 'request', route: '/api/health', requestId }),
    );
  });
});

// Every route outside /api/leagues, each with a body its schema accepts, so only a query can
// be at fault. League routes have their own table in membership.test.ts.
type Route = { method: string; path: string; body?: unknown };

const REQUEST_TOKEN = 'A'.repeat(43);
const CODE = 'ABCD2345';
const INVITE_TOKEN = 'B'.repeat(43);

const OTHER_ROUTES: Route[] = [
  { method: 'GET', path: '/api/health' },
  { method: 'POST', path: '/api/auth/code', body: { email: 'ana@example.com' } },
  {
    method: 'POST',
    path: '/api/auth/verify',
    body: { email: 'ana@example.com', code: CODE, requestToken: REQUEST_TOKEN, client: 'native' },
  },
  { method: 'POST', path: '/api/auth/logout', body: {} },
  { method: 'POST', path: '/api/auth/logout-all', body: {} },
  { method: 'GET', path: '/api/me' },
  { method: 'PATCH', path: '/api/me', body: { emailNotifications: false } },
  { method: 'POST', path: '/api/me/deletion-code', body: {} },
  {
    method: 'DELETE',
    path: '/api/me',
    body: { keepDisplayName: false, code: CODE, requestToken: REQUEST_TOKEN },
  },
  { method: 'POST', path: '/api/invites/:token/join', body: { displayName: 'Ana' } },
];

// The routes that answer without a session.
const PUBLIC_PATHS = new Set(['/api/health', '/api/auth/code', '/api/auth/verify']);

async function errorOf(res: Response) {
  return ErrorBody.parse(await res.json()).error;
}

describe('query strings outside a league', () => {
  it('covers every registered route outside /api/leagues in the route table', () => {
    const app = createApp({
      db: api.db,
      clock,
      config: { authSecret: api.authSecret, appOrigin: APP_ORIGIN, trustProxy: false },
      log: () => {},
      throttle: createThrottle(),
    });

    const registered = app.routes
      .filter((r) => r.method !== 'ALL' && !r.path.startsWith('/api/leagues/:leagueId'))
      .map((r) => `${r.method} ${r.path}`);

    expect(new Set(registered)).toEqual(new Set(OTHER_ROUTES.map((r) => `${r.method} ${r.path}`)));
  });

  // Signed in, so a session check can't answer first. Each case signs in afresh: without the
  // check, logging out would revoke the session.
  it.each(OTHER_ROUTES.map((r) => [`${r.method} ${r.path}`, r] as const))(
    'rejects an unexpected query parameter with 422 VALIDATION: %s',
    async (_label, route) => {
      const ana = await signIn(api.db, clock, 'ana@example.com');
      const path = route.path.replace(':token', INVITE_TOKEN);

      const res = await call(route.method, `${path}?unexpected=1`, { as: ana, body: route.body });

      expect(res.status).toBe(422);
      expect(await errorOf(res)).toMatchObject({
        code: 'VALIDATION',
        message: 'Invalid query string',
      });
    },
  );

  it.each(
    OTHER_ROUTES.filter((r) => !PUBLIC_PATHS.has(r.path)).map(
      (r) => [`${r.method} ${r.path}`, r] as const,
    ),
  )(
    'still gives a caller with no session 401, not 422, with an unexpected query parameter: %s',
    async (_label, route) => {
      const path = route.path.replace(':token', INVITE_TOKEN);

      const res = await call(route.method, `${path}?unexpected=1`, { body: route.body });

      expect(res.status).toBe(401);
    },
  );

  it('rejects a code request with an unexpected query parameter alike for known and unknown emails, so it reveals no account', async () => {
    await signIn(api.db, clock, 'ana@example.com');

    const known = await call('POST', '/api/auth/code?unexpected=1', {
      body: { email: 'ana@example.com' },
    });
    const unknown = await call('POST', '/api/auth/code?unexpected=1', {
      body: { email: 'nobody@example.com' },
    });

    expect(known.status).toBe(422);
    expect(unknown.status).toBe(422);
    expect(await errorOf(known)).toEqual(await errorOf(unknown));
  });
});

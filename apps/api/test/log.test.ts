import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/client.ts';
import { users } from '../src/db/schema.ts';
import { safeErrorFields } from '../src/log.ts';
import { freshDatabase } from './support/db.ts';

let database: Awaited<ReturnType<typeof freshDatabase>>;
let db: Db;
let close: () => Promise<void>;

beforeAll(async () => {
  database = await freshDatabase();
  ({ db, close } = createDb(database.url));
});

afterAll(async () => {
  await close();
  await database.drop();
});

async function caught(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (err) {
    return err;
  }
  throw new Error('expected the work to fail');
}

describe('safeErrorFields', () => {
  it('logs the SQLSTATE of a database error that Drizzle wraps', async () => {
    const now = new Date('2026-12-09T12:00:00.000Z');
    await db.insert(users).values({ email: 'ana@example.com', createdAt: now });
    const err = await caught(() =>
      db.insert(users).values({ email: 'ana@example.com', createdAt: now }),
    );

    const fields = safeErrorFields(err);

    expect(fields.code).toBe('23505');
    // Postgres quotes the conflicting value in its message, which is never logged.
    expect(JSON.stringify(fields)).not.toContain('ana@example.com');
  });

  it('prefers a code on the error itself, as a mail provider error carries', () => {
    const err = Object.assign(new Error('refused'), {
      code: 'ECONNECTION',
      cause: Object.assign(new Error('inner'), { code: 'EINNER' }),
    });

    expect(safeErrorFields(err)).toEqual({ error: 'Error', code: 'ECONNECTION' });
  });

  it("drops a cause's code that doesn't look like one, since it could be free text", () => {
    const err = new Error('failed', { cause: { code: 'duplicate key ana@example.com' } });

    expect(safeErrorFields(err)).toEqual({ error: 'Error' });
  });
});

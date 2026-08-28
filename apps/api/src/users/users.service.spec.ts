import type { Request, Response } from 'express';
import { UsersService } from './users.service';

const VALID = '3f2a1c8e-5b4d-4e7a-9c1f-2d6b8a0e4c71';

function repo(existing: { id: string } | null) {
  const lookups: unknown[] = [];
  return {
    lookups,
    repo: {
      findOne: async ({ where }: { where: { id: unknown } }) => {
        lookups.push(where.id);
        return where.id === existing?.id ? existing : null;
      },
      create: (v: unknown) => v,
      save: async (v: object) => ({ ...v, id: VALID }),
    } as never,
  };
}

const req = (cookie?: unknown) => ({ cookies: cookie === undefined ? {} : { pgpt_uid: cookie } }) as unknown as Request;
const res = () => ({ cookie: () => {} }) as unknown as Response;

/**
 * `users.id` is a uuid column, so Postgres rejects anything that is not one —
 * a hand-edited cookie reached the query and 500'd every request rather than
 * simply starting a fresh session. The cookie is attacker-controlled, so its
 * shape has to be checked before it is ever used as a key.
 */
describe('UsersService session cookie handling', () => {
  it.each([
    ['not-a-uuid', 'junk string'],
    ["'; DROP TABLE users; --", 'sql-ish payload'],
    ['', 'empty string'],
    ['3f2a1c8e5b4d4e7a9c1f2d6b8a0e4c71', 'uuid without dashes'],
  ])('never queries with %s (%s)', async (cookie) => {
    const { repo: r, lookups } = repo(null);
    const svc = new UsersService(r);

    await expect(svc.resolveFromRequest(req(cookie), res())).resolves.toBeDefined();
    expect(lookups).toEqual([]); // malformed value never reached the uuid column
  });

  it('ignores a non-string cookie value', async () => {
    const { repo: r, lookups } = repo(null);
    const svc = new UsersService(r);
    await expect(svc.resolveFromRequest(req({ nested: 1 }), res())).resolves.toBeDefined();
    expect(lookups).toEqual([]);
  });

  it('reuses the session for a well-formed cookie', async () => {
    const { repo: r, lookups } = repo({ id: VALID });
    const svc = new UsersService(r);
    const user = await svc.resolveFromRequest(req(VALID), res());
    expect(user.id).toBe(VALID);
    expect(lookups).toEqual([VALID]);
  });

  it('mints a new session when the cookie is a valid uuid but unknown', async () => {
    const { repo: r, lookups } = repo(null);
    const svc = new UsersService(r);
    const user = await svc.resolveFromRequest(req(VALID), res());
    expect(lookups).toEqual([VALID]);
    expect(user.id).toBe(VALID);
  });

  it('peek returns null for a malformed cookie instead of querying', async () => {
    const { repo: r, lookups } = repo(null);
    const svc = new UsersService(r);
    await expect(svc.peekFromRequest(req('nope'))).resolves.toBeNull();
    expect(lookups).toEqual([]);
  });
});

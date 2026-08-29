import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import { Repository } from 'typeorm';
import { User } from '../database/entities';

const SESSION_COOKIE = 'pgpt_uid';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * `users.id` is a uuid column, so Postgres raises `invalid input syntax for type
 * uuid` on anything else — a hand-edited cookie would 500 every request instead
 * of just starting a new session. Shape-check first and treat junk as absent.
 */
function sessionId(req: Request): string | null {
  const raw = req.cookies?.[SESSION_COOKIE] as unknown;
  return typeof raw === 'string' && UUID.test(raw) ? raw : null;
}

/**
 * v1 has no auth (PRD §7.3). Ownership is still scoped per user (FR-13), so we
 * need a stable user id. A first-party cookie identifies the browser session and
 * maps to a `real` user row; demo mode seeds a separate `demo` user.
 */
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  /** Resolve the session user, creating one (and setting the cookie) if absent. */
  async resolveFromRequest(req: Request, res: Response): Promise<User> {
    const cookieId = sessionId(req);
    if (cookieId) {
      const existing = await this.users.findOne({ where: { id: cookieId } });
      if (existing) return existing;
    }
    const user = await this.users.save(this.users.create({ kind: 'real' }));
    res.cookie(SESSION_COOKIE, user.id, {
      httpOnly: true,
      sameSite: 'lax',
      // With no auth, this cookie *is* the identity — whoever holds it owns the
      // portfolio it points at. Over plain HTTP it travels in the clear, so it
      // is marked Secure wherever the deployment terminates TLS. Left off in
      // development, where localhost is not https and a Secure cookie would
      // simply never be stored.
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
    return user;
  }

  /** Read-only resolve for GET/DELETE where we won't mint a new session. */
  async peekFromRequest(req: Request): Promise<User | null> {
    const cookieId = sessionId(req);
    if (!cookieId) return null;
    return this.users.findOne({ where: { id: cookieId } });
  }

  async createDemoUser(): Promise<User> {
    return this.users.save(this.users.create({ kind: 'demo' }));
  }
}

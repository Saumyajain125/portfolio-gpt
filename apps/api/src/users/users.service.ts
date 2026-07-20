import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import { Repository } from 'typeorm';
import { User } from '../database/entities';

const SESSION_COOKIE = 'pgpt_uid';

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
    const cookieId = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (cookieId) {
      const existing = await this.users.findOne({ where: { id: cookieId } });
      if (existing) return existing;
    }
    const user = await this.users.save(this.users.create({ kind: 'real' }));
    res.cookie(SESSION_COOKIE, user.id, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
    return user;
  }

  /** Read-only resolve for GET/DELETE where we won't mint a new session. */
  async peekFromRequest(req: Request): Promise<User | null> {
    const cookieId = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (!cookieId) return null;
    return this.users.findOne({ where: { id: cookieId } });
  }

  async createDemoUser(): Promise<User> {
    return this.users.save(this.users.create({ kind: 'demo' }));
  }
}

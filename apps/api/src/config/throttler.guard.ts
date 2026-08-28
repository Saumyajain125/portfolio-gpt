import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

/**
 * Rate-limit key: the session cookie when present (per-session), else the client
 * IP (per-IP for anonymous visitors). Combined this gives denial-of-wallet
 * protection before the public URL goes live (Q-5, GUARDRAILS.md L1).
 */
@Injectable()
export class SessionOrIpThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Request): Promise<string> {
    const cookie = (req as Request & { cookies?: Record<string, string> }).cookies?.pgpt_uid;
    return cookie ?? req.ip ?? 'unknown';
  }
}

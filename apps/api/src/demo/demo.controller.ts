import { Controller, Delete, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { UsersService } from '../users/users.service';
import { DemoService } from './demo.service';

@Controller('demo')
export class DemoController {
  constructor(
    private readonly demo: DemoService,
    private readonly users: UsersService,
  ) {}

  /** Load the synthetic demo portfolio into the caller's session (FR-30). */
  @Post('seed')
  @HttpCode(201)
  async seed(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.users.resolveFromRequest(req, res);
    const result = await this.demo.seed(user.id);
    return { userId: user.id, ...result };
  }

  /**
   * Remove the demo portfolio (FR-30). Peeks at the session rather than
   * resolving it: creating a user in order to delete their nonexistent demo
   * data would be absurd, and a caller with no session has nothing to remove.
   */
  @Delete()
  @HttpCode(204)
  async remove(@Req() req: Request): Promise<void> {
    const user = await this.users.peekFromRequest(req);
    if (user) await this.demo.clear(user.id);
  }
}

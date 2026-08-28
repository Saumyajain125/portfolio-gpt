import { Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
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
}

import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import { UsersService } from '../users/users.service';
import { PortfolioService } from './portfolio.service';

@Controller('portfolio')
export class PortfolioController {
  constructor(
    private readonly portfolio: PortfolioService,
    private readonly users: UsersService,
  ) {}

  @Get('summary')
  async summary(@Req() req: Request) {
    const user = await this.users.peekFromRequest(req);
    if (!user) return { totalValue: 0, schemeCount: 0, asOf: null };
    return this.portfolio.summary(user.id);
  }

  @Get('holdings')
  async holdings(@Req() req: Request) {
    const user = await this.users.peekFromRequest(req);
    if (!user) return { asOf: null, totalValue: 0, holdings: [] };
    return this.portfolio.holdingsList(user.id);
  }
}

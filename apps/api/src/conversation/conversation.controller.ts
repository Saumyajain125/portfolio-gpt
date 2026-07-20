import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { UsersService } from '../users/users.service';
import { ConversationService } from './conversation.service';

@Controller('conversations')
export class ConversationController {
  constructor(
    private readonly conversations: ConversationService,
    private readonly users: UsersService,
  ) {}

  @Get(':id')
  async replay(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const user = await this.users.peekFromRequest(req);
    if (!user) throw new BadRequestException('No active session.');
    return this.conversations.replay(id, user.id);
  }
}

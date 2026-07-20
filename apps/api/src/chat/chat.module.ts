import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { ConversationModule } from '../conversation/conversation.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { UsersModule } from '../users/users.module';
import { ChatController } from './chat.controller';

@Module({
  imports: [AgentModule, ConversationModule, PortfolioModule, UsersModule],
  controllers: [ChatController],
})
export class ChatModule {}

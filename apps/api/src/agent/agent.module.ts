import { Module } from '@nestjs/common';
import { ToolsModule } from '../tools/tools.module';
import { AgentService } from './agent.service';
import { createChatModel } from './models/chat-model';
import { CHAT_MODEL } from './models/chat-model.token';

@Module({
  imports: [ToolsModule],
  providers: [
    {
      provide: CHAT_MODEL,
      // Constructed lazily by the factory so a missing region/key surfaces on
      // first use rather than at boot, which would break keyless dev and CI.
      useFactory: createChatModel,
    },
    AgentService,
  ],
  exports: [CHAT_MODEL, AgentService],
})
export class AgentModule {}

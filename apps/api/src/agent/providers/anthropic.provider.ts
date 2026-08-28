import Anthropic from '@anthropic-ai/sdk';
import { Injectable } from '@nestjs/common';
import {
  AnthropicShapeProvider,
  type MessagesResource,
} from './anthropic-shape.provider';

/** Direct Anthropic API (api.anthropic.com), authenticated with an API key. */
@Injectable()
export class AnthropicProvider extends AnthropicShapeProvider {
  readonly name = 'anthropic';
  protected readonly model = process.env.LLM_MODEL ?? 'claude-sonnet-5';

  private client?: MessagesResource;
  protected get messages(): MessagesResource {
    return (this.client ??= new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
    }).messages);
  }
}

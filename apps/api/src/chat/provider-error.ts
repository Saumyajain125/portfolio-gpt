import type { ChatStreamErrorCode } from 'shared';

export interface ClassifiedError {
  code: ChatStreamErrorCode;
  retryable: boolean;
}

/**
 * Map a provider failure onto the SSE error contract.
 *
 * The loop used to report every failure as `PROVIDER_ERROR, retryable: true`.
 * That is wrong for the most common class of failure in practice — a bad key,
 * or a model the account has no access to — where the client shows "try again"
 * for something no amount of retrying will fix. Bedrock makes this worse by
 * returning 404 `not_found_error` for an un-entitled model, which reads like a
 * transient miss but never resolves on its own.
 *
 * Errors carry `status` on the Anthropic SDK's error classes; anything without
 * one is treated as transient, which is the safer default for a network blip.
 */
export function classifyProviderError(err: unknown): ClassifiedError {
  const status = (err as { status?: number } | null)?.status;
  const message = (err as { message?: string } | null)?.message ?? '';

  if (status === 408 || /timed? ?out|ETIMEDOUT|ECONNRESET/i.test(message)) {
    return { code: 'PROVIDER_TIMEOUT', retryable: true };
  }
  if (status === 429) {
    return { code: 'RATE_LIMITED', retryable: false };
  }
  // 401/403 bad or wrong-type credentials; 404 model absent or not entitled.
  if (status === 401 || status === 403 || status === 404) {
    return { code: 'PROVIDER_CONFIG', retryable: false };
  }
  if (status === 400 && /context|too many tokens|max_tokens|prompt is too long/i.test(message)) {
    return { code: 'CONTEXT_OVERFLOW', retryable: false };
  }
  // A 400 that is not about context is a malformed request — our bug, not a
  // blip, so retrying just repeats it.
  if (status === 400) {
    return { code: 'PROVIDER_CONFIG', retryable: false };
  }
  return { code: 'PROVIDER_ERROR', retryable: true };
}

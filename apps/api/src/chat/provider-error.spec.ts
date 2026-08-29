import { classifyProviderError } from './provider-error';

const err = (status: number, message = '') => Object.assign(new Error(message), { status });

describe('classifyProviderError', () => {
  /**
   * The case this was written for. Bedrock answers an un-entitled model with
   * 404 not_found_error — "the model does not exist" — which reads transient
   * but never resolves without a console change. The loop previously reported
   * every failure as retryable, so the UI offered "try again" indefinitely.
   */
  it('marks a Bedrock model-access 404 as a non-retryable config fault', () => {
    const bedrock404 = err(
      404,
      '404 {"type":"error","error":{"type":"not_found_error","message":"The model \'anthropic.claude-sonnet-5\' does not exist"}}',
    );
    expect(classifyProviderError(bedrock404)).toEqual({
      code: 'PROVIDER_CONFIG',
      retryable: false,
    });
  });

  it('marks a bad API key as a non-retryable config fault', () => {
    expect(classifyProviderError(err(401, 'invalid x-api-key'))).toEqual({
      code: 'PROVIDER_CONFIG',
      retryable: false,
    });
    expect(classifyProviderError(err(403)).retryable).toBe(false);
  });

  it('treats rate limiting as its own code', () => {
    expect(classifyProviderError(err(429))).toEqual({
      code: 'RATE_LIMITED',
      retryable: false,
    });
  });

  it('treats timeouts and connection resets as retryable', () => {
    expect(classifyProviderError(err(408)).code).toBe('PROVIDER_TIMEOUT');
    expect(classifyProviderError(new Error('socket hang up ECONNRESET'))).toEqual({
      code: 'PROVIDER_TIMEOUT',
      retryable: true,
    });
  });

  it('separates a context-length 400 from other 400s', () => {
    expect(classifyProviderError(err(400, 'prompt is too long')).code).toBe(
      'CONTEXT_OVERFLOW',
    );
    expect(classifyProviderError(err(400, 'malformed body')).code).toBe(
      'PROVIDER_CONFIG',
    );
  });

  it('treats provider 5xx as retryable', () => {
    expect(classifyProviderError(err(500))).toEqual({
      code: 'PROVIDER_ERROR',
      retryable: true,
    });
    expect(classifyProviderError(err(529)).retryable).toBe(true);
  });

  /** An error with no status is a network blip until proven otherwise. */
  it('defaults an unrecognised failure to retryable', () => {
    expect(classifyProviderError(new Error('something odd'))).toEqual({
      code: 'PROVIDER_ERROR',
      retryable: true,
    });
    expect(classifyProviderError(null).retryable).toBe(true);
  });
});

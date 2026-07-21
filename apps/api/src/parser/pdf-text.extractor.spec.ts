import { passwordCandidates } from './pdf-text.extractor';

// The real pdfjs decryption path is exercised at runtime (jest can't load the
// pdfjs ESM build from node_modules). Verified manually across RC4/AES-128/
// AES-256: a correct password works, a copy-paste password with trailing newline
// or a stray space now also works, and a genuinely wrong password still fails.
// Here we lock in the candidate logic that produces that behaviour.
describe('passwordCandidates', () => {
  it('recovers a copy-pasted trailing newline', () => {
    expect(passwordCandidates('Secret123\n')).toEqual(['Secret123\n', 'Secret123']);
  });

  it('recovers stray leading/trailing spaces', () => {
    expect(passwordCandidates(' Secret123 ')).toEqual([' Secret123 ', 'Secret123']);
  });

  it('tries a clean password once', () => {
    expect(passwordCandidates('Secret123')).toEqual(['Secret123']);
  });

  it('preserves legitimate internal spaces (verbatim first)', () => {
    expect(passwordCandidates('two words')).toEqual(['two words']);
  });

  it('handles an empty password', () => {
    expect(passwordCandidates('')).toEqual(['']);
  });
});

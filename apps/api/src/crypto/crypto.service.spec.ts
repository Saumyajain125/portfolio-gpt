import { constants, createPublicKey, publicEncrypt } from 'node:crypto';
import { CryptoService } from './crypto.service';

const fakeLogger = { warn: () => {}, log: () => {}, error: () => {} } as never;

/** Encrypt as the browser would (RSA-OAEP SHA-256 to the service's public key). */
function encryptTo(svc: CryptoService, plaintext: string): string {
  const pub = createPublicKey({
    key: Buffer.from(svc.publicKeySpkiB64, 'base64'),
    format: 'der',
    type: 'spki',
  });
  return publicEncrypt(
    { key: pub, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(plaintext, 'utf8'),
  ).toString('base64');
}

describe('CryptoService password masking', () => {
  const svc = new CryptoService(fakeLogger);

  it('round-trips a password encrypted to its public key', () => {
    const pw = 'CAS Pass 123!';
    expect(svc.decryptPassword(encryptTo(svc, pw))).toBe(pw);
  });

  it('exposes a base64 SPKI public key for the client', () => {
    expect(svc.publicKeySpkiB64).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('throws on ciphertext it cannot decrypt', () => {
    expect(() => svc.decryptPassword('not-real-ciphertext')).toThrow();
  });
});

import {
  constants,
  createPublicKey,
  generateKeyPairSync,
  publicEncrypt,
} from 'node:crypto';
import { CryptoService } from './crypto.service';

const fakeLogger = { warn: () => {}, log: () => {}, error: () => {} } as never;

/** A PEM keypair, as PASSWORD_PUBLIC_KEY / PASSWORD_PRIVATE_KEY would supply. */
function pemPair() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKey, privateKey };
}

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

/**
 * The generated fallback keypair is per-process. Behind a load balancer that
 * means instance B cannot decrypt what a browser encrypted to instance A's key —
 * an intermittent failure no single-instance test would catch. These pin the
 * boot-time checks that convert it, and the neighbouring misconfigurations, into
 * a startup error.
 */
describe('CryptoService key configuration', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('refuses the ephemeral fallback under NODE_ENV=production', () => {
    delete process.env.PASSWORD_PUBLIC_KEY;
    delete process.env.PASSWORD_PRIVATE_KEY;
    process.env.NODE_ENV = 'production';

    expect(() => new CryptoService(fakeLogger)).toThrow(/required when/i);
  });

  it('still generates a keypair outside production', () => {
    delete process.env.PASSWORD_PUBLIC_KEY;
    delete process.env.PASSWORD_PRIVATE_KEY;
    process.env.NODE_ENV = 'development';

    expect(() => new CryptoService(fakeLogger)).not.toThrow();
  });

  it('accepts a matching PEM pair from env', () => {
    const { publicKey, privateKey } = pemPair();
    process.env.PASSWORD_PUBLIC_KEY = publicKey;
    process.env.PASSWORD_PRIVATE_KEY = privateKey;
    process.env.NODE_ENV = 'production';

    const svc = new CryptoService(fakeLogger);
    const pw = 'CAS Pass 123!';
    expect(svc.decryptPassword(encryptTo(svc, pw))).toBe(pw);
  });

  it('rejects a public key that belongs to a different private key', () => {
    process.env.PASSWORD_PUBLIC_KEY = pemPair().publicKey;
    process.env.PASSWORD_PRIVATE_KEY = pemPair().privateKey;

    expect(() => new CryptoService(fakeLogger)).toThrow(/does not match/i);
  });

  it.each([
    ['PASSWORD_PUBLIC_KEY', 'PASSWORD_PRIVATE_KEY'],
    ['PASSWORD_PRIVATE_KEY', 'PASSWORD_PUBLIC_KEY'],
  ])('rejects %s set without %s', (present, absent) => {
    const pair = pemPair();
    process.env[present] =
      present === 'PASSWORD_PUBLIC_KEY' ? pair.publicKey : pair.privateKey;
    delete process.env[absent];

    expect(() => new CryptoService(fakeLogger)).toThrow(/must be set together/i);
  });
});

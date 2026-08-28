import { Injectable } from '@nestjs/common';
import {
  constants,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  privateDecrypt,
  publicEncrypt,
  randomUUID,
  type KeyObject,
} from 'node:crypto';
import { Logger } from 'nestjs-pino';

const GENERATE_HINT =
  'Generate a stable pair with:\n' +
  '  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out priv.pem\n' +
  '  openssl pkey -in priv.pem -pubout -out pub.pem';

/**
 * Application-layer masking for the CAS password (PRD §17.1 defence-in-depth on
 * top of TLS). The browser encrypts the password to this RSA public key before
 * upload, so the plaintext never appears in the HTTP body — nothing between the
 * browser and this service (proxies, access logs, extensions) can read it.
 *
 * Keys come from env (PASSWORD_PUBLIC_KEY / PASSWORD_PRIVATE_KEY, PEM) so they
 * are stable across instances and restarts. A generated fallback exists for local
 * dev only, and is **refused under NODE_ENV=production**: the keypair is
 * per-process, so with more than one API instance a browser that fetched the
 * public key from instance A sends ciphertext instance B cannot decrypt, and
 * uploads fail for roughly (N-1)/N of requests behind a load balancer. That is an
 * intermittent runtime failure invisible in any single-instance test, so it is
 * converted into a loud failure at boot.
 *
 * Every misconfiguration is caught here rather than at upload time: a half-set
 * pair, and a public key that doesn't match the private one.
 */
@Injectable()
export class CryptoService {
  private readonly publicKey: KeyObject;
  private readonly privateKey: KeyObject;
  /** SPKI DER, base64 — what the browser imports for RSA-OAEP. */
  readonly publicKeySpkiB64: string;

  constructor(private readonly logger: Logger) {
    const pub = process.env.PASSWORD_PUBLIC_KEY;
    const priv = process.env.PASSWORD_PRIVATE_KEY;

    if (Boolean(pub) !== Boolean(priv)) {
      // Silently falling back to an ephemeral pair here would mask a typo in one
      // variable name and look like it worked.
      throw new Error(
        `PASSWORD_PUBLIC_KEY and PASSWORD_PRIVATE_KEY must be set together — only ` +
          `${pub ? 'PASSWORD_PUBLIC_KEY' : 'PASSWORD_PRIVATE_KEY'} is set.\n${GENERATE_HINT}`,
      );
    }

    if (pub && priv) {
      this.privateKey = createPrivateKey(priv);
      this.publicKey = createPublicKey(pub);
      this.assertKeysAgree();
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'PASSWORD_PUBLIC_KEY / PASSWORD_PRIVATE_KEY are required when ' +
          'NODE_ENV=production. Without them every process generates its own ' +
          'keypair, so a browser that fetched the public key from one instance ' +
          'gets "Could not read the encrypted password" from another — ' +
          `intermittently, and only once more than one instance is running.\n${GENERATE_HINT}`,
      );
    } else {
      const { publicKey, privateKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
      });
      this.publicKey = publicKey;
      this.privateKey = privateKey;
      this.logger.warn(
        'PASSWORD_PUBLIC_KEY/PASSWORD_PRIVATE_KEY not set — generated an ' +
          'ephemeral RSA keypair for password masking. Single-process dev only: ' +
          'restarting invalidates public keys already held by open browser tabs, ' +
          'and a second instance cannot decrypt this one\'s ciphertext.',
      );
    }

    this.publicKeySpkiB64 = this.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64');
  }

  /** Decrypt a base64 RSA-OAEP(SHA-256) ciphertext produced by the browser. */
  decryptPassword(ciphertextB64: string): string {
    return privateDecrypt(
      {
        key: this.privateKey,
        padding: constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      Buffer.from(ciphertextB64, 'base64'),
    ).toString('utf8');
  }

  /**
   * A mismatched pair decrypts nothing, but only reveals itself when a user tries
   * to upload. One round-trip at boot turns that into a startup failure.
   */
  private assertKeysAgree(): void {
    const probe = randomUUID();
    let roundTripped: string | undefined;
    try {
      const ciphertext = publicEncrypt(
        {
          key: this.publicKey,
          padding: constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        Buffer.from(probe, 'utf8'),
      ).toString('base64');
      roundTripped = this.decryptPassword(ciphertext);
    } catch {
      roundTripped = undefined;
    }
    if (roundTripped !== probe) {
      throw new Error(
        'PASSWORD_PUBLIC_KEY does not match PASSWORD_PRIVATE_KEY — anything the ' +
          'browser encrypts would fail to decrypt. Re-derive the public key from ' +
          'the private one:\n  openssl pkey -in priv.pem -pubout -out pub.pem',
      );
    }
  }
}

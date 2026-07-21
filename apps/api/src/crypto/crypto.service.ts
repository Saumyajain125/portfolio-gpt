import { Injectable } from '@nestjs/common';
import {
  constants,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  privateDecrypt,
  type KeyObject,
} from 'node:crypto';
import { Logger } from 'nestjs-pino';

/**
 * Application-layer masking for the CAS password (PRD §17.1 defence-in-depth on
 * top of TLS). The browser encrypts the password to this RSA public key before
 * upload, so the plaintext never appears in the HTTP body — nothing between the
 * browser and this service (proxies, access logs, extensions) can read it.
 *
 * Keys come from env (PASSWORD_PUBLIC_KEY / PASSWORD_PRIVATE_KEY, PEM) so they're
 * stable across instances/restarts; absent those, a keypair is generated at boot
 * (fine for a single-instance demo — a restart just invalidates in-flight forms).
 */
@Injectable()
export class CryptoService {
  private readonly publicKey: KeyObject;
  private readonly privateKey: KeyObject;
  /** SPKI DER, base64 — what the browser imports for RSA-OAEP. */
  readonly publicKeySpkiB64: string;

  constructor(private readonly logger: Logger) {
    if (process.env.PASSWORD_PRIVATE_KEY && process.env.PASSWORD_PUBLIC_KEY) {
      this.privateKey = createPrivateKey(process.env.PASSWORD_PRIVATE_KEY);
      this.publicKey = createPublicKey(process.env.PASSWORD_PUBLIC_KEY);
    } else {
      const { publicKey, privateKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
      });
      this.publicKey = publicKey;
      this.privateKey = privateKey;
      this.logger.warn(
        'PASSWORD_PUBLIC_KEY/PASSWORD_PRIVATE_KEY not set — generated an ' +
          'ephemeral RSA keypair for password masking (set them for stability)',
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
}

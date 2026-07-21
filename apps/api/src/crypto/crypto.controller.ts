import { Controller, Get } from '@nestjs/common';
import { CryptoService } from './crypto.service';

@Controller('crypto')
export class CryptoController {
  constructor(private readonly crypto: CryptoService) {}

  /** The RSA public key (SPKI, base64) the client uses to encrypt the password. */
  @Get('public-key')
  publicKey() {
    return { alg: 'RSA-OAEP-256', publicKey: this.crypto.publicKeySpkiB64 };
  }
}

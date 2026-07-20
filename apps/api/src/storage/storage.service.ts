import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Logger } from 'nestjs-pino';

/**
 * Raw CAS PDF storage. MinIO locally, S3 in deploy (24h lifecycle rule there;
 * FR-08 also has a scheduled sweep). Objects are server-side encrypted.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly bucket = process.env.S3_BUCKET ?? 'portfolio-gpt-statements';
  private readonly client = new S3Client({
    region: process.env.S3_REGION ?? 'ap-south-1',
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: !!process.env.S3_ENDPOINT, // MinIO needs path-style
    credentials: process.env.S3_ACCESS_KEY_ID
      ? {
          accessKeyId: process.env.S3_ACCESS_KEY_ID,
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
        }
      : undefined,
  });

  constructor(private readonly logger: Logger) {}

  /** Ensure the bucket exists in local/dev (MinIO). No-op if already present. */
  async onModuleInit(): Promise<void> {
    if (!process.env.S3_ENDPOINT) return; // real S3: bucket provisioned out of band
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.logger.log(`created storage bucket ${this.bucket}`);
      } catch (err) {
        this.logger.warn({ err }, 'could not ensure storage bucket');
      }
    }
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        // SSE-S3 on real S3 only; local MinIO has no KMS/SSE configured.
        ServerSideEncryption: process.env.S3_ENDPOINT ? undefined : 'AES256',
      }),
    );
  }

  async get(key: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }
}

import { Injectable, ServiceUnavailableException, BadRequestException } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

interface UploadObjectInput { key: string; mimeType: string; fileSizeBytes: number; }

@Injectable()
export class StorageService {
  private client?: S3Client;
  private configuration() {
    const endpoint = process.env.OBJECT_STORAGE_ENDPOINT;
    const region = process.env.OBJECT_STORAGE_REGION || 'auto';
    const bucket = process.env.OBJECT_STORAGE_BUCKET;
    const accessKeyId = process.env.OBJECT_STORAGE_ACCESS_KEY_ID;
    const secretAccessKey = process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY;
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) throw new ServiceUnavailableException('Private video storage is not configured');
    return { endpoint, region, bucket, accessKeyId, secretAccessKey };
  }
  private getClient(): S3Client {
    if (!this.client) {
      const config = this.configuration();
      this.client = new S3Client({ endpoint: config.endpoint, region: config.region, forcePathStyle: false,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } });
    }
    return this.client;
  }
  async createPutUrl(input: UploadObjectInput) {
    const config = this.configuration();
    const ttl = Number.parseInt(process.env.UPLOAD_URL_TTL_SECONDS || '600', 10);
    const expiresIn = Number.isFinite(ttl) ? Math.min(900, Math.max(60, ttl)) : 600;
    const command = new PutObjectCommand({ Bucket: config.bucket, Key: input.key, ContentType: input.mimeType, ContentLength: input.fileSizeBytes });
    const url = await getSignedUrl(this.getClient(), command, { expiresIn });
    return { url, expiresIn };
  }
  async headObject(key: string) {
    const config = this.configuration();
    try {
      const object = await this.getClient().send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
      if (object.ContentLength === undefined || !object.ContentType) throw new BadRequestException('Uploaded object is missing required metadata');
      return { contentLength: object.ContentLength, contentType: object.ContentType.toLowerCase() };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Uploaded video could not be verified in private storage');
    }
  }
  async putPrivateImage(key: string, body: Buffer): Promise<void> {
    const config = this.configuration();
    await this.getClient().send(new PutObjectCommand({
      Bucket: config.bucket, Key: key, Body: body, ContentType: 'image/jpeg',
      ContentLength: body.length, CacheControl: 'private, no-store',
    }));
  }
  async createPrivateReadUrl(key: string): Promise<string> {
    const config = this.configuration();
    return getSignedUrl(this.getClient(), new GetObjectCommand({ Bucket: config.bucket, Key: key }), { expiresIn: 300 });
  }
  async deletePrivateObject(key: string): Promise<void> {
    const config = this.configuration();
    await this.getClient().send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
  }
  async downloadObjectToFile(key: string, destination: string): Promise<void> {
    const config = this.configuration();
    const response = await this.getClient().send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    if (!response.Body) throw new BadRequestException('Stored video object has no readable content');
    await pipeline(response.Body as Readable, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  }
}

import { Injectable, ServiceUnavailableException, BadRequestException } from '@nestjs/common';
import { AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListPartsCommand, PutObjectCommand, S3Client, UploadPartCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

interface UploadObjectInput { key: string; mimeType: string; fileSizeBytes: number; }
export const MULTIPART_PART_SIZE_BYTES = 16 * 1024 * 1024;
export const MAX_MULTIPART_PARTS = 10_000;
export const multipartPartCount = (fileSizeBytes: number, partSizeBytes = MULTIPART_PART_SIZE_BYTES): number => Math.ceil(fileSizeBytes / partSizeBytes);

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

  async createMultipartUpload(key: string, mimeType: string): Promise<string> {
    const config = this.configuration();
    const result = await this.getClient().send(new CreateMultipartUploadCommand({
      Bucket: config.bucket, Key: key, ContentType: mimeType, CacheControl: 'private, no-store',
    }));
    if (!result.UploadId) throw new ServiceUnavailableException('Object storage did not create a multipart upload');
    return result.UploadId;
  }

  async createMultipartPartUrl(key: string, uploadId: string, partNumber: number): Promise<{ url: string; expiresIn: number }> {
    const config = this.configuration();
    const ttl = Number.parseInt(process.env.UPLOAD_URL_TTL_SECONDS || '900', 10);
    const expiresIn = Number.isFinite(ttl) ? Math.min(900, Math.max(60, ttl)) : 900;
    const url = await getSignedUrl(this.getClient(), new UploadPartCommand({
      Bucket: config.bucket, Key: key, UploadId: uploadId, PartNumber: partNumber,
    }), { expiresIn });
    return { url, expiresIn };
  }

  async listMultipartParts(key: string, uploadId: string): Promise<Array<{ partNumber: number; etag: string; size: number }>> {
    const config = this.configuration();
    const parts: Array<{ partNumber: number; etag: string; size: number }> = [];
    let marker: number | undefined;
    do {
      const result = await this.getClient().send(new ListPartsCommand({
        Bucket: config.bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker,
      }));
      for (const part of result.Parts ?? []) {
        if (part.PartNumber && part.ETag && part.Size !== undefined) {
          parts.push({ partNumber: part.PartNumber, etag: part.ETag, size: part.Size });
        }
      }
      marker = result.IsTruncated ? result.NextPartNumberMarker : undefined;
    } while (marker !== undefined);
    return parts;
  }

  async completeMultipartUpload(key: string, uploadId: string, expectedSize: number, mimeType: string, partSizeBytes: number): Promise<{ contentLength: number; contentType: string }> {
    const config = this.configuration();
    const parts = await this.listMultipartParts(key, uploadId);
    const expectedCount = multipartPartCount(expectedSize, partSizeBytes);
    if (parts.length !== expectedCount) throw new BadRequestException(`Multipart upload is incomplete: expected ${expectedCount} parts, received ${parts.length}`);
    const byNumber = new Map(parts.map(part => [part.partNumber, part]));
    const completed: Array<{ PartNumber: number; ETag: string }> = [];
    let totalBytes = 0;
    for (let number = 1; number <= expectedCount; number++) {
      const part = byNumber.get(number);
      if (!part) throw new BadRequestException(`Multipart upload is missing part ${number}`);
      const expectedPartSize = number === expectedCount ? expectedSize - partSizeBytes * (expectedCount - 1) : partSizeBytes;
      if (part.size !== expectedPartSize) throw new BadRequestException(`Multipart part ${number} has an unexpected size`);
      totalBytes += part.size;
      completed.push({ PartNumber: number, ETag: part.etag });
    }
    if (totalBytes !== expectedSize) throw new BadRequestException('Multipart upload size does not match the selected video');
    try {
      await this.getClient().send(new CompleteMultipartUploadCommand({
        Bucket: config.bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: completed },
      }));
    } catch (error) {
      // A previous completion may have succeeded even if the API process lost its response.
      const existing = await this.headObject(key).catch(() => null);
      if (!existing || existing.contentLength !== expectedSize || existing.contentType !== mimeType.toLowerCase()) throw error;
      return existing;
    }
    const object = await this.headObject(key);
    if (object.contentLength !== expectedSize || object.contentType !== mimeType.toLowerCase()) {
      throw new BadRequestException('Completed multipart object failed size or content-type verification');
    }
    return object;
  }

  async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    const config = this.configuration();
    await this.getClient().send(new AbortMultipartUploadCommand({ Bucket: config.bucket, Key: key, UploadId: uploadId }));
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

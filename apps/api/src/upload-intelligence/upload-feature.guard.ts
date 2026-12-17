import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';

/**
 * Video-file ingestion is intentionally disabled in the YouTube-first Hookd release.
 * Hookd analyzes platform-published content and authorized platform metadata; it does
 * not accept or retain creator video uploads.
 */
@Injectable()
export class UploadFeatureGuard implements CanActivate {
  canActivate(_context: ExecutionContext): boolean {
    throw new NotFoundException('Video uploads are not part of the current Hookd release. Use YouTube channel and public-content intelligence instead.');
  }
}

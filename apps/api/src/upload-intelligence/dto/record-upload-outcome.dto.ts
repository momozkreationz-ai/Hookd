import { IsString, Matches } from 'class-validator';

export class RecordUploadOutcomeDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{11}$/)
  publishedVideoId!: string;
}

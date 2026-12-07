import { Transform } from 'class-transformer';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateUploadAnalysisDto {
  @IsString() @MinLength(1) @MaxLength(200)
  title!: string;

  @IsOptional() @IsString() @MaxLength(5000)
  description?: string;

  @IsArray() @IsString({ each: true })
  @Transform(({ value }) => Array.isArray(value) ? value.slice(0, 30).map((tag: unknown) => String(tag).slice(0, 80)) : [])
  tags: string[] = [];

  @IsString() @MinLength(1) @MaxLength(255)
  fileName!: string;

  @IsString() @MaxLength(100)
  mimeType!: string;

  @IsInt() @Min(1) @Max(2_147_483_647)
  fileSizeBytes!: number;

  @IsOptional() @IsInt() @Min(1) @Max(86_400)
  durationSeconds?: number;

  @IsBoolean()
  consentToAnalysis!: boolean;

  // AI processing is a separate, optional consent from basic media inspection.
  @IsOptional() @IsBoolean()
  consentToAiAnalysis?: boolean;
}

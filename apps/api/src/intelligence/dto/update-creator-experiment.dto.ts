import { IsDateString, IsIn, IsOptional, IsString, MaxLength, Matches } from 'class-validator';

export class UpdateCreatorExperimentDto {
  @IsOptional() @IsDateString()
  expectedUpdatedAt?: string;

  @IsOptional() @IsIn(['PLANNED', 'PUBLISHED', 'REVIEWED', 'CANCELLED'])
  status?: 'PLANNED' | 'PUBLISHED' | 'REVIEWED' | 'CANCELLED';

  @IsOptional() @IsString() @MaxLength(2000)
  outcomeNote?: string;

  @IsOptional() @IsString() @MaxLength(1000) @Matches(/^https:\/\//i)
  publishedUrl?: string;
}

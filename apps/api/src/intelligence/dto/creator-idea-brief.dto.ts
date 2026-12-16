import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreatorIdeaBriefDto {
  @IsString() @MinLength(8) @MaxLength(1200)
  idea!: string;

  @IsOptional() @IsString() @MaxLength(800)
  interests?: string;

  @IsOptional() @IsString() @MaxLength(800)
  skills?: string;

  @IsOptional() @IsString() @MaxLength(800)
  intendedAudience?: string;

  @IsOptional() @IsString() @MaxLength(500)
  goals?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(5)
  @IsString({ each: true }) @MaxLength(40, { each: true })
  preferredFormats?: string[];

  // External embedding calls are opt-in because they may incur provider costs.
  @IsOptional() @IsBoolean()
  useSemanticEmbeddings?: boolean;

  @IsOptional() @IsString() @MaxLength(800)
  constraints?: string;
}

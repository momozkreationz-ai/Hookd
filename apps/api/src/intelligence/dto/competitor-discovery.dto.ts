import { ArrayMaxSize, IsArray, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CompetitorDiscoveryDto {
  @IsString() @MinLength(3) @MaxLength(160)
  query!: string;

  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsString({ each: true })
  seedChannelIds?: string[];
}

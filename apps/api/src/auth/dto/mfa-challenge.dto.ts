import { IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
export class MfaChallengeDto {
  @IsString() @MinLength(20) @MaxLength(4096) challengeToken!: string;
  @IsOptional() @IsString() @Length(6, 6) @Matches(/^\\d{6}$/) code?: string;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(64) recoveryCode?: string;
}

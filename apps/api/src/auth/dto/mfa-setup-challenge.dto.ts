import { IsString, MaxLength, MinLength } from 'class-validator';
export class MfaSetupChallengeDto {
  @IsString() @MinLength(20) @MaxLength(4096) setupToken!: string;
}

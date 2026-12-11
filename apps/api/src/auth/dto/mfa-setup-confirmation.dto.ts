import { IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
export class MfaSetupConfirmationDto {
  @IsString() @MinLength(20) @MaxLength(4096) setupToken!: string;
  @IsString() @Length(6, 6) @Matches(/^\\d{6}$/) code!: string;
}

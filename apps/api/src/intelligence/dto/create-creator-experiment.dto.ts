import { IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateCreatorExperimentDto {
  @IsString() @MinLength(3) @MaxLength(240)
  workingTitle!: string;

  @IsString() @MinLength(2) @MaxLength(120)
  pillar!: string;

  @IsString() @MinLength(2) @MaxLength(80)
  format!: string;

  @IsString() @MaxLength(1000)
  rationale!: string;

  @IsString() @MaxLength(80)
  evidenceStatus!: string;

  @IsInt() @Min(0) @Max(100)
  experimentPriority!: number;
}

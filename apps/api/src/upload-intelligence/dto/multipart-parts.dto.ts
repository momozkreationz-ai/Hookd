import { IsArray, ArrayMaxSize, ArrayMinSize, IsInt, Max, Min } from 'class-validator';

export class MultipartPartsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(10000, { each: true })
  partNumbers!: number[];
}

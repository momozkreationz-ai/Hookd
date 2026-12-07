import { IsArray, ArrayMaxSize, ArrayMinSize, IsInt, Max, Min } from 'class-validator';

export class MultipartPartsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10000)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(10000, { each: true })
  partNumbers!: number[];
}

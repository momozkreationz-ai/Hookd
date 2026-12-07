import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class UploadFindingFeedbackDto {
  @IsIn(['ACCEPTED', 'REJECTED', 'EDITED'])
  action!: 'ACCEPTED' | 'REJECTED' | 'EDITED';

  @IsOptional() @IsString() @MaxLength(2000)
  feedbackText?: string;
}

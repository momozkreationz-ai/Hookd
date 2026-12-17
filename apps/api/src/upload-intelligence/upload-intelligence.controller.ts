import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { CreateUploadAnalysisDto } from './dto/create-upload-analysis.dto';
import { UploadFindingFeedbackDto } from './dto/upload-finding-feedback.dto';
import { RecordUploadOutcomeDto } from './dto/record-upload-outcome.dto';
import { MultipartPartsDto } from './dto/multipart-parts.dto';
import { UploadIntelligenceService } from './upload-intelligence.service';
import { UploadFeatureGuard } from './upload-feature.guard';

@Controller('upload-intelligence')
@UseGuards(AccessTokenGuard, UploadFeatureGuard)
export class UploadIntelligenceController {
  constructor(private readonly uploads: UploadIntelligenceService) {}

  @Post('workspaces/:workspaceId/analyses')
  create(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Body() dto: CreateUploadAnalysisDto) {
    return this.uploads.createDraft(user.sub, workspaceId, dto);
  }
  @Post('workspaces/:workspaceId/analyses/:analysisId/multipart')
  createMultipart(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string) {
    return this.uploads.createMultipartUpload(user.sub, workspaceId, analysisId);
  }
  @Post('workspaces/:workspaceId/analyses/:analysisId/multipart/parts')
  multipartParts(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string, @Body() dto: MultipartPartsDto) {
    return this.uploads.createMultipartPartUrls(user.sub, workspaceId, analysisId, dto);
  }
  @Post('workspaces/:workspaceId/analyses/:analysisId/upload-url')
  createUploadUrl(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string) {
    return this.uploads.createUploadUrl(user.sub, workspaceId, analysisId);
  }
  @Post('workspaces/:workspaceId/analyses/:analysisId/complete-upload')
  completeUpload(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string) {
    return this.uploads.completeUpload(user.sub, workspaceId, analysisId);
  }
  @Get('workspaces/:workspaceId/analyses')
  list(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.uploads.list(user.sub, workspaceId);
  }
  @Get('workspaces/:workspaceId/analyses/:analysisId')
  get(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string) {
    return this.uploads.get(user.sub, workspaceId, analysisId);
  }
  @Post('workspaces/:workspaceId/analyses/:analysisId/findings/:findingId/feedback')
  feedback(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string, @Param('findingId') findingId: string, @Body() dto: UploadFindingFeedbackDto) {
    return this.uploads.submitFindingFeedback(user.sub, workspaceId, analysisId, findingId, dto);
  }
  @Post('workspaces/:workspaceId/analyses/:analysisId/outcome')
  outcome(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string, @Body() dto: RecordUploadOutcomeDto) {
    return this.uploads.recordPublishedOutcome(user.sub, workspaceId, analysisId, dto);
  }
  @Post('workspaces/:workspaceId/analyses/:analysisId/cancel')
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string) {
    return this.uploads.cancel(user.sub, workspaceId, analysisId);
  }
}

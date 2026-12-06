import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { CreateUploadAnalysisDto } from './dto/create-upload-analysis.dto';
import { UploadIntelligenceService } from './upload-intelligence.service';

@Controller('upload-intelligence')
@UseGuards(AccessTokenGuard)
export class UploadIntelligenceController {
  constructor(private readonly uploads: UploadIntelligenceService) {}

  @Post('workspaces/:workspaceId/analyses')
  create(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Body() dto: CreateUploadAnalysisDto) {
    return this.uploads.createDraft(user.sub, workspaceId, dto);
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

  @Post('workspaces/:workspaceId/analyses/:analysisId/cancel')
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('analysisId') analysisId: string) {
    return this.uploads.cancel(user.sub, workspaceId, analysisId);
  }
}

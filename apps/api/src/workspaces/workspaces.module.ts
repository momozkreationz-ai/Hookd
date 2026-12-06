import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';
@Module({ imports: [EmailModule], controllers: [WorkspacesController], providers: [WorkspacesService, AccessTokenGuard] })
export class WorkspacesModule {}
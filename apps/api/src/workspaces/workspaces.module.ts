import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';
@Module({ controllers: [WorkspacesController], providers: [WorkspacesService, AccessTokenGuard] })
export class WorkspacesModule {}
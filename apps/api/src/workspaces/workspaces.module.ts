import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { AuthModule } from '../auth/auth.module';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';
@Module({ imports: [EmailModule, AuthModule], controllers: [WorkspacesController], providers: [WorkspacesService] })
export class WorkspacesModule {}
import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { BillingService } from './billing.service';

@Controller('billing')
@UseGuards(AccessTokenGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('plans')
  plans() { return this.billing.listPlans(); }

  @Get('workspaces/:workspaceId')
  getBilling(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.billing.getBilling(user.sub, workspaceId);
  }

  @Post('workspaces/:workspaceId/subscription')
  changePlan(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Body() body: { planCode?: string }) {
    return this.billing.changePlan(user.sub, workspaceId, body.planCode ?? '');
  }

  @Get('workspaces/:workspaceId/usage')
  usage(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.billing.getUsage(user.sub, workspaceId);
  }

  @Get('workspaces/:workspaceId/onboarding')
  onboarding(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.billing.getOnboarding(user.sub, workspaceId);
  }

  @Patch('workspaces/:workspaceId/onboarding')
  completeStep(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Body() body: { step?: string }) {
    return this.billing.completeOnboardingStep(user.sub, workspaceId, body.step ?? '');
  }

  @Get('workspaces/:workspaceId/notifications')
  notifications(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.billing.listNotifications(user.sub, workspaceId);
  }

  @Patch('workspaces/:workspaceId/notifications/:notificationId/read')
  markRead(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string, @Param('notificationId') notificationId: string) {
    return this.billing.markNotificationRead(user.sub, workspaceId, notificationId);
  }
}

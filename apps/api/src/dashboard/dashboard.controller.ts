import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { DashboardService } from './dashboard.service';
@Controller('dashboard/workspaces/:workspaceId')
@UseGuards(AccessTokenGuard)
export class DashboardController {
  constructor(private readonly dashboard:DashboardService){}
  @Get('saved') saved(@CurrentUser() user:AuthenticatedUser,@Param('workspaceId') id:string){return this.dashboard.listSaved(user.sub,id);}
  @Post('saved') createSaved(@CurrentUser() user:AuthenticatedUser,@Param('workspaceId') id:string,@Body() body:{itemType?:string;title?:string;url?:string;notes?:string;metadata?:Record<string,unknown>}){return this.dashboard.createSaved(user.sub,id,body);}
  @Delete('saved/:itemId') deleteSaved(@CurrentUser() user:AuthenticatedUser,@Param('workspaceId') id:string,@Param('itemId') itemId:string){return this.dashboard.deleteSaved(user.sub,id,itemId);}
  @Post('assistant') ask(@CurrentUser() user:AuthenticatedUser,@Param('workspaceId') id:string,@Body() body:{prompt?:string}){return this.dashboard.askAssistant(user.sub,id,body.prompt??'');}
  @Post('reports') createReport(@CurrentUser() user:AuthenticatedUser,@Param('workspaceId') id:string,@Body() body:{title?:string}){return this.dashboard.createReport(user.sub,id,body.title);}
  @Get('reports') reports(@CurrentUser() user:AuthenticatedUser,@Param('workspaceId') id:string){return this.dashboard.listReports(user.sub,id);}
}

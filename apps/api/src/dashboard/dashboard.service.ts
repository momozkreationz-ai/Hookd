import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
@Injectable()
export class DashboardService {
  constructor(private readonly prisma:PrismaService){}
  private async membership(userId:string,workspaceId:string){
    const membership=await this.prisma.workspaceMembership.findUnique({where:{workspaceId_userId:{workspaceId,userId}},include:{workspace:true}});
    if(!membership||membership.workspace.status!=='ACTIVE')throw new NotFoundException('Workspace not found');
    return membership;
  }
  async listSaved(userId:string,workspaceId:string){await this.membership(userId,workspaceId);return this.prisma.savedWorkspaceItem.findMany({where:{workspaceId},orderBy:{createdAt:'desc'},take:100});}
  async createSaved(userId:string,workspaceId:string,input:{itemType?:string;title?:string;url?:string;notes?:string;metadata?:Record<string,unknown>}){
    const member=await this.membership(userId,workspaceId);
    if(member.role==='VIEWER')throw new ForbiddenException('Editor access is required to save workspace items');
    const title=input.title?.trim();if(!title||title.length>240)throw new BadRequestException('title is required and must be at most 240 characters');
    const itemType=(input.itemType||'NOTE').toUpperCase();if(!['IDEA','VIDEO','CREATOR','TOPIC','REPORT','NOTE'].includes(itemType))throw new BadRequestException('Unsupported saved item type');
    if(input.url&&!/^https:\/\//i.test(input.url))throw new BadRequestException('Saved links must use HTTPS');
    return this.prisma.savedWorkspaceItem.create({data:{workspaceId,createdByUserId:userId,itemType,title,url:input.url?.slice(0,1000),notes:input.notes?.slice(0,5000),metadata:(input.metadata??{}) as any}});
  }
  async deleteSaved(userId:string,workspaceId:string,itemId:string){const member=await this.membership(userId,workspaceId);if(member.role==='VIEWER')throw new ForbiddenException('Editor access is required');const result=await this.prisma.savedWorkspaceItem.deleteMany({where:{id:itemId,workspaceId}});if(!result.count)throw new NotFoundException('Saved item not found');return {success:true};}
  private async evidence(workspaceId:string){
    const [channels,research,uploads]=await Promise.all([
      this.prisma.youTubeChannel.findMany({where:{workspaceId},orderBy:{updatedAt:'desc'},take:5,include:{videos:{take:100,orderBy:{publishedAt:'desc'},include:{snapshots:{take:1,orderBy:{capturedAt:'desc'}}}}}}),
      this.prisma.creatorResearchRecord.findMany({where:{workspaceId,expiresAt:{gt:new Date()}},orderBy:{collectedAt:'desc'},take:5}),
      this.prisma.uploadAnalysis.findMany({where:{workspaceId},orderBy:{createdAt:'desc'},take:10,select:{title:true,status:true,completedAt:true,createdAt:true,findings:{take:5,orderBy:{priority:'asc'},select:{title:true,recommendation:true,confidence:true}}}})
    ]);
    return {channels:channels.map(c=>({title:c.title,subscribers:c.subscriberCount?.toString()??null,views:c.viewCount.toString(),videoCount:c.videoCount,videos:c.videos.slice(0,12).map(v=>({title:v.title,views:v.snapshots[0]?.viewCount.toString()??null,publishedAt:v.publishedAt?.toISOString()??null}))})),research:research.map(r=>({type:r.researchType,query:r.query,collectedAt:r.collectedAt.toISOString(),result:r.result})),uploadAnalyses:uploads.map(u=>({title:u.title,status:u.status,findings:u.findings}))};
  }
  async askAssistant(userId:string,workspaceId:string,prompt:string){
    await this.membership(userId,workspaceId);
    const question=prompt.trim();if(!question||question.length>2000)throw new BadRequestException('prompt must contain 1–2000 characters');
    const evidence=await this.evidence(workspaceId);let answer='';let model:string|null=null;
    if(process.env.OPENAI_API_KEY){
      const response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${process.env.OPENAI_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({model:process.env.HOOKD_ASSISTANT_MODEL||'gpt-4.1-mini',temperature:0.3,max_tokens:900,messages:[{role:'system',content:'You are Hookd, a creator intelligence assistant. Answer using only the supplied workspace evidence. Be practical and specific. Never invent metrics, competitor facts, demographics, market demand, or causal effects. If evidence is missing, say so and suggest the next useful data collection step. Distinguish public channel metrics from private analytics. Keep recommendations concise.'},{role:'user',content:JSON.stringify({question,evidence})}]})});
      if(!response.ok)throw new BadRequestException('The AI assistant is temporarily unavailable. Please try again later.');
      const payload=await response.json() as any;answer=payload.choices?.[0]?.message?.content?.trim()||'';model=payload.model||process.env.HOOKD_ASSISTANT_MODEL||'gpt-4.1-mini';
    }else{
      const channel=evidence.channels[0];answer=channel? `I can see ${channel.title} with ${channel.videoCount} tracked videos and ${channel.views} total channel views in the connected data. Your question is: “${question}”. For a reliable recommendation, I would compare recent video performance, repeatable topic patterns and available competitor research. The workspace currently contains ${evidence.research.length} active research records. Connect the OpenAI provider by setting OPENAI_API_KEY to enable evidence-grounded conversational analysis.` : `I don't yet have connected channel evidence for this workspace, so I won't guess about your audience or performance. Connect and sync a YouTube channel, then ask me again. Your question: “${question}”. Set OPENAI_API_KEY on the API service to enable the full AI assistant.`;
    }
    if(!answer)throw new BadRequestException('The assistant returned an empty response');
    await this.prisma.workspaceAssistantMessage.create({data:{workspaceId,userId,prompt:question,answer,model}});
    return {answer,model,mode:model?'ai':'evidence_fallback',evidenceSummary:{channels:evidence.channels.length,researchRecords:evidence.research.length,uploadAnalyses:evidence.uploadAnalyses.length}};
  }
  async createReport(userId:string,workspaceId:string,title?:string){
    const member=await this.membership(userId,workspaceId);if(member.role==='VIEWER')throw new ForbiddenException('Editor access is required to generate reports');
    const evidence=await this.evidence(workspaceId);
    const report={generatedAt:new Date().toISOString(),workspace:{id:workspaceId,name:member.workspace.name},channelCount:evidence.channels.length,channels:evidence.channels,activeResearch:evidence.research,uploadAnalyses:evidence.uploadAnalyses,methodology:{source:'Connected workspace records',limitations:['Only data currently stored in this workspace is included.','Public YouTube metrics are not private YouTube Studio analytics.','No causal attribution or audience demographics are inferred.']}};
    const record=await this.prisma.workspaceReport.create({data:{workspaceId,createdByUserId:userId,title:(title?.trim()||'Creator performance report').slice(0,180),report:report as any}});
    return {id:record.id,title:record.title,createdAt:record.createdAt,report};
  }
  async listReports(userId:string,workspaceId:string){await this.membership(userId,workspaceId);return this.prisma.workspaceReport.findMany({where:{workspaceId},orderBy:{createdAt:'desc'},take:50,select:{id:true,title:true,createdAt:true,report:true}});}
}

const test=require('node:test');
const assert=require('node:assert/strict');
const {DashboardService}=require('../dist/dashboard/dashboard.service');
function fixture(role='OWNER'){
 const calls={};
 const prisma={
  workspaceMembership:{findUnique:async args=>{calls.membership=args;return {role,workspace:{id:'workspace-1',name:'Studio',status:'ACTIVE'}};}},
  savedWorkspaceItem:{findMany:async args=>{calls.savedList=args;return [];},create:async args=>({id:'saved-1',...args.data}),deleteMany:async args=>({count:1})},
  youTubeChannel:{findMany:async()=>[]},creatorResearchRecord:{findMany:async()=>[]},uploadAnalysis:{findMany:async()=>[]},
  workspaceAssistantMessage:{create:async args=>{calls.assistant=args;return args.data;}},
  workspaceReport:{create:async args=>({id:'report-1',...args.data,createdAt:new Date()}),findMany:async()=>[]}
 };
 return {service:new DashboardService(prisma),calls};
}
test('saved items are always scoped to the selected workspace',async()=>{const {service,calls}=fixture();await service.listSaved('user-1','workspace-1');assert.equal(calls.savedList.where.workspaceId,'workspace-1');});
test('editor can save a workspace idea with HTTPS link',async()=>{const {service}=fixture('EDITOR');const item=await service.createSaved('user-1','workspace-1',{title:'Video idea',itemType:'IDEA',url:'https://example.com'});assert.equal(item.id,'saved-1');assert.equal(item.data.title,'Video idea');});
test('viewer cannot create saved workspace items',async()=>{const {service}=fixture('VIEWER');await assert.rejects(()=>service.createSaved('user-1','workspace-1',{title:'No write'}),/Editor access/);});
test('assistant fallback clearly identifies missing channel evidence',async()=>{const previous=process.env.OPENAI_API_KEY;delete process.env.OPENAI_API_KEY;try{const {service,calls}=fixture();const result=await service.askAssistant('user-1','workspace-1','How do I grow?');assert.equal(result.mode,'evidence_fallback');assert.match(result.answer,/don't yet have connected channel evidence/);assert.equal(calls.assistant.data.workspaceId,'workspace-1');}finally{if(previous!==undefined)process.env.OPENAI_API_KEY=previous;}});
test('reports persist bounded workspace evidence and methodology limits',async()=>{const {service}=fixture('ADMIN');const result=await service.createReport('user-1','workspace-1','Monthly report');assert.equal(result.id,'report-1');assert.equal(result.report.workspace.name,'Studio');assert.ok(result.report.methodology.limitations.length>=2);});
test('membership failure hides a workspace from dashboard operations',async()=>{const {service}=fixture();const prisma=service.prisma;prisma.workspaceMembership.findUnique=async()=>null;await assert.rejects(()=>service.listSaved('other-user','workspace-1'),/Workspace not found/);});

import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { loadDesktopTypert } from './desktop-typert.js';
import { parseQuery,parseWorkflowRequest } from '../shared/remote.js';
import { browserActor,agentActor } from './actors.js';
import { openWorkflow } from './workflow.js';
import { createFixtureExecutor } from './fixture-runtime.js';
import { createDshCompletion } from './dsh-model.js';
import { createStaticTargets } from './static-targets.js';
import { createVisualWorkbench } from './visual-workbench.js';

function mountWorkflowRemote(ctx, TypertRemoteService, call) {
  class WorkflowRemote extends TypertRemoteService {
    constructor(){super(ctx,'uiTestingWorkflow');this.call=call;}
    async workflow(query,signal){
      signal?.throwIfAborted();
      return this.call(this.ctx.invocation?.peer,query);
    }
  }
  return new WorkflowRemote();
}

function workflowConfiguration(profile,config){
  const opt=config?.localFixtureWorkflow;
  if(!opt||opt.enabled!==true||profile?.name!=='desktop'||opt.profileDirectory!==profile.dir||!canonicalDirectory(profile.dir)||!canonicalDirectory(opt.dataRoot))return;
  // Private workflow state outside both the profile and its home. Never accept a data path on the wire.
  const st=lstatSync(opt.dataRoot);
  if(st.uid!==process.getuid()||(st.mode&0o777)!==0o700||opt.dataRoot===profile.home||opt.dataRoot.startsWith(profile.home+sep)||
      profile.home.startsWith(opt.dataRoot+sep))return;
  return opt;
}

function agentTool(service,agents,admitted){
  return {
    name:'ui_testing_fixture',description:'Manage your own local UI Testing fixture runs. No external URL, shell, file path, or browser endpoint.',
    parameters:{type:'object',additionalProperties:false,required:['op'],properties:{op:{type:'string',enum:['listProjects','createProject','listRuns','createRun','startRun','pauseRun','resumeRun','cancelRun','status','graph','design','pageDetail','report']},
      ...Object.fromEntries(['name','projectId','mode','url','requirementsText','runId','stateHash'].map(name=>[name,{type:'string'}]))}},
    output:{schema:{type:'object',properties:{ok:{type:'boolean'},code:{type:'string'},value:{}},required:['ok']},
      render(_args,value){return [{type:'text',text:JSON.stringify(value)}];}},
    async execute(query,exec){
      exec.signal.throwIfAborted();
      const actor=agentActor(exec.agent,agents,admitted);
      if(!actor)return {ok:false,code:'FORBIDDEN'};
      try{parseWorkflowRequest(query);}catch{return {ok:false,code:'INVALID_INPUT'};}
      return service.dispatch(actor,query);
    },
  };
}

function canonicalDirectory(dir) {
  return typeof dir === 'string' && isAbsolute(dir) && resolve(dir) === dir && dir !== sep &&
    lstatSync(dir).isDirectory() && realpathSync(dir) === dir;
}

// Explicit opt-in is only a capability latch, not a proof of OS-account isolation.
function testProfileEnabled(profile, testHome) {
  try {
    if (!canonicalDirectory(testHome) || profile?.name !== 'desktop' || profile.home !== testHome) return false;
    const formalHome = join(homedir(), '.dsh');
    let formalReal = formalHome;
    try { formalReal = realpathSync(formalHome); }
    catch (error) { if (error.code !== 'ENOENT') return false; }
    if ([formalHome, formalReal].some(root => testHome === root || testHome.startsWith(root + sep))) return false;
    const profiles = join(testHome, 'profiles');
    return profile.dir === join(profiles, 'desktop') && dirname(profile.dir) === profiles &&
      canonicalDirectory(profiles) && canonicalDirectory(profile.dir);
  } catch { return false; }
}

export function mountUiTestingService(ctx,config) {
  const profile=ctx.get('profileContext');
  const {TypertRemoteService}=loadDesktopTypert(profile?.installAnchor);
  class UiTestingService extends TypertRemoteService {
  constructor(ctx, config) {
    super(ctx, 'uiTesting');
    const enabled = testProfileEnabled(profile, config?.isolatedTestHome);
    const browserPeer = ctx.get('connection')?.browserPeer;
    let active = true, service, executor;
    const options=workflowConfiguration(profile,config);
    if(options){
      const targets=createStaticTargets({dataRoot:options.dataRoot,targets:options.staticTargets});
      executor=createFixtureExecutor({...options,targets,complete:options.aiDesign===true ? createDshCompletion(ctx,{route:options.aiModel}) : undefined});
      service=openWorkflow({dataRoot:options.dataRoot,execute:executor,targets,visual:createVisualWorkbench({dataRoot:options.dataRoot})});
      mountWorkflowRemote(ctx,TypertRemoteService,(peer,query)=>{
        const actor=active&&browserActor(peer,browserPeer);
        return actor?service.dispatch(actor,query):{ok:false,code:'FORBIDDEN'};
      });
      const admitted=Array.isArray(options.agentSessionIds)?[...options.agentSessionIds]:[];
      if(admitted.length)ctx.inject(['tools','agents'],child=>{child.tools.register(agentTool(service,child.agents,admitted),{
        when:({agent})=>Boolean(agentActor(agent,child.agents,admitted)),
      });});
    }
    ctx.effect(() => async () => { active = false; try{await service?.close();}finally{executor?.close();} }, 'ui-testing: close service');
    this.workflowEnabled=Boolean(service);
    // A closure keeps lifetime state valid on the Cordis per-invocation proxy.
    this.canRead = peer => active && (enabled||service) && Boolean(browserActor(peer,browserPeer));
  }

  /** Typert's single read-only business method; always reports that execution is blocked in M1-A. */
  overview(query, signal) {
    signal?.throwIfAborted();
    if (!this.canRead(this.ctx.invocation?.peer)) return { ok: false, code: 'FORBIDDEN' };
    try { parseQuery(query); } catch { return { ok: false, code: 'INVALID_INPUT' }; }
    return { ok: true, value: { schemaVersion: 1, blocked: true, ...(this.workflowEnabled?{workflowVersion:1}:{}) } };
  }
  }
  return new UiTestingService(ctx,config);
}

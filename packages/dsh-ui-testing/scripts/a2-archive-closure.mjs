// Run against a fresh unpacked archive, under installed Electron RunAsNode. No browser here.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const bundle=await realpath(process.env.B5_BUNDLE_DIR);
const install=await realpath(process.env.DSH_INSTALL_DIR);
const node=await realpath(process.env.B5_NODE_EXECUTABLE);
assert.equal(!!process.versions.electron,true);
const upstream=path=>import(pathToFileURL(join(bundle,path)));
const {verifyHostBrowserRuntime,createFixtureExecutor}=await upstream('src/host/fixture-runtime.js');
const {loadDesktopTypert}=await upstream('src/host/desktop-typert.js');
const {loadPrivatePlaywright}=await upstream('src/browser/runtime-dependencies.js');
const anchor=join(install,'package.json');
const dsh=createRequire(anchor);
const mount=await upstream('src/host/index.js');
const bench=await mkdtemp(join(await realpath(tmpdir()),'dsh-a2-closure-'));
const fakeHome=join(bench,'home');
// Real decoys: use the old installed Typert and a complete local Playwright tree with a stale manifest.
await mkdir(join(bundle,'node_modules','@deepseek-ai'),{recursive:true});
const staleTypert=await realpath(process.env.A2_STALE_TYPERT);
assert.notEqual(JSON.parse(await readFile(join(staleTypert,'package.json'))).version,'0.2.2-rc.5');
await symlink(staleTypert,join(bundle,'node_modules/@deepseek-ai/dsh-typert-protocol'),'dir');
const computed=createRequire(join(bundle,'src/host/service.js'));
assert.notEqual(computed('@deepseek-ai/dsh-typert-protocol/package.json').version,'0.2.2-rc.5');
const pin=loadDesktopTypert(anchor);
assert.equal(pin.TypertRemoteService,dsh(dsh.resolve('@deepseek-ai/dsh-typert-protocol')).TypertRemoteService);
const {Context}=dsh('@deepseek-ai/cordis');
const ctx=new Context();
ctx.provide('profileContext',{name:'desktop',installAnchor:anchor,home:fakeHome,dir:fakeHome});
ctx.provide('connection',{});
try {await ctx.plugin(mount.default);assert.ok(ctx.get('uiTesting'));}finally{await ctx.fiber.dispose();}
assert.throws(()=>loadDesktopTypert(join(staleTypert,'package.json')),{code:'TYPERT_INSTALL_ANCHOR_INVALID'});
console.log('PASS Desktop Typert',pin.version,pin.entry,'while native scope resolves actual stale Typert');

const host=await verifyHostBrowserRuntime();
assert.equal(host.playwright.version,'1.59.1');
assert.equal(host.playwright.entry,join(bundle,'vendor/playwright-core/1.59.1/index.js'));
assert.equal(await realpath(host.playwright.entry),host.playwright.entry);
assert.deepEqual(host.revisions,{chromium:'1217',ffmpeg:'1011'});
assert.equal(host.verifiedFiles,24);
console.log('PASS Host',host.playwright,'browser cache',host.cache,host.executable,host.ffmpeg,host.verifiedFiles);

async function runnerProbe(expected=host.playwright){
 const runner=join(bundle,'scripts/b3-owned-runner.mjs');
 const path=join(bench,`runner-${crypto.randomUUID()}`);
 await mkdir(path,{mode:0o700});
 const args=['dependency-probe','normal',path,path,host.executable,'41797',JSON.stringify(expected)];
 const out=spawn(node,['--no-global-search-paths',runner,...args],{serialization:'json',env:{HOME:fakeHome,TMPDIR:path,PATH:'/usr/bin:/bin',LANG:'C',PLAYWRIGHT_BROWSERS_PATH:host.cache},stdio:['ignore','pipe','pipe','ipc']});
 let error='',ready;
 out.stderr.on('data', data=>error+=data);
 // Product logs verified identity over the owned stdout before accepting open.
 out.stdout.setEncoding('utf8');
 out.stdout.on('data',text=>{ready=(ready??'')+text;if(ready.includes('\n')&&out.connected)out.disconnect();});
 const deadline=setTimeout(()=>{if(out.connected)out.disconnect();},10000);
 const status=await new Promise((ok,no)=>{out.once('error',no);out.once('exit',(code,signal)=>ok(code??signal));}).finally(()=>clearTimeout(deadline));
 return {status,error,ready};
}
const runner=await runnerProbe();
assert.ok(runner.ready,runner.error);
assert.deepEqual(JSON.parse(runner.ready).playwrightIdentity,host.playwright);
console.log('PASS real independent Runner loaded same Core identity before Chromium open');
const different=await runnerProbe({...host.playwright,manifestSha256:'0'.repeat(64)});
assert.notEqual(different.status,0);assert.match(different.error,/PLAYWRIGHT_CORE_IDENTITY_MISMATCH/);
const root=host.playwright.root;
// Hide only the extracted copy. An ambient HOME/NODE_PATH decoy must not satisfy resolution.
const hidden=join(bench,'original-core');
await rename(root,hidden);
await mkdir(join(fakeHome,'node_modules','playwright-core'),{recursive:true});
await writeFile(join(fakeHome,'node_modules/playwright-core/package.json'),JSON.stringify({name:'playwright-core',version:'1.58.0',main:'index.js'}),{flag:'wx'});
await writeFile(join(fakeHome,'node_modules/playwright-core/index.js'),'throw new Error("LOADED DECOY");\n',{flag:'wx'});
process.env.HOME=fakeHome;process.env.NODE_PATH=join(fakeHome,'node_modules');
try{
 await assert.rejects(verifyHostBrowserRuntime(),{code:'PLAYWRIGHT_CORE_MISSING'});
 const executor=createFixtureExecutor({dataRoot:bench,nodeExecutable:node});
 await assert.rejects(executor({runId:'missing',mode:'discovery',url:'fixture://library/'}),{code:'PLAYWRIGHT_CORE_MISSING'});
 await assert.rejects(lstat(join(bench,'browser')),{code:'ENOENT'});
 const absent=await runnerProbe();assert.notEqual(absent.status,0);assert.match(absent.error,/PLAYWRIGHT_CORE_MISSING/);assert.doesNotMatch(absent.error,/LOADED DECOY/);
}finally{await rename(hidden,root);}
console.log('PASS missing private Core before Host lease/Runner open; HOME and NODE_PATH decoy ignored');
const pkg=join(root,'package.json'), saved=await readFile(pkg);
try{
 const old=JSON.parse(saved);old.version='1.58.0';await writeFile(pkg,JSON.stringify(old));
 assert.throws(()=>loadPrivatePlaywright(),{code:'PLAYWRIGHT_CORE_VERSION_MISMATCH'});
 const r=await runnerProbe();assert.match(r.error,/PLAYWRIGHT_CORE_VERSION_MISMATCH/);
}finally{await writeFile(pkg,saved);}
const entry=host.playwright.entry,value=await readFile(entry);
try{await writeFile(entry,Buffer.concat([value,Buffer.from('\n')]));assert.throws(()=>loadPrivatePlaywright(),{code:'PLAYWRIGHT_CORE_INTEGRITY_MISMATCH'});}finally{await writeFile(entry,value);}
const parked=join(bench,'entry.js');
await rename(entry,parked);
try{await symlink(parked,entry);assert.throws(()=>loadPrivatePlaywright(),{code:'PLAYWRIGHT_CORE_PATH_MISMATCH'});}
finally{await rename(parked,entry);}
console.log('PASS old Core, modified entry, symlink escape and wrong Host identity rejected');
console.log('A2 unpacked archive dependency checks complete; no Chromium open was sent');

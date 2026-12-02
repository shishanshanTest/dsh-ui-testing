// Apply only UI Testing's host options using the installed ConfigEditor. No package or model calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [dir,dataRoot,nodeExecutable,expectedPatch]=process.argv.slice(2);
const home=path.resolve(dir,'../..');
assert.equal(dir,path.join(home,'profiles/desktop'));
for(const file of [dir,dataRoot,nodeExecutable])assert.equal(fs.realpathSync(file),file);
assert.match(expectedPatch,/^[0-9a-f]{64}$/);
assert.equal(fs.statSync(dataRoot).mode&0o777,0o700);
const anchor=path.join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
const r=createRequire(anchor);const load=key=>import(pathToFileURL(r.resolve('@deepseek-ai/'+key)));
const {Context}=await load('cordis');const boot=await load('dsh-app-boot');
const {ConfigEditor}=await load('dsh-config-editor');const Loader=(await load('cordis-plugin-loader')).default;
const patchPath=path.join(dir,'cordis.patch.yml');const manifestPath=path.join(dir,'package.json');
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
assert.equal(sha(patchPath),expectedPatch);
assert.ok(!fs.existsSync(manifestPath+'.lock')&&!fs.existsSync(path.join(dir,'.plugin-manager/run.json')));
const profile=boot.loadProfileDirectory('dsh',dir,anchor,{userLayer:false});
assert.ok(profile.layers.some(x=>x.packageName==='dsh-ui-testing'));
const ctx=new Context();
ctx.baseUrl=pathToFileURL(dir+'/').href;
ctx.provide('profileContext',{name:'desktop',dir,home,cwd:dir,patchPath,installAnchor:anchor,startedBundles:profile.layers.map(x=>x.packageName),overlays:[]});
// Projection host executes only the intended row; allow ConfigEditor to inspect real on-disk composition.
class ProjectedEditor extends ConfigEditor {}
try{
 await ctx.plugin(boot.PluginPackages,{resolution:await boot.createRuntimeResolution({installAnchor:anchor,profile,home})});
 await ctx.plugin(Loader,{baseUrl:pathToFileURL(manifestPath).href});
 // Other rows are real Profile entries but are not applied in this independent editing process.
 // Stop if the shipped editor cannot safely target the row without executing those entries.
 const compiler=boot.composeEntries([...profile.layers.map(x=>x.patches),profile.patches]);
 const target=compiler.find(x=>x.id==='ui-testing'&&x.name==='dsh-ui-testing');
 assert.ok(target&&!target.config?.localFixtureWorkflow);
 const original=ctx.loader.builtins.include;
 // Use a normal Include activation with an isolated local config file. ConfigEditor then reloads the real patch;
 // this path is only safe when its boot projection can be bounded to this one row.
 throw new Error('No safe isolated ConfigEditor projection for the live profile; do not use this program to write');
}finally{await ctx.fiber.dispose();}

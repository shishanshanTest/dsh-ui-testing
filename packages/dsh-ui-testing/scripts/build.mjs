import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import remote, { parseOverview, parseQuery, workflowDescriptor, parseWorkflowRequest, parseWorkflowResult } from '../src/shared/remote.js';
import { createClientPlugin } from '../src/client/plugin.js';

const root = new URL('../', import.meta.url);
const readJson = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const manifest = await readJson('package.json');
if (manifest.name !== remote.package) throw new Error('bundle / Remote package identity mismatch');
const dictionaries = {};
for (const language of ['zh', 'en']) {
  const { meta: _meta, ...words } = await readJson(`locale/${language}.json`);
  dictionaries[language] = words;
}
const descriptor = JSON.stringify(remote.descriptors[0]);
const workbenchCss = JSON.stringify(await readFile(new URL('src/client/workbench.css', root), 'utf8'));
const code = `// Built by scripts/build.mjs. Do not edit.\nwindow.__ModuleLoader__.load({id:${JSON.stringify(manifest.name)},factory(require){\n'use strict';\n${parseQuery.toString()}\n${parseOverview.toString()}\n${parseWorkflowRequest.toString()}\n${parseWorkflowResult.toString()}\n${createClientPlugin.toString()}\nconst descriptor=${descriptor};\nconst workflow=${JSON.stringify(workflowDescriptor)};\nfor (const [d,input,result] of [[descriptor,parseQuery,parseOverview],[workflow,parseWorkflowRequest,parseWorkflowResult]]) {\nd.parameters[0].codec.create=()=>({parse:input}); d.result.create=()=>({parse:result}); d.result.decode=result; }\nreturn createClientPlugin(require('react'),{package:${JSON.stringify(remote.package)},descriptors:[descriptor]},${JSON.stringify(dictionaries)},parseOverview,{package:'dsh-ui-testing-workflow',descriptors:[workflow]},${workbenchCss});\n}});\n`;
new Script(code, { filename: 'client.js' });
await mkdir(new URL('lib/', root), { recursive: true });
await writeFile(new URL('lib/client.js', root), code);
console.log('Built lib/client.js (DSH lazy factory; React external via host module table).');

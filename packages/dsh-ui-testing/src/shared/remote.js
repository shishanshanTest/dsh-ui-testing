// Hand-authored rc.5 Typert contribution; both faces consume this descriptor.
export function parseQuery(query) {
  if (!query || typeof query !== 'object' || Array.isArray(query) ||
      Object.keys(query).length !== 1 || !Object.hasOwn(query, 'schemaVersion') || query.schemaVersion !== 1) {
    throw new TypeError('query must contain only schemaVersion: 1');
  }
  return { schemaVersion: 1 };
}

export function parseOverview(result) {
  if (result?.ok === true && result.value?.schemaVersion === 1 && result.value.blocked === true) {
    return { ok: true, value: { schemaVersion: 1, blocked: true, ...(result.value.workflowVersion===1?{workflowVersion:1}:{}) } };
  }
  if (result?.ok === false && ['FORBIDDEN', 'INVALID_INPUT'].includes(result.code)) {
    return { ok: false, code: result.code };
  }
  throw new TypeError('invalid overview result');
}

const codec = (typeSymbol, parse) => Object.freeze({ mode: 'strict', typeSymbol, create: () => ({ parse }) });
const name = 'dsh-ui-testing';
const namespace = 'uiTesting';
export const overview = Object.freeze({
  id: `${name}#${namespace}/overview`,
  service: namespace,
  namespace,
  method: 'overview',
  invocation: Object.freeze({ kind: 'direct' }),
  parameters: Object.freeze([Object.freeze({
    name: 'query', wire: 'query', source: 'json', codec: codec(`${name}#OverviewQueryV1`, parseQuery),
  })]),
  cancellation: Object.freeze({ parameter: 'signal' }),
  result: Object.freeze({ ...codec(`${name}#OverviewResultV1`, parseOverview), decode: parseOverview }),
});

export function parseWorkflowRequest(value) {
  const fields = {
    listProjects:[],createProject:['name'],listRuns:['projectId'],createRun:['projectId','mode','url','requirementsText'],
    createAutomationRun:['projectId','caseId','review'],
    startRun:['runId'],pauseRun:['runId'],resumeRun:['runId'],cancelRun:['runId'],status:['runId'],graph:['runId'],design:['runId'],
    pageDetail:['runId','stateHash'],evidence:['runId','filename'],report:['runId'],
    visualHistory:['projectId'],visualCreate:['projectId','capture'],visualConfirm:['projectId','baselineId'],
    visualCompare:['projectId','baselineId','capture'],visualEvidence:['projectId','evidenceToken'],
  };
  if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(fields,value.op))throw new TypeError('Invalid workflow operation');
  const names=fields[value.op];
  if(Object.keys(value).some(key=>key!=='op'&&!names.includes(key)))throw new TypeError('Unexpected workflow field');
  for(const name of names) {
    if(name==='requirementsText'&&!Object.hasOwn(value,name))continue;
    if(name==='capture') {
      const capture=value.capture;
      if(!capture || typeof capture!=='object' || Array.isArray(capture) ||
          Object.keys(capture).length!==2 || !Object.hasOwn(capture,'runId') || !Object.hasOwn(capture,'stateHash') ||
          typeof capture.runId!=='string' || capture.runId.length>128 ||
          typeof capture.stateHash!=='string' || !/^[a-f0-9]{64}$/.test(capture.stateHash)) throw new TypeError('Invalid capture selector');
      continue;
    }
    if(typeof value[name]!=='string'||value[name].length>(name==='requirementsText'?65536:512))throw new TypeError('Invalid workflow field');
  }
  return value;
}

export function parseWorkflowResult(value) {
  if(value?.ok===true&&Object.hasOwn(value,'value'))return {ok:true,value:value.value};
  if(value?.ok===false&&typeof value.code==='string'&&/^[A-Z_]{1,64}$/.test(value.code))return {ok:false,code:value.code};
  throw new TypeError('Invalid workflow result');
}

export const workflowDescriptor=Object.freeze({
  id:'dsh-ui-testing#uiTestingWorkflow/workflow',service:'uiTestingWorkflow',namespace:'uiTestingWorkflow',method:'workflow',invocation:{kind:'direct'},
  parameters:[{name:'query',wire:'query',source:'json',codec:codec('dsh-ui-testing#WorkflowQueryV1',parseWorkflowRequest)}],
  cancellation:{parameter:'signal'},result:{...codec('dsh-ui-testing#WorkflowResultV1',parseWorkflowResult),decode:parseWorkflowResult},
});

export default Object.freeze({ package: name, descriptors: Object.freeze([overview]) });

// Built by scripts/build.mjs. Do not edit.
window.__ModuleLoader__.load({id:"dsh-ui-testing",factory(require){
'use strict';
function parseQuery(query) {
  if (!query || typeof query !== 'object' || Array.isArray(query) ||
      Object.keys(query).length !== 1 || !Object.hasOwn(query, 'schemaVersion') || query.schemaVersion !== 1) {
    throw new TypeError('query must contain only schemaVersion: 1');
  }
  return { schemaVersion: 1 };
}
function parseOverview(result) {
  if (result?.ok === true && result.value?.schemaVersion === 1 && result.value.blocked === true) {
    return { ok: true, value: { schemaVersion: 1, blocked: true, ...(result.value.workflowVersion===1?{workflowVersion:1}:{}) } };
  }
  if (result?.ok === false && ['FORBIDDEN', 'INVALID_INPUT'].includes(result.code)) {
    return { ok: false, code: result.code };
  }
  throw new TypeError('invalid overview result');
}
function parseWorkflowRequest(value) {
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
function parseWorkflowResult(value) {
  if(value?.ok===true&&Object.hasOwn(value,'value'))return {ok:true,value:value.value};
  if(value?.ok===false&&typeof value.code==='string'&&/^[A-Z_]{1,64}$/.test(value.code))return {ok:false,code:value.code};
  throw new TypeError('Invalid workflow result');
}
function createClientPlugin(React, remoteContribution, dictionaries, parseOverview, workflowContribution, workbenchCss = '') {
  // Kept within the self-contained lazy factory emitted by the build script.
  function cleanup(disposers) {
    const errors = [];
    for (const dispose of disposers.splice(0).reverse()) {
      try { dispose(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'UI Testing Client cleanup failed');
  }

  const h = React.createElement;
  const panelId = 'ui-testing';
  const locale = 'uiTesting';

  function Icon({ size = 16 } = {}) {
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, 'aria-hidden': true },
      h('rect', { x: 3, y: 4, width: 18, height: 15, rx: 2 }),
      h('path', { d: 'M3 8h18m-13 6 2 2 5-5' }));
  }

  const stack = { display: 'grid', gap: 8, maxWidth: 960, marginBlock: 16 };
  const fieldStyle = { font: 'inherit', color: 'inherit', background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l4)', borderRadius: 6, padding: 6, maxWidth: '100%' };
  const rowStyle = { display: 'flex', flexWrap: 'wrap', gap: 8 };
  const modes = ['explorer-only', 'discovery', 'requirement', 'hybrid'];
  const busyStates = ['running', 'pausing', 'cancelling'];
  const runStates = ['created', ...busyStates, 'paused', 'cancelled', 'completed', 'failed', 'cleanup-unconfirmed'];
  const errorKeys = {
    FORBIDDEN: 'workflowForbidden', INVALID_INPUT: 'workflowInvalid', INVALID_STATE: 'workflowInvalidState',
    NOT_FOUND: 'workflowNotFound', NOT_READY: 'workflowNotReady', CLEANUP_UNCONFIRMED: 'workflowCleanup',
    WORKFLOW_UNAVAILABLE: 'workflowUnavailable', BUSY: 'workflowActiveRun', EVIDENCE_UNAVAILABLE: 'invalidEvidence',
    ABORTED: 'workflowAborted',
  };
  const fixture = 'fixture://library/';
  const designModes = ['discovery', 'requirement', 'hybrid'];
  const failureGuidance = {
    BROWSER_CACHE_MISSING: 'runBrowserCacheMissing', BROWSER_PLATFORM_MISMATCH: 'runBrowserPlatform',
    BROWSER_PATH_MISMATCH: 'runBrowserVerification', BROWSER_REVISION_MISMATCH: 'runBrowserVerification', BROWSER_INTEGRITY_MISMATCH: 'runBrowserVerification',
    PLAYWRIGHT_CORE_MISSING: 'runPlaywrightMissing', PLAYWRIGHT_CORE_PATH_MISMATCH: 'runPlaywrightVerification',
    PLAYWRIGHT_CORE_INTEGRITY_MISMATCH: 'runPlaywrightVerification', PLAYWRIGHT_CORE_VERSION_MISMATCH: 'runPlaywrightVerification',
    PLAYWRIGHT_CORE_IDENTITY_MISMATCH: 'runPlaywrightVerification', PLAYWRIGHT_CORE_API_MISMATCH: 'runPlaywrightVerification',
  };
  // Match the reviewed v1 fixture declarations; this copy presents them, but only the Host can authorize and execute them.
  const automationCases = ['library-navigation', 'library-navigation-negative'];
  const automationReview = 'approve-fixture-case-v1';
  const automationLabels = {
    passed: 'assertionPassed', failed: 'assertionFailed', 'not-run': 'assertionNotRun',
    'product-difference': 'automationProductDifference', environment: 'automationEnvironment', locator: 'automationLocator', design: 'automationDesign',
    'assertion-mismatch': 'automationMismatch', 'action-target-unresolved': 'automationTargetUnresolved',
    'operation-aborted': 'workflowAborted', 'observation-failed': 'automationObservationFailed', 'invalid-observation': 'automationInvalidObservation',
    'lease-acquisition-failed': 'automationLeaseFailed', 'evidence-capture-failed': 'automationCaptureFailed', 'evidence-commit-failed': 'automationCommitFailed',
    before: 'assertionBefore', after: 'assertionAfter', title: 'assertionTitle', dom: 'assertionDom',
    equals: 'assertionEquals', contains: 'assertionContains', 'not-contains': 'assertionNotContains',
  };
  const targetShape = /^(?:http:\/\/127\.0\.0\.1:([1-9][0-9]{3,4})|html:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\/(?:[a-z0-9-]{1,80}(?:\.html)?)?$/;
  function canonicalTarget(url) {
    if (url === fixture) return true;
    const match = url.length <= 200 && targetShape.exec(url);
    if (!match || match[0] !== url) return false;
    return !match[1] || (Number(match[1]) >= 1024 && Number(match[1]) <= 65535);
  }
  const evidenceLimit = 8 * 1024 * 1024;
  const previewLimit = 64 * 1024;
  const stateHashPattern = /^[a-f0-9]{64}$/;
  const evidenceName = /^page-[0-9]{4}-(?:dom\.txt|(?:accessibility|controls)\.json|screenshot\.png)$/;
  const list = value => Array.isArray(value) ? value : [];
  const text = value => typeof value === 'string' ? value : '';
  const byteLength = value => new TextEncoder().encode(value).length;

  async function invoke(remote, query, signal) {
    if (signal.aborted) return { error: 'workflowAborted' };
    try {
      const reply = await remote.workflow(query, signal);
      if (reply?.ok !== true) return { error: 'workflowUnavailable' };
      const result = reply.value;
      if (result?.ok === true && Object.hasOwn(result, 'value')) return { data: result.value };
      if (result?.ok === false && Object.hasOwn(errorKeys, result.code)) return { error: errorKeys[result.code] };
    } catch { /* Don't expose internal error strings and paths in the panel. */ }
    return { error: 'workflowUnavailable' };
  }

  function useLoad(remote, query, accept = () => true) {
    const [result, setResult] = React.useState({ loading: true });
    const [attempt, setAttempt] = React.useState(0);
    React.useEffect(() => {
      if (!query) return;
      const controller = new AbortController();
      Promise.resolve().then(async () => {
        const reply = await invoke(remote, query, controller.signal);
        if (!controller.signal.aborted) setResult(reply.error || accept(reply.data) ? reply : { error: 'workflowUnavailable' });
      });
      return () => controller.abort();
    }, [attempt, Boolean(query)]); // Owners are keyed by selection. A query can become available after a run completes.
    return { ...result, retry() { setResult({ loading: true }); setAttempt(current => current + 1); } };
  }

  function useCommand(remote) {
    const active = React.useRef(null);
    const [pending, setPending] = React.useState(false);
    const [error, setError] = React.useState('');
    React.useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
    async function command(query, accept, onSuccess, onFinish) {
      if (active.current) return;
      const controller = new AbortController();
      active.current = controller;
      setPending(true);
      setError('');
      const reply = await invoke(remote, query, controller.signal);
      if (controller.signal.aborted) return;
      active.current = null;
      setPending(false);
      if (reply.error || !accept(reply.data)) setError(reply.error ?? 'workflowUnavailable');
      else onSuccess(reply.data);
      onFinish?.();
    }
    return { pending, error, command, active };
  }

  function button(label, onClick, disabled = false, key, props) {
    return h('button', { type: 'button', className: 'uit-button', onClick, disabled, key, ...props }, label);
  }

  function field(label, control) {
    return h('label', { className: 'uit-field' }, h('span', null, label), control);
  }

  function feedback(t, { loading, error, retry }) {
    if (error) return h('div', { className:'uit-feedback' }, h('p', { role: 'alert' }, t(error)), typeof retry==='function' && button(t('retryView'),retry));
    if (loading) return h('p', { role: 'status' }, t('workflowLoading'));
    return null;
  }

  function rows(values, item, empty, ordered = false) {
    const entries = list(values);
    return entries.length ? h(ordered ? 'ol' : 'ul', null, entries.map((value, index) => h('li', { key: index }, item(value, index)))) : h('p', null, empty);
  }

  const validProject = value => typeof value?.id === 'string' && typeof value.name === 'string';
  const validRun = value => typeof value?.id === 'string' && runStates.includes(value.status);
  const validMetadata = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const requirementsOnlyRun = run => run.mode === 'requirement' && run.url === '';
  function savedTarget(t, run) {
    return requirementsOnlyRun(run) ? t('requirementsOnlyTarget') : text(run.url) || t('unknownRunTarget');
  }

  const taskModes = [
    ['explorer-only', 'mode-explorer-only', 'taskModeExplorerHint'],
    ['requirements-only', 'mode-requirements-only', 'taskModeRequirementsOnlyHint'],
    ['discovery', 'mode-discovery', 'taskModeDiscoveryHint'],
    ['requirement', 'taskModeRequirementBrowser', 'taskModeRequirementBrowserHint'],
    ['hybrid', 'mode-hybrid', 'taskModeHybridHint'],
    ['automation', 'mode-automation', 'taskModeAutomationHint'],
  ];
  const taskFilters = [['all', 'taskFilterAll'], ['automation', 'taskFilterAutomation'], ['visual', 'taskFilterVisual']];
  const taskButton = (label, onClick, props) => h('button', { type: 'button', className: 'uit-button', onClick, ...props }, label);

  function runTitle(t, run) {
    return t(taskModes.find(([id]) => id === (requirementsOnlyRun(run) ? 'requirements-only' : run.mode))?.[1] ?? 'taskModeUnknown');
  }

  function Status({ value, label, live = false }) {
    return h('span', { className: 'uit-status', 'data-status': value, role: live ? 'status' : undefined }, label);
  }

  function WorkflowWorkbench({ t, remote }) {
    const projects = useLoad(remote, { op: 'listProjects' }, value => Array.isArray(value) && value.every(validProject));
    const [added, setAdded] = React.useState([]);
    const [name, setName] = React.useState('');
    const [projectId, setProjectId] = React.useState('');
    const [creating, setCreating] = React.useState(false);
    const action = useCommand(remote);
    const available = [...new Map([...list(projects.data), ...added].map(project => [project.id, project])).values()];
    const selected = available.find(project => project.id === projectId) ?? available[0];
    const trimmed = name.trim();
    const validName = Boolean(trimmed) && !trimmed.includes('\0') && trimmed.isWellFormed() && byteLength(trimmed) <= 256;
    function createProject(event) {
      event.preventDefault();
      if (!validName) return;
      action.command({ op: 'createProject', name: trimmed }, validProject, project => {
        setAdded(current => [...current, project]);
        setProjectId(project.id);
        setName('');
        setCreating(false);
      });
    }
    const projectPicker = selected && h('div', { className: 'uit-project-selector' },
      h('select', { 'aria-label': t('project'), value: selected.id, disabled: action.pending,
        onChange: e => setProjectId(e.target.value) }, available.map(item => h('option', { key: item.id, value: item.id }, item.name))),
      !creating && taskButton(t('projectAdd'), () => setCreating(true), { className: 'uit-button-quiet' }));
    const projectForm = creating && h('form', { className: 'uit-project-create', onSubmit: createProject },
      field(t('projectName'), h('input', { value: name, autoFocus: true, required: true, maxLength: 256,
        disabled: action.pending, onChange: e => setName(e.target.value) })),
      taskButton(t('createProject'), undefined, { type: 'submit', className: 'uit-button-primary', disabled: !validName || action.pending }),
      taskButton(t('projectCancel'), () => { setCreating(false); setName(''); }, { disabled: action.pending }),
      feedback(t, { loading: action.pending, error: action.error }));
    return h('section', { className: 'uit-workbench', 'aria-label': t('title') },
      feedback(t, projects),
      selected ? h(ProjectRuns, { key: selected.id, project: selected, projectPicker, projectForm, remote, t }) :
        h('div', { className: 'uit-home' }, h('h1', null, t('title')),
          projects.data && h('section', { className: 'uit-empty' }, h('h2', null, t('noProjects')), h('p', null, t('taskHomeDescription')),
            !creating && taskButton(t('projectAdd'), () => setCreating(true), { className: 'uit-button-primary' })), projectForm));
  }

  function ProjectRuns({ project, projectPicker, projectForm, remote, t }) {
    const [selected, setSelected] = React.useState(null);
    const [filter, setFilter] = React.useState('all');
    if (selected) return h(RunWorkbench, { key: selected.run.id, initial: selected.run, initialTab: selected.tab, projectName: project.name, remote, t,
      onBack: () => setSelected(null) });
    return h(ProjectTaskHome, { projectId: project.id, projectPicker, projectForm, remote, t, filter, setFilter,
      onOpen: (run, tab) => setSelected({ run, tab }) });
  }

  function ProjectTaskHome({ projectId, projectPicker, projectForm, remote, t, filter, setFilter, onOpen }) {
    const runs = useLoad(remote, { op: 'listRuns', projectId }, value => Array.isArray(value) && value.every(validRun));
    const [drawerOpen, setDrawerOpen] = React.useState('');
    const visible = list(runs.data).filter(run => filter === 'all' || (filter === 'automation' ? run.mode === 'automation' :
      run.status === 'completed' && canonicalTarget(text(run.url))))
      .reverse().sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    function shortcut(label, hint, glyph, activate, opensDialog) {
      return h('button', { type: 'button', className: 'uit-shortcut', onClick: activate, 'aria-haspopup': opensDialog ? 'dialog' : undefined },
        h('span', { className: 'uit-shortcut-icon', 'aria-hidden': true }, glyph),
        h('span', null, h('strong', null, t(label)), h('small', null, t(hint))),
        h('span', { className: 'uit-shortcut-arrow', 'aria-hidden': true }, '↗'));
    }
    return h('div', { className: 'uit-home' },
      h('header', { className: 'uit-project-bar' }, h('div', null, h('h1', null, t('title')), projectPicker),
        taskButton(t('newTask'), () => setDrawerOpen('explorer-only'), { className: 'uit-button-primary', 'aria-haspopup': 'dialog' })),
      projectForm,
      h('section', { className: 'uit-home-start' }, h('h2', null, t('startWork')),
        h('div', { className: 'uit-shortcuts' },
          shortcut('taskExploreNow', 'taskModeExplorerHint', '⌖', () => setDrawerOpen('explorer-only'), true),
          shortcut('taskDesignNow', 'taskModeRequirementsOnlyHint', '≡', () => setDrawerOpen('requirements-only'), true),
          shortcut('taskAutomationHistory', 'taskAutomationHistoryHint', '▷', e => { setFilter('automation'); e.currentTarget.ownerDocument.getElementById('uit-history')?.focus(); }),
          shortcut('taskVisualHistory', 'taskVisualHistoryHint', '◫', e => { setFilter('visual'); e.currentTarget.ownerDocument.getElementById('uit-history')?.focus(); }))),
      h('section', { className: 'uit-home-history', 'aria-label': t('recentTasks') },
        h('header', { className: 'uit-section-bar' }, h('h2', { id: 'uit-history', tabIndex: -1 }, t('recentTasks')),
          h('div', { className: 'uit-task-filters', role: 'group', 'aria-label': t('taskFilters') }, taskFilters.map(([value, key]) =>
            taskButton(t(key), () => setFilter(value), { key: value, 'aria-pressed': filter === value })))),
        filter === 'visual' && h('p', { className: 'uit-muted' }, t('taskVisualHint')),
        feedback(t, runs),
        runs.data && (visible.length ? h('ul', { className: 'uit-task-list' }, visible.map(run => {
          const modeLabel = runTitle(t, run);
          const caseLabel = automationCases.includes(run.caseId) ? t(`case-${run.caseId}`) : '';
          const target = savedTarget(t, run);
          const createdAt = Date.parse(run.createdAt);
          return h('li', { key: run.id }, h('button', { type: 'button', className: 'uit-task-row',
            onClick: () => onOpen(run, filter === 'all' ? undefined : filter) },
            h('span', { className: 'uit-task-main' }, h('strong', null, caseLabel || modeLabel),
              h('small', null, caseLabel && `${modeLabel} · `, target)),
            h(Status, { value: run.status, label: t(`run-${run.status}`) }),
            Number.isFinite(createdAt) && h('time', { dateTime: run.createdAt }, new Date(createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })),
            h('span', { className: 'uit-task-arrow', 'aria-hidden': true }, '›')));
        })) : h('div', { className: 'uit-empty' }, h('p', { role: 'status' }, t(runs.data.length ? 'taskNoMatches' : 'taskEmpty')),
          filter === 'automation' && taskButton(t('newAutomationTask'), () => setDrawerOpen('automation'), { 'aria-haspopup': 'dialog' })))),
      drawerOpen && h(TaskDrawer, { projectId, remote, t, initialIntent: drawerOpen, onClose: () => setDrawerOpen(''), onCreate: onOpen }));
  }

  function TaskDrawer({ projectId, remote, t, initialIntent, onClose, onCreate }) {
    const dialog = React.useRef(null);
    const action = useCommand(remote);
    const [intent, setIntent] = React.useState(initialIntent ?? taskModes[0][0]);
    const [url, setUrl] = React.useState(fixture);
    const [targetKind, setTargetKind] = React.useState('fixture');
    const [requirements, setRequirements] = React.useState('');
    const onlyRequirements = intent === 'requirements-only';
    const mode = onlyRequirements ? 'requirement' : intent;
    const usesRequirements = mode === 'requirement' || mode === 'hybrid';
    const requirementsText = usesRequirements ? requirements : '';
    const targetUrl = onlyRequirements ? '' : url;
    const validTarget = onlyRequirements || (canonicalTarget(targetUrl) && (targetKind === 'fixture' ? targetUrl === fixture :
      targetUrl.startsWith(targetKind === 'html' ? 'html://' : 'http://')));
    const validRequirements = (!onlyRequirements || requirementsText.trim() !== '') && requirementsText.isWellFormed() &&
      !requirementsText.includes('\0') && byteLength(requirementsText) <= previewLimit;
    const pending = action.pending;
    React.useEffect(() => {
      const element = dialog.current;
      if (element && !element.open) element.showModal();
    }, []);
    function close() {
      if (action.active.current) return;
      dialog.current?.close();
      onClose();
    }
    function created(run) {
      dialog.current?.close();
      onCreate(run);
    }
    function create(event) {
      event.preventDefault();
      if (modes.includes(mode) && validTarget && validRequirements) {
        action.command({ op: 'createRun', projectId, mode, url: targetUrl, requirementsText },
          run => validRun(run) && run.projectId === projectId && run.mode === mode && run.url === targetUrl, created);
      }
    }
    const formId = 'uit-new-run-form';
    const description = targetKind === 'fixture' ? 'targetFixtureHint' : targetKind === 'html' ? 'targetHtmlHint' : 'targetLoopbackHint';
    return h('dialog', { ref: dialog, className: 'uit-task-drawer', 'aria-labelledby': 'uit-task-drawer-title',
      onCancel: event => { event.preventDefault(); close(); } },
      h('header', { className: 'uit-drawer-heading' },
        h('div', null, h('h2', { id: 'uit-task-drawer-title' }, t('newTask')), h('small', null, t('taskDrawerHint'))),
        taskButton(t('closeTaskDrawer'), close, { className: 'uit-button-quiet', autoFocus: true, disabled: pending })),
      h('div', { className: 'uit-drawer-content' },
        h('fieldset', { className: 'uit-mode-options', disabled: pending }, h('legend', null, t('taskMode')),
          taskModes.map(([value, label, hint]) => h('label', { key: value, className: 'uit-mode-option', 'data-selected': intent === value },
            h('input', { type: 'radio', name: 'uit-task-mode', value, checked: intent === value,
              onChange: () => setIntent(value), 'aria-labelledby': `uit-mode-${value}-name`, 'aria-describedby': `uit-mode-${value}-description` }),
            h('span', null, h('strong', { id: `uit-mode-${value}-name` }, t(label)),
              h('small', { id: `uit-mode-${value}-description`, className: 'uit-mode-description' }, t(hint)))))),
        intent === 'automation' ? h(AutomationReview, { projectId, t, action, onCreate: created, formId }) :
          h('form', { id: formId, className: 'uit-task-form', onSubmit: create },
            !onlyRequirements && field(t('targetKind'), h('select', { value: targetKind, disabled: pending, onChange: e => {
              const kind = e.target.value;
              setTargetKind(kind);
              setUrl(kind === 'fixture' ? fixture : kind === 'html' ? 'html://' : 'http://127.0.0.1:');
            } }, [['fixture', 'targetFixture'], ['loopback', 'targetLoopback'], ['html', 'targetLocalHtml']].map(([value, key]) => h('option', { key, value }, t(key))))),
            !onlyRequirements && targetKind !== 'fixture' && field(t('targetUrl'), h('input', { type: 'text', inputMode: 'url', value: url, required: true,
              maxLength: 200, disabled: pending, 'aria-invalid': !validTarget, 'aria-describedby': 'uit-task-target-hint', spellCheck: false,
              onChange: e => setUrl(e.target.value) })),
            !onlyRequirements && h('small', { id: 'uit-task-target-hint' }, t(description)),
            usesRequirements && field(t('requirementsText'), h('textarea', { value: requirements, rows: 5, maxLength: previewLimit,
              required: onlyRequirements, disabled: pending, 'aria-describedby': 'uit-task-requirements-hint', onChange: e => setRequirements(e.target.value) })),
            usesRequirements && h('small', { id: 'uit-task-requirements-hint' }, t(onlyRequirements ? 'taskRequirementsRequired' : 'requirementsHint')),
            designModes.includes(mode) && h('small', null, t('aiPreflight')),
            h('details', { className: 'uit-disclosure' }, h('summary', null, t('advancedTask')), h('p', null, t('advancedTaskHint'))))),
      h('footer', { className: 'uit-drawer-actions' },
        feedback(t, { loading: pending, error: action.error }),
        taskButton(t(intent === 'automation' ? 'automationApprove' : mode === 'explorer-only' ? 'createExploreTask' : 'createDesignTask'), undefined,
          { type: 'submit', form: formId, className: 'uit-button-primary', disabled: pending || (intent !== 'automation' && (!validTarget || !validRequirements)) })));
  }

  function AutomationReview({ projectId, t, action, onCreate, formId }) {
    const [caseId, setCaseId] = React.useState(automationCases[0]);
    const negative = caseId === 'library-navigation-negative';
    function approve(event) {
      event.preventDefault();
      action.command({ op: 'createAutomationRun', projectId, caseId, review: automationReview },
        run => validRun(run) && run.projectId === projectId && run.mode === 'automation' && run.caseId === caseId, onCreate);
    }
    return h('form', { id: formId, className: 'uit-automation-review', onSubmit: approve },
      h('h3', null, t('automationReview')), h('p', null, t('automationReviewHint')),
      field(t('automationCase'), h('select', { className: 'uit-input', value: caseId, disabled: action.pending,
        onChange: e => { if (automationCases.includes(e.target.value)) setCaseId(e.target.value); } },
      automationCases.map(id => h('option', { key: id, value: id }, t(`case-${id}`))))),
      h('p', null, t(negative ? 'automationNegative' : 'automationPositive')),
      rows(['automationReviewOpen', 'automationReviewTitle', 'automationReviewHidden', 'automationReviewAction',
        negative ? 'automationReviewAfterNegative' : 'automationReviewAfterPositive'], key => t(key), t('none'), true));
  }

  function RunWorkbench({ initial, remote, t, onBack, initialTab, projectName }) {
    const [run, setRun] = React.useState(initial);
    const [revision, setRevision] = React.useState(0);
    const [statusResult, setStatusResult] = React.useState({ loading: true });
    const polling = React.useRef(null);
    const action = useCommand(remote);
    const runId = initial.id;
    const validCurrent = value => validRun(value) && value.id === runId;
    const refresh = () => setRevision(value => value + 1);

    React.useEffect(() => {
      if (action.pending) return;
      const controller = new AbortController();
      polling.current = controller;
      let timer;
      async function check() {
        const reply = await invoke(remote, { op: 'status', runId }, controller.signal);
        if (controller.signal.aborted) return;
        if (reply.error || !validCurrent(reply.data)) {
          setStatusResult({ error: reply.error ?? 'workflowUnavailable' });
          return;
        }
        setStatusResult({});
        setRun(reply.data);
        if (busyStates.includes(reply.data.status)) timer = setTimeout(check, 1200);
      }
      Promise.resolve().then(check);
      return () => { controller.abort(); clearTimeout(timer); };
    }, [revision, action.pending]);

    const controls = {
      created: ['startRun', 'cancelRun'], running: ['pauseRun', 'cancelRun'], pausing: ['cancelRun'], paused: ['resumeRun', 'cancelRun'],
    }[run.status] ?? [];
    const preflight = designModes.includes(run.mode) && (run.status === 'created' || run.status === 'paused');
    const preflightId = `ui-testing-model-preflight-${runId}`;
    const targetId = `ui-testing-saved-target-${runId}`;
    const guidance = Object.hasOwn(failureGuidance, run.code) ? failureGuidance[run.code] : 'runFailureGeneric';
    function change(op) {
      if (action.active.current || statusResult.loading || statusResult.error) return;
      polling.current?.abort();
      action.command({ op, runId }, validCurrent, setRun, refresh);
    }

    return h('section', { className: 'uit-run', 'aria-label': t('runStatus') },
      h('header', { className: 'uit-run-top' },
        h('div', { className: 'uit-breadcrumb' }, onBack && button(t('backToTasks'), onBack, false, undefined, { className: 'uit-button-quiet' }),
          h('span', { className: 'uit-muted' }, projectName)),
        h('div', { className: 'uit-section-bar' },
          h('div', null, h('h2', null, runTitle(t, run)),
            h('p', { id: targetId, className: 'uit-muted' }, `${t('savedRunTarget')}: `, savedTarget(t, run))),
          h(Status, { value: run.status, live: true, label: t(`run-${run.status}`) })),
        run.status === 'cleanup-unconfirmed' && h('p', { role: 'alert' }, t('workflowCleanup')),
        run.status === 'failed' && h('p', { role: 'alert' }, t(guidance)),
        feedback(t, statusResult), feedback(t, { loading: action.pending, error: action.error }),
        preflight && h('p', { className: 'uit-muted', id: preflightId }, t('aiPreflight')),
        controls.length > 0 && h('div', { className: 'uit-run-actions' },
          controls.map(op => button(t(op === 'startRun' && run.mode !== 'automation' ? (run.mode === 'explorer-only' ? 'startExplore' : 'startDesign') : op),
            () => change(op), Boolean(action.pending || statusResult.loading || statusResult.error), op,
            op === 'startRun' || op === 'resumeRun' ? { className: 'uit-button-primary', 'aria-describedby': preflight ? `${targetId} ${preflightId}` : targetId } :
              op === 'cancelRun' ? { className: 'uit-button-danger' } : undefined))),
        statusResult.error && button(t('refreshStatus'), refresh, action.pending),
        ['running', 'pausing', 'paused'].includes(run.status) && h('small', null,
          t(requirementsOnlyRun(run) ? 'requirementsRestartHint' : 'browserRestartHint'))),
      h(RunResults, { remote, t, projectId: run.projectId, runId, mode: run.mode, initialTab, runStatus: run.status,
        targetless: requirementsOnlyRun(run) }));
  }

  function RunResults({ remote, t, projectId, runId, mode, initialTab, runStatus, targetless }) {
    const complete = runStatus === 'completed';
    const graph = useLoad(remote, complete ? { op: 'graph', runId } : null, validMetadata);
    const tabs = ['explore', 'requirements', 'cases', 'automation', 'visual', 'report'];
    const [tab, setTab] = React.useState(tabs.includes(initialTab) ? initialTab : mode === 'automation' ? 'automation' : targetless ? 'requirements' : 'explore');
    const [opened, markOpened] = React.useState([tab]);
    const [stateHash, setStateHash] = React.useState('');
    const [evidence, setEvidence] = React.useState({});
    const [visualHash, setVisualHash] = React.useState('');
    const pages = list(graph.data?.pages);
    const visualPages = pages.filter(page => stateHashPattern.test(page.stateHash) && text(page.visualIdentity?.stateId));
    const visualPage = visualPages.find(page => page.stateHash === visualHash) ?? visualPages.find(page => page.stateHash === stateHash) ?? visualPages[0];
    function select(next) {
      setTab(next);
      markOpened(old => old.includes(next) ? old : [...old, next]);
    }
    function onEvidence(hash, filename) {
      setStateHash(hash);
      setEvidence(old => ({ filename, key: (old.key ?? 0) + 1 }));
      select('explore');
    }
    const panelIdFor = name => `uit-tab-${runId}-${name}`;
    function panel(key, contents) {
      return opened.includes(key) && h('section', { key, className: 'uit-run-panel', role: 'tabpanel', hidden: tab !== key, id: `${panelIdFor(key)}-panel`,
        'aria-labelledby': panelIdFor(key), tabIndex: 0 }, contents);
    }
    const waiting = h('div', { className: 'uit-empty' }, h('p', null, t(['cancelled', 'failed', 'cleanup-unconfirmed'].includes(runStatus) ? 'taskResultsUnavailable' : 'taskResultsPending')));
    const view = contents => complete ? contents : waiting;
    const design = key => designModes.includes(mode) ? h(DesignDetails, { remote, t, runId, view:key, onEvidence }) : h('p', null, t('tabNoDesign'));
    return h('div', null,
      h('nav', { className: 'uit-tabs', role: 'tablist', 'aria-label': t('taskNavigation') }, tabs.map((name, index) =>
        h('button', { key:name, type:'button', role:'tab', id:panelIdFor(name), 'aria-selected':tab===name,
          'aria-controls':`${panelIdFor(name)}-panel`, tabIndex:tab===name?0:-1, onClick:()=>select(name), onKeyDown:e=>{
            const next={ArrowLeft:tabs[(index+tabs.length-1)%tabs.length],ArrowRight:tabs[(index+1)%tabs.length],Home:tabs[0],End:tabs.at(-1)}[e.key];
            if(next){e.preventDefault();select(next);e.currentTarget.ownerDocument.getElementById(panelIdFor(next))?.focus();}
          } }, t(`tab-${name}`)))),
      panel('explore', targetless ? h('div', { className: 'uit-empty' }, h('p', null, t('graphUnobserved'))) : view(graph.data ? h(ExplorerView, {t,remote,projectId,runId,graph:graph.data,stateHash,setStateHash,evidenceFilename:evidence.filename,evidenceRequestKey:evidence.key}) : feedback(t, graph))),
      panel('requirements', view(design('requirements'))),
      panel('cases', view(design('cases'))),
      panel('automation', mode !== 'automation' ? h('p', null, t('tabNoAutomation')) : view(graph.data ? h(AutomationResults, { t, graph: graph.data, pages, onEvidence }) : feedback(t, graph))),
      panel('visual', targetless ? h('p', null, t('tabNoVisual')) : view(graph.data ? (visualPage && projectId ? h('div',null,
        field(t('pages'),h('select',{value:visualPage.stateHash,onChange:e=>setVisualHash(e.target.value)},visualPages.map((page,index)=>
          h('option',{key:`${page.stateHash}-${index}`,value:page.stateHash},`${text(page.title)||text(page.url)} · ${t('captureOrdinal')} ${index+1}`)))),
        visualPage.visualIdentity.viewport && h('p',{className:'uit-muted'},`${visualPage.visualIdentity.viewport.width} × ${visualPage.visualIdentity.viewport.height} · DPR ${visualPage.visualIdentity.viewport.dpr}`),
        h(VisualWorkbench,{key:visualPage.stateHash,t,remote,projectId,runId,stateHash:visualPage.stateHash,stateId:visualPage.visualIdentity.stateId})) : h('p',null,t('tabNoVisual'))) : feedback(t,graph))),
      panel('report', view(h(ReportDownload, { t, remote, runId, graph: graph.data, onEvidence }))));
  }

  function AutomationResults({ t, graph, pages, onEvidence }) {
    const result = graph.automation;
    const verdict = result?.status === graph.status && (result.status === 'passed' || result.status === 'failed') ?
      t(result.status === 'passed' ? 'automationPassed' : 'automationFailed') : t('automationUnknown');
    const label = value => Object.hasOwn(automationLabels, value) ? t(automationLabels[value]) : '';
    const caseTitle = automationCases.includes(result?.caseId) ? t(`case-${result.caseId}`) : '';
    return h('section', null,
      h('h3', null, t('automationResults')), h('p', { role: 'status' }, verdict),
      caseTitle && h('p', null, caseTitle, Number.isSafeInteger(result.caseVersion) && ` · ${t('automationVersion')} ${result.caseVersion}`),
      h('p', null, [label(result?.category), label(result?.reason)].filter(Boolean).join(' · ')),
      caseTitle && result.caseId === 'library-navigation-negative' && h('p', null, t('automationNegative')),
      rows(result?.steps, step => h('div', null,
        h('h4', null, [t('automationStep'), Number.isSafeInteger(step.index) ? step.index : '', text(step.pathname), text(step.action?.label), label(step.status)].filter(Boolean).join(' · ')),
        rows(step.assertions, assertion => {
          const stateHash = assertion.evidenceRef?.stateHash;
          const hasPage = stateHashPattern.test(stateHash) && pages.some(page => page.stateHash === stateHash);
          return h('div', null, h('strong', null, label(assertion.status) || t('automationUnknown')),
            ' — ', [label(assertion.phase), label(assertion.field), label(assertion.operator), text(assertion.text)].filter(Boolean).join(' · '),
            hasPage && h('div', null, button(t('assertionEvidence'), () => onEvidence(stateHash))));
        }, t('none'))), t('none'), true));
  }

  function sourceList(t, refs) {
    const labels = list(refs).flatMap(ref => {
      const line = Number.isSafeInteger(ref?.line) && ref.line > 0 ? `${t('sourceLine')} ${ref.line}` : '';
      if (ref?.kind === 'requirement' && text(ref.requirementId)) return [[`${t('sourceRequirement')} ${ref.requirementId}`, line].filter(Boolean).join(' · ')];
      if (ref?.kind === 'requirement-text' && line) return [line];
      if (ref?.kind === 'observation' && text(ref.findingId)) return [`${t('sourceObservation')} ${ref.findingId}`];
      return [];
    });
    if (labels.length) return h('div', null, h('strong', null, t('designSources')), rows(labels, text, t('none')));
  }

  const designReasonKeys = {
    'pathname-not-observed': 'designPathNotObserved', 'dom-missing': 'designDomMissing', 'dom-incomplete': 'designDomIncomplete',
    'dom-check-failed': 'designDomFailed', 'dom-check-matched': 'designDomMatched',
    'invalid-requirement': 'designInvalidRequirement', 'duplicate-id': 'designDuplicateRequirement',
  };
  const designMappingKeys = { mapped: 'mapped', unmapped: 'designUnmapped' };
  const designResultKeys = { conform: 'conform', difference: 'difference', unverified: 'unverified' };
  const aiDesignKeys = { generated: 'aiGenerated', unavailable: 'aiUnavailable', failed: 'aiFailed' };
  const designCaseKeys = { all: 'designCaseAll', template: 'designCaseTemplate', model: 'designCaseModel' };
  const designLabel = (t, keys, value) => Object.hasOwn(keys, value) ? t(keys[value]) : '';

  function designEvidence(t, item, onEvidence, showEmpty = false) {
    const refs = list(item?.evidenceRefs).filter(ref => stateHashPattern.test(text(ref?.stateHash)) && evidenceName.test(text(ref?.filename)));
    if (!refs.length && !showEmpty) return null;
    return h('div', { className: 'uit-design-evidence' }, h('h5', null, t('designLinkedEvidence')),
      rows(refs, ref => typeof onEvidence === 'function' ? button(ref.filename, () => onEvidence(ref.stateHash, ref.filename)) : ref.filename, t('none')),
      item?.evidenceRefsLimited === true && h('p', null, t('designEvidenceLimited')));
  }

  function designTable(t, columns, records, label) {
    return h('div', { className: 'uit-design-table-wrap' }, h('table', { className: 'uit-design-table', 'aria-label': t(label) },
      h('thead', null, h('tr', null, columns.map(key => h('th', { key, scope: 'col' }, t(key))))),
      h('tbody', null, records.map(([id, ...cells]) => h('tr', { key: id },
        cells.map((cell, index) => h(index ? 'td' : 'th', { key: columns[index], scope: index ? undefined : 'row' }, cell)))))));
  }

  function designChoice(title, active, onClick) {
    return button(title, onClick, false, undefined, { className: 'uit-design-choice', 'aria-pressed': active });
  }

  function designMeta(t, entries) {
    return h('dl', { className: 'uit-design-meta' }, entries.map(([key, value]) =>
      h('div', { key }, h('dt', null, t(key)), h('dd', null, value || t('none')))));
  }

  function designExpectation(t, check) {
    if (typeof check === 'string') return check;
    const operator = check?.operator === 'contains' ? t('assertionContains') :
      check?.operator === 'not-contains' ? t('assertionNotContains') : text(check?.operator);
    return [operator, text(check?.text)].filter(Boolean).join(' ');
  }

  function designCaseSources(item) {
    if (list(item.sourceRefs).length) return item.sourceRefs;
    return item.source ? [{ ...item.source, requirementId: item.requirementId, findingId: item.findingId }] : [];
  }

  function DesignReview({ t, ai, onEvidence, showNotes }) {
    const status = designLabel(t, aiDesignKeys, ai?.status);
    if (!status) return null;
    function review(title, values) {
      if (!list(values).length) return null;
      return h('div', null, h('h5', null, t(title)), rows(values, item => h('div', null,
        h('p', null, text(item.text)), sourceList(t, item.sourceRefs), designEvidence(t, item, onEvidence)), t('none')));
    }
    return h('section', { className: 'uit-design-review' }, h('h4', null, t('aiDesign')), h('p', { role: 'status' }, status),
      ai.status === 'generated' && h('p', null, t('aiDesignCaution')),
      showNotes && ai.status === 'generated' && review('aiAnalyst', ai.analyst?.notes),
      showNotes && ai.status === 'generated' && review('aiReviewer', ai.reviewer?.questions));
  }

  function RequirementDesign({ t, result, onEvidence }) {
    const [selectedId, select] = React.useState('');
    const requirements = list(result.requirements).filter(item => text(item?.id));
    const maps = new Map(list(result.mappings).filter(item => text(item?.requirementId)).map(item => [item.requirementId, item]));
    const selected = requirements.find(item => item.id === selectedId) ?? requirements[0];
    const mapping = maps.get(selected?.id);
    const coverage = result.coverage;
    const metrics = ['mapped', 'verified', 'conform', 'difference', 'unverified'];
    const applicable = coverage?.status === 'applicable' && Number.isSafeInteger(coverage.total) && coverage.total > 0;
    return h('div', null,
      applicable ? h('div', null, h('ul', { className: 'uit-design-coverage' }, metrics.filter(key => Number.isSafeInteger(coverage[key])).map(key =>
        h('li', { key }, `${t(key)}: ${coverage[key]} / ${coverage.total}`))), h('p', null, t('designCoverageBasis'))) :
        h('p', null, t('coverageNotApplicable')),
      h('h4', null, t('requirementMappings')),
      h('div', { className: 'uit-design-split' }, requirements.length ? designTable(t, ['designRequirement', 'designPathname', 'designMapping', 'designObservationResult'], requirements.map(item => {
        const entry = maps.get(item.id);
        return [item.id, designChoice(item.id, item === selected, () => select(item.id)), text(item.pathname),
          designLabel(t, designMappingKeys, entry?.mapping) || t('none'), designLabel(t, designResultKeys, entry?.status) || t('none')];
      }), 'requirementMappings') : h('p', null, t('none')),
      selected && h('section', { className: 'uit-design-detail' }, h('h4', null, selected.id),
        designMeta(t, [['designRequirementRule', designExpectation(t, selected.check)], ['designRawSource', text(selected.source?.text)]]),
        sourceList(t, [{ ...selected.source, requirementId: selected.id }]),
        mapping?.reason && h('p', null, designLabel(t, designReasonKeys, mapping.reason)),
        list(mapping?.observations).length > 0 && h('div', null, h('h5', null, t('designObservedCaptures')),
          rows(mapping.observations, item => [text(item.url), designLabel(t, designResultKeys, item.status), designLabel(t, designReasonKeys, item.reason)]
            .filter(Boolean).join(' · '), t('none'))),
        designEvidence(t, mapping, onEvidence, true))),
      list(result.diagnostics).length > 0 && h('section', null, h('h4', null, t('designRequirementDiagnostics')),
        rows(result.diagnostics, row => [`${t('sourceLine')} ${row.line}`, designLabel(t, designReasonKeys, row.reason), text(row.text)].filter(Boolean).join(' · '), t('none'))),
      list(result.pendingConfirmations).length > 0 && h('details', { className: 'uit-disclosure' }, h('summary', null, t('designConfirmations')),
        rows(result.pendingConfirmations, item => [text(item.requirementId || item.findingId), designLabel(t, designReasonKeys, item.reason) || t('confirmationPending')]
          .filter(Boolean).join(' · '), t('none'))),
      h(DesignReview, { t, ai: result.ai, onEvidence, showNotes: true }));
  }

  function CaseDesign({ t, result, onEvidence }) {
    const [source, setSource] = React.useState('all');
    const [search, setSearch] = React.useState('');
    const [selectedId, select] = React.useState('');
    const matches = search.trim().toLowerCase();
    const cases = [
      ...list(result.testCases).map(item => ({ item, source: 'template' })),
      ...(result.ai?.status === 'generated' ? list(result.ai.testCases).map(item => ({ item, source: 'model' })) : []),
    ].filter(({ item }) => text(item?.id)).map(row => ({ ...row, id: `${row.source}:${row.item.id}` }));
    const visible = cases.filter(row => (source === 'all' || source === row.source) && (!matches ||
      [row.item.id, text(row.item.title), ...list(row.item.requirementRefs)].join(' ').toLowerCase().includes(matches)));
    const selected = visible.find(row => row.id === selectedId) ?? visible[0];
    const item = selected?.item;
    const isModel = selected?.source === 'model';
    const supplied = !isModel && (item?.expectedBasis?.type === 'provided-requirement' || item?.confirmation === 'provided');
    const expected = isModel ? text(item?.proposedExpectedResult) : supplied ? designExpectation(t, item?.expectedResult) : '';
    const title = value => text(value.title) || value.id;
    return h('div', null, h('p', null, t('designCaution')),
      cases.length > 0 && h('div', { className: 'uit-design-toolbar' },
        field(t('designCaseFilter'), h('select', { style: fieldStyle, value: source, onChange: e => setSource(e.target.value) },
          Object.entries(designCaseKeys).map(([key, label]) => h('option', { key, value: key }, t(label))))),
        field(t('designCaseSearch'), h('input', { type: 'search', style: fieldStyle, value: search, onChange: e => setSearch(e.target.value) }))),
      h('div', { className: 'uit-design-split' }, visible.length ? designTable(t, ['designCaseTitle', 'designCaseSource', 'designCaseStatus'], visible.map(row =>
        [row.id, designChoice(title(row.item), row === selected, () => select(row.id)), t(designCaseKeys[row.source]), t('designCaseCandidate')]), 'design') :
        h('p', { role: 'status' }, t(cases.length ? 'designNoCaseMatches' : 'designNoCases')),
      item && h('section', { className: 'uit-design-detail' }, h('h4', null, title(item)),
        designMeta(t, [['designCaseSource', t(designCaseKeys[selected.source])], ['designCaseStatus', t('designCaseCandidate')]]),
        h('p', null, t(supplied ? 'expectationProvided' : 'confirmationPending')),
        h('h5', null, t('testPreconditions')), rows(item.preconditions, text, t('none')),
        h('h5', null, t('designTestSteps')), rows(item.steps, text, t('none'), true),
        expected && h('p', null, h('strong', null, `${t(isModel ? 'proposedExpectedResult' : 'designExpectedResult')}: `), expected),
        sourceList(t, designCaseSources(item)), designEvidence(t, item, onEvidence, true))),
      list(result.testPoints).length > 0 && h('details', { className: 'uit-disclosure' }, h('summary', null, t('designPointList')),
        rows(result.testPoints, point => h('div', null, text(point.description), sourceList(t, designCaseSources(point)),
          designEvidence(t, point, onEvidence)), t('none'))),
      h(DesignReview, { t, ai: result.ai }));
  }

  function DesignDetails({ remote, t, runId, view = 'requirements', onEvidence }) {
    const design = useLoad(remote, { op: 'design', runId }, value => value === null || validMetadata(value));
    const cases = view === 'cases';
    return h('section', { className: 'uit-design' }, h('h3', null, t(cases ? 'design' : 'coverage')), feedback(t, design),
      design.data === null && h('p', null, t('designNoResults')),
      design.data && h(cases ? CaseDesign : RequirementDesign, { t, result: design.data, onEvidence }));
  }

  const visualId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  function validBaseline(item) {
    return typeof item?.baselineId === 'string' && visualId.test(item.baselineId) && Number.isSafeInteger(item.version) && item.version > 0 &&
      ['pending', 'approved'].includes(item.status) && !!text(item.identity?.stateId);
  }

  function validVisualRef(ref) {
    return ref?.mediaType === 'image/png' && typeof ref.evidenceToken === 'string' && visualId.test(ref.evidenceToken) &&
      typeof ref.sha256 === 'string' && stateHashPattern.test(ref.sha256) && Number.isSafeInteger(ref.sizeBytes) && ref.sizeBytes > 0 && ref.sizeBytes <= evidenceLimit;
  }

  function VisualWorkbench({ t, remote, projectId, runId, stateHash, stateId }) {
    const history = useLoad(remote, { op: 'visualHistory', projectId }, value => Array.isArray(value?.baselines) && value.baselines.every(validBaseline));
    const [changes, setChanges] = React.useState([]);
    const [selection, setSelection] = React.useState('');
    const [comparison, setComparison] = React.useState(null);
    const [image, setImage] = React.useState(null);
    const action = useCommand(remote);
    const baselines = [...new Map([...list(history.data?.baselines), ...changes].map(item => [item.baselineId, item])).values()]
      .sort((a, b) => a.version - b.version);
    const baseline = baselines.find(item => item.baselineId === selection) ??
      baselines.findLast(item => item.identity.stateId === stateId && item.status === 'approved') ??
      baselines.findLast(item => item.identity.stateId === stateId) ?? baselines.at(-1);
    const capture = { runId, stateHash };
    function resetResult() { setImage(null); setComparison(null); }
    function updateBaseline(item) {
      setChanges(current => [...current.filter(old => old.baselineId !== item.baselineId), item]);
      setSelection(item.baselineId);
    }
    function preview(label, ref) {
      return validVisualRef(ref) && button(t(label), () => setImage({ label, ref }), action.pending, undefined, { 'aria-pressed': image?.label === label });
    }
    const outcome = { match: 'visualMatch', different: 'visualDifferent', unapproved: 'visualUnapproved', incompatible: 'visualIncompatible' };
    const identityFields = { stateId: 'visualStateId', viewport: 'visualViewport', fixtureVersion: 'visualFixtureVersion',
      browserVersion: 'visualBrowserVersion', fontVersion: 'visualFontVersion', masks: 'visualMasks' };
    return h('section', { style: stack }, h('h5', null, t('visualTitle')), h('p', null, t('visualHint')), feedback(t, history),
      history.data && h('div', { style: stack },
        baselines.length > 0 ? field(t('visualVersionHistory'), h('select', { style: fieldStyle, value: baseline?.baselineId ?? '',
          disabled: action.pending, onChange: e => { setSelection(e.target.value); resetResult(); } },
        baselines.map(item => h('option', { key: item.baselineId, value: item.baselineId },
          `${t('visualVersion')} ${item.version} · ${t(item.status === 'pending' ? 'visualPending' : 'visualApproved')} · ${item.identity.stateId}${item.createdAt ? ` · ${text(item.createdAt)}` : ''}`)))) :
          h('p', null, t('visualEmpty')),
        h('div', { style: rowStyle },
          button(t('visualCreate'), () => {
            if (action.active.current) return;
            resetResult();
            action.command({ op: 'visualCreate', projectId, capture }, item => validBaseline(item) && item.status === 'pending', updateBaseline);
          }, action.pending),
          baseline?.status === 'pending' && button(t('visualConfirm'), () => {
            if (action.active.current) return;
            resetResult();
            action.command({ op: 'visualConfirm', projectId, baselineId: baseline.baselineId }, item =>
              validBaseline(item) && item.baselineId === baseline.baselineId && item.status === 'approved', updateBaseline);
          }, action.pending),
          button(t('visualCompare'), () => {
            if (action.active.current || baseline?.status !== 'approved') return;
            resetResult();
            action.command({ op: 'visualCompare', projectId, baselineId: baseline.baselineId, capture }, item =>
              item?.baselineId === baseline.baselineId && Object.hasOwn(outcome, item.status), setComparison);
          }, action.pending || baseline?.status !== 'approved'),
          !validVisualRef(comparison?.baselineImageRef) && preview('visualPreviewBaseline', baseline?.imageRef)),
        baseline && designMeta(t, [['visualVersion', String(baseline.version)], ['visualStateId', baseline.identity.stateId],
          ['visualFixtureVersion', text(baseline.identity.fixtureVersion)], ['visualBrowserVersion', text(baseline.identity.browserVersion)]]),
        feedback(t, { loading: action.pending, error: action.error }),
        comparison && h('div', null, h('p', { role: 'status' }, t(outcome[comparison.status])),
          Number.isSafeInteger(comparison.changedPixels) && Number.isSafeInteger(comparison.comparedPixels) &&
            h('p', null, `${t('visualChangedPixels')}: ${comparison.changedPixels} / ${comparison.comparedPixels}`,
              Number.isFinite(comparison.diffRatio) && ` · ${(comparison.diffRatio * 100).toFixed(2)}%`),
          comparison.reason === 'imageDimensions' && h('p', null, t('visualDimensions')),
          comparison.bounds && [comparison.bounds.x, comparison.bounds.y, comparison.bounds.width, comparison.bounds.height].every(Number.isSafeInteger) &&
            h('p', null, `${t('visualBounds')}: x=${comparison.bounds.x}, y=${comparison.bounds.y}, ${comparison.bounds.width} × ${comparison.bounds.height}`),
          list(comparison.mismatches).length > 0 && h('p', null, list(comparison.mismatches)
            .filter(key => Object.hasOwn(identityFields, key)).map(key => t(identityFields[key])).join(' · ')),
          h('div', { className: 'uit-visual-images' },
            [['visualPreviewBaseline', comparison.baselineImageRef], ['visualPreviewCurrent', comparison.actualImageRef],
              ['visualPreviewDiff', comparison.diffImageRef]].filter(([, ref]) => validVisualRef(ref)).map(([label, imageRef]) =>
              h(VisualImage, { key: label, t, remote, projectId, label, imageRef })))),
        image && h(VisualImage, { key: `${image.label}:${image.ref.evidenceToken}`, t, remote, projectId, label: image.label, imageRef: image.ref })));
  }

  function VisualImage({ t, remote, projectId, label, imageRef }) {
    const { evidenceToken, sha256, sizeBytes } = imageRef;
    const result = useLoad(remote, { op: 'visualEvidence', projectId, evidenceToken }, value =>
      value?.mimeType === 'image/png' && value.sha256 === sha256 && value.sizeBytes === sizeBytes);
    const blob = React.useMemo(() => {
      const bytes = result.data && decodeBase64(result.data, true);
      return bytes && new Blob([bytes], { type: 'image/png' });
    }, [result.data]);
    const url = useObjectUrl(blob);
    return h('figure', { className: 'uit-visual-image' }, h('figcaption', null, t(label)), feedback(t, result), result.data && !blob && feedback(t, { error: 'invalidEvidence' }),
      url && h('img', { src: url, alt: t(label), style: { maxWidth: '100%', height: 'auto' } }));
  }

  function ExplorerView({ t, remote, projectId, runId, graph, stateHash, setStateHash, evidenceFilename, evidenceRequestKey }) {
    const [query, setQuery] = React.useState('');
    const [pageFilter, setPageFilter] = React.useState('all');
    const [selection, setSelection] = React.useState(null);
    const [showRelationships, setShowRelationships] = React.useState(false);
    const [preview, setPreview] = React.useState(null);
    const captures = list(graph?.pages).filter(page => text(page?.url) && stateHashPattern.test(text(page?.stateHash)));
    const edges = list(graph?.edges).filter(edge => text(edge?.from) && text(edge?.to));
    const actions = list(graph?.actions).filter(action => text(action?.url));
    const unexplored = list(graph?.unexplored).filter(item => item && typeof item === 'object');
    const groups = new Map();
    const group = url => {
      if (!groups.has(url)) groups.set(url, []);
      return groups.get(url);
    };
    const titleCounts = new Map();
    captures.forEach((page, index) => {
      group(page.url).push({ page, index });
      if (text(page.title)) titleCounts.set(page.title, (titleCounts.get(page.title) ?? 0) + 1);
    });
    edges.forEach(edge => { group(edge.from); group(edge.to); });
    unexplored.forEach(item => { if (text(item.url)) group(item.url); });

    // A content hash can recur across URLs or captures; local selections preserve the exact capture.
    const requested = captures.findIndex(page => page.stateHash === stateHash && !!text(evidenceFilename) &&
      list(page.artifacts).some(item => item?.filename === evidenceFilename));
    const matched = captures.findIndex(page => page.stateHash === stateHash);
    const localCapture = captures[selection?.index];
    const discoveredUrl = !stateHash ? selection?.url : undefined;
    let selectedIndex = captures.length && !discoveredUrl ? 0 : -1;
    if (localCapture && localCapture.stateHash === stateHash) selectedIndex = selection.index;
    else if (requested >= 0 && !selection) selectedIndex = requested;
    else if (matched >= 0) selectedIndex = matched;
    const page = captures[selectedIndex];
    const url = page?.url ?? discoveredUrl ?? groups.keys().next().value ?? '';
    const artifacts = list(page?.artifacts).filter(item => evidenceName.test(text(item?.filename)));
    const screenshot = artifacts.find(item => item.filename.endsWith('-screenshot.png'))?.filename;
    const wanted = preview?.index === selectedIndex ? preview.filename : '';
    const filename = artifacts.some(item => item.filename === wanted) ? wanted : screenshot;
    const evidenceRequest = evidenceRequestKey ?? (evidenceFilename && `${stateHash}:${evidenceFilename}`);

    React.useEffect(() => {
      if (evidenceRequest === undefined || evidenceRequest === '') return;
      setSelection(null);
      setShowRelationships(false);
      setPreview({ index: requested >= 0 ? requested : matched, filename: evidenceFilename });
    }, [evidenceRequest]); // A request accompanies a parent selection; tree clicks change only the selection.

    const [treeOpen, toggleTree] = React.useState(true);
    const [detailOpen, toggleDetail] = React.useState(false);
    if (graph?.status === 'unobserved') return h('p', null, t('graphUnobserved'));

    function selectCapture(index) {
      setSelection({ index });
      setPreview(null);
      setStateHash(captures[index].stateHash);
    }

    function selectUrl(next) {
      const entry = groups.get(next)?.[0];
      if (entry) selectCapture(entry.index);
      else {
        setSelection({ url: next });
        setPreview(null);
        setStateHash('');
      }
    }

    function captureTitle(item, index) {
      const action = actions.find(row => row.url === item.url && row.before !== row.after &&
        (row.before === item.stateHash || row.after === item.stateHash));
      const phase = item.phase ?? (action ? action.before === item.stateHash ? 'before' : 'after' : '');
      return [text(item.title) || `${t('captureOrdinal')} ${index + 1}`,
        phase === 'before' ? t('assertionBefore') : phase === 'after' ? t('assertionAfter') : '',
        item.title && (titleCounts.get(item.title) > 1 || groups.get(item.url).length > 1 || phase) && `${t('captureOrdinal')} ${index + 1}`].filter(Boolean).join(' · ');
    }

    const search = query.trim().toLowerCase();
    const visible = [...groups].flatMap(([groupUrl, entries]) => {
      if (pageFilter !== 'all' && (pageFilter === 'visited') !== (entries.length > 0)) return [];
      if (!search || groupUrl.toLowerCase().includes(search)) return [[groupUrl, entries]];
      const matches = entries.filter(({ page: item, index }) => [item.stateHash, captureTitle(item, index)].some(value => value.toLowerCase().includes(search)));
      return matches.length ? [[groupUrl, matches]] : [];
    });
    const badge = visited => h(Status, { value: visited ? 'visited' : 'discovered', label: t(visited ? 'explorerVisited' : 'explorerDiscovered') });
    const reasonKeys = { 'out-of-scope': 'explorerOutOfScope', 'unapproved-path': 'explorerUnapprovedPath', 'not-observed': 'explorerNotObserved',
      'page-limit': 'explorerPageLimitReached', 'state-limit': 'explorerStateLimitReached', 'action-limit': 'explorerActionLimitReached', 'time-limit': 'explorerTimeLimitReached' };
    const reason = value => Object.hasOwn(reasonKeys, value) ? t(reasonKeys[value]) : text(value);
    const currentEdges = edges.filter(edge => edge.from === url && (!page || !text(edge.fromState) || edge.fromState === page.stateHash));
    const currentActions = actions.filter(action => action.url === url &&
      (!page || !action.before && !action.after || action.before === page.stateHash || action.after === page.stateHash));
    const pending = unexplored.filter(item => !text(item.url) || item.url === url);
    const budget = [['maxPages', 'explorerPageLimit'], ['maxStates', 'explorerStateLimit'], ['maxActions', 'explorerActionLimit'], ['maxMs', 'explorerTimeLimit']]
      .filter(([key]) => Number.isSafeInteger(graph?.budget?.[key]) && graph.budget[key] >= 0);
    const viewport = page?.visualIdentity?.viewport;
    const viewportSize = [viewport?.width, viewport?.height].every(value => Number.isFinite(value) && value > 0) && `${viewport.width} × ${viewport.height}`;
    const controls = list(list(graph?.states).find(state => state?.hash === page?.stateHash)?.controls);
    const recordedAt = Date.parse(page?.capturedAt);
    const summary = graph?.status === 'partial' ? 'graphPartial' : graph?.status === 'observed-scope' ? 'graphObserved' : '';

    function relationship(item, to) {
      return h('div', null,
        button(to, () => selectUrl(to), false, undefined, { className: 'uit-explorer-main-link' }),
        badge(item.visited !== false && !!groups.get(to)?.length),
        reason(item.reason) && h('small', null, reason(item.reason)));
    }

    return h('section', { className: 'uit-explorer', 'aria-label': t('pageGraph'), 'data-tree-open':treeOpen, 'data-detail-open':detailOpen },
      h('div',{className:'uit-explorer-compact'},button(t(treeOpen ? 'collapsePages' : 'showPages'), () => toggleTree(old => !old), false, undefined, { 'aria-expanded': treeOpen, 'aria-controls': 'uit-page-tree' }),
        button(t(detailOpen ? 'hidePageDetails' : 'showPageDetails'), () => toggleDetail(old => !old), false, undefined,
          { id: 'uit-detail-toggle', 'aria-expanded': detailOpen, 'aria-controls': 'uit-page-details' })),
      h('aside', { id: 'uit-page-tree', className: 'uit-explorer-tree', 'aria-label': t('pages') },
        h('h4', null, t('pages')), h('input', { type: 'search', className: 'uit-explorer-tree-search', value: query,
          'aria-label': t('explorerSearch'), placeholder: t('explorerSearch'), onChange: event => setQuery(event.target.value) }),
        h('select', { 'aria-label': t('explorerFilter'), value: pageFilter, onChange: e => setPageFilter(e.target.value) },
          [['all', 'taskFilterAll'], ['visited', 'explorerVisited'], ['discovered', 'explorerDiscovered']].map(([value, key]) =>
            h('option', { key: value, value }, t(key)))),
        visible.length ? h('ul', { className: 'uit-explorer-tree-groups' }, visible.map(([groupUrl, entries]) =>
          h('li', { key: groupUrl, className: 'uit-explorer-tree-group' },
            entries.length ? h('div', { className: 'uit-explorer-tree-url' }, groupUrl, badge(true)) :
              h('div', { className: 'uit-explorer-tree-url' },
                button(groupUrl, () => selectUrl(groupUrl), false, undefined, { 'aria-pressed': !page && url === groupUrl }), badge(false)),
            entries.length > 0 && h('ul', { className: 'uit-explorer-tree-states' }, entries.map(({ page: item, index }) =>
              h('li', { key: index }, button(captureTitle(item, index), () => selectCapture(index), false, undefined,
                { className: 'uit-explorer-tree-state', 'aria-pressed': index === selectedIndex }))))))) :
          h('p', { role: 'status' }, t(search || pageFilter !== 'all' ? 'explorerNoMatches' : 'none'))),
      h('section', { className: 'uit-explorer-main', 'aria-label': t('explorerEvidencePreview') },
        summary && h('div', { className: 'uit-explorer-outcome', role: 'status', 'data-status': graph.status }, t(summary)),
        h('div', { className: 'uit-explorer-main-toolbar' },
          button(t('explorerEvidencePreview'), () => setShowRelationships(false), false, undefined, { 'aria-pressed': !showRelationships }),
          button(t('explorerRelationships'), () => setShowRelationships(true), false, undefined, { 'aria-pressed': showRelationships })),
        showRelationships ? h('div', { className: 'uit-explorer-main-relationships' },
          h('h4', null, t('explorerOutgoing')), rows(currentEdges, item => relationship(item, item.to), t('none')),
          h('h4', null, t('explorerIncoming')), rows(edges.filter(edge => edge.to === url), item => relationship(item, item.from), t('none')),
          h('h4', null, t('actions')), rows(currentActions, item => [text(item.label) || text(item.kind), reason(item.reason)].filter(Boolean).join(' · '), t('none'))) :
          h('div', { className: 'uit-explorer-main-preview' },
            h('h4', null, t(filename && filename !== screenshot ? 'explorerEvidencePreview' : 'explorerCapture')),
            filename && h('div', { className: 'uit-capture-meta' }, h('small', null, t('explorerNotLive')),
              h('small', null, captureTitle(page, selectedIndex)), viewportSize && h('small', null, viewportSize),
              Number.isFinite(recordedAt) ? h('time', { dateTime: page.capturedAt }, new Date(recordedAt).toLocaleString()) :
                h('small', null, t('explorerCaptureTimeUnavailable'))),
            filename ? h(EvidencePreview, { key: `${runId}:${filename}`, t, remote, runId, filename }) : h('p', null, t('explorerNoScreenshot')))),
      h('aside', { id: 'uit-page-details', className: 'uit-explorer-detail', 'aria-label': t('pageDetail'),
        onKeyDown: e => { if (e.key === 'Escape' && detailOpen) { toggleDetail(false); e.currentTarget.ownerDocument.getElementById('uit-detail-toggle')?.focus(); } } },
        h('div', { className: 'uit-section-bar' }, h('h4', null, t('pageDetail'))),
        url ? h('dl', { className: 'uit-explorer-detail-meta' },
          page && text(page.title) && h('dt', null, t('assertionTitle')), page && text(page.title) && h('dd', null, page.title),
          h('dt', null, t('targetUrl')), h('dd', null, url),
          h('dt', null, t('sourceObservation')), h('dd', null, h(Status, { value: page ? 'visited' : 'discovered', label: t(page ? 'explorerObserved' : 'explorerDiscovered') })),
          viewportSize && h('dt', null, t('visualViewport')), viewportSize && h('dd', null, viewportSize)) : h('p', null, t('none')),
        page && h('details', { className: 'uit-disclosure' }, h('summary', null, t('explorerControlsActions')),
          h('h5', null, t('explorerControls')), rows(controls, item => [text(item.label), text(item.role || item.tag),
            item.disabled === true ? t('explorerControlDisabled') : ''].filter(Boolean).join(' · '), t('explorerControlsEmpty')),
          h('h5', null, t('actions')), rows(currentActions, item => text(item.label || item.kind), t('none'))),
        artifacts.length > 0 && h('div', { className: 'uit-explorer-detail-artifacts' },
          h('h5', null, t('evidence')), rows(artifacts, item => button(item.filename, () => {
            setPreview({ index: selectedIndex, filename: item.filename });
            setShowRelationships(false);
          }, false, undefined, { 'aria-pressed': !showRelationships && filename === item.filename }), t('none'))),
        h('details', { className: 'uit-explorer-detail-diagnostics' }, h('summary', null, t('explorerDiagnostics')),
          h('small', null, t('explorerNetworkUnavailable')),
          !artifacts.some(item => item.filename.endsWith('-dom.txt')) && h('p', null, t('explorerDomUnavailable')),
          page && h('p', null, `${t('explorerStateHash')}: `, h('code', null, page.stateHash)),
          budget.length > 0 && h('div', null, h('h5', null, t('explorerBudget')),
            rows(budget, ([key, label]) => `${t(label)}: ${graph.budget[key]}`, t('none'))),
          pending.length > 0 && h('div', null, h('h5', null, t('unexplored')),
            rows(pending, item => [text(item.url), reason(item.reason), text(item.action)].filter(Boolean).join(' · '), t('none'))))));
  }

  function decodeBase64(data, isImage) {
    if (!Number.isSafeInteger(data.sizeBytes) || data.sizeBytes < 0 || data.sizeBytes > evidenceLimit ||
        typeof data.base64 !== 'string' || data.base64.length !== 4 * Math.ceil(data.sizeBytes / 3)) return null;
    try {
      const raw = atob(data.base64);
      if (raw.length !== data.sizeBytes || (isImage && !raw.startsWith('\x89PNG\r\n\x1a\n'))) return null;
      return Uint8Array.from(raw, char => char.charCodeAt(0));
    } catch { return null; }
  }

  function decodeEvidence(data, filename) {
    const mime = filename.endsWith('.png') ? 'image/png' : filename.endsWith('.txt') ? 'text/plain' : 'application/json';
    if (data?.filename !== filename || data.mimeType !== mime) return null;
    const isImage = mime === 'image/png';
    const bytes = decodeBase64(data, isImage);
    return bytes && { bytes, isImage };
  }

  function useObjectUrl(blob) {
    const [url, setUrl] = React.useState('');
    React.useEffect(() => {
      if (!blob) return;
      const objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }, [blob]);
    return url;
  }

  function EvidencePreview({ t, remote, runId, filename }) {
    const [result, setResult] = React.useState({ loading: true });
    React.useEffect(() => {
      const controller = new AbortController();
      Promise.resolve().then(async () => {
        const reply = await invoke(remote, { op: 'evidence', runId, filename }, controller.signal);
        if (controller.signal.aborted) return;
        if (reply.error) { setResult(reply); return; }
        const decoded = decodeEvidence(reply.data, filename);
        if (!decoded) { setResult({ error: 'invalidEvidence' }); return; }
        const { bytes, isImage } = decoded;
        setResult({ isImage, blob: new Blob([bytes], { type: isImage ? 'image/png' : 'text/plain' }),
          preview: isImage ? '' : new TextDecoder().decode(bytes.subarray(0, previewLimit)), truncated: !isImage && bytes.length > previewLimit });
      });
      return () => controller.abort();
    }, []);
    const url = useObjectUrl(result.blob);
    return h('div', null, feedback(t, result), url && h('div', null,
      result.isImage ? h('img', { src: url, alt: t('screenshotAlt'), style: { maxWidth: '100%', height: 'auto' } }) :
        h('pre', { style: { maxHeight: 400, overflow: 'auto', whiteSpace: 'pre-wrap' } }, result.preview),
      result.truncated && h('p', null, t('previewTruncated')),
      h('a', { className: 'uit-explorer-preview-link', href: url, download: filename }, t('downloadEvidence'))));
  }

  function ReportDownload({ t, remote, runId, graph, onEvidence }) {
    const report = useLoad(remote, { op: 'report', runId }, value => {
      const markdown = typeof value === 'string' ? value : value?.markdown;
      return typeof markdown === 'string' && byteLength(markdown) <= 1024 * 1024;
    });
    const markdown = typeof report.data === 'string' ? report.data : report.data?.markdown;
    const [blob, setBlob] = React.useState(null);
    React.useEffect(() => { setBlob(typeof markdown === 'string' ? new Blob([markdown], { type: 'text/plain' }) : null); }, [markdown]);
    const url = useObjectUrl(blob);
    const summary = { unobserved: 'reportRequirementHint', partial: 'graphPartial', 'observed-scope': 'graphObserved',
      passed: 'automationPassed', failed: 'automationFailed' };
    const captures = list(graph?.pages).flatMap(page => {
      const screenshot = list(page.artifacts).find(item => evidenceName.test(text(item.filename)) && item.filename.endsWith('.png'));
      return screenshot && stateHashPattern.test(text(page.stateHash)) ? [{ page, screenshot }] : [];
    });
    return h('div', { className: 'uit-design' },
      h('div', { className: 'uit-section-bar' }, h('h3', null, t('reportScope')),
        url && h('a', { href: url, download: 'report.md' }, t('downloadReport'))),
      feedback(t, report),
      Object.hasOwn(summary, graph?.status) && h('p', null, t(summary[graph.status])),
      list(graph?.unexplored).length > 0 && h('details', { className: 'uit-disclosure' }, h('summary', null, t('reportUncovered')),
        rows(graph.unexplored, item => [text(item.url), text(item.reason)].filter(Boolean).join(' · '), t('none'))),
      captures.length > 0 && h('details', { className: 'uit-disclosure' }, h('summary', null, t('reportEvidence')),
        rows(captures, ({ page, screenshot }) => button(screenshot.filename, () => onEvidence(page.stateHash, screenshot.filename)), t('none'))),
      markdown && h('details', { className: 'uit-disclosure', open: !graph || !Object.hasOwn(summary, graph.status) },
        h('summary', null, t('reportText')), h('pre', { className: 'uit-report-body' }, markdown)));
  }

  return {
    inject: ['remote', 'slots', 'locale'],
    async apply(ctx) {
      let closing = false;
      const isClosing = () => closing || ctx.fiber?.uid === null;
      ctx.effect(() => () => { closing = true; }, 'ui-testing: client lifetime');
      const withdrawRemote = await ctx.remote.$mount(remoteContribution);
      if (isClosing()) { await withdrawRemote(); return; }
      let panel;
      try {
        panel = ctx.inject(['remote.uiTesting'], (scope) => {
          let panelClosed = false;
          let activation;
          let withdrawWorkflow;
          let workflowScope;
          const disposers = [];
          const closeWorkbenches = new Set();
          async function releaseWorkflow() {
            const child = workflowScope;
            const unmount = withdrawWorkflow;
            workflowScope = undefined;
            withdrawWorkflow = undefined;
            try { await child?.dispose(); } finally { await unmount?.(); }
          }
          function activateWorkflow() {
            activation ??= (async () => {
              try {
                withdrawWorkflow = await ctx.remote.$mount(workflowContribution);
                if (panelClosed) return null;
                let next;
                workflowScope = scope.inject(['remote.uiTestingWorkflow'], child => {
                  next = child.get('remote.uiTestingWorkflow');
                });
                await workflowScope;
                if (typeof next?.workflow !== 'function') throw new Error('Workflow Remote missing');
                return next;
              } catch {
                await releaseWorkflow();
                return null;
              }
            })().then(value => {
              if (!value && !panelClosed) activation = undefined;
              return value;
            }, () => {
              if (!panelClosed) activation = undefined;
              return null;
            });
            return activation;
          }
          try {
            disposers.push(scope.locale.register(locale, dictionaries));
            const t = scope.locale.bind(locale);
            const remote = scope.get('remote.uiTesting');
            function Workbench() {
              const [status, setStatus] = React.useState('loading');
              const [workflowRemote, setWorkflowRemote] = React.useState(null);
              React.useEffect(() => {
                const request = new AbortController();
                const close = () => { closeWorkbenches.delete(close); request.abort(); };
                closeWorkbenches.add(close);
                Promise.resolve().then(async () => {
                  if (request.signal.aborted || panelClosed) return;
                  const reply = await remote.overview({ schemaVersion: 1 }, request.signal);
                  if (request.signal.aborted || panelClosed) return;
                  if (!reply?.ok) { setStatus('unavailable'); return; }
                  const result = parseOverview(reply.value);
                  if (result.ok && result.value?.workflowVersion === 1 && workflowContribution) {
                    const workflow = await activateWorkflow();
                    if (request.signal.aborted || panelClosed) return;
                    if (workflow) setWorkflowRemote(() => workflow);
                    else setStatus('unavailable');
                    return;
                  }
                  setStatus(result.ok ? 'ready' : result.code === 'FORBIDDEN' ? 'forbidden' : 'unavailable');
                }).catch(() => { if (!request.signal.aborted && !panelClosed) setStatus('unavailable'); });
                return close;
              }, []);
              if (workflowRemote) return h('div', null, workbenchCss && h('style', null, workbenchCss), h(WorkflowWorkbench, { t, remote: workflowRemote }));
              return h('section', { 'aria-label': t('title'), style: { padding: '24px', paddingInlineStart: 'max(24px, var(--dsh-frame-leading-clearance, 0px))' } },
                h('h1', null, t('title')), h('p', null, t('description')),
                h('p', { role: 'status', 'aria-live': 'polite' }, t(status)));
            }
            disposers.push(scope.slots.inject('main', () => scope.slots.register({ name: 'main', key: panelId, locale }, Workbench)));
            disposers.push(scope.slots.inject('sidebar.panellist', () => scope.slots.register({ name: 'sidebar.panellist', id: panelId, order: 20, locale, label: () => t('title') }, Icon)));
            scope.effect(() => async () => {
              panelClosed = true;
              for (const close of closeWorkbenches) close();
              try { cleanup(disposers); }
              finally {
                // Dispose a parked child before waiting on it; a late mount is then withdrawn below.
                await workflowScope?.dispose();
                workflowScope = undefined;
                try { await activation; } finally { await releaseWorkflow(); }
              }
            }, 'ui-testing: remove panel and dictionaries');
          } catch (error) {
            cleanup(disposers);
            throw error;
          }
        });
        await panel;
        if (isClosing()) { await panel.dispose(); await withdrawRemote(); return; }
        ctx.effect(() => async () => {
          try { await panel.dispose(); } finally { await withdrawRemote(); }
        }, 'ui-testing: withdraw remote and workbench');
      } catch (error) {
        try { await panel?.dispose(); } finally { await withdrawRemote(); }
        throw error;
      }
    },
  };
}
const descriptor={"id":"dsh-ui-testing#uiTesting/overview","service":"uiTesting","namespace":"uiTesting","method":"overview","invocation":{"kind":"direct"},"parameters":[{"name":"query","wire":"query","source":"json","codec":{"mode":"strict","typeSymbol":"dsh-ui-testing#OverviewQueryV1"}}],"cancellation":{"parameter":"signal"},"result":{"mode":"strict","typeSymbol":"dsh-ui-testing#OverviewResultV1"}};
const workflow={"id":"dsh-ui-testing#uiTestingWorkflow/workflow","service":"uiTestingWorkflow","namespace":"uiTestingWorkflow","method":"workflow","invocation":{"kind":"direct"},"parameters":[{"name":"query","wire":"query","source":"json","codec":{"mode":"strict","typeSymbol":"dsh-ui-testing#WorkflowQueryV1"}}],"cancellation":{"parameter":"signal"},"result":{"mode":"strict","typeSymbol":"dsh-ui-testing#WorkflowResultV1"}};
for (const [d,input,result] of [[descriptor,parseQuery,parseOverview],[workflow,parseWorkflowRequest,parseWorkflowResult]]) {
d.parameters[0].codec.create=()=>({parse:input}); d.result.create=()=>({parse:result}); d.result.decode=result; }
return createClientPlugin(require('react'),{package:"dsh-ui-testing",descriptors:[descriptor]},{"zh":{"title":"UI Testing","description":"只读工作台预览。此版本不启动浏览器，也不执行测试。","loading":"正在检查 Host…","ready":"Host 已连接，执行功能仍关闭。","forbidden":"当前调用者或 Profile 无权读取工作台状态。","unavailable":"当前无法读取 Host 状态。请重新打开面板再试。","workflowDescription":"创建和查看针对内置图书馆样例或 Host 已配置目标的运行，也可以仅根据需求设计测试。创建不会启动运行，离开此面板也不会取消运行。","workflowLoading":"正在等待 Host…","workflowForbidden":"您无权执行此操作。","workflowInvalid":"Host 未接受输入。请检查已填写的值。","workflowInvalidState":"当前运行状态不支持此操作。","workflowNotFound":"未找到对应的项目、运行或资产。","workflowNotReady":"结果尚未就绪。请检查运行状态后重试。","workflowCleanup":"浏览器尚未确认清理。清理问题解决之前，Host 可能会阻止启动新的运行。","workflowUnavailable":"Host 无法完成此请求。请刷新状态或重新打开面板再试。","workflowActiveRun":"已有运行正在执行。请等待完成或取消后再启动运行。","workflowAborted":"请求已取消。","projects":"项目","project":"所选项目","projectName":"新项目名称","createProject":"创建项目","noProjects":"还没有项目。请创建项目以继续。","runs":"运行","run":"所选运行","createRun":"创建运行","noRuns":"此项目暂时没有运行。","mode":"运行模式","mode-explorer-only":"仅探索","mode-discovery":"无需求 · 探索与设计","mode-requirement":"需求驱动","mode-hybrid":"混合","targetUrl":"目标 URL","requirementsText":"需求文本","requirementsHint":"可粘贴需求文本（最大 64 KiB）。每行写一条需求，不需要文件路径。","requirementsOnlyHint":"将目标留空并填写需求，即可在不打开浏览器的情况下设计测试。若也要观察页面，请填写已获准的目标。","requirementsOnlyTextHint":"目标留空时必须填写需求。请粘贴文本（最大 64 KiB），每行一条，不要输入文件路径。","browserRestartHint":"暂停会停止探索并清理浏览器。继续时从入口 URL 重新开始，不会从检查点恢复。","requirementsRestartHint":"暂停会停止本次处理。继续时会从头处理需求，不会从检查点恢复。","mode-automation":"自动化","targetScopeHint":"请使用 fixture://library/ 或 Host 已配置的精确目标，如 http://127.0.0.1:5071/catalog.html 或 html://review-site/catalog.html。允许使用哪些目标由 Host 决定。","automationReview":"审核样例自动化用例","automationReviewHint":"批准前请查看步骤和断言。此操作仅为内置图书馆样例创建运行，需另行选择「启动运行」才会执行。","automationCase":"样例用例","case-library-navigation":"图书馆导航 — 阳性对照","case-library-navigation-negative":"图书馆导航 — 阴性对照","automationPositive":"此用例在未修改的图书馆样例中应当通过。","automationNegative":"此阴性对照的最后一条断言在未修改的样例中预期会失败。","automationReviewOpen":"打开内置图书馆样例的 / 页面。","automationReviewTitle":"操作前：页面标题应等于 “Community Library”。","automationReviewHidden":"操作前：采集的页面文本不应包含 “a: Help desk”。","automationReviewAction":"展开名为 “More navigation” 的原生菜单。","automationReviewAfterPositive":"操作后：采集的页面文本应包含 “a: Help desk”。","automationReviewAfterNegative":"操作后：采集的页面文本应包含 “a: Archives desk”。","automationApprove":"批准并创建自动化运行","automationResults":"自动化结果","automationPassed":"自动化通过","automationFailed":"自动化失败","automationUnknown":"无法获取判定","automationStep":"步骤","automationVersion":"版本","automationProductDifference":"产品行为差异","automationEnvironment":"环境故障","automationLocator":"操作目标定位失败","automationDesign":"用例设计错误","automationMismatch":"断言不匹配","automationTargetUnresolved":"未找到操作目标","automationObservationFailed":"无法观察页面","automationInvalidObservation":"观察结果无效","automationLeaseFailed":"无法获取浏览器","automationCaptureFailed":"无法采集证据","automationCommitFailed":"无法保存证据","assertionPassed":"通过","assertionFailed":"失败","assertionNotRun":"未执行","assertionBefore":"操作前","assertionAfter":"操作后","assertionTitle":"页面标题","assertionDom":"采集的页面文本","assertionEquals":"等于","assertionContains":"包含","assertionNotContains":"不包含","assertionEvidence":"查看断言证据","savedRunTarget":"已保存的目标","requirementsOnlyTarget":"仅需求 · 不打开浏览器","unknownRunTarget":"无法取得目标","aiPreflight":"若 Host 已启用模型辅助设计，系统可能将需求和页面观察的部分内容发送到配置的模型服务。请勿使用敏感内容。","runBrowserCacheMissing":"缺少经过验证的 Chromium 缓存。开始新运行前，请联系 Host 管理员配置指定版本的浏览器运行时。","runBrowserPlatform":"当前平台不支持指定版本的浏览器运行时。请在搭载 Apple 芯片的 macOS 上运行浏览器，或选择仅需求模式。","runBrowserVerification":"指定版本的 Chromium 运行时未通过验证。开始新运行前，请联系 Host 管理员检查配置的缓存、版本和完整性。","runPlaywrightMissing":"插件附带的 Playwright Core 运行时缺失。开始新运行前，请联系 Host 管理员检查已安装的插件包。","runPlaywrightVerification":"插件附带的 Playwright Core 运行时未通过验证。开始新运行前，请联系 Host 管理员检查已安装的插件包。","runFailureGeneric":"创建新运行前，请检查 Host 配置和目标。若问题仍然存在，请联系 Host 管理员后再运行。","captureOrdinal":"采集","runStatus":"运行状态","run-created":"已创建 · 可启动","run-running":"运行中","run-pausing":"正在暂停 · 等待清理","run-paused":"已暂停","run-cancelling":"正在取消 · 等待清理","run-cancelled":"已取消","run-completed":"已完成","run-failed":"运行失败","run-cleanup-unconfirmed":"清理未确认","startRun":"启动运行","pauseRun":"暂停运行","resumeRun":"继续运行","cancelRun":"取消运行","refreshStatus":"刷新状态","pages":"页面状态","pageGraph":"页面图","graphPartial":"部分探索 · 有内容尚未探索。","graphObserved":"已记录探索结果 · 仅限所观察的范围。","graphUnobserved":"未打开浏览器。未观察或验证页面、动作和证据。","navigation":"导航","actions":"已观察的动作","unexplored":"未探索内容","pageDetail":"页面详情","none":"暂无记录。","coverage":"需求覆盖率","coverageNotApplicable":"不适用 · 没有可衡量的需求。","mapped":"已映射","verified":"已验证","conform":"符合需求","difference":"与需求有差异","unverified":"未验证","requirementMappings":"需求映射","design":"候选测试用例","designCaution":"候选设计不是测试执行结果。","designExplorerOnly":"仅探索模式不生成测试设计。","confirmationPending":"预期行为有待确认。","expectationProvided":"预期来自需求。","aiDesign":"AI 辅助测试设计","aiGenerated":"已生成 AI 建议。","aiUnavailable":"当前无法提供 AI 建议。上方仍显示已有的测试设计。","aiFailed":"未能生成 AI 建议。上方仍显示已有的测试设计。","aiDesignCaution":"这些建议需要人工审核，不代表需求已确认，也不是测试执行结果。","aiAnalyst":"分析备注","aiReviewer":"审核问题","testPreconditions":"前置条件","proposedExpectedResult":"建议的预期结果","designSources":"来源","sourceRequirement":"需求","sourceLine":"行号","sourceObservation":"观察记录","evidence":"证据","invalidEvidence":"此证据格式无法预览。","previewTruncated":"预览已截短。请下载证据以阅读完整文本。","screenshotAlt":"所选页面状态的截图","downloadEvidence":"下载证据","visualTitle":"视觉基线","visualHint":"将此截图保存为待审核基线。请查看图片并明确确认版本，再用于对比。","visualVersionHistory":"基线版本历史","visualVersion":"版本","visualPending":"待审核","visualApproved":"已批准","visualEmpty":"此项目暂无已保存的基线。","visualCreate":"保存待审核基线","visualConfirm":"确认所选基线","visualCompare":"与所选基线对比","visualPreviewBaseline":"预览基线","visualPreviewCurrent":"预览当前截图","visualPreviewDiff":"预览差异图","visualMatch":"与基线一致","visualDifferent":"与基线有差异","visualUnapproved":"所选基线尚未批准。","visualIncompatible":"无法与所选基线对比。","visualChangedPixels":"变化像素","visualBounds":"变化区域","visualDimensions":"截图尺寸不同。","visualStateId":"页面状态","visualViewport":"视口","visualFixtureVersion":"样例版本","visualBrowserVersion":"浏览器版本","visualFontVersion":"字体版本","visualMasks":"遮罩","report":"运行报告","prepareReport":"准备报告","downloadReport":"下载报告","backToTasks":"返回任务","newTask":"新建任务","createTask":"创建任务","closeTaskDrawer":"关闭","projectAdd":"新建项目","projectCancel":"取消","recentTasks":"最近任务","taskHomeDescription":"探索已获准的页面、根据需求设计测试，或打开已保存的任务。","taskDrawerHint":"创建任务只会保存，不会开始执行。","taskFilters":"筛选任务","taskFilterAll":"全部","taskFilterAutomation":"自动化","taskFilterVisual":"视觉对比","taskVisualHint":"打开已完成的浏览器任务，查看证据截图和基线。","taskNoMatches":"没有符合筛选条件的任务。","taskEmpty":"此项目还没有任务。创建任务以开始。","taskModeUnknown":"未知模式","taskMode":"任务模式","mode-requirements-only":"仅需求","taskModeRequirementBrowser":"需求与页面证据","taskModeExplorerHint":"采集页面证据，不生成测试设计。","taskModeRequirementsOnlyHint":"根据粘贴的需求设计测试，不打开浏览器。","taskModeDiscoveryHint":"探索已获准的页面，无需需求即可提出候选用例。","taskModeRequirementBrowserHint":"以需求为依据，对照页面观察。","taskModeHybridHint":"将部分需求与新的探索观察结合。","taskModeAutomationHint":"创建前审核内置用例及其断言。","taskRequirementsRequired":"请逐行粘贴需求文本（最大 64 KiB），不支持文件路径或上传。","taskInvalidTarget":"请输入受支持的目标，首尾不要留空格。","taskNavigation":"任务导航","tab-explore":"探索","tab-requirements":"需求分析","tab-cases":"测试点与用例","tab-automation":"自动化","tab-visual":"视觉对比","tab-report":"报告","tabNoDesign":"此任务模式不生成需求分析或测试设计。","tabNoAutomation":"此任务不是自动化执行。可先审核内置样例，再创建自动化任务。","tabNoVisual":"此任务没有可用于视觉对比的截图。","explorerSearch":"搜索地址或状态","explorerObserved":"已观察","explorerDiscovered":"仅发现","explorerNoMatches":"没有匹配的地址或状态。","explorerCapture":"证据截图","explorerNotLive":"已采集证据 · 不是实时页面","explorerEvidencePreview":"证据预览","explorerRelationships":"系统关系","explorerNoScreenshot":"此状态未采集截图。","explorerIncoming":"传入链接","explorerOutgoing":"传出链接","explorerDiagnostics":"技术诊断","explorerStateHash":"状态摘要","explorerBudget":"探索限制","explorerPageLimit":"页面数","explorerStateLimit":"状态数","explorerActionLimit":"操作数","explorerTimeLimit":"时限（毫秒）","explorerOutOfScope":"不在获准范围","explorerUnapprovedPath":"路径未获准","explorerNotObserved":"未观察","explorerPageLimitReached":"已达页面上限","explorerStateLimitReached":"已达状态上限","explorerActionLimitReached":"已达操作上限","explorerTimeLimitReached":"已达时限","designNoResults":"尚无设计结果。","designCoverageBasis":"已映射表示路径被观察；已验证要求有采集的 DOM 支持符合或差异。仅统计结构化条款。","designRequirement":"需求条款","designMapping":"映射","designObservationResult":"观察结果","designUnmapped":"未映射","designPathNotObserved":"路径未观察","designDomMissing":"未采集 DOM","designDomIncomplete":"部分 DOM 未采集","designDomFailed":"采集的 DOM 与需求有差异","designDomMatched":"采集的 DOM 符合需求","designRequirementDiagnostics":"来源诊断","designInvalidRequirement":"不是结构化需求","designDuplicateRequirement":"需求编号重复","designRawSource":"原始文本","designRequirementRule":"需求规则","designLinkedEvidence":"关联证据","designEvidenceLimited":"仅列出来源返回的有限证据引用。","designPathname":"路径","designObservedCaptures":"观察到的页面快照","designCaseSource":"来源","designCaseFilter":"按来源筛选","designCaseSearch":"搜索测试点与用例","designCaseAll":"全部来源","designCaseTemplate":"模板生成","designCaseModel":"模型生成","designCaseTitle":"用例","designCaseStatus":"状态","designCaseCandidate":"候选 · 未批准","designNoCases":"未生成用例。","designNoCaseMatches":"没有符合条件的用例。","designTestSteps":"测试步骤","designExpectedResult":"预期结果","retryView":"重试","taskExploreNow":"探索页面","taskDesignNow":"分析需求与生成用例","targetKind":"目标类型","targetFixture":"图书馆样例","targetLoopback":"已授权测试地址","targetLocalHtml":"已授权本地 HTML","advancedTask":"高级 · 只读","advancedTaskHint":"浏览器预算和模型路由由 Host 配置。本工作台不会接收密钥或修改这些设置。","startExplore":"开始探索","startDesign":"分析并生成用例","collapsePages":"展开或收起页面列表","showPageDetails":"查看页面详情","startWork":"开始任务","taskAutomationHistory":"已有自动化任务","taskAutomationHistoryHint":"查看已保存的用例执行记录。","taskVisualHistory":"已有视觉任务","taskVisualHistoryHint":"打开已完成的页面任务，选择截图对比。","newAutomationTask":"创建自动化任务","createExploreTask":"保存探索任务","createDesignTask":"保存设计任务","targetFixtureHint":"使用内置图书馆样例。","targetHtmlHint":"使用 Host 已登记的本地 HTML，例如 html://review-site/catalog.html。","targetLoopbackHint":"使用 Host 已授权的回环测试地址，例如 http://127.0.0.1:5071/catalog.html。","taskResultsPending":"运行完成后显示可用结果。","explorerVisited":"已访问","explorerFilter":"按访问状态筛选","showPages":"展开页面列表","hidePageDetails":"收起详情","explorerCaptureTimeUnavailable":"采集时间未记录","explorerControlsActions":"控件与交互","explorerControls":"控件","explorerControlDisabled":"已禁用","explorerControlsEmpty":"此状态没有可显示的控件记录。","explorerNetworkUnavailable":"此运行未采集网络日志。","explorerDomUnavailable":"此状态没有 DOM 证据。","designPointList":"测试点","designConfirmations":"待确认问题","reportScope":"结论与未覆盖范围","reportEvidence":"可用截图证据","reportText":"查看原始 Markdown","reportUncovered":"未覆盖","reportRequirementHint":"本任务没有页面目标，需求验证保持未验证。","taskResultsUnavailable":"任务已结束，未发布结果。"},"en":{"title":"UI Testing","description":"Read-only workbench preview. Browser and test execution are not available in this build.","loading":"Checking the Host…","ready":"Host connected. Execution is disabled.","forbidden":"This caller or profile is not allowed to read the workbench status.","unavailable":"The Host status is unavailable. Reopen the panel to try again.","workflowDescription":"Create and inspect runs against the built-in library fixture or a Host-configured target, or design tests from requirements alone. Creating a run does not start it; leaving this panel does not cancel it.","workflowLoading":"Waiting for the Host…","workflowForbidden":"You do not have permission to perform this operation.","workflowInvalid":"The Host did not accept the input. Check the entered values.","workflowInvalidState":"This action is not available for the current run status.","workflowNotFound":"This project, run, or asset was not found.","workflowNotReady":"Results are not ready. Check the run status and try again.","workflowCleanup":"Browser cleanup is unconfirmed. The Host may block new runs until cleanup is resolved.","workflowUnavailable":"The Host could not complete this request. Refresh the status or reopen the panel to try again.","workflowActiveRun":"Another run is active. Wait for it to finish or cancel it before starting a run.","workflowAborted":"The request was cancelled.","projects":"Projects","project":"Selected project","projectName":"New project name","createProject":"Create project","noProjects":"No projects yet. Create one to continue.","runs":"Runs","run":"Selected run","createRun":"Create run","noRuns":"No runs for this project yet.","mode":"Run mode","mode-explorer-only":"Explorer only","mode-discovery":"Discovery","mode-requirement":"Requirement","mode-hybrid":"Hybrid","targetUrl":"Target URL","requirementsText":"Requirements text","requirementsHint":"Paste optional requirements as text (up to 64 KiB). Use one requirement per line; no file paths are needed.","requirementsOnlyHint":"Leave the target blank and enter requirements to design tests without opening a browser. Enter a permitted target to also observe pages.","requirementsOnlyTextHint":"Requirements are required when the target is blank. Paste text (up to 64 KiB), one requirement per line; do not enter a file path.","browserRestartHint":"Pausing stops exploration and cleans up the browser. Resume restarts from the entry URL, not from a checkpoint.","requirementsRestartHint":"Pausing stops this attempt. Resume processes the requirements again from the beginning, not from a checkpoint.","mode-automation":"Automation","targetScopeHint":"Use fixture://library/ or an exact target configured on the Host, such as http://127.0.0.1:5071/catalog.html or html://review-site/catalog.html. The Host decides which targets are allowed.","automationReview":"Review a fixture automation case","automationReviewHint":"Read the steps and assertions before approving. This creates a run for the built-in library fixture only. Use Start run separately to execute it.","automationCase":"Fixture case","case-library-navigation":"Library navigation — positive control","case-library-navigation-negative":"Library navigation — negative control","automationPositive":"This case is expected to pass on the unchanged library fixture.","automationNegative":"The final assertion in this negative control is intentionally expected to fail on the unchanged fixture.","automationReviewOpen":"Open the built-in library fixture at /.","automationReviewTitle":"Before the action: the page title must equal “Community Library”.","automationReviewHidden":"Before the action: the captured page text must not contain “a: Help desk”.","automationReviewAction":"Expand the native menu labeled “More navigation”.","automationReviewAfterPositive":"After the action: the captured page text must match the check “contains a: Help desk”.","automationReviewAfterNegative":"After the action: the captured page text must match the check “contains a: Archives desk”.","automationApprove":"Approve and create automation run","automationResults":"Automation results","automationPassed":"Automation passed","automationFailed":"Automation failed","automationUnknown":"Verdict unavailable","automationStep":"Step","automationVersion":"Version","automationProductDifference":"Product difference","automationEnvironment":"Environment failure","automationLocator":"Action target failure","automationDesign":"Case design error","automationMismatch":"Assertion mismatch","automationTargetUnresolved":"Action target not found","automationObservationFailed":"Could not observe the page","automationInvalidObservation":"The observation was invalid","automationLeaseFailed":"Could not acquire the browser","automationCaptureFailed":"Could not capture evidence","automationCommitFailed":"Could not save evidence","assertionPassed":"Passed","assertionFailed":"Failed","assertionNotRun":"Not run","assertionBefore":"Before action","assertionAfter":"After action","assertionTitle":"Page title","assertionDom":"Captured page text","assertionEquals":"Equals","assertionContains":"Contains","assertionNotContains":"Does not contain","assertionEvidence":"Open assertion evidence","savedRunTarget":"Saved target","requirementsOnlyTarget":"Requirements only · no browser","unknownRunTarget":"Target unavailable","aiPreflight":"If the Host has enabled model-assisted design, limited excerpts from requirements and page observations may be sent to the configured model provider. Do not use sensitive inputs.","runBrowserCacheMissing":"The verified Chromium cache is missing. Ask the Host administrator to provision the pinned browser runtime before starting a new run.","runBrowserPlatform":"This is not a supported platform for the pinned browser runtime. Use macOS on Apple silicon for browser runs, or choose requirements only.","runBrowserVerification":"The pinned Chromium runtime did not pass verification. Ask the Host administrator to check the configured cache, revision, and integrity before starting a new run.","runPlaywrightMissing":"The bundled Playwright Core runtime is missing. Ask the Host administrator to verify the installed bundle before starting a new run.","runPlaywrightVerification":"The bundled Playwright Core runtime did not pass verification. Ask the Host administrator to verify the installed bundle before starting a new run.","runFailureGeneric":"Review the Host configuration and target before creating a new run. If the issue persists, ask the Host administrator before you run again.","captureOrdinal":"Capture","runStatus":"Run status","run-created":"Created · ready to start","run-running":"Running","run-pausing":"Pausing · waiting for cleanup","run-paused":"Paused","run-cancelling":"Cancelling · waiting for cleanup","run-cancelled":"Cancelled","run-completed":"Completed","run-failed":"Failed","run-cleanup-unconfirmed":"Cleanup unconfirmed","startRun":"Start run","pauseRun":"Pause run","resumeRun":"Resume run","cancelRun":"Cancel run","refreshStatus":"Refresh status","pages":"Page states","pageGraph":"Page graph","graphPartial":"Partial exploration · some areas were not explored.","graphObserved":"Exploration recorded · limited to the observed scope.","graphUnobserved":"No browser was opened. Pages, actions, and evidence were not observed or verified.","navigation":"Navigation","actions":"Observed actions","unexplored":"Unexplored","pageDetail":"Page details","none":"None recorded.","coverage":"Requirement coverage","coverageNotApplicable":"Not applicable · no requirements to measure.","mapped":"Mapped","verified":"Verified","conform":"Conforming","difference":"Different from requirement","unverified":"Unverified","requirementMappings":"Requirement mappings","design":"Candidate test cases","designCaution":"Candidate designs are not test execution results.","designExplorerOnly":"Explorer-only runs do not generate test designs.","confirmationPending":"Expected behavior needs confirmation.","expectationProvided":"Expectation supplied in requirements.","aiDesign":"AI-assisted test design","aiGenerated":"AI suggestions generated.","aiUnavailable":"AI suggestions are unavailable. Existing test designs are shown above.","aiFailed":"AI suggestions could not be generated. Existing test designs are shown above.","aiDesignCaution":"These proposals need human review. They do not confirm requirements or report execution results.","aiAnalyst":"Analyst notes","aiReviewer":"Reviewer questions","testPreconditions":"Preconditions","proposedExpectedResult":"Proposed expected result","designSources":"Sources","sourceRequirement":"Requirement","sourceLine":"Line","sourceObservation":"Observation","evidence":"Evidence","invalidEvidence":"This evidence is not a supported preview.","previewTruncated":"The preview is shortened. Download the evidence to read the full text.","screenshotAlt":"Screenshot of the selected page state","downloadEvidence":"Download evidence","visualTitle":"Visual baselines","visualHint":"Save this screenshot as a pending baseline. Review the image and explicitly confirm the version before using it for comparison.","visualVersionHistory":"Baseline version history","visualVersion":"Version","visualPending":"Pending review","visualApproved":"Approved","visualEmpty":"No baselines saved for this project.","visualCreate":"Save pending baseline","visualConfirm":"Confirm selected baseline","visualCompare":"Compare with selected baseline","visualPreviewBaseline":"Preview baseline","visualPreviewCurrent":"Preview current screenshot","visualPreviewDiff":"Preview difference","visualMatch":"Matches the baseline","visualDifferent":"Differs from the baseline","visualUnapproved":"The selected baseline has not been approved.","visualIncompatible":"Not comparable with the selected baseline.","visualChangedPixels":"Changed pixels","visualBounds":"Changed area","visualDimensions":"The screenshot dimensions differ.","visualStateId":"Page state","visualViewport":"Viewport","visualFixtureVersion":"Fixture version","visualBrowserVersion":"Browser version","visualFontVersion":"Font version","visualMasks":"Masks","report":"Run report","prepareReport":"Prepare report","downloadReport":"Download report","backToTasks":"Back to tasks","newTask":"New task","createTask":"Create task","closeTaskDrawer":"Close","projectAdd":"New project","projectCancel":"Cancel","recentTasks":"Recent tasks","taskHomeDescription":"Explore an approved site, design tests from requirements, or reopen a saved task.","taskDrawerHint":"Creating a task saves it without starting it.","taskFilters":"Filter tasks","taskFilterAll":"All","taskFilterAutomation":"Automation","taskFilterVisual":"Visual","taskVisualHint":"Open a completed browser task to check its captures and baselines.","taskNoMatches":"No tasks match this filter.","taskEmpty":"No tasks yet. Create one to get started.","taskModeUnknown":"Unknown mode","taskMode":"Task mode","mode-requirements-only":"Requirements only","taskModeRequirementBrowser":"Requirements + browser","taskModeExplorerHint":"Capture page evidence without generating test designs.","taskModeRequirementsOnlyHint":"Design tests from pasted requirements without opening a browser.","taskModeDiscoveryHint":"Explore approved pages and propose cases without requirements.","taskModeRequirementBrowserHint":"Use requirements to guide checks against the observed pages.","taskModeHybridHint":"Combine partial requirements with new observations.","taskModeAutomationHint":"Review a built-in case and assertions before creating a task.","taskRequirementsRequired":"Paste requirements as text, one per line (up to 64 KiB). File paths and uploads are not supported.","taskInvalidTarget":"Enter a supported target, without surrounding spaces.","taskNavigation":"Task sections","tab-explore":"Explore","tab-requirements":"Requirements","tab-cases":"Test points & cases","tab-automation":"Automation","tab-visual":"Visual comparison","tab-report":"Report","tabNoDesign":"This task mode does not generate requirements analysis or test designs.","tabNoAutomation":"This task is not an automation execution. Review a built-in case to create one.","tabNoVisual":"This task has no capture that can be compared visually.","explorerSearch":"Search URLs or states","explorerObserved":"Observed","explorerDiscovered":"Discovered only","explorerNoMatches":"No URLs or states match this search.","explorerCapture":"Captured screenshot","explorerNotLive":"Captured evidence · not a live page","explorerEvidencePreview":"Evidence preview","explorerRelationships":"Relationships","explorerNoScreenshot":"No screenshot was captured for this state.","explorerIncoming":"Incoming links","explorerOutgoing":"Outgoing links","explorerDiagnostics":"Diagnostics","explorerStateHash":"State hash","explorerBudget":"Exploration limits","explorerPageLimit":"Pages","explorerStateLimit":"States","explorerActionLimit":"Actions","explorerTimeLimit":"Time (ms)","explorerOutOfScope":"Outside approved scope","explorerUnapprovedPath":"Path not approved","explorerNotObserved":"Not observed","explorerPageLimitReached":"Page limit reached","explorerStateLimitReached":"State limit reached","explorerActionLimitReached":"Action limit reached","explorerTimeLimitReached":"Time limit reached","designNoResults":"No design results were returned.","designCoverageBasis":"Mapped means an observed path. Verified means a difference or match backed by captured DOM. Only structured rules count.","designRequirement":"Requirement","designMapping":"Mapping","designObservationResult":"Observation result","designUnmapped":"Not mapped","designPathNotObserved":"Path not observed","designDomMissing":"DOM not captured","designDomIncomplete":"Some DOM captures are missing","designDomFailed":"Captured DOM differs","designDomMatched":"Captured DOM matches","designRequirementDiagnostics":"Source diagnostics","designInvalidRequirement":"Not a structured requirement","designDuplicateRequirement":"Duplicate requirement ID","designRawSource":"Source text","designRequirementRule":"Requirement rule","designLinkedEvidence":"Linked evidence","designEvidenceLimited":"The source bounds the visible evidence references.","designPathname":"Path","designObservedCaptures":"Observed captures","designCaseSource":"Source","designCaseFilter":"Filter by source","designCaseSearch":"Search test points and cases","designCaseAll":"All sources","designCaseTemplate":"Template","designCaseModel":"Model","designCaseTitle":"Case","designCaseStatus":"Status","designCaseCandidate":"Candidate · not approved","designNoCases":"No cases were generated.","designNoCaseMatches":"No cases match the filters.","designTestSteps":"Test steps","designExpectedResult":"Expected result","retryView":"Retry","taskExploreNow":"Explore pages","taskDesignNow":"Analyze requirements","targetKind":"Target type","targetFixture":"Library fixture","targetLoopback":"Approved test address","targetLocalHtml":"Approved local HTML","advancedTask":"Advanced · read only","advancedTaskHint":"The Host configures browser limits and the model route. This workbench does not accept credentials or change those settings.","startExplore":"Start exploration","startDesign":"Analyze and generate design","collapsePages":"Show or hide pages","showPageDetails":"Show page details","startWork":"Start work","taskAutomationHistory":"Automation history","taskAutomationHistoryHint":"Open saved case executions.","taskVisualHistory":"Visual comparison history","taskVisualHistoryHint":"Open a completed page task and select a capture.","newAutomationTask":"New automation task","createExploreTask":"Save exploration task","createDesignTask":"Save design task","targetFixtureHint":"Use the bundled library fixture.","targetHtmlHint":"Use registered local HTML, e.g. html://review-site/catalog.html.","targetLoopbackHint":"Use an authorized loopback test address, e.g. http://127.0.0.1:5071/catalog.html.","taskResultsPending":"Available results appear after the run completes.","explorerVisited":"Visited","explorerFilter":"Filter by visit status","showPages":"Show page list","hidePageDetails":"Hide details","explorerCaptureTimeUnavailable":"Capture time unavailable","explorerControlsActions":"Controls and interactions","explorerControls":"Controls","explorerControlDisabled":"Disabled","explorerControlsEmpty":"No control records for this state.","explorerNetworkUnavailable":"Network logs were not collected for this run.","explorerDomUnavailable":"No DOM evidence for this state.","designPointList":"Test points","designConfirmations":"Open questions","reportScope":"Outcome and uncovered scope","reportEvidence":"Available capture evidence","reportText":"Read raw Markdown","reportUncovered":"Uncovered","reportRequirementHint":"No page target was supplied. Requirements remain unverified.","taskResultsUnavailable":"This run ended without published results."}},parseOverview,{package:'dsh-ui-testing-workflow',descriptors:[workflow]},".uit-workbench {\n  --uit-ink: var(--dsw-alias-text-1, CanvasText);\n  --uit-muted: color-mix(in srgb, var(--uit-ink) 66%, var(--uit-surface));\n  --uit-line: color-mix(in srgb, var(--uit-ink) 15%, var(--uit-surface));\n  --uit-surface: var(--dsw-alias-bg-layer-1, Canvas);\n  --uit-tint: color-mix(in srgb, var(--uit-ink) 3%, var(--uit-surface));\n  --uit-accent: var(--dsw-alias-brand-6, #3558be);\n  --uit-accent-wash: color-mix(in srgb, var(--uit-accent) 9%, var(--uit-surface));\n  --uit-danger: var(--dsw-alias-error-6, #a9233d);\n  --uit-gutter: clamp(16px, 3%, 32px);\n  container: uit / inline-size;\n  width: 100%;\n  min-width: 0;\n  padding: 24px var(--uit-gutter) 36px;\n  padding-inline-start: max(var(--uit-gutter), var(--dsh-frame-leading-clearance, 0px));\n  color: var(--uit-ink);\n  font-size: 14px;\n  line-height: 1.55;\n  overflow-wrap: anywhere;\n  box-sizing: border-box;\n}\n\n.uit-workbench *, .uit-workbench *::before, .uit-workbench *::after { box-sizing: border-box; min-width: 0; }\n.uit-workbench h1, .uit-workbench h2, .uit-workbench h3, .uit-workbench h4, .uit-workbench h5 {\n  margin: 0;\n  font-weight: 620;\n  line-height: 1.35;\n}\n.uit-workbench h1 { font-size: 26px; letter-spacing: -.035em; }\n.uit-workbench h2 { font-size: 18px; }\n.uit-workbench h3 { font-size: 16px; }\n.uit-workbench h4, .uit-workbench h5 { font-size: 14px; }\n.uit-workbench p { margin: 5px 0 10px; }\n.uit-workbench small, .uit-workbench .uit-muted, .uit-workbench time { color: var(--uit-muted); font-size: 12px; }\n.uit-workbench code, .uit-workbench pre { overflow-wrap: anywhere; white-space: pre-wrap; }\n.uit-workbench :focus-visible { outline: 2px solid var(--uit-accent); outline-offset: 2px; }\n.uit-workbench :is(button, input, select, textarea) {\n  max-width: 100%;\n  min-height: 34px;\n  padding: 5px 10px;\n  border: 1px solid var(--uit-line);\n  border-radius: 6px;\n  background: var(--uit-surface);\n  color: inherit;\n  font: inherit;\n}\n.uit-workbench :is(button, summary) { cursor: pointer; }\n.uit-workbench button:disabled { opacity: .57; cursor: not-allowed; }\n.uit-workbench button:hover:not(:disabled) { background: var(--uit-tint); }\n.uit-workbench button[aria-pressed=true] { background: var(--uit-accent-wash); border-color: var(--uit-accent); }\n.uit-workbench .uit-button-primary { background: var(--uit-accent); color: white; border-color: transparent; font-weight: 600; }\n.uit-workbench .uit-button-primary:hover:not(:disabled) { background: color-mix(in srgb, var(--uit-accent) 84%, black); }\n.uit-workbench .uit-button-quiet { border-color: transparent; color: var(--uit-muted); }\n.uit-workbench .uit-button-danger { color: var(--uit-danger); }\n.uit-workbench textarea { resize: vertical; width: 100%; min-height: 94px; }\n.uit-workbench a { color: var(--uit-accent); text-underline-offset: 3px; }\n.uit-field { display: grid; gap: 4px; }\n.uit-field > span { font-weight: 550; }\n.uit-disclosure { border-top: 1px solid var(--uit-line); padding-block: 9px; }\n.uit-feedback { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }\n.uit-feedback p[role=alert] { color: var(--uit-danger); }\n.uit-status {\n  display: inline-block;\n  width: fit-content;\n  max-width: 100%;\n  padding: 2px 8px;\n  border-radius: 5px;\n  background: var(--uit-tint);\n  color: var(--uit-ink);\n  font-size: 12px;\n  font-weight: 550;\n}\n.uit-status:is([data-status=running], [data-status=visited]) { background: var(--uit-accent-wash); }\n.uit-status:is([data-status=failed], [data-status=cleanup-unconfirmed]) { color: var(--uit-danger); }\n\n.uit-home { max-width: 1080px; margin-inline: auto; display: grid; gap: 27px; }\n.uit-project-bar, .uit-section-bar, .uit-drawer-heading {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 10px 16px;\n}\n.uit-project-bar { padding-block-end: 17px; border-bottom: 1px solid var(--uit-line); }\n.uit-project-bar h1 { margin-bottom: 8px; }\n.uit-project-selector, .uit-project-create, .uit-task-filters, .uit-run-actions, .uit-breadcrumb, .uit-explorer-main-toolbar, .uit-design-toolbar {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px 8px;\n}\n.uit-project-create { align-items: end; }\n.uit-project-selector select { min-width: min(178px, 100%); }\n.uit-home-start h2 { margin-bottom: 11px; }\n.uit-shortcuts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border: 1px solid var(--uit-line); border-radius: 8px; }\n.uit-workbench .uit-shortcut {\n  display: grid;\n  grid-template-columns: 26px minmax(0, 1fr) 14px;\n  align-items: center;\n  gap: 10px;\n  border: 0;\n  border-radius: 0;\n  padding: 11px 13px;\n  text-align: start;\n  background: transparent;\n}\n.uit-shortcut:nth-child(odd) { border-inline-end: 1px solid var(--uit-line); }\n.uit-shortcut:nth-child(n+3) { border-block-start: 1px solid var(--uit-line); }\n.uit-shortcut small { display: block; margin-top: 1px; }\n.uit-shortcut-icon { display: grid; place-items: center; height: 26px; border-radius: 5px; background: var(--uit-accent-wash); color: var(--uit-accent); font-size: 16px; }\n.uit-shortcut-arrow, .uit-task-arrow { color: var(--uit-muted); text-align: end; }\n.uit-home-history > .uit-section-bar { margin-bottom: 9px; }\n.uit-task-filters button { min-height: 30px; font-size: 12px; }\n.uit-task-list { list-style: none; padding: 0; margin: 0; border-top: 1px solid var(--uit-line); }\n.uit-workbench .uit-task-row {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) minmax(98px, auto) minmax(108px, auto) 14px;\n  align-items: center;\n  gap: 8px 14px;\n  width: 100%;\n  text-align: start;\n  padding: 9px 4px;\n  border: 0;\n  border-bottom: 1px solid var(--uit-line);\n  border-radius: 0;\n}\n.uit-task-main { display: grid; gap: 2px; }\n.uit-empty { padding: 16px; border: 1px dashed var(--uit-line); border-radius: 7px; color: var(--uit-muted); }\n\n.uit-workbench dialog.uit-task-drawer {\n  position: fixed;\n  inset-block: 0;\n  inset-inline: auto 0;\n  margin: 0;\n  width: min(490px, 100%);\n  max-width: 100%;\n  height: 100dvh;\n  max-height: 100%;\n  padding: 0;\n  border: 0;\n  border-inline-start: 1px solid var(--uit-line);\n  overflow: hidden;\n  background: var(--uit-surface);\n  color: var(--uit-ink);\n}\n.uit-task-drawer[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }\n.uit-task-drawer::backdrop { background: rgb(20 23 35 / 25%); }\n.uit-drawer-heading, .uit-drawer-actions { padding: 14px 18px; }\n.uit-drawer-heading { border-block-end: 1px solid var(--uit-line); }\n.uit-drawer-content { display: grid; align-content: start; gap: 16px; overflow: auto; padding: 14px 18px; scroll-padding-block: 14px; }\n.uit-task-form, .uit-automation-review { display: grid; gap: 9px; }\n.uit-drawer-actions { display: grid; gap: 4px; justify-items: end; border-block-start: 1px solid var(--uit-line); }\n.uit-drawer-actions > button { min-height: 38px; }\n.uit-mode-options { display: grid; gap: 4px; border: 0; padding: 0; margin: 0; }\n.uit-mode-options legend { font-weight: 620; margin-bottom: 5px; }\n.uit-mode-option { display: flex; align-items: flex-start; gap: 8px; padding: 5px 8px; border: 1px solid transparent; border-radius: 6px; cursor: pointer; }\n.uit-mode-option[data-selected=true] { border-color: var(--uit-line); background: var(--uit-accent-wash); }\n.uit-workbench .uit-mode-option input { min-height: 0; padding: 0; margin-top: 4px; accent-color: var(--uit-accent); flex-shrink: 0; }\n.uit-mode-description { display: block; }\n\n.uit-run { display: grid; gap: 13px; }\n.uit-run-top { display: grid; gap: 8px; }\n.uit-run-top p { margin-block: 2px; }\n.uit-tabs { display: flex; flex-wrap: wrap; gap: 3px; border-bottom: 1px solid var(--uit-line); }\n.uit-workbench .uit-tabs button { border: 0; border-radius: 0; border-bottom: 2px solid transparent; background: transparent; }\n.uit-workbench .uit-tabs button[aria-selected=true] { color: var(--uit-accent); border-bottom-color: currentColor; font-weight: 620; }\n.uit-run-panel { padding-block: 12px; }\n.uit-run-panel[hidden] { display: none; }\n.uit-report-body { max-height: 450px; overflow: auto; padding: 12px; background: var(--uit-tint); border: 1px solid var(--uit-line); border-radius: 6px; }\n\n.uit-explorer {\n  position: relative;\n  display: grid;\n  grid-template-columns: minmax(156px, 1.05fr) minmax(0, 2.65fr) minmax(158px, 1.12fr);\n  gap: 12px;\n  align-items: start;\n}\n.uit-explorer-tree, .uit-explorer-detail { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--uit-line); border-radius: 7px; }\n.uit-explorer-main { display: grid; gap: 9px; }\n.uit-explorer-outcome { padding: 6px 8px; border-inline-start: 2px solid var(--uit-line); background: var(--uit-tint); font-size: 12px; }\n.uit-explorer-outcome[data-status=partial] { border-inline-start-color: #aa7b29; }\n.uit-explorer ul, .uit-explorer ol { padding-inline-start: 18px; }\n.uit-explorer-main img { display: block; margin-inline: auto; max-width: 100%; max-height: 52vh; object-fit: contain; }\n.uit-explorer-tree :is(input, select), .uit-explorer-tree-state { width: 100%; }\n.uit-workbench .uit-explorer-tree-state { text-align: start; background: transparent; border-color: transparent; font-size: 12px; }\n.uit-explorer-tree-groups, .uit-explorer-tree-states { list-style: none; padding: 0 !important; margin: 0; }\n.uit-explorer-tree-groups { max-height: 53vh; overflow: auto; padding-inline: 2px !important; }\n.uit-explorer-tree-group { border-top: 1px solid var(--uit-line); padding-block: 5px; }\n.uit-explorer-tree-url { display: grid; gap: 3px; margin-bottom: 4px; font-size: 12px; }\n.uit-explorer-detail-meta { margin: 0; }\n.uit-explorer-detail-meta dt { color: var(--uit-muted); font-size: 12px; }\n.uit-explorer-detail-meta dd { margin: 0 0 7px; }\n.uit-explorer-detail-artifacts button { padding: 3px 5px; min-height: 28px; font-size: 12px; text-align: start; }\n.uit-explorer-preview-link { display: inline-block; margin-top: 7px; }\n.uit-explorer-main-preview { padding: 10px; border: 1px solid var(--uit-line); border-radius: 7px; background: var(--uit-tint); }\n.uit-capture-meta { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-block: 4px 9px; }\n.uit-explorer-compact { display: none; }\n\n.uit-design { display: grid; gap: 12px; }\n.uit-design-split { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 12px; align-items: start; }\n.uit-design-table-wrap { max-width: 100%; max-height: 56vh; overflow: auto; }\n.uit-workbench table { border-collapse: collapse; width: 100%; font-size: 13px; }\n.uit-workbench :is(th, td) { padding: 6px 8px; border-bottom: 1px solid var(--uit-line); text-align: start; vertical-align: top; }\n.uit-workbench th { color: var(--uit-muted); font-weight: 600; }\n.uit-workbench thead th { position: sticky; top: 0; background: var(--uit-surface); }\n.uit-workbench .uit-design-choice { text-align: start; padding: 4px 6px; min-height: 28px; }\n.uit-design-detail { padding: 12px; border: 1px solid var(--uit-line); border-radius: 7px; background: var(--uit-tint); }\n.uit-design-meta { display: grid; gap: 6px; }\n.uit-design-meta > div { display: grid; grid-template-columns: minmax(74px, 1fr) minmax(0, 2.8fr); gap: 8px; }\n.uit-design-meta dt { color: var(--uit-muted); }\n.uit-design-meta dd { margin: 0; white-space: pre-wrap; }\n.uit-design-coverage { display: flex; flex-wrap: wrap; gap: 5px 13px; list-style: none; padding: 0; }\n.uit-visual-images { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(165px, 100%), 1fr)); gap: 10px; }\n.uit-visual-image { margin: 0; padding: 8px; border: 1px solid var(--uit-line); border-radius: 6px; }\n.uit-visual-image figcaption { font-weight: 600; margin-bottom: 6px; }\n.uit-visual-image img { display: block; }\n\n@container uit (max-width: 870px) {\n  .uit-explorer { grid-template-columns: minmax(150px, 1fr) minmax(0, 3fr); }\n  .uit-explorer-compact { display: flex; flex-wrap: wrap; gap: 7px; grid-column: 1 / -1; }\n  .uit-explorer-compact button:first-child, .uit-explorer[data-detail-open=false] .uit-explorer-detail { display: none; }\n  .uit-explorer-detail { position: absolute; z-index: 2; inset-block-start: 42px; inset-inline-end: 0; width: min(340px, 100%); max-height: 64vh; overflow: auto; background: var(--uit-surface); }\n}\n@container uit (max-width: 645px) {\n  .uit-design-split { grid-template-columns: minmax(0, 1fr); }\n  .uit-design-table-wrap { max-height: 38vh; }\n  .uit-workbench .uit-task-row { grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; }\n  .uit-task-arrow { display: none; }\n}\n@container uit (max-width: 510px) {\n  .uit-explorer { grid-template-columns: minmax(0, 1fr); }\n  .uit-explorer-compact button:first-child { display: inline-block; }\n  .uit-explorer[data-tree-open=false] .uit-explorer-tree { display: none; }\n  .uit-explorer-tree-groups { max-height: 200px; }\n  .uit-shortcuts { grid-template-columns: minmax(0, 1fr); }\n  .uit-workbench .uit-shortcut { border-inline-end: 0; }\n  .uit-shortcut + .uit-shortcut { border-block-start: 1px solid var(--uit-line); }\n}\n");
}});

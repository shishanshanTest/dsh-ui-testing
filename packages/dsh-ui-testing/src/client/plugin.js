export function createClientPlugin(React, remoteContribution, dictionaries, parseOverview, workflowContribution, workbenchCss = '') {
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


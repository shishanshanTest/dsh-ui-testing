const OPERATION_MS = 10_000;
const CLOSE_MS = 5_000;
const MAX_URL = 4096;
const MAX_HTML = 256 * 1024;
const MAX_PAGES = 100;
const MAX_ARIA = 32 * 1024;
const FIXTURE_HEADERS = Object.freeze({
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox",
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
});

function copyFixturePages(fixturePages) {
  if (!(fixturePages instanceof Map) || fixturePages.size < 1 || fixturePages.size > MAX_PAGES) {
    throw new TypeError('Expected a nonempty bounded map of exact fixture URLs to HTML');
  }
  const copied = new Map();
  let origin;
  for (const [key, html] of fixturePages) {
    const parsed = typeof key === 'string' && key.length <= MAX_URL && !/[#\s\u0000-\u001f\u007f]/u.test(key) ? URL.parse(key) : null;
    if (!parsed || parsed.href !== key || parsed.protocol !== 'http:' ||
        !['127.0.0.1', '[::1]'].includes(parsed.hostname) || !parsed.port || Number(parsed.port) === 0 ||
        parsed.username || parsed.password || (origin !== undefined && parsed.origin !== origin)) {
      throw new TypeError('Fixture URLs must be canonical HTTP URLs on one explicit numeric loopback origin');
    }
    if (typeof html !== 'string' || Buffer.byteLength(html) > MAX_HTML) throw new TypeError('Fixture HTML must be a bounded string');
    origin = parsed.origin;
    copied.set(key, html);
  }
  return copied;
}

// This races the wait, not Playwright itself. Every subsequent step checks the signal
// before dispatch, and an interrupted observation permanently retires that session.
function waitFor(task, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    const finish = next => value => {
      signal.removeEventListener('abort', abort);
      next(value);
    };
    task.then(finish(resolve), finish(reject));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

async function step(signal, operation) {
  signal.throwIfAborted();
  const value = await waitFor(Promise.resolve().then(() => {
    signal.throwIfAborted();
    return operation();
  }), signal);
  signal.throwIfAborted();
  return value;
}

async function stopServer(server, child, signal, allowOwnedFallback = false) {
  // In Playwright 1.59.1 this owned API can fall back to an internal kill.
  // The source-only mock seam is not sufficient to authorize real execution.
  await step(signal, () => server.close());
  // A terminal code or cooperative SIGTERM proves the direct child exited;
  // a force kill, `killed`, or an RPC disconnect cannot confirm cleanup.
  if (!(child?.signalCode === 'SIGTERM' || (allowOwnedFallback && child?.signalCode === 'SIGKILL') || (Number.isInteger(child?.exitCode) && child.signalCode == null))) {
    throw new Error('Chromium process exit was not confirmed');
  }
  return { confirmed: true };
}

// Executed only by Playwright against our static synthetic page. This clears rendered
// field state for evidence (ARIA snapshots otherwise include .value); no events,
// test actions, caller-provided code, or backing-store writes are involved.
function describeFixture(site = false) {
  const text = value => (value ?? '').slice(0, 1024).replace(/\s+/g, ' ').trim().slice(0, 240);
  const outline = [];
  const controls = [];
  const hrefs = [];
  const fields = 'input,textarea,select,output,[contenteditable],[role]';
  for (const el of document.querySelectorAll(fields)) {
    const tag = el.localName;
    const role = el.getAttribute('role');
    el.removeAttribute('aria-valuetext');
    el.removeAttribute('aria-valuenow');
    if (tag === 'input') {
      el.removeAttribute('value');
      el.value = '';
    } else if (tag === 'select') {
      el.selectedIndex = -1;
    } else if (tag === 'textarea') {
      el.textContent = '';
      el.value = '';
    } else if (tag === 'output' || el.hasAttribute('contenteditable') || ['textbox', 'searchbox', 'spinbutton'].includes(role)) {
      el.textContent = '';
    }
  }
  for (const el of document.querySelectorAll('main,header,footer,nav,aside,article,section,h1,h2,h3,h4,h5,h6,form,label,button,input,textarea,select,a[href],[role]')) {
    const tag = el.localName;
    if (site && !el.checkVisibility({ visibilityProperty: true })) continue;
    if (site) {
      // Chromium can return layout rectangles for descendants of closed details
      // even though their disclosure content is not rendered.
      let hiddenDisclosure = false;
      for (let details = el.closest('details:not([open])'); details; details = details.parentElement?.closest('details:not([open])')) {
        const summary = Array.from(details.children).find(child => child.localName === 'summary');
        if (el !== details && !summary?.contains(el)) { hiddenDisclosure = true; break; }
      }
      if (hiddenDisclosure) continue;
    }
    if (el.hidden || el.getAttribute('aria-hidden') === 'true' || (tag === 'input' && el.type === 'hidden')) continue;
    const role = text(el.getAttribute('role'));
    const labelledBy = text(el.getAttribute('aria-labelledby')).split(' ').slice(0, 8)
      .map(id => id ? text(document.getElementById(id)?.textContent) : '').join(' ');
    const label = text(labelledBy) || text(el.getAttribute('aria-label')) || text(el.labels?.[0]?.textContent) ||
      (['a', 'button'].includes(tag) ? text(el.textContent) : text(el.getAttribute('title')));
    if (outline.length < 120) {
      const summary = label || (/^h[1-6]$/.test(tag) || tag === 'label' ? text(el.textContent) : '');
      outline.push(`${tag}${role ? ` [${role.slice(0, 32)}]` : ''}${summary ? `: ${summary}` : ''}`);
    }
    if (controls.length < 64 && (['button', 'input', 'select', 'textarea', 'form'].includes(tag) ||
        ['button', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'form'].includes(role))) {
      controls.push({ tag, ...(role ? { role: role.slice(0, 32) } : {}), ...(tag === 'input' ? { type: el.type } : {}),
        label, disabled: el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' });
    }
    if (tag === 'a' && hrefs.length < 256) {
      const href = el.getAttribute('href');
      if (href?.length > 0 && href.length <= 4096) hrefs.push(href);
    }
  }
  const actions = [];
  if(site) for(const el of document.querySelectorAll('details[data-b4-action],button[popovertarget][data-b4-action]')) {
    const trigger=el.localName==='details'?el.querySelector('summary'):el;
    if(trigger?.getClientRects().length) actions.push({kind:el.localName==='details'?'expand-menu':'open-popover',label:text(trigger.textContent)});
  }
  if(site) for(const h of document.querySelectorAll('h1,h2,h3')) {
    if(h.getClientRects().length && h.closest('details, [popover]')) outline.push('visible state: '+text(h.textContent));
  }
  return { title: text(document.title), dom: outline.join('\n'), controls, hrefs, actions };
}

function discoveredLinks(hrefs, here, pages) {
  const links = new Set();
  for (const href of hrefs) {
    if (/[\\\s\u0000-\u001f\u007f]|%(?![\da-f]{2})/iu.test(href)) continue;
    const target = URL.parse(href, here);
    if (!target) continue;
    target.hash = '';
    if (pages.has(target.href)) links.add(target.href);
    if (links.size === 64) break;
  }
  return [...links];
}

/** Source-only adapter; real execution requires separate persistent supervision and recovery. */
export function createPlaywrightAdapter({ chromium, fixturePages, closeTimeoutMs = CLOSE_MS, ownedFixture } = {}) {
  if (typeof chromium?.launchServer !== 'function' || typeof chromium.connect !== 'function') {
    throw new TypeError('A trusted Playwright Chromium browser type is required');
  }
  if (!Number.isInteger(closeTimeoutMs) || closeTimeoutMs < 1 || closeTimeoutMs > 60_000) throw new TypeError('Invalid adapter cleanup timeout');
  const pages = copyFixturePages(fixturePages);
  return Object.freeze({ async open({ signal } = {}) {
    let server, child, browser, context, page, permit, pending;
    let launchAttempted = false;
    let summaryAttempted = false;
    const lifetime = new AbortController();

    // Keep the actual Playwright promise even if cancellation ends the waiter.
    // Acquire handles inside that promise so partial startup can close late arrivals.
    async function run(signal, operation) {
      signal.throwIfAborted();
      const task = pending = Promise.resolve(operation());
      const settled = () => { if (pending === task) pending = undefined; };
      task.then(settled, settled);
      const value = await waitFor(task, signal);
      signal.throwIfAborted();
      return value;
    }

    async function cleanup(caller) {
      const deadline = new AbortController();
      const timer = setTimeout(() => deadline.abort(new Error('Fixture browser cleanup timed out')), closeTimeoutMs);
      const signal = caller ? AbortSignal.any([caller, deadline.signal]) : deadline.signal;
      try {
        if (pending) await waitFor(pending.catch(() => {}), signal);
        signal.throwIfAborted();
        if (ownedFixture && context) await step(signal, () => context.unrouteAll({ behavior: 'wait' }));
        let error;
        // A settled close error does not block the next owned graceful close.
        // A deadline abort does: do not queue another close behind an unsettled call.
        for (const handle of [context, browser]) {
          if (!handle) continue;
          try { await step(signal, () => handle.close()); }
          catch (cause) { signal.throwIfAborted(); error ??= cause; }
        }
        if (server) await stopServer(server, child, signal, Boolean(ownedFixture));
        else if (launchAttempted) throw new Error('Chromium startup cleanup was not confirmed');
        if (error) throw error;
        return {confirmed:true};
      } finally { clearTimeout(timer); }
    }

    try {
      const timeout = AbortSignal.timeout(OPERATION_MS);
      const startup = signal ? AbortSignal.any([signal, timeout]) : timeout;
      await run(startup, async () => {
        // No inherited secrets in the Chromium environment and no personal executable,
        // persistent user-data path, caller-controlled launch args, or chosen WS token.
        launchAttempted = true;
        server = await chromium.launchServer({ host: '127.0.0.1', headless: true, chromiumSandbox: !ownedFixture,
          env: ownedFixture?.environment ?? {}, ...(ownedFixture ? { executablePath: ownedFixture.executable, port: ownedFixture.port } : {}),
          args: ['--no-proxy-server', '--dns-prefetch-disable'], timeout: OPERATION_MS });
        child = server.process();
        if (!Number.isInteger(child?.pid) || child.pid <= 0) throw new Error('Chromium process ownership was not established');
        if (ownedFixture) {
          const endpoint = new URL(server.wsEndpoint());
          if (endpoint.protocol !== 'ws:' || endpoint.hostname !== '127.0.0.1' || Number(endpoint.port) !== ownedFixture.port) throw new Error('Owned control endpoint mismatch');
          child.once('exit', (code, signal) => ownedFixture.onExit?.({code, signal}));
        }
      });
      await run(startup, async () => { browser = await chromium.connect(server.wsEndpoint(), { timeout: OPERATION_MS }); });
      await run(startup, async () => { context = await browser.newContext({
        javaScriptEnabled: false, serviceWorkers: 'block', acceptDownloads: false,
        viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1,
      }); });
      await run(startup, () => context.route('**/*', async route => {
        const request = route.request();
        if (!permit || permit.signal.aborted || permit.url !== request.url() || request.method() !== 'GET' ||
            request.resourceType() !== 'document' || !request.isNavigationRequest() || request.redirectedFrom()) {
          return route.abort('blockedbyclient');
        }
        let frame;
        try { frame = request.frame(); } catch { return route.abort('blockedbyclient'); }
        if (frame !== page.mainFrame()) return route.abort('blockedbyclient');
        if (ownedFixture?.site) {
          if(request.method()!=='GET'||request.resourceType()!=='document'||!request.isNavigationRequest()||request.redirectedFrom())return route.abort('blockedbyclient');
          // Only one already-authorized navigation reaches the owned local fixture server.
          permit=undefined;
          const response=await fetch(request.url(),{method:'GET',headers:{'X-UI-Testing-Fixture':ownedFixture.site.token},redirect:'error',signal:AbortSignal.timeout(5_000)});
          if(response.status!==200)return route.abort('blockedbyclient');
          const body=Buffer.from(await response.arrayBuffer());
          if(body.byteLength>131072)throw new Error('Local fixture response exceeds byte limit');
          return route.fulfill({status:200,contentType:'text/html; charset=utf-8',headers:FIXTURE_HEADERS,body});
        }
        const html = pages.get(permit.url);
        permit = undefined;
        // Never continue, fall back or fetch: Playwright route handlers need not run
        // for redirected requests. No upstream server can supply a redirect here.
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: FIXTURE_HEADERS, body: html });
      }));
      await run(startup, () => context.routeWebSocket('**/*', ws => ws.close()));
      await run(startup, async () => { page = await context.newPage(); });
    } catch (cause) {
      let cleanupConfirmed = false;
      try { await cleanup(); cleanupConfirmed = true; } catch { /* unknown: lease remains reserved */ }
      const error = new Error('Could not open the fixture browser', { cause });
      if (cleanupConfirmed) error.cleanupConfirmed = true;
      throw error;
    }

    let closing;
    let observing = false;
    let state = 'active';
    function close({signal} = {}) {
      if (closing) return closing;
      state = 'draining';
      closing = Promise.resolve().then(async () => {
        try {
          // Even if the caller already lost its deadline, use the owned bounded
          // cleanup path; do not subsequently claim confirmation to that caller.
          const result = await cleanup(signal?.aborted ? undefined : signal);
          signal?.throwIfAborted();
          state = 'closed';
          return result;
        } catch (error) {
          state = 'cleanup-unconfirmed';
          throw error;
        }
      });
      lifetime.abort(new Error('Fixture browser is stopping'));
      return closing;
    }
    async function observe(url, { signal: caller, actionLimit = 0, actionTarget } = {}) {
      if (state !== 'active' || observing) throw new Error('Fixture browser is no longer available for observation');
      if (ownedFixture?.site) {
        const target=URL.parse(url);
        if(!target || target.origin!==ownedFixture.site.origin||target.href!==url||target.username||target.password||target.search||target.hash)throw new TypeError('Fixture URL outside local site');
        if(actionLimit!==0 && actionLimit!==1)throw new TypeError('Invalid local action budget');
        if(actionTarget!==undefined && (actionLimit!==1 || !['expand-menu','open-popover'].includes(actionTarget?.kind) || typeof actionTarget.label!=='string' || !actionTarget.label.trim() || actionTarget.label.length>240))throw new TypeError('Invalid fixture action target');
      } else if (!pages.has(url)) throw new TypeError('Expected an exact configured fixture URL');
      caller?.throwIfAborted();
      const signals = [lifetime.signal, AbortSignal.timeout(OPERATION_MS)];
      if (caller) signals.push(caller);
      const signal = AbortSignal.any(signals);
      observing = true;
      permit = { url, signal };
      const checkUrl = () => {
        if (page.url() !== url) throw new Error('Fixture navigation left its authorized URL');
      };
      try {
        const response = await run(signal, () => page.goto(url, { waitUntil: 'domcontentloaded', timeout: OPERATION_MS }));
        return await finishObservation(response);
      } catch (error) {
        if (state === 'active') state = 'cancelling';
        throw error;
      } finally {
        permit = undefined;
        observing = false;
      }
      async function finishObservation(response) {
        if (permit || !response || response.status() !== 200 || response.url() !== url || response.request().redirectedFrom()) {
          throw new Error('Navigation did not receive the exact synthetic fixture');
        }
        checkUrl();
        const capture = async () => {
          const { title, dom, controls, hrefs, actions } = await run(signal, () => page.evaluate(describeFixture, Boolean(ownedFixture?.site)));
          const accessibility = (await run(signal, () => page.ariaSnapshot({ mode: 'default', depth: 6, timeout: OPERATION_MS }))).slice(0, MAX_ARIA);
          const png = await run(signal, () => page.screenshot({ type: 'png', fullPage: false, timeout: OPERATION_MS }));
          checkUrl();
          return { url, title, dom, accessibility, controls, links: ownedFixture?.site ? hrefs : discoveredLinks(hrefs, url, pages), png, ...(ownedFixture?.site?{candidates:actions}:{}) };
        };
        await ownedFixture?.afterNavigation?.(signal);
        if(ownedFixture?.site) {
          const before=await capture();
          const choices=actionTarget?before.candidates.filter(x=>x.kind===actionTarget.kind&&x.label===actionTarget.label):before.candidates.slice(0,1);
          if(choices.length!==1)return before;
          const [action]=choices;
          if(!actionLimit)return {...before,actionDeferred:action.label};
          const selector=action.kind==='expand-menu'?'details[data-b4-action]:not([open]) > summary':'button[type="button"][popovertarget][data-b4-action]';
          const exact='^\\s*'+action.label.split(/\s+/).map(piece=>piece.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+')+'\\s*$';
          const trigger=page.locator(selector).filter({hasText:new RegExp(exact,'u')}).filter({visible:true});
          if(await run(signal,()=>trigger.count())!==1)return before;
          await run(signal,()=>trigger.click({timeout:OPERATION_MS}));
          const after=await capture();
          return {...after,before,actions:[action]};
        }
        if (!ownedFixture?.expandSummary) return capture();
        if (summaryAttempted) throw new Error('Fixture summary operation already attempted');
        const details = async () => run(signal, () => page.locator('details[data-ui-testing-fixture]').evaluate(el => el.open));
        if (await details() !== false) throw new Error('Fixture details must begin collapsed');
        const before = await capture();
        summaryAttempted = true;
        await run(signal, () => page.locator('details[data-ui-testing-fixture] > summary').click({ timeout: OPERATION_MS }));
        if (await details() !== true) throw new Error('Expected the native summary to expand');
        const after = await capture();
        return { ...after, before, summary: { beforeOpen:false, afterOpen:true } };
      }
    }
    return Object.freeze(Object.defineProperties({ observe, close }, {
      state: { get: () => state },
      ...(ownedFixture ? { pid: { value:child.pid }, browserVersion: { value:browser.version() } } : {}),
    }));
  } });
}

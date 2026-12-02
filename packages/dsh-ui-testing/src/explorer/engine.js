import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

const MAX_PAGES = 100;
const MAX_LINKS_PER_PAGE = 256;
const MAX_URL_LENGTH = 4096;

function loopbackUrl(value, base) {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH || /[\\\u0000-\u001f\u007f]|%(?![\da-f]{2})/i.test(value)) return;
  const text = value.trim();
  if (!text) return;
  const absolute = /^https?:\/\/[^/]/i.test(text);
  if ((!base || /^[a-z][a-z\d+.-]*:/i.test(text)) && !absolute) return;
  if (text.startsWith('///')) return;
  const url = URL.parse(text, base);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
  const { hostname } = url;
  if (hostname !== 'localhost' && hostname !== '[::1]' && !(isIP(hostname) === 4 && hostname.startsWith('127.'))) return;
  url.hash = '';
  if (url.href.length <= MAX_URL_LENGTH) return url;
}

function discoveredLinks(links, pageUrl, origin) {
  const targets = new Set();
  if (Array.isArray(links)) {
    for (let i = 0; i < Math.min(links.length, MAX_LINKS_PER_PAGE); i++) {
      const link = links[i];
      const target = loopbackUrl(typeof link === 'string' ? link : link?.href, pageUrl);
      if (target?.origin === origin) targets.add(target.href);
    }
  }
  return targets;
}

function sortedJson(value) {
  if (Array.isArray(value)) return value.map(sortedJson);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortedJson(value[key])]));
  }
  return value;
}

function normalizedState(observation, targets) {
  return {
    title: observation.title.trim().replace(/\s+/g, ' '),
    dom: observation.dom.replace(/\r\n?/g, '\n').trim(),
    accessibility: sortedJson(observation.accessibility),
    controls: sortedJson(observation.controls),
    links: [...targets].sort(),
  };
}

/**
 * Observe up to maxPages distinct URLs in breadth-first order. The engine sends no actions:
 * exact fixture enforcement (including during navigation) remains the adapter's responsibility.
 * The required `allowedUrls` exact URL list limits navigation without hiding discovered edges.
 * Each page has a stateHash and artifact references; equal states are stored once in the result.
 */
export async function explore({ manager, startUrl, signal, evidence, maxPages = 10, allowedUrls, discovery }) {
  signal?.throwIfAborted();
  const start = loopbackUrl(startUrl);
  if (!start) throw new TypeError('startUrl must be an absolute HTTP(S) loopback URL');
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_PAGES) {
    throw new RangeError(`maxPages must be an integer from 1 to ${MAX_PAGES}`);
  }
  if (typeof evidence?.writeObservation !== 'function') throw new TypeError('An evidence writer is required');

  if (discovery) return exploreSite({manager, start, signal, evidence, maxPages, discovery});
  if (!Array.isArray(allowedUrls) || allowedUrls.length > MAX_PAGES) throw new TypeError('Invalid allowedUrls');
  const allowlist = new Set();
  for (const value of allowedUrls) {
    const url = loopbackUrl(value);
    if (url?.origin !== start.origin) throw new TypeError('allowedUrls must contain same-origin loopback URLs');
    allowlist.add(url.href);
  }
  if (!allowlist.has(start.href)) throw new TypeError('startUrl must be in allowedUrls');

  const lease = await manager.acquire({ signal });
  const queue = new Set([start.href]);
  const pages = [];
  const states = new Map();
  const edges = [];
  const errors = [];
  try {
    for (const url of queue) {
      signal?.throwIfAborted();
      const observation = await lease.observe(url, { signal });
      signal?.throwIfAborted();
      if (loopbackUrl(observation?.url)?.href !== url) throw new Error('Observation returned an unexpected URL');
      const targets = discoveredLinks(observation.links, url, start.origin);
      const observations = observation.before ? [observation.before, observation] : [observation];
      for (const item of observations) {
        if (item.url !== observation.url) throw new Error('Unexpected paired observation URL');
        const artifacts = await evidence.writeObservation(item);
        signal?.throwIfAborted();
        const state = normalizedState(item, targets);
        const hash = createHash('sha256').update(JSON.stringify(state)).digest('hex');
        if (!states.has(hash)) states.set(hash, { hash, ...state });
        pages.push({ url, title: state.title, stateHash: hash, artifacts });
      }
      for (const target of targets) {
        edges.push({ from: url, to: target });
        if (queue.size < maxPages && allowlist.has(target)) queue.add(target);
      }
    }
  } catch (error) {
    errors.push(error);
  }

  const cleanupErrors = [];
  try {
    await lease.release();
  } catch (error) {
    cleanupErrors.push(error);
  }
  if (errors.length === 0 && signal?.aborted) errors.push(signal.reason);
  errors.push(...cleanupErrors);
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, 'Exploration failed and lease cleanup was not confirmed');
  const result = { pages, states: [...states.values()], edges };
  await evidence.writeResult?.(result);
  signal?.throwIfAborted();
  return result;
}

// Separate methodology, same lease, observer and evidence contract. Only a trusted local
// runner may select this discovery policy; no route list is accepted or seeded here.
async function exploreSite({manager,start,signal,evidence,maxPages,discovery}) {
  const {maxStates=12,maxActions=4,maxMs=45_000,allowedPaths}=discovery;
  const allowed = allowedPaths === undefined ? null : new Set(allowedPaths);
  if (allowed && (!Array.isArray(allowedPaths) || allowed.size > MAX_PAGES || !allowed.has(start.pathname))) {
    throw new TypeError('Discovery requires an approved start path');
  }
  for (const [n,min,max] of [[maxStates,1,100],[maxActions,0,50],[maxMs,1,120_000]]) {
    if(!Number.isSafeInteger(n)||n<min||n>max) throw new RangeError('Invalid discovery budget');
  }
  const expires=AbortSignal.timeout(maxMs);
  const operation=signal?AbortSignal.any([signal,expires]):expires;
  const pages=[], states=new Map(), actions=[], edges=[], unexplored=[];
  const queue=new Set([start.href]), seen=new Set();
  let lease, failure;
  try {
    lease=await manager.acquire({signal});
    for(const url of queue) {
      operation.throwIfAborted();
      const reason=seen.size>=maxPages?'page-limit':pages.length>=maxStates?'state-limit':null;
      if(reason){unexplored.push({url,reason});continue;}
      seen.add(url);
      const actionLimit=Number(actions.length<maxActions && pages.length+1<maxStates);
      const observed=await lease.observe(url,{signal:operation,actionLimit});
      operation.throwIfAborted();
      if(observed.url!==url)throw new Error('Unexpected site observation URL');
      const events=observed.actions??[];
      const snapshots=observed.before?[observed.before,observed]:[observed];
      if(events.length>actionLimit || pages.length+snapshots.length>maxStates)throw new Error('Runner exceeded discovery budget');
      if(observed.actionDeferred) unexplored.push({url,reason:actions.length>=maxActions?'action-limit':'state-limit',action:observed.actionDeferred});
      const taken=[];
      for(const [index,item] of snapshots.entries()) {
        if(item.url!==url)throw new Error('Unexpected paired site observation URL');
        const targets=discoveredLinks(item.links,url,start.origin);
        const state=normalizedState(item,targets);
        const hash=createHash('sha256').update(JSON.stringify(state)).digest('hex');
        if(!states.has(hash))states.set(hash,{hash,...state});
        taken.push(hash);
        const artifacts=await evidence.writeObservation(item);
        pages.push({url,title:state.title,stateHash:hash,artifacts});
        for(const href of (item.links??[]).slice(0,MAX_LINKS_PER_PAGE)) {
          if(typeof href!=='string'||href.length>MAX_URL_LENGTH)continue;
          const target=URL.parse(href,url);
          if(!target)continue;
          target.hash='';
          const local=loopbackUrl(href,url);
          if(target.origin!==start.origin || local?.href!==target.href || target.search) {
            // Store only an origin for an out-of-scope link (no userinfo/query/path secrets).
            edges.push({from:url,to:target.origin+'/',fromState:hash,kind:'discovered',reason:'out-of-scope'});
            continue;
          }
          if (allowed && !allowed.has(target.pathname)) {
            edges.push({from:url,to:target.href,fromState:hash,kind:'discovered',reason:'unapproved-path'});
            continue;
          }
          queue.add(target.href);
          edges.push({from:url,to:target.href,fromState:hash,kind:'discovered',phase:index?'after':'initial'});
        }
      }
      for(const event of events)actions.push({url,label:event.label,kind:event.kind,status:'observed',before:taken[0],after:taken.at(-1)});
    }
  }catch(error){
    // The deadline is a work budget only. The lease was intentionally acquired under
    // the caller's cancellation domain, so a time budget can return partial evidence.
    if(expires.aborted&&!signal?.aborted) {
      unexplored.push({url:null,reason:'time-limit'});
      for(const url of queue) if(!pages.some(p=>p.url===url))unexplored.push({url,reason:'time-limit'});
    } else failure=error;
  }
  try {await lease?.release();} catch(error){if(failure)throw new AggregateError([failure,error],'Exploration and cleanup failed');throw error;}
  if(failure)throw failure;
  signal?.throwIfAborted();
  const missing=new Map(unexplored.map(x=>[x.url,x.reason]));
  for(const edge of edges) {
    edge.visited=!edge.reason&&pages.some(page=>page.url===edge.to);
    if(!edge.visited)edge.reason??=missing.get(edge.to)??'not-observed';
  }
  const graph={pages,states:[...states.values()],edges,actions,unexplored,status:unexplored.length||edges.some(e=>!e.visited)?'partial':'observed-scope',budget:{maxPages,maxStates,maxActions,maxMs}};
  await evidence.writeResult?.(graph);
  return graph;
}

import { createHash, randomUUID } from 'node:crypto';
import { MAX_PNG_BYTES } from '../explorer/png.js';
import { comparePixels, inspectPng, maskPixels } from './pixels.js';
import { openVisualFiles } from './private-files.js';

const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const defaults = { maxBaselines: 24, maxComparisons: 48, maxImageBytes: MAX_PNG_BYTES, maxImagePixels: 4_000_000 };
const ceilings = { ...defaults, maxBaselines: 128, maxComparisons: 256 };
const identityKeys = ['stateId', 'viewport', 'fixtureVersion', 'browserVersion', 'fontVersion', 'masks'];
const has = (object, key) => Object.hasOwn(object, key);

function strictObject(value, keys, name) {
  if (!value || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) ||
      Object.keys(value).some(key => !keys.includes(key))) throw new TypeError(`Invalid Visual ${name}`);
}

function label(value, name) {
  if (typeof value !== 'string' || !value.length || value.length > 128 || value !== value.trim() || /[\p{Cc}\p{Cf}]/u.test(value)) {
    throw new TypeError(`Invalid Visual ${name}`);
  }
  return value;
}

function normalizeBudget(value) {
  const keys = Object.keys(defaults);
  strictObject(value, keys, 'budget');
  const budget = { ...defaults };
  for (const key of keys) if (has(value, key)) {
    if (!Number.isSafeInteger(value[key]) || value[key] < 1 || value[key] > ceilings[key]) {
      throw new RangeError(`Invalid Visual budget ${key}`);
    }
    budget[key] = value[key];
  }
  return budget;
}

function pngDimensions({ viewport: { width, height, dpr } }) {
  return { width: Math.round(width * dpr), height: Math.round(height * dpr) };
}

function normalizeIdentity(value, budget) {
  strictObject(value, identityKeys, 'capture identity');
  const stateId = label(value.stateId, 'stateId');
  const fixtureVersion = label(value.fixtureVersion, 'fixtureVersion');
  strictObject(value.viewport, ['width', 'height', 'dpr'], 'viewport');
  const { width, height, dpr } = value.viewport;
  if (![width, height].every(n => Number.isSafeInteger(n) && n >= 1 && n <= 4096) ||
      !Number.isFinite(dpr) || dpr < 0.5 || dpr > 4) throw new TypeError('Invalid Visual viewport');
  const result = { stateId, viewport: { width, height, dpr }, fixtureVersion };
  for (const key of ['browserVersion', 'fontVersion']) {
    if (value[key] !== undefined) result[key] = label(value[key], key);
  }
  const dimensions = pngDimensions(result);
  if (dimensions.width > 4096 || dimensions.height > 4096 || dimensions.width * dimensions.height > budget.maxImagePixels) {
    throw new RangeError('Visual viewport exceeds pixel budget');
  }
  const masks = has(value, 'masks') ? value.masks : [];
  if (!Array.isArray(masks) || masks.length > 32) throw new TypeError('Invalid Visual masks');
  result.masks = Array.from(masks, mask => {
    strictObject(mask, ['x', 'y', 'width', 'height'], 'mask');
    const { x, y, width, height } = mask;
    if (![x, y, width, height].every(Number.isSafeInteger) || x < 0 || y < 0 || width < 1 || height < 1 ||
        x + width > dimensions.width || y + height > dimensions.height) throw new RangeError('Visual mask is outside screenshot dimensions');
    return { x, y, width, height };
  }).sort((a, b) => a.x - b.x || a.y - b.y || a.width - b.width || a.height - b.height);
  return result;
}

function baselineIdValue(value) {
  if (typeof value !== 'string' || !uuidPattern.test(value)) throw new TypeError('Invalid Visual baselineId');
  return value;
}

function dimensionsMatch(image, identity) {
  const { width, height } = pngDimensions(identity);
  return image.width === width && image.height === height;
}

function approvalBinding({ baselineId, projectId, version, identity, imageRef }) {
  return createHash('sha256').update(JSON.stringify({ baselineId, projectId, version, identity, imageRef })).digest('hex');
}

/**
 * Independent project-local Visual assets. Root, project ownership, capture bytes,
 * and approver identity come from a trusted Host, not a Remote request. The Host
 * must only call confirmBaseline for an explicit human confirmation. This module
 * does not launch a browser or claim to verify capture provenance / human identity.
 */
export async function createVisualStore({ root, projectId, budget = {} } = {}) {
  if (typeof projectId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(projectId)) throw new TypeError('Invalid Visual projectId');
  const limits = normalizeBudget(budget);
  const files = await openVisualFiles(root, projectId);

  async function baseline(entry) {
    const record = await files.read(entry);
    if (record === undefined) return undefined; // uncommitted reservation
    if (!record || record.schemaVersion !== 1 || record.projectId !== projectId || record.version !== Number(entry.slice(-4)) ||
        record.imageRef?.entry !== entry || typeof record.createdAt !== 'string' || !Number.isFinite(Date.parse(record.createdAt))) {
      throw new Error('Invalid persisted Visual baseline');
    }
    baselineIdValue(record.baselineId);
    const identity = normalizeIdentity(record.identity, ceilings);
    const approval = await files.readApproval(entry);
    const pending = { ...record, identity, status: 'pending' };
    if (approval === undefined) return pending;
    if (!approval || approval.schemaVersion !== 1 || approval.baselineId !== record.baselineId || approval.binding !== approvalBinding(pending) ||
        typeof approval.approvedAt !== 'string' || !Number.isFinite(Date.parse(approval.approvedAt))) {
      throw new Error('Invalid persisted Visual approval');
    }
    return { ...pending, status: 'approved', approvedBy: label(approval.approvedBy, 'approvedBy'), approvedAt: approval.approvedAt };
  }

  async function history() {
    const records = [];
    for (const entry of await files.entries('baseline')) {
      const record = await baseline(entry);
      if (record) records.push(record);
    }
    return records;
  }

  async function findBaseline(baselineId) {
    baselineIdValue(baselineId);
    const record = (await history()).find(item => item.baselineId === baselineId);
    if (!record) throw new Error('Visual baseline not found in project');
    return record;
  }

  async function createBaseline({ identity, png }) {
    identity = normalizeIdentity(identity, limits);
    const image = inspectPng(png, limits);
    if (!dimensionsMatch(image, identity)) throw new RangeError('Visual screenshot dimensions do not match viewport and DPR');
    maskPixels(identity, image.width, image.height);
    const { entry, version } = await files.reserve('baseline', limits.maxBaselines);
    const [imageRef] = await files.writeEvidence(entry, [image.bytes]);
    const record = { schemaVersion: 1, projectId, baselineId: randomUUID(), version, identity, imageRef, createdAt: new Date().toISOString() };
    await files.commit(entry, record);
    return { ...record, status: 'pending' };
  }

  async function confirmBaseline({ baselineId, approvedBy }) {
    approvedBy = label(approvedBy, 'approvedBy');
    const record = await findBaseline(baselineId);
    if (record.status === 'approved') throw new Error('Visual baseline is already approved');
    await files.readEvidence(record.imageRef);
    const approvedAt = new Date().toISOString();
    try {
      await files.approve(record.imageRef.entry, { schemaVersion: 1, baselineId, approvedBy, approvedAt, binding: approvalBinding(record) });
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('Visual baseline is already approved');
      throw error;
    }
    return { ...record, status: 'approved', approvedBy, approvedAt };
  }

  async function compare({ baselineId, identity, png }) {
    identity = normalizeIdentity(identity, limits);
    const actual = inspectPng(png, limits);
    const record = await findBaseline(baselineId);
    if (record.status !== 'approved') return { status: 'unapproved', baselineId, reason: 'baselinePending' };
    const mismatches = identityKeys.filter(key => JSON.stringify(record.identity[key]) !== JSON.stringify(identity[key]));
    if (mismatches.length) return { status: 'incompatible', baselineId, reason: 'captureIdentity', mismatches };
    if (!dimensionsMatch(actual, identity)) return { status: 'incompatible', baselineId, reason: 'imageDimensions' };
    const baselineImageRef = record.imageRef;
    const expected = inspectPng(await files.readEvidence(baselineImageRef), limits);
    if (!dimensionsMatch(expected, record.identity)) throw new Error('Persisted baseline image dimensions do not match its identity');
    const { diff, ...metrics } = comparePixels(expected, actual, maskPixels(identity, actual.width, actual.height));
    const { entry } = await files.reserve('comparison', limits.maxComparisons);
    const [actualImageRef, diffImageRef] = await files.writeEvidence(entry, diff ? [actual.bytes, diff] : [actual.bytes]);
    const comparison = {
      schemaVersion: 1, projectId, baselineId, identity, status: diff ? 'different' : 'match',
      baselineImageRef, actualImageRef, ...(diffImageRef && { diffImageRef }), ...metrics, createdAt: new Date().toISOString(),
    };
    await files.commit(entry, comparison);
    return comparison;
  }

  return { history, createBaseline, confirmBaseline, compare, readEvidence: files.readEvidence };
}

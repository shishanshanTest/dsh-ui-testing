import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadDesktopTypert } from '../src/host/desktop-typert.js';

test('Desktop Typert requires a launcher-owned anchor, never falls back',()=>{
 assert.throws(()=>loadDesktopTypert(undefined),{code:'TYPERT_INSTALL_ANCHOR_INVALID'});
 assert.throws(()=>loadDesktopTypert('/tmp/not-the-running-install/package.json'),{code:'TYPERT_INSTALL_ANCHOR_INVALID'});
});

test('actual Desktop anchor loads real Typert and the installation path',()=>{
 const anchor=join(process.env.DSH_M1A_INSTALL,'package.json');
 const x=loadDesktopTypert(anchor);
 assert.equal(x.version,'0.2.2-rc.5');
 assert.equal(typeof x.TypertRemoteService,'function');
 assert.match(x.entry,/app\.asar\/dsh\/node_modules\/@deepseek-ai\/dsh-typert-protocol\/lib\/index\.js$/);
});

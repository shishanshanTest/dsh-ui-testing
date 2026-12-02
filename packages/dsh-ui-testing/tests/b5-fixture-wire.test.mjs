import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeFixtureObservation,decodeFixtureObservation } from '../src/browser/fixture-wire.js';

test('portable JSON IPC round-trips both stdout-free screenshot buffers',()=>{
 const payload={url:'fixture',png:Buffer.from([0,255,17]),before:{url:'fixture',png:Buffer.from([9,11])}};
 const wire=JSON.parse(JSON.stringify(encodeFixtureObservation(payload)));
 assert.equal(typeof wire.pngBase64,'string');
 assert.deepEqual(decodeFixtureObservation(wire),payload);
 assert.throws(()=>decodeFixtureObservation({...wire,pngBase64:'%%%='}));
});

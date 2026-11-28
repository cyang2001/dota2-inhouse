import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapFamily, patchMatches, recordedPatch, recordedVersion } from '../public/app/patches.js';

test('patch scopes never infer a map from the date of download', () => {
  const previous = { playedDate: '2026-11-17', savedDate: '2026-11-19' };
  const updateDay = { playedDate: '2026-11-18' };
  const current = { patch: '7.42', playedDate: '2026-11-18' };
  const unknown = { savedDate: '2026-11-17' };
  const matches = [previous, updateDay, current, unknown];
  assert.deepEqual(patchMatches(matches, '7.41'), [previous]);
  assert.deepEqual(patchMatches(matches, '7.42'), [current]);
  assert.deepEqual(patchMatches(matches, ''), matches);
  assert.equal(recordedPatch(updateDay), null);
  assert.equal(recordedPatch(unknown), null);
});

test('letter patches use one shared map and statistics family while retaining their version', () => {
  const previous = { patch: '7.41f' };
  const update = { patch: '7.42a' };
  const later = { patch: '7.42x' };
  const other = { patch: '7.43a', playedDate: '2026-11-17' };
  assert.equal(recordedVersion(update), '7.42a');
  assert.equal(recordedPatch(update), '7.42');
  assert.equal(recordedPatch(other), null);
  assert.deepEqual(patchMatches([previous, update, later, other], '7.41'), [previous]);
  assert.deepEqual(patchMatches([previous, update, later, other], '7.42'), [update, later]);
  assert.equal(mapFamily('7.42av'), null);
});

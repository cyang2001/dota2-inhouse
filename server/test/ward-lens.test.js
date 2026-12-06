import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lensPosition } from '../public/app/ward-lens.js';

test('moves the lens to the other side when a ward tooltip occupies its preferred side', () => {
  const hint = { left: 468, right: 634, top: 320, bottom: 383 };
  assert.deepEqual(lensPosition(460, 390, 220, 1000, 800, null), { left: 478, top: 280 });
  assert.deepEqual(lensPosition(460, 390, 220, 1000, 800, hint), { left: 222, top: 280 });
});

test('tries a vertical placement, then hides the lens when neither surface fits', () => {
  const hint = { left: 211, right: 375, top: 250, bottom: 310 };
  assert.deepEqual(lensPosition(205, 325, 180, 400, 660, hint), { left: 7, top: 235 });
  assert.equal(lensPosition(130, 130, 180, 260, 260, hint), null);
  const leftHint = { left: 30, right: 202, top: 210, bottom: 305 };
  assert.deepEqual(lensPosition(205, 310, 208, 400, 650, leftHint), { left: 101, top: 328 });
});

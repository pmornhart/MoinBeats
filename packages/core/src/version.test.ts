import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewerVersion, isVersion } from './version.ts';

test('Versionen vergleichen', () => {
  assert.equal(isNewerVersion('0.10.0', '0.9.0'), true, '10 ist mehr als 9, nicht weniger');
  assert.equal(isNewerVersion('0.9.0', '0.10.0'), false);
  assert.equal(isNewerVersion('1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('1.0.1', '1.0.0'), true);
  assert.equal(isNewerVersion('<html>', '1.0.0'), false, 'Unsinn ist nie neuer');
  assert.equal(isVersion(' 0.10.0\n'), true);
  assert.equal(isVersion('v1.0.0'), false);
});

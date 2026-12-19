import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getDueVrsRewardPeriods,
  getVrsDailyRewardCents,
  VRS_DAY_MS,
} from './vrsRules.js';

test('VRS daily rewards add the rate for every runner instance', () => {
  assert.equal(getVrsDailyRewardCents(['snk-1', 'snk-3', 'snk-1']), 14_000);
});

test('VRS reward periods begin at the 24-hour boundary and catch up missed periods', () => {
  const firstRewardAt = 1_000 + VRS_DAY_MS;
  assert.equal(getDueVrsRewardPeriods(firstRewardAt, firstRewardAt - 1), 0);
  assert.equal(getDueVrsRewardPeriods(firstRewardAt, firstRewardAt), 1);
  assert.equal(getDueVrsRewardPeriods(firstRewardAt, firstRewardAt + VRS_DAY_MS * 2), 3);
});

test('VRS rejects empty and unsupported runner selections', () => {
  assert.throws(() => getVrsDailyRewardCents([]), /Choose at least one/);
  assert.throws(() => getVrsDailyRewardCents(['snk-unknown']), /Choose at least one/);
});

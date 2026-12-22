import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DIRECT_REFERRAL_REWARD_PERCENTAGE,
  getReferralRewards,
  MAX_REFERRAL_REWARD_GENERATION,
  REPEAT_REFERRAL_REWARD_AMOUNT,
  SECOND_GENERATION_REFERRAL_REWARD_PERCENTAGE,
  THIRD_GENERATION_REFERRAL_REWARD_PERCENTAGE,
} from './referralRules.js';

test('first runner purchases pay 20%, 10%, and 5% across the first three generations', () => {
  assert.equal(DIRECT_REFERRAL_REWARD_PERCENTAGE, 20);
  assert.equal(SECOND_GENERATION_REFERRAL_REWARD_PERCENTAGE, 10);
  assert.equal(THIRD_GENERATION_REFERRAL_REWARD_PERCENTAGE, 5);
  assert.equal(MAX_REFERRAL_REWARD_GENERATION, 3);
  assert.deepEqual(
    getReferralRewards(['ben', 'paolo', 'fiona', 'rene'], 'buyer', 1000, false),
    [
      { referrerId: 'ben', generation: 1, amount: 200 },
      { referrerId: 'paolo', generation: 2, amount: 100 },
      { referrerId: 'fiona', generation: 3, amount: 50 },
    ]
  );
});

test('percentage rewards are rounded to cents using the runner purchase price', () => {
  assert.deepEqual(
    getReferralRewards(['ben', 'paolo', 'fiona'], 'buyer', 123.45, false),
    [
      { referrerId: 'ben', generation: 1, amount: 24.69 },
      { referrerId: 'paolo', generation: 2, amount: 12.35 },
      { referrerId: 'fiona', generation: 3, amount: 6.17 },
    ]
  );
});

test('repeat runner purchases pay a flat 50 to the direct referrer only', () => {
  assert.equal(REPEAT_REFERRAL_REWARD_AMOUNT, 50);
  assert.deepEqual(
    getReferralRewards(['ben', 'paolo', 'fiona'], 'buyer', 1000, true),
    [{ referrerId: 'ben', generation: 1, amount: 50 }]
  );
});

test('does not reward ancestors beyond the third generation', () => {
  assert.deepEqual(
    getReferralRewards(['ben', 'paolo', 'fiona', 'rene'], 'buyer', 1000, false).map(({ referrerId }) => referrerId),
    ['ben', 'paolo', 'fiona']
  );
});

test('does not pay the same account twice in a cyclic or duplicated referral chain', () => {
  assert.deepEqual(
    getReferralRewards(['ben', 'paolo', 'ben'], 'buyer', 1000, false),
    [
      { referrerId: 'ben', generation: 1, amount: 200 },
      { referrerId: 'paolo', generation: 2, amount: 100 },
    ]
  );
  assert.deepEqual(getReferralRewards(['buyer', 'ben'], 'buyer', 1000, false), [
    { referrerId: 'ben', generation: 2, amount: 100 },
  ]);
});

test('buyers without referrers do not generate rewards', () => {
  assert.deepEqual(getReferralRewards([], 'buyer', 1000, false), []);
});

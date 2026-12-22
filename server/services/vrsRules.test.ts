import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyVrsRunnerHealthDecay,
  getDueVrsRewardPeriods,
  getVrsDailyRewardCents,
  getVrsRewardCentsForPeriods,
  getVrsRewardablePeriods,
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

test('VRS reduces staked runner health once per completed day without going below zero', () => {
  const ownedRunners = [
    { id: 'staked', runnerId: 'snk-1', serial: '1234', purchasedAt: 1, health: 3 },
    { id: 'unstaked', runnerId: 'snk-1', serial: '5678', purchasedAt: 1, health: 3 },
    { id: 'missing-health', runnerId: 'snk-1', serial: '9012', purchasedAt: 1 },
  ];

  assert.deepEqual(
    applyVrsRunnerHealthDecay(
      ownedRunners,
      ['staked', 'missing-health'],
      2,
      { 'snk-1': 10 },
    ),
    [
      { ...ownedRunners[0], health: 1 },
      ownedRunners[1],
      { ...ownedRunners[2], health: 8 },
    ],
  );
  assert.equal(
    (applyVrsRunnerHealthDecay([ownedRunners[0]], ['staked'], 5, { 'snk-1': 10 })[0] as typeof ownedRunners[number]).health,
    0,
  );
});

test('Unstaking reduces health once for staked runners and leaves depleted or unstaked runners unchanged', () => {
  const runners = [
    { id: 'staked', runnerId: 'snk-1', serial: '1234', purchasedAt: 1, health: 2 },
    { id: 'depleted', runnerId: 'snk-1', serial: '5678', purchasedAt: 1, health: 0 },
    { id: 'unstaked', runnerId: 'snk-1', serial: '9012', purchasedAt: 1, health: 2 },
  ];

  assert.deepEqual(
    applyVrsRunnerHealthDecay(runners, ['staked', 'depleted'], 1, { 'snk-1': 10 }),
    [
      { ...runners[0], health: 1 },
      runners[1],
      runners[2],
    ],
  );
});

test('VRS continues rewards from healthy runners when another runner is depleted', () => {
  const stakedRunners = [
    { id: 'healthy', runnerId: 'snk-4', serial: '1234', purchasedAt: 1, health: 3 },
    { id: 'depleted', runnerId: 'snk-1', serial: '5678', purchasedAt: 1, health: 0 },
  ];
  const healthLimits = { 'snk-1': 10, 'snk-4': 10 };

  assert.equal(getVrsRewardablePeriods(stakedRunners, ['healthy', 'depleted'], 4, healthLimits), 3);
  assert.equal(
    getVrsRewardCentsForPeriods(stakedRunners, ['healthy', 'depleted'], 4, healthLimits),
    45_000,
  );
  assert.equal(
    getVrsRewardCentsForPeriods(
      applyVrsRunnerHealthDecay(stakedRunners, ['healthy', 'depleted'], 1, healthLimits),
      ['healthy', 'depleted'],
      4,
      healthLimits,
    ),
    30_000,
  );
  assert.equal(
    getVrsRewardCentsForPeriods(
      [
        { ...stakedRunners[0], health: 3 },
        { ...stakedRunners[1], health: 1 },
      ],
      ['healthy', 'depleted'],
      4,
      healthLimits,
    ),
    47_000,
  );
  assert.equal(
    getVrsRewardablePeriods(
      [{ ...stakedRunners[1], health: 2 }],
      ['depleted'],
      4,
      healthLimits,
    ),
    2,
  );
});

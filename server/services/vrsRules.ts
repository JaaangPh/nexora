import { VRS_DAILY_REWARD_CENTS } from '../../shared/vrs.js';
import type { OwnedRunner } from '../database/firebase.js';

export const VRS_DAY_MS = 24 * 60 * 60 * 1000;

export { VRS_DAILY_REWARD_CENTS };

export type VrsRunnerId = keyof typeof VRS_DAILY_REWARD_CENTS;

export function getVrsDailyRewardCents(runnerIds: string[]): number {
  if (runnerIds.length === 0 || runnerIds.some((runnerId) =>
    !Object.prototype.hasOwnProperty.call(VRS_DAILY_REWARD_CENTS, runnerId)
  )) {
    throw new Error('Choose at least one supported Runner for VRS.');
  }

  return runnerIds.reduce(
    (total, runnerId) => total + VRS_DAILY_REWARD_CENTS[runnerId as VrsRunnerId],
    0,
  );
}

export function getDueVrsRewardPeriods(nextRewardAt: number, now: number): number {
  if (!Number.isSafeInteger(nextRewardAt) || !Number.isSafeInteger(now) || nextRewardAt <= 0) {
    throw new Error('VRS reward timing is invalid.');
  }
  if (now < nextRewardAt) return 0;
  return Math.floor((now - nextRewardAt) / VRS_DAY_MS) + 1;
}

export function getVrsRewardablePeriods(
  ownedRunners: (OwnedRunner | string)[],
  stakedRunnerIds: string[],
  periodsDue: number,
  healthLimits: Record<string, number>,
): number {
  const stakedIds = new Set(stakedRunnerIds);
  const healthById = new Map(ownedRunners.map((runner) => {
    const runnerId = typeof runner === 'string' ? runner : runner.id;
    const runnerType = typeof runner === 'string' ? runner : runner.runnerId;
    const healthLimit = healthLimits[runnerType] ?? 10;
    const health = typeof runner === 'string' || typeof runner.health !== 'number' || !Number.isFinite(runner.health)
      ? healthLimit
      : Math.max(0, Math.min(healthLimit, Math.floor(runner.health)));
    return [runnerId, health];
  }));
  const highestHealth = stakedRunnerIds.reduce((highest, runnerId) => {
    const health = healthById.get(runnerId) ?? 0;
    return Math.max(highest, health);
  }, 0);

  return Math.min(periodsDue, highestHealth);
}

export function getVrsRewardCentsForPeriods(
  ownedRunners: (OwnedRunner | string)[],
  stakedRunnerIds: string[],
  periodsDue: number,
  healthLimits: Record<string, number>,
): number {
  const runnersById = new Map(ownedRunners.map((runner) => [
    typeof runner === 'string' ? runner : runner.id,
    runner,
  ]));

  return stakedRunnerIds.reduce((total, runnerId) => {
    const runner = runnersById.get(runnerId);
    if (!runner) return total;

    const runnerType = typeof runner === 'string' ? runner : runner.runnerId;
    const healthLimit = healthLimits[runnerType] ?? 10;
    const health = typeof runner === 'string' || typeof runner.health !== 'number' || !Number.isFinite(runner.health)
      ? healthLimit
      : Math.max(0, Math.min(healthLimit, Math.floor(runner.health)));
    const rewardPeriods = Math.min(periodsDue, health);
    return total + getVrsDailyRewardCents([runnerType]) * rewardPeriods;
  }, 0);
}

export function applyVrsRunnerHealthDecay(
  ownedRunners: (OwnedRunner | string)[],
  stakedRunnerIds: string[],
  completedPeriods: number,
  healthLimits: Record<string, number>,
): (OwnedRunner | string)[] {
  const stakedIds = new Set(stakedRunnerIds);
  return ownedRunners.map((runner) => {
    const runnerId = typeof runner === 'string' ? runner : runner.id;
    if (!stakedIds.has(runnerId)) return runner;

    const ownedRunner = typeof runner === 'string'
      ? { id: runner, runnerId: runner, serial: '', purchasedAt: 0 }
      : runner;
    const healthLimit = healthLimits[ownedRunner.runnerId] ?? 10;
    const currentHealth = typeof ownedRunner.health === 'number' && Number.isFinite(ownedRunner.health)
      ? Math.max(0, Math.min(healthLimit, Math.floor(ownedRunner.health)))
      : healthLimit;

    return {
      ...ownedRunner,
      health: Math.max(0, currentHealth - completedPeriods),
    };
  });
}

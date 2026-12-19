import { VRS_DAILY_REWARD_CENTS } from '../../shared/vrs.js';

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

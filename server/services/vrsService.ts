import { FieldValue } from 'firebase-admin/firestore';
import { firestore, FirestoreUser } from '../database/firebase.js';
import {
  applyVrsRunnerHealthDecay,
  getDueVrsRewardPeriods,
  getVrsRewardCentsForPeriods,
  getVrsDailyRewardCents,
  getVrsRewardablePeriods,
  VRS_DAY_MS,
} from './vrsRules.js';
import { readRunnerRules } from './runnerRules.js';

export interface VrsStake {
  status: 'active';
  runnerIds: string[];
  startedAt: number;
  nextRewardAt: number;
  dailyRewardCents: number;
}

export class VrsError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'VrsError';
  }
}

function parseActiveStake(value: unknown): VrsStake | null {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The saved VRS stake is invalid.');
  }

  const stake = value as Record<string, unknown>;
  if (
    stake.status !== 'active' ||
    !Array.isArray(stake.runnerIds) ||
    !stake.runnerIds.every((runnerId) => typeof runnerId === 'string') ||
    !Number.isSafeInteger(stake.startedAt) ||
    !Number.isSafeInteger(stake.nextRewardAt)
  ) {
    throw new Error('The saved VRS stake is invalid.');
  }

  const runnerIds = [...new Set(stake.runnerIds as string[])];
  if (!Number.isSafeInteger(stake.dailyRewardCents) || Number(stake.dailyRewardCents) <= 0) {
    throw new Error('The saved VRS reward rate is invalid.');
  }

  return {
    status: 'active',
    runnerIds,
    startedAt: stake.startedAt as number,
    nextRewardAt: stake.nextRewardAt as number,
    dailyRewardCents: stake.dailyRewardCents as number,
  };
}

function resolveOwnedRunners(value: FirestoreUser['ownedRunners']) {
  return (Array.isArray(value) ? value : []).flatMap((runner) => {
    if (typeof runner === 'string') return [{ id: runner, runnerId: runner }];
    if (!runner || typeof runner !== 'object') return [];
    return [runner];
  });
}

interface RewardSettlement {
  balance: number;
  stake: VrsStake | null;
  ownedRunners: FirestoreUser['ownedRunners'];
}

async function settleDueRewardInTransaction(
  transaction: FirebaseFirestore.Transaction,
  userRef: FirebaseFirestore.DocumentReference,
  userId: string,
  user: FirestoreUser,
  now: number,
): Promise<RewardSettlement> {
  const stake = parseActiveStake(user.runnerStake);
  if (!stake) {
    return {
      balance: Number(user.balance ?? 0),
      stake: null,
      ownedRunners: user.ownedRunners || [],
    };
  }

  const periodsDue = getDueVrsRewardPeriods(stake.nextRewardAt, now);
  if (periodsDue === 0) {
    return {
      balance: Number(user.balance ?? 0),
      stake,
      ownedRunners: user.ownedRunners || [],
    };
  }

  const runnerRules = await readRunnerRules(transaction);
  const healthLimits = Object.fromEntries(
    Object.entries(runnerRules).map(([runnerId, rule]) => [runnerId, rule.healthLimit]),
  );
  const rewardPeriods = getVrsRewardablePeriods(
    user.ownedRunners || [],
    stake.runnerIds,
    periodsDue,
    healthLimits,
  );
  if (rewardPeriods === 0) {
    return {
      balance: Number(user.balance ?? 0),
      stake,
      ownedRunners: user.ownedRunners || [],
    };
  }

  const rewardCents = getVrsRewardCentsForPeriods(
    user.ownedRunners || [],
    stake.runnerIds,
    periodsDue,
    healthLimits,
  );
  const balanceCents = Math.round(Number(user.balance ?? 0) * 100);
  const nextBalanceCents = balanceCents + rewardCents;
  const nextRewardAt = stake.nextRewardAt + rewardPeriods * VRS_DAY_MS;
  if (
    !Number.isSafeInteger(rewardCents) ||
    !Number.isSafeInteger(nextBalanceCents) ||
    !Number.isSafeInteger(nextRewardAt)
  ) {
    throw new Error('The VRS reward amount exceeds the supported account balance.');
  }

  const lastRewardAt = nextRewardAt - VRS_DAY_MS;
  const transactionId = `${userId}_vrs_${lastRewardAt}`;
  const rewardRef = firestore.collection('wallet_transactions').doc(transactionId);
  const rewardSnapshot = await transaction.get(rewardRef);
  const ownedRunners = applyVrsRunnerHealthDecay(
    user.ownedRunners || [],
    stake.runnerIds,
    rewardPeriods,
    healthLimits,
  );
  const nextStake = { ...stake, nextRewardAt };
  const balance = nextBalanceCents / 100;

  transaction.update(userRef, {
    runnerStake: nextStake,
    ownedRunners,
    ...(!rewardSnapshot.exists ? { balance } : {}),
  });
  if (!rewardSnapshot.exists) {
    transaction.create(rewardRef, {
      id: transactionId,
      userId,
      type: 'vrs_reward',
      runnerIds: stake.runnerIds,
      amountCents: rewardCents,
      amount: rewardCents / 100,
      periods: rewardPeriods,
      createdAt: now,
    });
  }

  return {
    balance: rewardSnapshot.exists ? balanceCents / 100 : balance,
    stake: nextStake,
    ownedRunners,
  };
}

export async function settleVrsRewardsForUser(userId: string, now = Date.now()): Promise<void> {
  const userRef = firestore.collection('users').doc(userId);
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(userRef);
    const user = snapshot.exists ? snapshot.data() as FirestoreUser : null;
    if (!user) throw new VrsError(404, 'Account not found.');
    await settleDueRewardInTransaction(transaction, userRef, userId, user, now);
  });
}

export async function getVrsAccount(userId: string) {
  await settleVrsRewardsForUser(userId);
  const snapshot = await firestore.collection('users').doc(userId).get();
  const user = snapshot.exists ? snapshot.data() as FirestoreUser : null;
  if (!user) throw new VrsError(404, 'Account not found.');
  return {
    balance: Number(user.balance ?? 0),
    ownedRunners: user.ownedRunners || [],
    runnerCooldowns: user.runnerCooldowns || {},
    runnerStake: parseActiveStake(user.runnerStake),
  };
}

export async function stakeUserRunners(userId: string, requestedRunnerIds: string[], now = Date.now()) {
  const runnerIds = [...new Set(requestedRunnerIds)];
  if (runnerIds.length === 0 || runnerIds.length > 20) {
    throw new VrsError(400, 'Select between 1 and 20 Runners to stake.');
  }

  let stake: VrsStake | null = null;
  const userRef = firestore.collection('users').doc(userId);
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(userRef);
    const user = snapshot.exists ? snapshot.data() as FirestoreUser : null;
    if (!user) throw new VrsError(404, 'Account not found.');
    if (parseActiveStake(user.runnerStake)) {
      throw new VrsError(409, 'Unstake your current VRS batch before starting another.');
    }

    const selectedRunners = resolveOwnedRunners(user.ownedRunners)
      .filter((runner) => runnerIds.includes(runner.id));
    if (selectedRunners.length !== runnerIds.length) {
      throw new VrsError(400, 'Select only Runners in your account.');
    }

    let dailyRewardCents: number;
    try {
      dailyRewardCents = getVrsDailyRewardCents(
        selectedRunners.map((runner) => runner.runnerId),
      );
    } catch (error) {
      if (error instanceof Error && error.message.includes('supported Runner')) {
        throw new VrsError(400, 'A selected Runner type is not supported by VRS.');
      }
      throw error;
    }
    if (selectedRunners.some((runner) =>
      Number(user.runnerCooldowns?.[runner.id] || 0) > now
    )) {
      throw new VrsError(409, 'A selected Runner is still on cooldown and cannot be staked yet.');
    }

    const workout = user.workoutSnapshot;
    const workoutRunnerIds = Array.isArray(workout?.runnerIds)
      ? workout.runnerIds.filter((runnerId): runnerId is string => typeof runnerId === 'string')
      : [];
    if (
      (workout?.isTracking === true || workout?.isPaused === true || workout?.pendingFinish === true) &&
      selectedRunners.some((runner) => workoutRunnerIds.includes(runner.id))
    ) {
      throw new VrsError(409, 'End the active workout before staking a Runner selected for it.');
    }

    stake = {
      status: 'active',
      runnerIds,
      startedAt: now,
      nextRewardAt: now + VRS_DAY_MS,
      dailyRewardCents,
    };
    transaction.update(userRef, { runnerStake: stake });
  });

  return getVrsAccount(userId);
}

export async function unstakeUserRunners(userId: string, now = Date.now()) {
  const userRef = firestore.collection('users').doc(userId);
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(userRef);
    const user = snapshot.exists ? snapshot.data() as FirestoreUser : null;
    if (!user) throw new VrsError(404, 'Account not found.');

    const currentStake = parseActiveStake(user.runnerStake);
    if (!currentStake) throw new VrsError(409, 'There are no Runners currently staked.');

    const runnerRules = await readRunnerRules(transaction);
    const settlement = await settleDueRewardInTransaction(transaction, userRef, userId, user, now);
    const cooldownUntil = now + VRS_DAY_MS;
    const runnerCooldowns = { ...(user.runnerCooldowns || {}) };
    for (const runnerId of currentStake.runnerIds) {
      runnerCooldowns[runnerId] = cooldownUntil;
    }
    const ownedRunners = applyVrsRunnerHealthDecay(
      settlement.ownedRunners || [],
      currentStake.runnerIds,
      1,
      Object.fromEntries(
        Object.entries(runnerRules).map(([runnerId, rule]) => [runnerId, rule.healthLimit]),
      ),
    );
    transaction.update(userRef, {
      runnerStake: FieldValue.delete(),
      runnerCooldowns,
      ownedRunners,
      ...(settlement.balance !== Number(user.balance ?? 0) ? { balance: settlement.balance } : {}),
    });
  });

  return getVrsAccount(userId);
}

export async function settleDueVrsRewards(): Promise<number> {
  const activeUsers = await firestore.collection('users')
    .where('runnerStake.status', '==', 'active')
    .get();
  let settledCount = 0;
  for (const userDocument of activeUsers.docs) {
    await settleVrsRewardsForUser(userDocument.id);
    settledCount += 1;
  }
  return settledCount;
}

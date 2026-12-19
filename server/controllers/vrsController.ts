import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.js';
import {
  getVrsAccount,
  settleDueVrsRewards,
  stakeUserRunners,
  unstakeUserRunners,
  VrsError,
} from '../services/vrsService.js';

function respondWithVrsError(error: unknown, res: Response): void {
  if (error instanceof VrsError) {
    res.status(error.statusCode).json({ success: false, message: error.message });
    return;
  }
  console.error('[VRS Error]', error);
  res.status(500).json({ success: false, message: 'Could not process your VRS request.' });
}

export async function getVrsAccountController(req: AuthRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Unauthorized session.' });
    return;
  }
  try {
    res.json({ success: true, user: await getVrsAccount(req.user.id) });
  } catch (error) {
    respondWithVrsError(error, res);
  }
}

export async function stakeRunnersController(req: AuthRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Unauthorized session.' });
    return;
  }
  const runnerIds = req.body?.runnerIds;
  if (
    !Array.isArray(runnerIds) ||
    !runnerIds.every((runnerId: unknown) => typeof runnerId === 'string' && runnerId.length <= 100)
  ) {
    res.status(400).json({ success: false, message: 'Choose valid Runners to stake.' });
    return;
  }
  try {
    res.json({ success: true, user: await stakeUserRunners(req.user.id, runnerIds) });
  } catch (error) {
    respondWithVrsError(error, res);
  }
}

export async function unstakeRunnersController(req: AuthRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Unauthorized session.' });
    return;
  }
  try {
    res.json({ success: true, user: await unstakeUserRunners(req.user.id) });
  } catch (error) {
    respondWithVrsError(error, res);
  }
}

export async function settleVrsCronController(req: Request, res: Response): Promise<void> {
  try {
    const settledAccounts = await settleDueVrsRewards();
    res.json({ success: true, settledAccounts });
  } catch (error) {
    console.error('[VRS Reward Scheduler Error]', error);
    res.status(500).json({ success: false, message: 'Could not settle VRS rewards.' });
  }
}

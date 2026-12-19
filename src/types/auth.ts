export interface User {
  id: string;
  phoneNumber: string;
  username?: string;
  profileImage?: string;
  role: 'member' | 'admin';
  inviteCodeUsed?: string;
  referralCode?: string; // e.g. "NT723906"
  status?: string;
  createdAt?: string;
  lastLoginAt?: string;
  balance?: number;
  totalDeposit?: number;
  ownedRunners?: (OwnedRunner | string)[];
  equippedRunnerId?: string;
  runnerCooldowns?: Record<string, number>;
  runnerStake?: RunnerStake;
}

export interface RunnerStake {
  status: 'active';
  runnerIds: string[];
  startedAt: number;
  nextRewardAt: number;
  dailyRewardCents: number;
}

export interface OwnedRunner {
  id: string;
  runnerId: string;
  serial: string;
  purchasedAt: number;
  health?: number;
}

export interface AuthResponse {
  success: boolean;
  message: string;
  token?: string;
  user?: User;
}

export interface InviteValidationResponse {
  success: boolean;
  valid: boolean;
  message: string;
  code?: string;
  remainingUses?: string | number;
}

export interface InviteCodeItem {
  code: string;
  description: string;
  max_uses: number;
  times_used: number;
  is_active: number;
}

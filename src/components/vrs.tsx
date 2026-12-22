import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock3,
  Footprints,
  Hourglass,
  Loader2,
  LockKeyhole,
  Sparkles,
  TimerReset,
  UnlockKeyhole,
} from 'lucide-react';
import { User } from '../types/auth';
import { api, VrsAccount } from '../services/api';
import { getOwnedRunnerInstances } from '../services/runnerInventory';
import { RUNNER_CATALOG } from './market';
import { VRS_DAILY_REWARD_CENTS } from '../../shared/vrs';

interface VrsTabProps {
  user: User;
  onUpdateUser?: (user: User) => void;
  onNavigateTab?: (tab: 'myrunners') => void;
}

function formatCurrency(amount: number): string {
  return `₱${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatTimeRemaining(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}

function applyVrsAccount(user: User, account: VrsAccount): User {
  return {
    ...user,
    balance: account.balance,
    ownedRunners: account.ownedRunners,
    runnerCooldowns: account.runnerCooldowns,
    runnerStake: account.runnerStake || undefined,
  };
}

export const VrsTab: React.FC<VrsTabProps> = ({ user, onUpdateUser, onNavigateTab }) => {
  const userRef = useRef(user);
  const onUpdateUserRef = useRef(onUpdateUser);
  userRef.current = user;
  onUpdateUserRef.current = onUpdateUser;

  const [account, setAccount] = useState<VrsAccount>({
    balance: user.balance ?? 0,
    ownedRunners: user.ownedRunners || [],
    runnerCooldowns: user.runnerCooldowns || {},
    runnerStake: user.runnerStake || null,
  });
  const [selectedRunnerIds, setSelectedRunnerIds] = useState<string[]>([]);
  const [now, setNow] = useState(Date.now());
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const updateAccount = (nextAccount: VrsAccount) => {
    setAccount(nextAccount);
    onUpdateUserRef.current?.(applyVrsAccount(userRef.current, nextAccount));
  };

  useEffect(() => {
    let isCurrent = true;
    let isRefreshing = false;
    const refreshAccount = async () => {
      if (isRefreshing) return;
      isRefreshing = true;
      try {
        const nextAccount = await api.getVrsAccount();
        if (isCurrent) {
          setErrorMessage('');
          updateAccount(nextAccount);
        }
      } catch (error) {
        if (isCurrent) {
          setErrorMessage(error instanceof Error ? error.message : 'Could not load VRS.');
        }
      } finally {
        if (isCurrent) setIsLoading(false);
        isRefreshing = false;
      }
    };

    void refreshAccount();
    const refreshInterval = window.setInterval(() => void refreshAccount(), 60_000);
    const clockInterval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      isCurrent = false;
      window.clearInterval(refreshInterval);
      window.clearInterval(clockInterval);
    };
  }, [user.id]);

  const runners = useMemo(() => getOwnedRunnerInstances(account.ownedRunners).flatMap((instance) => {
    const catalogRunner = RUNNER_CATALOG.find((runner) => runner.id === instance.runnerId);
    const dailyRewardCents = VRS_DAILY_REWARD_CENTS[instance.runnerId as keyof typeof VRS_DAILY_REWARD_CENTS];
    return catalogRunner && dailyRewardCents
      ? [{
        ...catalogRunner,
        ...instance,
        dailyReward: dailyRewardCents / 100,
        name: instance.runnerId === 'snk-1' ? 'Cobalt Aero Walker' : catalogRunner.name,
      }]
      : [];
  }), [account.ownedRunners]);

  const stakedRunnerIds = account.runnerStake?.runnerIds || [];
  const stakedRunners = runners.filter((runner) => stakedRunnerIds.includes(runner.id));
  const depletedRunners = stakedRunners.filter((runner) => (runner.health ?? 10) <= 0);
  const selectedRunners = runners.filter((runner) => selectedRunnerIds.includes(runner.id));
  const dailyReward = selectedRunners.reduce((total, runner) => total + runner.dailyReward, 0);
  const activeDailyReward = stakedRunners.reduce(
    (total, runner) => total + ((runner.health ?? 10) > 0 ? runner.dailyReward : 0),
    0,
  );
  const allStakedRunnersDepleted = stakedRunners.length > 0 && activeDailyReward === 0;
  const rewardCountdown = account.runnerStake && !allStakedRunnersDepleted
    ? formatTimeRemaining(account.runnerStake.nextRewardAt - now)
    : '';

  const toggleRunner = (runnerId: string, isCoolingDown: boolean) => {
    if (isCoolingDown) return;
    setSelectedRunnerIds((selected) => selected.includes(runnerId)
      ? selected.filter((id) => id !== runnerId)
      : [...selected, runnerId]);
  };

  const startStaking = async () => {
    if (selectedRunnerIds.length === 0 || isProcessing) return;
    setIsProcessing(true);
    setErrorMessage('');
    try {
      const nextAccount = await api.stakeRunners(selectedRunnerIds);
      updateAccount(nextAccount);
      setSelectedRunnerIds([]);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not start staking.');
    } finally {
      setIsProcessing(false);
    }
  };

  const stopStaking = async () => {
    if (isProcessing || !window.confirm('Unstaking reduces each staked Runner’s health by 1. Runners already at 0 health remain at 0 and can still be unstaked. All will remain unavailable on Track for 24 hours. Continue?')) {
      return;
    }
    setIsProcessing(true);
    setErrorMessage('');
    try {
      const nextAccount = await api.unstakeRunners();
      updateAccount(nextAccount);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not unstake your Runners.');
    } finally {
      setIsProcessing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-white">
        <Loader2 className="h-7 w-7 animate-spin text-[#D8FD2F]" />
        <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Loading VRS</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6 text-white">
      <header className="flex items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2 text-[#D8FD2F]">
            <Footprints className="h-4 w-4" />
            <span className="text-[10px] font-black uppercase tracking-[0.2em]">Virtual Runner Staking</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight">VRS</h1>
          <p className="mt-1 text-xs leading-5 text-slate-400">Stake runners and earn a fixed reward every 24 hours.</p>
        </div>
      </header>

      {errorMessage && (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs font-semibold text-red-300">
          {errorMessage}
        </p>
      )}

      {account.runnerStake ? (
        <>
          <section className="relative overflow-hidden rounded-3xl border border-[#D8FD2F]/25 bg-[#111821] p-5 text-center">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,rgba(216,253,47,0.12),transparent_58%)]" />
            <div className="relative mx-auto grid h-48 w-full max-w-xs place-items-center overflow-hidden rounded-2xl border border-white/5 bg-[#0A0F15]">
              <img
                src="/images/vrs.gif"
                alt="Animated virtual runner staking"
                className="relative z-10 h-full w-full object-contain"
              />
              <span className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-[#D8FD2F]/20 bg-black/50 px-3 py-1 text-[9px] font-black uppercase tracking-[0.16em] text-[#D8FD2F]">
                Virtual run in progress
              </span>
            </div>

            <div className={`relative mt-4 flex items-center justify-center gap-2 ${allStakedRunnersDepleted ? 'text-amber-300' : depletedRunners.length ? 'text-yellow-200' : 'text-emerald-300'}`}>
              {allStakedRunnersDepleted ? <LockKeyhole className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
              <span className="text-[10px] font-black uppercase tracking-[0.15em]">
                {allStakedRunnersDepleted
                  ? 'Staking paused'
                  : depletedRunners.length
                    ? 'Reduced rewards'
                    : 'Staking active'}
              </span>
            </div>
            <div className="relative mt-2">
              <p className="text-3xl font-black text-white">{formatCurrency(activeDailyReward)}<span className="ml-1 text-sm font-bold text-slate-400">/ day</span></p>
              <p className="mt-1 text-[11px] text-slate-400">{stakedRunnerIds.length} runner{stakedRunnerIds.length === 1 ? '' : 's'} in this batch · all unstake together</p>
            </div>
            {depletedRunners.length > 0 && (
              <div role="alert" className="relative mx-auto mt-4 max-w-xs rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-3 text-left">
                <p className="text-xs font-black text-amber-200">
                  {depletedRunners.length === 1
                    ? `${depletedRunners[0].name} needs repair`
                    : `${depletedRunners.length} Runners need repair`}
                </p>
                <p className="mt-1 text-[10px] leading-4 text-amber-100/80">
                  {allStakedRunnersDepleted
                    ? 'Rewards and the countdown are paused until a Runner is repaired.'
                    : 'Healthy Runners continue earning. Repair depleted Runners to restore their share.'}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.('myrunners')}
                  className="mt-2 rounded-lg bg-amber-300 px-3 py-2 text-[10px] font-black uppercase text-black"
                >
                  Repair runner
                </button>
              </div>
            )}
            {!allStakedRunnersDepleted && (
              <div className="relative mx-auto mt-4 flex max-w-xs items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2.5">
                <Clock3 className="h-4 w-4 text-[#D8FD2F]" />
                <span className="text-xs font-bold text-slate-300">Next reward in</span>
                <strong className="font-mono text-sm font-black tabular-nums text-[#D8FD2F]">{rewardCountdown}</strong>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-400">Runners in this stake</h2>
            {stakedRunners.map((runner) => (
              <article key={runner.id} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#151A22] p-3">
                <img src={runner.image} alt="" className="h-14 w-14 rounded-xl bg-[#0D1219] object-contain p-1" />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-black">{runner.name}</h3>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500">#{runner.serial} · {runner.health ?? 10} HP</p>
                </div>
                <span className={`text-xs font-black ${(runner.health ?? 10) > 0 ? 'text-[#D8FD2F]' : 'text-slate-500'}`}>
                  {(runner.health ?? 10) > 0
                    ? `+${formatCurrency(runner.dailyReward)}/day`
                    : 'Repair to earn'}
                </span>
              </article>
            ))}
          </section>

          <div className="flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-[10px] leading-4 text-amber-100/80">
            <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <p>Unstaking releases every runner in this batch. They will remain unavailable on Track for 24 hours after unstaking.</p>
          </div>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => void stopStaking()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#1B2028] py-3 text-xs font-black uppercase tracking-wide text-white transition-colors hover:border-amber-300/50 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isProcessing ? <Loader2 className="h-4 w-4 animate-spin" /> : <UnlockKeyhole className="h-4 w-4" />}
            {isProcessing ? 'Updating stake…' : 'Unstake all runners'}
          </button>
        </>
      ) : (
        <>
          <section className="rounded-2xl border border-white/10 bg-[#111821] p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-500">Selected daily reward</span>
                <p className="mt-1 text-2xl font-black text-[#D8FD2F]">{formatCurrency(dailyReward)}<span className="ml-1 text-xs font-bold text-slate-400">/ day</span></p>
              </div>
              <div className="rounded-xl bg-[#D8FD2F]/10 p-3 text-[#D8FD2F]">
                <TimerReset className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-3 text-[10px] leading-4 text-slate-400">
              Your first reward is credited after 24 hours. Each reward starts a new 24-hour cycle. Staked runners cannot be selected for Track.
            </p>
          </section>

          <div className="flex items-center justify-between">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-300">Choose runners</h2>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[9px] font-black text-slate-400">
              {selectedRunnerIds.length} SELECTED
            </span>
          </div>

          {runners.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#151A22] p-6 text-center">
              <Footprints className="mx-auto h-8 w-8 text-slate-500" />
              <p className="mt-3 text-sm font-black">No eligible runners found</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">Purchase a runner to start earning VRS rewards.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {runners.map((runner) => {
                const isCoolingDown = (account.runnerCooldowns[runner.id] || 0) > now;
                const isSelected = selectedRunnerIds.includes(runner.id);
                const cooldown = isCoolingDown
                  ? formatTimeRemaining(account.runnerCooldowns[runner.id] - now)
                  : '';
                return (
                  <button
                    key={runner.id}
                    type="button"
                    disabled={isCoolingDown}
                    aria-pressed={isSelected}
                    onClick={() => toggleRunner(runner.id, isCoolingDown)}
                    className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      isSelected
                        ? 'border-[#D8FD2F]/50 bg-[#D8FD2F]/[0.07]'
                        : 'border-white/10 bg-[#151A22] hover:border-white/20'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <img src={runner.image} alt="" className="h-16 w-16 rounded-xl bg-[#0D1219] object-contain p-1" />
                      {isCoolingDown && (
                        <span className="absolute inset-0 grid place-items-center rounded-xl bg-black/55 text-amber-200">
                          <Hourglass className="h-5 w-5" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-black">{runner.name}</h3>
                      <p className="mt-0.5 text-[10px] text-slate-500">#{runner.serial}</p>
                      <p className={`mt-1 text-[10px] font-bold ${isCoolingDown ? 'text-amber-300' : 'text-slate-400'}`}>
                        {isCoolingDown ? `Track cooldown · ${cooldown}` : `${formatCurrency(runner.dailyReward)} per day`}
                      </p>
                    </div>
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${
                      isSelected ? 'border-[#D8FD2F] bg-[#D8FD2F] text-black' : 'border-white/20 text-transparent'
                    }`}>
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={isProcessing || selectedRunnerIds.length === 0}
            onClick={() => void startStaking()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D8FD2F] py-3.5 text-xs font-black uppercase tracking-wide text-black transition-colors hover:bg-[#c9ee20] disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
          >
            {isProcessing ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
            {isProcessing ? 'Starting stake…' : `Stake ${selectedRunnerIds.length || ''} runner${selectedRunnerIds.length === 1 ? '' : 's'}`}
          </button>
        </>
      )}

      <p className="text-center text-[9px] leading-4 text-slate-600">
        {account.runnerStake
          ? depletedRunners.length > 0
            ? allStakedRunnersDepleted
              ? 'Repair at least one staked Runner to resume VRS rewards.'
              : 'Rewards continue from healthy Runners every 24 hours.'
            : 'VRS rewards are credited to your wallet automatically every 24 hours.'
          : 'Select one or more runners. Staking multiple runners combines their daily rewards and they must be unstaked together.'}
      </p>
    </div>
  );
};

export default VrsTab;

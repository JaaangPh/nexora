export const DIRECT_REFERRAL_REWARD_PERCENTAGE = 20;
export const SECOND_GENERATION_REFERRAL_REWARD_PERCENTAGE = 10;
export const THIRD_GENERATION_REFERRAL_REWARD_PERCENTAGE = 5;
export const REPEAT_REFERRAL_REWARD_AMOUNT = 50;
export const MAX_REFERRAL_REWARD_GENERATION = 3;

export interface ReferralReward {
  referrerId: string;
  generation: number;
  amount: number;
}

export function getReferralRewards(
  referrerIds: Array<string | undefined>,
  buyerId: string,
  purchasePrice: number,
  isRepeatPurchase: boolean,
): ReferralReward[] {
  const seenReferrers = new Set([buyerId]);

  return referrerIds
    .slice(0, isRepeatPurchase ? 1 : MAX_REFERRAL_REWARD_GENERATION)
    .flatMap((referrerId, index) => {
      if (!referrerId || seenReferrers.has(referrerId)) return [];
      seenReferrers.add(referrerId);

      const generation = index + 1;
      const percentage = generation === 1
        ? DIRECT_REFERRAL_REWARD_PERCENTAGE
        : generation === 2
          ? SECOND_GENERATION_REFERRAL_REWARD_PERCENTAGE
          : THIRD_GENERATION_REFERRAL_REWARD_PERCENTAGE;
      const amount = isRepeatPurchase
        ? REPEAT_REFERRAL_REWARD_AMOUNT
        : Math.round(purchasePrice * percentage) / 100;

      return [{
        referrerId,
        generation,
        amount,
      }];
    });
}

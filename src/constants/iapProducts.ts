// src/constants/iapProducts.ts - Standardized Play Console / RevenueCat Product SKU Catalog
import type { VipAvatarKey } from './avatars';

export type IapProductType = 'non_consumable' | 'consumable';

export interface IapAvatarReward {
  avatarId: VipAvatarKey;
}

export interface IapCurrencyReward {
  coins: number;
  gems: number;
}

export interface IapProductDefinition {
  productId: string;
  shopItemId: string;
  title: string;
  type: IapProductType;
  fallbackDisplayPrice: string;
  fallbackUsdPriceLabel: string;
  fallbackAmountUsd: number;
  reward: IapAvatarReward | IapCurrencyReward;
}

export function isIapAvatarReward(
  reward: IapAvatarReward | IapCurrencyReward
): reward is IapAvatarReward {
  return 'avatarId' in reward;
}

export const IAP_PRODUCTS: Readonly<Record<string, IapProductDefinition>> = {
  // --- NON-CONSUMABLE VIP STORE EXCLUSIVE AVATARS ---
  rivalcard_avatar_robo_king: {
    productId: 'rivalcard_avatar_robo_king',
    shopItemId: 'avatar_robo_king',
    title: 'Robo King',
    type: 'non_consumable',
    fallbackDisplayPrice: '$1.99',
    fallbackUsdPriceLabel: '$1.99 USD',
    fallbackAmountUsd: 1.99,
    reward: { avatarId: 'robo_king' },
  },
  rivalcard_avatar_golden_phoenix: {
    productId: 'rivalcard_avatar_golden_phoenix',
    shopItemId: 'avatar_golden_phoenix',
    title: 'Golden Phoenix',
    type: 'non_consumable',
    fallbackDisplayPrice: '$1.99',
    fallbackUsdPriceLabel: '$1.99 USD',
    fallbackAmountUsd: 1.99,
    reward: { avatarId: 'golden_phoenix' },
  },
  rivalcard_avatar_grand_maester: {
    productId: 'rivalcard_avatar_grand_maester',
    shopItemId: 'avatar_grand_maester',
    title: 'Grand Maester',
    type: 'non_consumable',
    fallbackDisplayPrice: '$1.99',
    fallbackUsdPriceLabel: '$1.99 USD',
    fallbackAmountUsd: 1.99,
    reward: { avatarId: 'grand_maester' },
  },
  rivalcard_avatar_cyber_samurai: {
    productId: 'rivalcard_avatar_cyber_samurai',
    shopItemId: 'avatar_cyber_samurai',
    title: 'Cyber Samurai',
    type: 'non_consumable',
    fallbackDisplayPrice: '$2.99',
    fallbackUsdPriceLabel: '$2.99 USD',
    fallbackAmountUsd: 2.99,
    reward: { avatarId: 'cyber_samurai' },
  },

  // --- CONSUMABLE COIN PACKS ---
  rivalcard_coins_1500: {
    productId: 'rivalcard_coins_1500',
    shopItemId: 'pack_coins_starter',
    title: 'Starter Pouch',
    type: 'consumable',
    fallbackDisplayPrice: '$0.99',
    fallbackUsdPriceLabel: '$0.99 USD',
    fallbackAmountUsd: 0.99,
    reward: { coins: 1500, gems: 0 },
  },
  rivalcard_coins_3500: {
    productId: 'rivalcard_coins_3500',
    shopItemId: 'pack_coins_stash',
    title: 'Rival Stash',
    type: 'consumable',
    fallbackDisplayPrice: '$1.99',
    fallbackUsdPriceLabel: '$1.99 USD',
    fallbackAmountUsd: 1.99,
    reward: { coins: 3500, gems: 0 },
  },
  rivalcard_coins_6000: {
    productId: 'rivalcard_coins_6000',
    shopItemId: 'pack_coins_vault',
    title: 'Champion Vault',
    type: 'consumable',
    fallbackDisplayPrice: '$2.99',
    fallbackUsdPriceLabel: '$2.99 USD',
    fallbackAmountUsd: 2.99,
    reward: { coins: 6000, gems: 0 },
  },

  // --- CONSUMABLE GEM PACKS ---
  rivalcard_gems_30: {
    productId: 'rivalcard_gems_30',
    shopItemId: 'pack_gems_handful',
    title: 'Handful of Gems',
    type: 'consumable',
    fallbackDisplayPrice: '$0.99',
    fallbackUsdPriceLabel: '$0.99 USD',
    fallbackAmountUsd: 0.99,
    reward: { coins: 0, gems: 30 },
  },
  rivalcard_gems_75: {
    productId: 'rivalcard_gems_75',
    shopItemId: 'pack_gems_satchel',
    title: 'Gem Satchel',
    type: 'consumable',
    fallbackDisplayPrice: '$1.99',
    fallbackUsdPriceLabel: '$1.99 USD',
    fallbackAmountUsd: 1.99,
    reward: { coins: 0, gems: 75 },
  },
  rivalcard_gems_130: {
    productId: 'rivalcard_gems_130',
    shopItemId: 'pack_gems_chest',
    title: 'Royal Gem Chest',
    type: 'consumable',
    fallbackDisplayPrice: '$2.99',
    fallbackUsdPriceLabel: '$2.99 USD',
    fallbackAmountUsd: 2.99,
    reward: { coins: 0, gems: 130 },
  },
} as const;

export const IAP_PRODUCT_LIST: readonly IapProductDefinition[] = Object.values(IAP_PRODUCTS);

export const IAP_PRODUCT_IDS: readonly string[] = Object.keys(IAP_PRODUCTS);

const IAP_BY_SHOP_ITEM_ID: Readonly<Record<string, IapProductDefinition>> =
  IAP_PRODUCT_LIST.reduce((acc, product) => {
    acc[product.shopItemId] = product;
    return acc;
  }, {} as Record<string, IapProductDefinition>);

export function getIapProductById(productId?: string | null): IapProductDefinition | undefined {
  if (!productId || typeof productId !== 'string') return undefined;
  return IAP_PRODUCTS[productId.trim()];
}

export function getIapProductByShopItemId(
  shopItemId?: string | null
): IapProductDefinition | undefined {
  if (!shopItemId || typeof shopItemId !== 'string') return undefined;
  return IAP_BY_SHOP_ITEM_ID[shopItemId.trim()];
}

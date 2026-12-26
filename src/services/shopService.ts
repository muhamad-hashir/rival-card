// src/services/shopService.ts - Cosmetics catalog, currency packs, inventory tracking, and purchasing service
import AsyncStorage from '@react-native-async-storage/async-storage';
import { playerProfileService } from './playerProfileService';
import { getIapProductByShopItemId } from '../constants/iapProducts';
import { iapService } from './iapService';
import {
  AVATAR_CATALOG,
  DEFAULT_AVATAR_ID,
  VIP_AVATAR_CATALOG,
} from '../constants/avatars';

export type ShopCategory = 'card_backs' | 'avatars' | 'emotes' | 'currency';

export type ShopUnlockType = 'coins' | 'gems' | 'level_coins' | 'iap';

export interface ShopItemPrice {
  currency: 'coins' | 'gems' | 'usd';
  amount: number;
}

export interface ShopItemPreviewStyle {
  primaryColor: string;
  secondaryColor?: string;
  accentColor?: string;
  borderColor?: string;
  emoji?: string;
  text?: string;
  gradient?: string[];
}

export interface ShopItem {
  id: string;
  name: string;
  category: ShopCategory;
  price: ShopItemPrice;
  usdPrice?: string;
  packType?: 'coins' | 'gems';
  packAmount?: number;
  googlePlayProductId?: string;
  isDefault?: boolean;
  isLocked?: boolean;
  purchasesUnavailable?: boolean;
  unlockType?: ShopUnlockType;
  isRealMoneyExclusive?: boolean;
  comingSoon?: boolean;
  requiredLevel?: number;
  gemCost?: number;
  avatarKey?: string;
  image?: any;
  previewStyle: ShopItemPreviewStyle;
  description?: string;
}

function safePngRequire(loader: () => any): any {
  try {
    return loader();
  } catch {
    // Node `tsx --test` does not parse binary PNG imports; Metro bundler still indexes static require literals.
    return null;
  }
}

export const STORE_ITEM_IMAGES: Readonly<Record<string, any>> = {
  card_back_classic: safePngRequire(() => require('../../assets/store/card_backs/classic_back.png')),
  card_back_crimson: safePngRequire(() => require('../../assets/store/card_backs/crimson_flame.png')),
  card_back_golden: safePngRequire(() => require('../../assets/store/card_backs/golden_rim.png')),
  card_back_cyber: safePngRequire(() => require('../../assets/store/card_backs/cyber_neon.png')),
};

export function getShopItemImageSource(itemId: string): any {
  return STORE_ITEM_IMAGES[itemId] ?? null;
}

/**
 * Edge-to-edge, large-logo variants of the paid card backs. The detailed store art becomes
 * unreadable at in-match card sizes (34-84dp), so matches use these and the Shop keeps the originals.
 */
/** Small pictures for the store: the full ones are 896 x 1200 and slow to open on a simple phone. */
const PREVIEW_CARD_BACK_IMAGES: Readonly<Record<string, any>> = {
  card_back_classic: safePngRequire(() => require('../../assets/store/card_backs/preview/classic_back.png')),
  card_back_crimson: safePngRequire(() => require('../../assets/store/card_backs/preview/crimson_flame.png')),
  card_back_golden: safePngRequire(() => require('../../assets/store/card_backs/preview/golden_rim.png')),
  card_back_cyber: safePngRequire(() => require('../../assets/store/card_backs/preview/cyber_neon.png')),
};

export function getCardBackPreviewSource(itemId: string): any | null {
  return PREVIEW_CARD_BACK_IMAGES[itemId] ?? getShopItemImageSource(itemId);
}

const IN_MATCH_CARD_BACK_IMAGES: Readonly<Record<string, any>> = {
  card_back_crimson: safePngRequire(() => require('../../assets/store/card_backs/in_match/crimson_flame.png')),
  card_back_golden: safePngRequire(() => require('../../assets/store/card_backs/in_match/golden_rim.png')),
  card_back_cyber: safePngRequire(() => require('../../assets/store/card_backs/in_match/cyber_neon.png')),
};

export function getInMatchCardBackSource(itemId: string): any {
  return IN_MATCH_CARD_BACK_IMAGES[itemId] ?? getShopItemImageSource(itemId);
}

export interface CategoryMeta {
  key: ShopCategory;
  label: string;
  icon: string;
}

export const SHOP_CATEGORIES: readonly CategoryMeta[] = [
  { key: 'card_backs', label: 'Card Backs', icon: 'cards' },
  { key: 'avatars', label: 'Avatars', icon: 'person' },
  { key: 'emotes', label: 'Emotes', icon: 'chat' },
  { key: 'currency', label: 'Coins & Gems', icon: 'coins' },
] as const;

export const SHOP_CATALOG: readonly ShopItem[] = [
  // --- CARD BACKS ---
  {
    id: 'card_back_classic',
    name: 'Classic Slate',
    category: 'card_backs',
    price: { currency: 'coins', amount: 0 },
    isDefault: true,
    image: STORE_ITEM_IMAGES.card_back_classic,
    previewStyle: {
      primaryColor: '#1E293B',
      secondaryColor: '#334155',
      borderColor: '#475569',
    },
    description: 'The standard slate navy card back for seasoned card rivals.',
  },
  {
    id: 'card_back_crimson',
    name: 'Crimson Flame',
    category: 'card_backs',
    price: { currency: 'coins', amount: 8000 },
    image: STORE_ITEM_IMAGES.card_back_crimson,
    previewStyle: {
      primaryColor: '#DC2626',
      secondaryColor: '#EF4444',
      borderColor: '#B91C1C',
    },
    description: 'Blazing red finish that radiates confidence and heat.',
  },
  {
    id: 'card_back_golden',
    name: 'Golden Rim',
    category: 'card_backs',
    price: { currency: 'coins', amount: 12000 },
    image: STORE_ITEM_IMAGES.card_back_golden,
    previewStyle: {
      primaryColor: '#CA8A04',
      secondaryColor: '#FACC15',
      borderColor: '#EAB308',
    },
    description: 'Luxurious brushed gold trim fit for champions.',
  },
  {
    id: 'card_back_cyber',
    name: 'Cyber Neon',
    category: 'card_backs',
    price: { currency: 'gems', amount: 50 },
    image: STORE_ITEM_IMAGES.card_back_cyber,
    previewStyle: {
      primaryColor: '#06B6D4',
      secondaryColor: '#22D3EE',
      borderColor: '#0891B2',
    },
    description: 'Electric cyan glow pulled straight from cyberspace.',
  },

  // --- AVATARS (EXCLUDES STARTER 'fox' & 'bot'; VIP STORE EXCLUSIVES + LEVEL/COIN UNLOCKABLES) ---
  ...VIP_AVATAR_CATALOG.map(
    (vip): ShopItem => ({
      id: vip.shopId,
      avatarKey: vip.id,
      name: vip.label,
      category: 'avatars',
      price: { currency: 'usd', amount: getIapProductByShopItemId(vip.shopId)?.fallbackAmountUsd ?? 1.99 },
      usdPrice: getIapProductByShopItemId(vip.shopId)?.fallbackUsdPriceLabel ?? '$1.99 USD',
      googlePlayProductId: getIapProductByShopItemId(vip.shopId)?.productId ?? `rivalcard_avatar_${vip.id}`,
      unlockType: 'iap',
      isRealMoneyExclusive: true,
      comingSoon: true,
      isLocked: true,
      purchasesUnavailable: true,
      previewStyle: {
        primaryColor: vip.bgColor,
        accentColor: vip.accentColor,
        borderColor: vip.borderColor,
        emoji: vip.emoji,
      },
      description: vip.description,
    })
  ),
  ...AVATAR_CATALOG.filter((avatar) => avatar.coinCost > 0).map(
    (avatar): ShopItem => ({
      id: avatar.id,
      avatarKey: avatar.id,
      name: avatar.label,
      category: 'avatars',
      price: { currency: 'coins', amount: avatar.coinCost },
      unlockType: 'level_coins',
      requiredLevel: avatar.requiredLevel,
      gemCost: avatar.gemCost,
      previewStyle: {
        primaryColor: avatar.bgColor,
        accentColor: avatar.accentColor,
        borderColor: avatar.accentColor,
        emoji: avatar.emoji,
      },
      description:
        avatar.gemCost > 0
          ? `Unlocks at Level ${avatar.requiredLevel} for ${avatar.coinCost.toLocaleString()} Coins + ${avatar.gemCost} Gems.`
          : `Unlocks at Level ${avatar.requiredLevel} for ${avatar.coinCost.toLocaleString()} Coins.`,
    })
  ),

  // --- EMOTES / QUICK CHAT (4 COIN EMOTES + 5 GEM EMOTES) ---
  {
    id: 'emote_thinking',
    name: 'Thinking...',
    category: 'emotes',
    price: { currency: 'coins', amount: 1200 },
    previewStyle: {
      primaryColor: '#3B82F6',
      borderColor: '#1D4ED8',
      emoji: '🤔',
      text: 'Thinking...',
    },
    description: 'Signal to opponents that you are plotting a 4-move mastermind turn.',
  },
  {
    id: 'emote_oops',
    name: 'Oops!',
    category: 'emotes',
    price: { currency: 'coins', amount: 2000 },
    previewStyle: {
      primaryColor: '#EF4444',
      borderColor: '#B91C1C',
      emoji: '😅',
      text: 'Oops!',
    },
    description: 'Playful mistake confession when plans go sideways.',
  },
  {
    id: 'emote_gg',
    name: 'GG!',
    category: 'emotes',
    price: { currency: 'coins', amount: 3200 },
    previewStyle: {
      primaryColor: '#22C55E',
      borderColor: '#15803D',
      emoji: '🤝',
      text: 'GG!',
    },
    description: 'Good Game! Show ultimate respect to worthy rivals.',
  },
  {
    id: 'emote_nice_try',
    name: 'Nice Try!',
    category: 'emotes',
    price: { currency: 'coins', amount: 4500 },
    previewStyle: {
      primaryColor: '#F59E0B',
      borderColor: '#D97706',
      emoji: '😏',
      text: 'Nice Try!',
    },
    description: 'Cheeky reaction after surviving a Wild Draw 4 attack.',
  },
  {
    id: 'emote_close_one',
    name: 'Close One!',
    category: 'emotes',
    price: { currency: 'gems', amount: 15 },
    previewStyle: {
      primaryColor: '#0EA5E9',
      borderColor: '#0369A1',
      emoji: '😬',
      text: 'Close One!',
    },
    description: 'Barely dodged disaster on the final card.',
  },
  {
    id: 'emote_too_slow',
    name: 'Too Slow!',
    category: 'emotes',
    price: { currency: 'gems', amount: 15 },
    previewStyle: {
      primaryColor: '#8B5CF6',
      borderColor: '#6D28D9',
      emoji: '⏱️',
      text: 'Too Slow!',
    },
    description: 'Tease rivals when they hesitate or miss a Catch Rival call.',
  },
  {
    id: 'emote_unlucky',
    name: 'Unlucky!',
    category: 'emotes',
    price: { currency: 'gems', amount: 15 },
    previewStyle: {
      primaryColor: '#EC4899',
      borderColor: '#BE185D',
      emoji: '🎲',
      text: 'Unlucky!',
    },
    description: 'Sympathetic shrug when the draw pile hits them hard.',
  },
  {
    id: 'emote_rematch',
    name: 'Rematch?',
    category: 'emotes',
    price: { currency: 'gems', amount: 20 },
    previewStyle: {
      primaryColor: '#10B981',
      borderColor: '#047857',
      emoji: '⚔️',
      text: 'Rematch?',
    },
    description: 'Challenge your rival to run it back right away.',
  },
  {
    id: 'emote_no_mercy',
    name: 'No Mercy!',
    category: 'emotes',
    price: { currency: 'gems', amount: 20 },
    previewStyle: {
      primaryColor: '#DC2626',
      borderColor: '#991B1B',
      emoji: '🔥',
      text: 'No Mercy!',
    },
    description: 'Drop a stacked +4 or Rival Swap without holding back.',
  },

  // --- COINS & GEMS PACKS (GOOGLE PLAY BILLING READY) ---
  {
    id: 'pack_coins_starter',
    name: 'Starter Pouch',
    category: 'currency',
    price: { currency: 'usd', amount: 0.99 },
    usdPrice: '$0.99 USD',
    packType: 'coins',
    packAmount: 1500,
    googlePlayProductId: 'rivalcard_coins_1500',
    unlockType: 'iap',
    isRealMoneyExclusive: true,
    comingSoon: true,
    isLocked: true,
    purchasesUnavailable: true,
    previewStyle: {
      primaryColor: '#FEF3C7',
      secondaryColor: '#F59E0B',
      borderColor: '#D97706',
      text: '1,500 Coins',
    },
    description: '1,500 Coins to kickstart your Rival collection.',
  },
  {
    id: 'pack_coins_stash',
    name: 'Rival Stash',
    category: 'currency',
    price: { currency: 'usd', amount: 1.99 },
    usdPrice: '$1.99 USD',
    packType: 'coins',
    packAmount: 3500,
    googlePlayProductId: 'rivalcard_coins_3500',
    unlockType: 'iap',
    isRealMoneyExclusive: true,
    comingSoon: true,
    isLocked: true,
    purchasesUnavailable: true,
    previewStyle: {
      primaryColor: '#FDE68A',
      secondaryColor: '#F59E0B',
      borderColor: '#B45309',
      text: '3,500 Coins',
    },
    description: '3,500 Coins with bonus value for regular challengers.',
  },
  {
    id: 'pack_coins_vault',
    name: 'Champion Vault',
    category: 'currency',
    price: { currency: 'usd', amount: 2.99 },
    usdPrice: '$2.99 USD',
    packType: 'coins',
    packAmount: 6000,
    googlePlayProductId: 'rivalcard_coins_6000',
    unlockType: 'iap',
    isRealMoneyExclusive: true,
    comingSoon: true,
    isLocked: true,
    purchasesUnavailable: true,
    previewStyle: {
      primaryColor: '#FCD34D',
      secondaryColor: '#D97706',
      borderColor: '#92400E',
      text: '6,000 Coins',
    },
    description: '6,000 Coins — best coin value for high-stakes rivals.',
  },
  {
    id: 'pack_gems_handful',
    name: 'Handful of Gems',
    category: 'currency',
    price: { currency: 'usd', amount: 0.99 },
    usdPrice: '$0.99 USD',
    packType: 'gems',
    packAmount: 30,
    googlePlayProductId: 'rivalcard_gems_30',
    unlockType: 'iap',
    isRealMoneyExclusive: true,
    comingSoon: true,
    isLocked: true,
    purchasesUnavailable: true,
    previewStyle: {
      primaryColor: '#E0F2FE',
      secondaryColor: '#0EA5E9',
      borderColor: '#0284C7',
      text: '30 Gems',
    },
    description: '30 Gems for premium card backs and future drops.',
  },
  {
    id: 'pack_gems_satchel',
    name: 'Gem Satchel',
    category: 'currency',
    price: { currency: 'usd', amount: 1.99 },
    usdPrice: '$1.99 USD',
    packType: 'gems',
    packAmount: 75,
    googlePlayProductId: 'rivalcard_gems_75',
    unlockType: 'iap',
    isRealMoneyExclusive: true,
    comingSoon: true,
    isLocked: true,
    purchasesUnavailable: true,
    previewStyle: {
      primaryColor: '#BAE6FD',
      secondaryColor: '#0284C7',
      borderColor: '#0369A1',
      text: '75 Gems',
    },
    description: '75 Gems packed for Cyber Neon & upcoming exclusives.',
  },
  {
    id: 'pack_gems_chest',
    name: 'Royal Gem Chest',
    category: 'currency',
    price: { currency: 'usd', amount: 2.99 },
    usdPrice: '$2.99 USD',
    packType: 'gems',
    packAmount: 130,
    googlePlayProductId: 'rivalcard_gems_130',
    unlockType: 'iap',
    isRealMoneyExclusive: true,
    comingSoon: true,
    isLocked: true,
    purchasesUnavailable: true,
    previewStyle: {
      primaryColor: '#7DD3FC',
      secondaryColor: '#0369A1',
      borderColor: '#075985',
      text: '130 Gems',
    },
    description: '130 Gems — maximum gem haul for grandmasters.',
  },
] as const;

export interface PlayerInventory {
  ownedItemIds: string[];
  equippedItems: Record<ShopCategory, string>;
}

export const INVENTORY_STORAGE_KEY = '@rivalcard:inventory';

export const IAP_UNAVAILABLE_MESSAGE =
  'In-app purchases will unlock once Rival Card goes live on Google Play!';

const memoryStorage: Record<string, string> = {};

async function storageGet(key: string): Promise<string | null> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(key);
      if (val !== null) return val;
    }
    const val = await AsyncStorage.getItem(key);
    if (val !== null) return val;
    return memoryStorage[key] || null;
  } catch {
    return memoryStorage[key] || null;
  }
}

async function storageSet(key: string, value: string): Promise<void> {
  memoryStorage[key] = value;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
    await AsyncStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

async function storageRemove(key: string): Promise<void> {
  delete memoryStorage[key];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
    await AsyncStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export const DEFAULT_INVENTORY: PlayerInventory = {
  ownedItemIds: SHOP_CATALOG.filter((i) => i.isDefault).map((i) => i.id),
  equippedItems: {
    card_backs: 'card_back_classic',
    avatars: DEFAULT_AVATAR_ID,
    emotes: '',
    currency: '',
  },
};

type InventorySubscriber = (inventory: PlayerInventory) => void;

class ShopService {
  private cachedInventory: PlayerInventory | null = null;
  private subscribers: Set<InventorySubscriber> = new Set();

  /**
   * Returns all items for a given category.
   */
  public getItemsByCategory(category: ShopCategory): ShopItem[] {
    return SHOP_CATALOG.filter((item) => item.category === category);
  }

  /**
   * Finds a shop item by its ID.
   */
  public getItemById(id: string): ShopItem | undefined {
    return SHOP_CATALOG.find((item) => item.id === id);
  }

  /**
   * Loads and caches the player's inventory.
   */
  public async getInventory(forceReload = false): Promise<PlayerInventory> {
    if (this.cachedInventory && !forceReload) {
      return this.cachedInventory;
    }

    try {
      const raw = await storageGet(INVENTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const validIds = new Set(SHOP_CATALOG.map((item) => item.id));
        const persistedOwned = Array.isArray(parsed.ownedItemIds)
          ? parsed.ownedItemIds.filter((id: string) => validIds.has(id))
          : [];
        const ownedSet = new Set<string>([
          ...DEFAULT_INVENTORY.ownedItemIds,
          ...persistedOwned,
        ]);

        const rawEquipped = parsed.equippedItems || {};
        const equippedCardBack =
          typeof rawEquipped.card_backs === 'string' && this.getItemById(rawEquipped.card_backs)
            ? rawEquipped.card_backs
            : DEFAULT_INVENTORY.equippedItems.card_backs;

        const inventory: PlayerInventory = {
          ownedItemIds: Array.from(ownedSet),
          equippedItems: {
            card_backs: equippedCardBack,
            avatars:
              typeof rawEquipped.avatars === 'string' && rawEquipped.avatars
                ? rawEquipped.avatars
                : DEFAULT_INVENTORY.equippedItems.avatars,
            emotes:
              typeof rawEquipped.emotes === 'string' && this.getItemById(rawEquipped.emotes)
                ? rawEquipped.emotes
                : '',
            currency: '',
          },
        };

        this.cachedInventory = inventory;
        return inventory;
      }
    } catch (err) {
      console.warn('Failed to load shop inventory from storage:', err);
    }

    this.cachedInventory = {
      ownedItemIds: [...DEFAULT_INVENTORY.ownedItemIds],
      equippedItems: { ...DEFAULT_INVENTORY.equippedItems },
    };
    await storageSet(INVENTORY_STORAGE_KEY, JSON.stringify(this.cachedInventory));
    return this.cachedInventory;
  }

  /**
   * Purchase an item from the shop.
   * Gates IAP / currency packs until Google Play Billing is enabled.
   * Deducts currency and equips the newly bought item.
   */
  public async buyItem(
    itemId: string
  ): Promise<{ success: boolean; error?: string; inventory?: PlayerInventory }> {
    const item = this.getItemById(itemId);
    if (!item) {
      return { success: false, error: 'Item not found in catalog' };
    }

    if (item.unlockType === 'iap') {
      if (iapService.isIapConfigured()) {
        const iapRes = await iapService.purchaseIapProduct(item.googlePlayProductId || item.id);
        if (!iapRes.success) {
          return {
            success: false,
            error: iapRes.error || iapRes.message,
          };
        }
        const inventory = await this.getInventory();
        return { success: true, inventory };
      }

      if (item.category === 'currency') {
        return {
          success: false,
          error: IAP_UNAVAILABLE_MESSAGE,
        };
      }

      return {
        success: false,
        error: 'Real-money Store & VIP packs coming in the next update!',
      };
    }

    if (item.category === 'currency') {
      return {
        success: false,
        error: IAP_UNAVAILABLE_MESSAGE,
      };
    }

    if (item.isRealMoneyExclusive || item.comingSoon) {
      return {
        success: false,
        error: 'Real-money Store & VIP packs coming in the next update!',
      };
    }

    if (item.purchasesUnavailable || item.isLocked) {
      return {
        success: false,
        error: 'Store testing mode: Premium unlocks will be available at global launch!',
      };
    }

    if (item.unlockType === 'level_coins' && item.avatarKey) {
      const unlockRes = await playerProfileService.unlockAvatar(item.avatarKey);
      if (!unlockRes.success) {
        return {
          success: false,
          error: unlockRes.error || 'Unable to unlock avatar.',
        };
      }
      const inventory = await this.getInventory();
      return { success: true, inventory };
    }

    const inventory = await this.getInventory();

    // Already owned
    if (inventory.ownedItemIds.includes(itemId)) {
      if (inventory.equippedItems[item.category] !== itemId) {
        await this.equipItem(item.category, itemId);
      }
      return { success: true, inventory: this.cachedInventory || inventory };
    }

    // Currency deduction
    const coinsNeeded = item.price.currency === 'coins' ? item.price.amount : 0;
    const gemsNeeded = item.price.currency === 'gems' ? item.price.amount : 0;

    const deducted = await playerProfileService.deductCurrency(coinsNeeded, gemsNeeded);
    if (!deducted) {
      const currencyLabel = item.price.currency === 'coins' ? 'coins' : 'gems';
      return { success: false, error: `Not enough ${currencyLabel}!` };
    }

    // Add to owned list and auto-equip. Read again: items from the online save may have arrived while paying.
    const latest = await this.getInventory();
    const updatedOwned = Array.from(new Set([...latest.ownedItemIds, itemId]));
    const updatedEquipped = {
      ...latest.equippedItems,
      [item.category]: itemId,
    };

    const updated: PlayerInventory = {
      ownedItemIds: updatedOwned,
      equippedItems: updatedEquipped,
    };

    this.cachedInventory = updated;
    await storageSet(INVENTORY_STORAGE_KEY, JSON.stringify(updated));
    this.notify();

    return { success: true, inventory: updated };
  }

  /**
   * Equips an owned item.
   */
  public async equipItem(category: ShopCategory, itemId: string): Promise<PlayerInventory> {
    const inventory = await this.getInventory();

    if (!inventory.ownedItemIds.includes(itemId)) {
      throw new Error(`Cannot equip unowned item: ${itemId}`);
    }

    const updated: PlayerInventory = {
      ...inventory,
      equippedItems: {
        ...inventory.equippedItems,
        [category]: itemId,
      },
    };

    this.cachedInventory = updated;
    await storageSet(INVENTORY_STORAGE_KEY, JSON.stringify(updated));
    this.notify();

    return updated;
  }

  /**
   * Returns the currently equipped ShopItem for a given category.
   */
  public async getEquippedItem(category: ShopCategory): Promise<ShopItem> {
    const inventory = await this.getInventory();
    const equippedId = inventory.equippedItems[category] || DEFAULT_INVENTORY.equippedItems[category];
    const item = this.getItemById(equippedId);
    if (item) return item;

    // Fallback to default item for this category
    const defaultItem = SHOP_CATALOG.find((i) => i.category === category && i.isDefault);
    return defaultItem || SHOP_CATALOG[0];
  }

  /**
   * Merges remote item IDs into local inventory, preserving all existing items.
   */
  public async mergeInventory(remoteItemIds: string[]): Promise<PlayerInventory> {
    if (!remoteItemIds || !Array.isArray(remoteItemIds) || remoteItemIds.length === 0) {
      return this.getInventory();
    }
    const validIds = new Set(SHOP_CATALOG.map((item) => item.id));
    const filteredRemote = remoteItemIds.filter((id) => validIds.has(id));
    const current = await this.getInventory();
    const mergedOwned = Array.from(new Set([...current.ownedItemIds, ...filteredRemote]));
    const updated: PlayerInventory = {
      ...current,
      ownedItemIds: mergedOwned,
    };
    this.cachedInventory = updated;
    await storageSet(INVENTORY_STORAGE_KEY, JSON.stringify(updated));
    this.notify();
    return updated;
  }

  /**
   * Adds the items of the player's account and equips its choice. Items on this phone always stay.
   */
  public async addAccountItems(
    ownedIds: readonly string[],
    equipped: Partial<Record<ShopCategory, string>>
  ): Promise<void> {
    const current = await this.getInventory();
    const added = ownedIds.filter((id) => this.getItemById(id) && !current.ownedItemIds.includes(id));
    const ownedItemIds = [...current.ownedItemIds, ...added];
    const equippedItems = { ...current.equippedItems };
    let hasChanged = added.length > 0;
    for (const [category, id] of Object.entries(equipped) as [ShopCategory, string][]) {
      if (equippedItems[category] === id || !ownedItemIds.includes(id)) continue;
      equippedItems[category] = id;
      hasChanged = true;
    }
    if (!hasChanged) return;
    this.cachedInventory = { ownedItemIds, equippedItems };
    await storageSet(INVENTORY_STORAGE_KEY, JSON.stringify(this.cachedInventory));
    this.notify();
  }

  /**
   * Subscribes to inventory mutations.
   */
  public subscribe(listener: InventorySubscriber): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private notify(): void {
    if (!this.cachedInventory) return;
    for (const listener of this.subscribers) {
      try {
        listener(this.cachedInventory);
      } catch (err) {
        console.warn('Shop subscriber error:', err);
      }
    }
  }

  /**
   * Resets inventory to defaults (for tests or guest reset).
   */
  public async resetInventory(): Promise<PlayerInventory> {
    await storageRemove(INVENTORY_STORAGE_KEY);
    this.cachedInventory = {
      ownedItemIds: [...DEFAULT_INVENTORY.ownedItemIds],
      equippedItems: { ...DEFAULT_INVENTORY.equippedItems },
    };
    this.notify();
    return this.cachedInventory;
  }
}

export const shopService = new ShopService();

/**
 * Returns the player's unlocked Shop quick-chat emotes in catalog order.
 */
export function getUnlockedShopEmotes(ownedItemIds: readonly string[]): ShopItem[] {
  const ownedSet = new Set(ownedItemIds);
  return SHOP_CATALOG.filter(
    (item) => item.category === 'emotes' && ownedSet.has(item.id)
  );
}

/**
 * Formats an unlocked Shop emote into its broadcastable in-match taunt payload.
 */
export function formatShopEmoteTauntText(
  item: Pick<ShopItem, 'name' | 'previewStyle'>
): string {
  const emoji = item.previewStyle?.emoji?.trim();
  return emoji ? `${emoji} ${item.name}` : item.name;
}

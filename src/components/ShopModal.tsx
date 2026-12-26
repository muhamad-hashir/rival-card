// src/components/ShopModal.tsx - Store in four tabs: card backs, avatars, emotes, coins and gems
import React, { useLayoutEffect, useState, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Animated, Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  ShopCategory,
  ShopItem,
  SHOP_CATEGORIES,
  shopService,
  PlayerInventory,
  DEFAULT_INVENTORY,
  IAP_UNAVAILABLE_MESSAGE,
} from '../services/shopService';
import {
  playerProfileService,
  PlayerProfile,
  isAvatarUnlocked,
  isVipAvatarUnlocked,
  normalizeAnyAvatarKey,
  VipAvatarKey,
} from '../services/playerProfileService';
import { IapCatalogProduct, iapService } from '../services/iapService';
import { getIapProductByShopItemId } from '../constants/iapProducts';
import { AvatarIcon } from './AvatarIcon';
import { ModalConfettiBurst } from './ModalConfettiBurst';
import { PAGE_PADDING, PagedModal, usePagedLayout } from './PagedModal';
import type { ModalPage } from './PagedModal';
import { COIN, GEM, ShopItemCard } from './ShopItemCard';
import type { PackSize, ShopAction } from './ShopItemCard';
import { ArcadePressable } from './ui/ArcadePressable';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';
import { SectionTitle } from './ui/SectionTitle';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { formatBalance } from '../utils/homeLayout';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import {
  adService,
  MAX_SHOP_REWARDED_ADS_PER_DAY,
  REWARDED_AD_COIN_PAYOUT,
  RewardedAdCooldownStatus,
} from '../services/adService';

const CART = require('../../assets/home/comic/icon-cart.png');
const PAGE_HEIGHT = 520;
const GAP = 8;

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TABS: Record<ShopCategory, { tab: string; color: string; icon: IconName }> = {
  card_backs: { tab: 'Cards', color: '#2F7FE0', icon: 'albums' },
  avatars: { tab: 'Avatars', color: '#8B46D6', icon: 'person' },
  emotes: { tab: 'Emotes', color: '#D9480F', icon: 'chatbubble-ellipses' },
  currency: { tab: 'Coins', color: '#1B7F40', icon: 'cash' },
};

const Balance: React.FC<{ type: 'coins' | 'gems'; amount: number }> = ({ type, amount }) => (
  <View style={styles.balance} accessible accessibilityLabel={`${amount.toLocaleString()} ${type}`}>
    <Image source={type === 'gems' ? GEM : COIN} fadeDuration={0} style={styles.balanceIcon} />
    <Text style={styles.balanceText}>{formatBalance(amount)}</Text>
  </View>
);

interface PageProps {
  children: ReactNode;
  ref?: React.Ref<React.ComponentRef<typeof ScrollView>>;
  onScrollBeginDrag?: () => void;
}

const Page: React.FC<PageProps> = ({ children, ...scroll }) => (
  <ScrollView
    {...scroll}
    style={styles.page}
    contentContainerStyle={styles.pageContent}
    showsVerticalScrollIndicator={false}
    nestedScrollEnabled
  >
    {children}
  </ScrollView>
);

export interface ShopModalProps {
  visible: boolean;
  onClose: () => void;
  initialCategory?: ShopCategory;
  /** With the 'currency' category: which packs to open on. */
  initialPacks?: 'coins' | 'gems';
}

interface PurchaseCelebrationState {
  title: string;
  subtitle: string;
  badgeText: string;
  celebrationKind: 'crown' | 'coins' | 'gems' | 'restore';
  unlockedAvatarId?: VipAvatarKey;
}

export const ShopModal: React.FC<ShopModalProps> = ({
  visible,
  onClose,
  initialCategory = 'card_backs',
  initialPacks,
}) => {
  const layout = usePagedLayout({ portraitPageHeight: PAGE_HEIGHT });
  const [inventory, setInventory] = useState<PlayerInventory>(DEFAULT_INVENTORY);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isWatchingAd, setIsWatchingAd] = useState(false);
  const [iapEnabled, setIapEnabled] = useState<boolean>(() => iapService.isIapConfigured());
  const [iapProductsById, setIapProductsById] = useState<Record<string, IapCatalogProduct>>({});
  const [isIapCatalogLoaded, setIsIapCatalogLoaded] = useState(false);
  const [purchasingProductId, setPurchasingProductId] = useState<string | null>(null);
  const [isRestoringPurchases, setIsRestoringPurchases] = useState(false);
  const [celebration, setCelebration] = useState<PurchaseCelebrationState | null>(null);
  const [adCooldown, setAdCooldown] = useState<RewardedAdCooldownStatus>({
    placement: 'shop',
    canWatch: true,
    watchedToday: 0,
    remainingWatches: MAX_SHOP_REWARDED_ADS_PER_DAY,
    maxPerDay: MAX_SHOP_REWARDED_ADS_PER_DAY,
    nextAvailableInMs: 0,
  });

  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [toastFadeAnim] = useState(() => new Animated.Value(0));

  // Opens on the gem packs, and stays there while prices load, until the player scrolls
  const itemsScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const gemPacksY = useRef<number | null>(null);
  const isHoldingGemPacks = useRef(false);
  const showGemPacks = () => {
    if (isHoldingGemPacks.current && gemPacksY.current !== null) {
      itemsScrollRef.current?.scrollTo({ y: gemPacksY.current, animated: false });
    }
  };
  useEffect(() => {
    isHoldingGemPacks.current = visible && initialCategory === 'currency' && initialPacks === 'gems';
    if (visible) showGemPacks();
    else gemPacksY.current = null;
  }, [visible, initialCategory, initialPacks]);

  // Sync inventory, profile, live IAP products, and rewarded ad cooldown on open
  useEffect(() => {
    if (visible) {
      setIapEnabled(iapService.isIapConfigured());
      shopService.getInventory().then(setInventory);
      playerProfileService.getProfile().then(setProfile);
      adService.getRewardedAdCooldownStatus('shop').then(setAdCooldown).catch(() => {});
      adService.preloadRewardedAd();
      iapService
        .fetchStoreProducts()
        .then((products) => {
          const map: Record<string, IapCatalogProduct> = {};
          for (const prod of products) {
            map[prod.productId] = prod;
          }
          setIapProductsById(map);
          setIsIapCatalogLoaded(true);
        })
        .catch(() => {
          setIsIapCatalogLoaded(true);
        });
    } else {
      setCelebration(null);
      setPurchasingProductId(null);
      setIsIapCatalogLoaded(false);
    }
  }, [visible, initialCategory]);

  useEffect(() => {
    const unsubShop = shopService.subscribe((inv) => setInventory(inv));
    const unsubProfile = playerProfileService.subscribe((p) => setProfile(p));
    const unsubPurchases = iapService.subscribePurchases((res) => {
      if (res.success) {
        if (res.profile) {
          setProfile(res.profile);
        }
        shopService.getInventory(true).then(setInventory).catch(() => {});
      }
    });
    return () => {
      unsubShop();
      unsubProfile();
      unsubPurchases();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = (message: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastFadeAnim.setValue(0);
    Animated.timing(toastFadeAnim, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    }).start();

    toastTimerRef.current = setTimeout(() => {
      Animated.timing(toastFadeAnim, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }).start(() => setToastMessage(null));
    }, 2600);
  };

  const handleEquipItem = async (item: ShopItem) => {
    try {
      hapticsService.cardSelection();
      soundService.playCardSnap();
      const updated = await shopService.equipItem(item.category, item.id);
      setInventory(updated);
      showToast(`Equipped ${item.name}!`);
    } catch (err: any) {
      showToast(err?.message || 'Could not equip item');
    }
  };

  const resolveIapItemState = (
    item: ShopItem
  ): { displayPrice: string; isSkuActive: boolean } => {
    const productDef = getIapProductByShopItemId(item.id);
    const sku = item.googlePlayProductId || productDef?.productId;
    const liveProduct = sku ? iapProductsById[sku] : undefined;

    if (iapEnabled) {
      if (liveProduct) {
        return {
          displayPrice: liveProduct.isAvailable ? liveProduct.displayPrice : 'Coming Soon',
          isSkuActive: liveProduct.isAvailable,
        };
      }
      if (isIapCatalogLoaded) {
        return { displayPrice: 'Coming Soon', isSkuActive: false };
      }
    }

    return {
      displayPrice:
        productDef?.fallbackDisplayPrice || item.usdPrice || `$${item.price.amount.toFixed(2)}`,
      isSkuActive: false,
    };
  };

  const handleBuyIapItem = async (item: ShopItem) => {
    const productDef = getIapProductByShopItemId(item.id);
    const productId = item.googlePlayProductId || productDef?.productId || item.id;

    if (!iapEnabled) {
      hapticsService.cardSnap();
      showToast(
        item.category === 'currency'
          ? IAP_UNAVAILABLE_MESSAGE
          : 'Real-money Store & VIP packs coming in the next update!'
      );
      return;
    }

    if (purchasingProductId || isRestoringPurchases) return;
    hapticsService.cardSelection();
    soundService.playCardSnap();
    setPurchasingProductId(productId);

    try {
      const result = await iapService.purchaseIapProduct(productId);
      if (result.cancelled) {
        // Silent cancel per Play Billing UX guidelines
        return;
      }

      if (result.success) {
        if (result.profile) {
          setProfile(result.profile);
        }
        const refreshedInv = await shopService.getInventory(true);
        setInventory(refreshedInv);
        hapticsService.victory();
        soundService.playWinChime();

        if (result.unlockedAvatarId) {
          setCelebration({
            title: `${item.name} Unlocked!`,
            subtitle: 'Exclusive VIP Avatar added to your collection and equipped.',
            badgeText: 'VIP EXCLUSIVE UNLOCKED',
            celebrationKind: 'crown',
            unlockedAvatarId: result.unlockedAvatarId,
          });
        } else if (result.alreadyProcessed) {
          showToast(result.message);
        } else {
          const isGemPack = item.packType === 'gems' || (result.gemsAwarded ?? 0) > 0;
          const badge =
            (result.coinsAwarded ?? 0) > 0
              ? `+${(result.coinsAwarded ?? 0).toLocaleString()} COINS`
              : `+${(result.gemsAwarded ?? 0).toLocaleString()} GEMS`;
          setCelebration({
            title: `${item.name} Purchased!`,
            subtitle: result.message,
            badgeText: badge,
            celebrationKind: isGemPack ? 'gems' : 'coins',
          });
        }
      } else {
        hapticsService.cardSnap();
        showToast(result.message || 'Purchase could not be completed.');
      }
    } catch {
      showToast('Could not connect to Google Play Billing. Please try again.');
    } finally {
      setPurchasingProductId(null);
    }
  };

  const handleRestorePurchases = async () => {
    if (!iapEnabled) {
      hapticsService.cardSnap();
      showToast(IAP_UNAVAILABLE_MESSAGE);
      return;
    }
    if (isRestoringPurchases || purchasingProductId) return;

    hapticsService.cardSelection();
    soundService.playCardSnap();
    setIsRestoringPurchases(true);

    try {
      const result = await iapService.restoreIapPurchases();
      if (result.profile) {
        setProfile(result.profile);
      }
      const refreshedInv = await shopService.getInventory(true);
      setInventory(refreshedInv);

      if (result.success && result.restoredAvatarIds.length > 0) {
        hapticsService.victory();
        soundService.playWinChime();
        setCelebration({
          title: 'VIP Purchases Restored!',
          subtitle: `${result.restoredAvatarIds.length} exclusive VIP Avatar${
            result.restoredAvatarIds.length === 1 ? '' : 's'
          } restored to your account.`,
          badgeText: `${result.restoredAvatarIds.length} RESTORED`,
          celebrationKind: 'restore',
          unlockedAvatarId: result.restoredAvatarIds[0],
        });
      } else {
        showToast(result.message);
      }
    } catch {
      showToast('Could not restore purchases. Please try again.');
    } finally {
      setIsRestoringPurchases(false);
    }
  };

  const handleBuyItem = async (item: ShopItem) => {
    if (item.unlockType === 'iap' || item.category === 'currency' || item.isRealMoneyExclusive) {
      await handleBuyIapItem(item);
      return;
    }

    if (item.comingSoon || item.purchasesUnavailable || item.isLocked) {
      hapticsService.cardSnap();
      showToast('Store testing mode: Premium unlocks will be available at global launch!');
      return;
    }

    if (item.unlockType === 'level_coins' && item.avatarKey) {
      if (isProcessing) return;
      const currentLevel = profile?.level ?? 1;
      const reqLevel = item.requiredLevel ?? 1;
      if (currentLevel < reqLevel) {
        hapticsService.cardSelection();
        showToast(`Reach Level ${reqLevel} to unlock ${item.name}!`);
        return;
      }

      setIsProcessing(true);
      try {
        const res = await playerProfileService.unlockAvatar(item.avatarKey);
        if (res.success) {
          hapticsService.victory();
          soundService.playWinChime();
          setProfile(res.profile);
          showToast(`Unlocked & Equipped ${item.name}!`);
        } else {
          hapticsService.cardSnap();
          showToast(res.error || 'Unable to unlock avatar.');
        }
      } catch {
        showToast('Transaction error. Please try again.');
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    if (isProcessing) return;
    setIsProcessing(true);

    try {
      const res = await shopService.buyItem(item.id);
      if (res.success && res.inventory) {
        hapticsService.cardSnap();
        soundService.playCardSnap();
        setInventory(res.inventory);
        showToast(`Unlocked & Equipped ${item.name}!`);
      } else {
        hapticsService.cardSnap();
        showToast(res.error || `Not enough ${item.price.currency}!`);
      }
    } catch {
      showToast('Transaction error. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleEquipProgressionAvatar = async (item: ShopItem) => {
    if (!item.avatarKey) return;
    try {
      hapticsService.cardSelection();
      soundService.playCardSnap();
      const updated = await playerProfileService.updateAvatar(item.avatarKey);
      setProfile(updated);
      showToast(`Equipped ${item.name}!`);
    } catch {
      showToast('Could not equip avatar.');
    }
  };

  const handleWatchRewardedAd = async () => {
    if (isWatchingAd) return;
    hapticsService.cardSelection();
    soundService.playCardSnap();
    setIsWatchingAd(true);
    try {
      const result = await adService.showRewardedAdForCoins('shop');
      setAdCooldown(result.cooldownStatus);
      if (result.rewarded) {
        if (result.profile) {
          setProfile(result.profile);
        }
        hapticsService.victory();
        soundService.playWinChime();
        showToast(result.message);
      } else {
        hapticsService.cardSnap();
        showToast(result.message);
      }
    } catch {
      showToast('Ad not available right now. Please try again.');
    } finally {
      setIsWatchingAd(false);
    }
  };

  const currentLevel = profile?.level ?? 1;
  const currentCoins = profile?.coins ?? 250;
  const currentGems = profile?.gems ?? 10;
  const equippedAvatarKey = normalizeAnyAvatarKey(profile?.avatarId) || 'fox';
  const unlockedAvatars = profile?.unlockedAvatars ?? ['fox', 'bot'];
  const cardWidth = (columns: number) =>
    Math.floor((layout.pageWidth - PAGE_PADDING * 2 - GAP * (columns - 1)) / columns);
  const twoColumns = cardWidth(2);
  const threeColumns = cardWidth(3);

  // Cards that look the same are not drawn again, so their buttons ask for the newest handler when pressed
  const latest = useRef({ handleBuyItem, handleEquipItem, handleEquipProgressionAvatar });
  useLayoutEffect(() => {
    latest.current = { handleBuyItem, handleEquipItem, handleEquipProgressionAvatar };
  });

  // Card backs and emotes
  const getItemAction = (item: ShopItem): ShopAction => {
    if (inventory.equippedItems[item.category] === item.id) return 'equipped';
    if (inventory.ownedItemIds.includes(item.id)) {
      return {
        look: 'equip',
        text: 'Equip',
        onPress: () => latest.current.handleEquipItem(item),
        accessibilityLabel: `Equip ${item.name}`,
        testID: `item-equip-btn-${item.id}`,
      };
    }
    const { amount } = item.price;
    const currency = item.price.currency === 'gems' ? 'gems' : 'coins';
    const isUnavailable = Boolean(item.purchasesUnavailable || item.isLocked);
    const canAfford = (currency === 'gems' ? currentGems : currentCoins) >= amount;
    return {
      look: isUnavailable ? 'locked' : canAfford ? currency : 'short',
      text: amount.toLocaleString(),
      currency,
      isLocked: isUnavailable,
      onPress: () => latest.current.handleBuyItem(item),
      disabled: isProcessing,
      accessibilityLabel: isUnavailable
        ? `${item.name}, purchases unavailable`
        : `Buy ${item.name} for ${amount} ${currency}`,
      testID: `item-${isUnavailable ? 'unavailable' : 'buy-btn'}-${item.id}`,
    };
  };

  const getEquipAvatarAction = (item: ShopItem): ShopAction =>
    equippedAvatarKey === normalizeAnyAvatarKey(item.avatarKey || item.id)
      ? 'equipped'
      : {
          look: 'equip',
          text: 'Equip',
          onPress: () => latest.current.handleEquipProgressionAvatar(item),
          accessibilityLabel: `Equip ${item.name}`,
          testID: `item-equip-btn-${item.id}`,
        };

  // VIP avatars, coin packs and gem packs are paid with real money
  const getIapAction = (item: ShopItem): ShopAction => {
    const productId =
      item.googlePlayProductId || getIapProductByShopItemId(item.id)?.productId || item.id;
    const { displayPrice, isSkuActive } = resolveIapItemState(item);
    const isInactiveSku = iapEnabled && isIapCatalogLoaded && !isSkuActive;
    const isVip = item.category === 'avatars';
    const isComingSoon = isInactiveSku || (isVip && !iapEnabled);
    return {
      look: isComingSoon || !iapEnabled ? 'locked' : 'buy',
      text: isComingSoon ? 'Coming Soon' : displayPrice,
      isBusy: purchasingProductId === productId,
      onPress: () => latest.current.handleBuyItem(item),
      disabled: iapEnabled && (isInactiveSku || Boolean(purchasingProductId) || isRestoringPurchases),
      accessibilityLabel: isComingSoon
        ? `${item.name}, coming soon`
        : iapEnabled
        ? `Buy ${item.name} for ${displayPrice}`
        : `${item.name} for ${displayPrice}, payments enabled after launch`,
      testID: `item-${isComingSoon && isVip ? 'coming-soon' : 'iap-btn'}-${item.id}`,
    };
  };

  const renderVipAvatar = (item: ShopItem) => {
    const isUnlocked = isVipAvatarUnlocked(unlockedAvatars, (item.avatarKey || item.id) as VipAvatarKey);
    return (
      <ShopItemCard
        key={item.id}
        item={item}
        width={twoColumns}
        avatarSize={86}
        description={isUnlocked ? undefined : item.description}
        action={isUnlocked ? getEquipAvatarAction(item) : getIapAction(item)}
      />
    );
  };

  const renderLevelAvatar = (item: ShopItem) => {
    const isUnlocked = isAvatarUnlocked(unlockedAvatars, item.avatarKey || item.id);
    const reqLevel = item.requiredLevel ?? 1;
    const coinCost = item.price.amount;
    const gemCost = item.gemCost ?? 0;
    const isLevelLocked = currentLevel < reqLevel;
    const canAfford = currentCoins >= coinCost && currentGems >= gemCost;
    const price = `${coinCost} coins${gemCost > 0 ? ` and ${gemCost} gems` : ''}`;
    const costStyle = [styles.costText, !isLevelLocked && !canAfford && styles.costTextShort];
    const action: ShopAction = isUnlocked
      ? getEquipAvatarAction(item)
      : {
          look: isLevelLocked ? 'locked' : canAfford ? 'buy' : 'short',
          text: isLevelLocked ? `Lv. ${reqLevel}` : 'Unlock',
          isLocked: isLevelLocked,
          onPress: () => latest.current.handleBuyItem(item),
          disabled: !isLevelLocked && isProcessing,
          accessibilityLabel: isLevelLocked
            ? `${item.name} locked until Level ${reqLevel}, costs ${price}`
            : `Unlock ${item.name} for ${price}`,
          testID: `item-${isLevelLocked ? 'level-locked' : 'buy-btn'}-${item.id}`,
        };
    return (
      <ShopItemCard
        key={item.id}
        item={item}
        width={threeColumns}
        isDimmed={!isUnlocked && isLevelLocked}
        action={action}
      >
        <View style={styles.cost}>
          {isUnlocked && <Text style={styles.ownedText}>Yours</Text>}
          {!isUnlocked && (
            <>
              <Image source={COIN} fadeDuration={0} style={styles.costIcon} />
              <Text style={costStyle}>{formatBalance(coinCost)}</Text>
              {gemCost > 0 && (
                <>
                  <Image source={GEM} fadeDuration={0} style={[styles.costIcon, styles.costIconGem]} />
                  <Text style={costStyle}>{gemCost}</Text>
                </>
              )}
            </>
          )}
        </View>
      </ShopItemCard>
    );
  };

  // The packs are listed from small to large, and the largest gives the most for its price
  const renderPack = (item: ShopItem, index: number, packs: ShopItem[]) => (
    <ShopItemCard
      key={item.id}
      item={item}
      width={threeColumns}
      packSize={Math.min(2, index) as PackSize}
      tag={index === packs.length - 1 ? 'BEST VALUE' : undefined}
      action={getIapAction(item)}
    />
  );

  const cardBacks = shopService.getItemsByCategory('card_backs');
  const avatars = shopService.getItemsByCategory('avatars');
  const packs = shopService.getItemsByCategory('currency');

  const pageContent: Record<ShopCategory, ReactNode> = {
    card_backs: (
      <Page>
        <View style={styles.grid}>
          {cardBacks.map((item) => (
            <ShopItemCard
              key={item.id}
              item={item}
              width={twoColumns}
              description={item.description}
              action={getItemAction(item)}
            />
          ))}
        </View>
      </Page>
    ),
    avatars: (
      <Page>
        <SectionTitle title="VIP avatars" badge={iapEnabled ? 'One payment' : 'Coming soon'} color="#A16207" />
        <View style={styles.grid}>
          {avatars.filter((item) => item.unlockType === 'iap').map(renderVipAvatar)}
        </View>
        {iapEnabled && (
          <View style={styles.forever}>
            <Ionicons name="shield-checkmark" size={24} color="#1B7F40" />
            <Text style={styles.foreverText}>
              Bought avatars stay yours, also on a new phone with the same Google Play account.
            </Text>
            <ArcadePressable
              onPress={handleRestorePurchases}
              disabled={isRestoringPurchases || Boolean(purchasingProductId)}
              inScrollView
              hitSlop={8}
              style={styles.restore}
              accessibilityRole="button"
              accessibilityLabel="Restore Purchases"
              testID="shop-restore-purchases-btn"
            >
              {isRestoringPurchases ? (
                <ActivityIndicator size="small" color={COMIC_NAVY} />
              ) : (
                <Text style={styles.restoreText}>Restore</Text>
              )}
            </ArcadePressable>
          </View>
        )}
        <SectionTitle title="Level avatars" badge={`You are level ${currentLevel}`} color="#8B46D6" />
        <View style={styles.grid}>
          {avatars.filter((item) => item.unlockType === 'level_coins').map(renderLevelAvatar)}
        </View>
      </Page>
    ),
    emotes: (
      <Page>
        <View style={styles.grid}>
          {shopService.getItemsByCategory('emotes').map((item) => (
            <ShopItemCard key={item.id} item={item} width={threeColumns} action={getItemAction(item)} />
          ))}
        </View>
      </Page>
    ),
    currency: (
      <Page
        ref={itemsScrollRef}
        onScrollBeginDrag={() => {
          isHoldingGemPacks.current = false;
        }}
      >
        <View style={styles.notice}>
          <Ionicons name={iapEnabled ? 'shield-checkmark' : 'time'} size={20} color="#1B7F40" />
          <Text style={styles.noticeText}>
            {iapEnabled
              ? 'Secure payment with Google Play. You get your coins and gems right away.'
              : 'Coming soon: buying opens on Google Play after launch.'}
          </Text>
        </View>
        <SectionTitle title="Coin packs" />
        <View style={styles.grid}>{packs.filter((item) => item.packType === 'coins').map(renderPack)}</View>
        <SectionTitle
          title="Gem packs"
          onLayout={({ nativeEvent }) => {
            gemPacksY.current = nativeEvent.layout.y;
            showGemPacks();
          }}
        />
        <View style={styles.grid}>{packs.filter((item) => item.packType === 'gems').map(renderPack)}</View>
      </Page>
    ),
  };

  const pages: ModalPage[] = SHOP_CATEGORIES.map(({ key, label }) => {
    const { tab, color, icon } = TABS[key];
    return {
      key,
      tab,
      accessibilityLabel: label,
      color,
      renderIcon: (iconColor) => <Ionicons name={icon} size={14} color={iconColor} />,
      content: pageContent[key],
    };
  });

  const adButton = (
    <ComicButton
      width={layout.pageWidth - PAGE_PADDING * 2}
      height={50}
      radius={16}
      faceColor={adCooldown.canWatch ? '#FFC629' : '#E6DBC5'}
      lipColor={adCooldown.canWatch ? '#D99400' : '#C9BB9C'}
      onPress={handleWatchRewardedAd}
      disabled={isWatchingAd}
      accessibilityLabel={`Watch Ad for +${REWARDED_AD_COIN_PAYOUT} Coins`}
      testID="shop-watch-ad-btn"
    >
      <View style={styles.ad}>
        <Ionicons name="play-circle" size={30} color={COMIC_NAVY} />
        <View style={styles.adTexts}>
          <Text style={styles.adTitle} numberOfLines={1}>
            Free coins
          </Text>
          <Text style={styles.adSubtitle} numberOfLines={1}>
            {isWatchingAd
              ? 'Loading ad...'
              : adCooldown.canWatch
              ? 'Watch a short video'
              : 'No more ads available for today'}
          </Text>
        </View>
        {isWatchingAd ? (
          <ActivityIndicator size="small" color={COMIC_NAVY} />
        ) : (
          adCooldown.canWatch && (
            <View style={styles.adReward}>
              <Image source={COIN} fadeDuration={0} style={styles.adRewardIcon} />
              <Text style={styles.adRewardText}>+{REWARDED_AD_COIN_PAYOUT}</Text>
            </View>
          )
        )}
      </View>
    </ComicButton>
  );

  return (
    <PagedModal
      visible={visible}
      onClose={onClose}
      layout={layout}
      title="STORE"
      art={CART}
      pages={pages}
      initialPage={SHOP_CATEGORIES.findIndex(({ key }) => key === initialCategory) + 1}
      headerAction={
        <>
          <Balance type="coins" amount={currentCoins} />
          <Balance type="gems" amount={currentGems} />
        </>
      }
      footer={adButton}
      testIDPrefix="shop"
      overlay={
        <>
          {toastMessage && (
            <Animated.View
              style={[styles.toast, { opacity: toastFadeAnim }]}
              pointerEvents="none"
              accessibilityLiveRegion="polite"
            >
              <Text style={styles.toastText}>{toastMessage}</Text>
            </Animated.View>
          )}
          {celebration && (
            <View style={styles.celebrationBackdrop} accessibilityViewIsModal testID="shop-purchase-celebration">
              <ModalConfettiBurst active />
              <View style={styles.celebration}>
                <View style={styles.celebrationBadge}>
                  <Text style={styles.celebrationBadgeText}>{celebration.badgeText}</Text>
                </View>
                {celebration.unlockedAvatarId ? (
                  <AvatarIcon avatarId={celebration.unlockedAvatarId} size={104} borderWidth={3} />
                ) : (
                  <Image
                    source={celebration.celebrationKind === 'gems' ? GEM : COIN}
                    fadeDuration={0}
                    style={styles.celebrationArt}
                  />
                )}
                <Text style={styles.celebrationTitle}>{celebration.title}</Text>
                <Text style={styles.celebrationSubtitle}>{celebration.subtitle}</Text>
                <ComicButton
                  width={170}
                  height={48}
                  radius={16}
                  faceColor="#22B45A"
                  lipColor="#15803D"
                  onPress={() => setCelebration(null)}
                  accessibilityLabel="Awesome"
                  testID="shop-celebration-done-btn"
                >
                  <View style={styles.celebrationButton}>
                    <Text style={styles.celebrationButtonText}>Awesome!</Text>
                  </View>
                </ComicButton>
              </View>
            </View>
          )}
        </>
      }
    />
  );
};

const styles = StyleSheet.create({
  balance: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 28,
    paddingLeft: 4,
    paddingRight: 8,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
  },
  balanceIcon: {
    width: 18,
    height: 18,
    resizeMode: 'contain',
  },
  balanceText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 13,
    lineHeight: 16,
    color: COMIC_NAVY,
  },

  page: {
    flex: 1,
    paddingHorizontal: PAGE_PADDING,
  },
  pageContent: {
    paddingBottom: 6,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GAP,
  },
  cost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 16,
  },
  costIcon: {
    width: 14,
    height: 14,
    resizeMode: 'contain',
  },
  costIconGem: {
    marginLeft: 3,
  },
  costText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12.5,
    lineHeight: 16,
    color: '#3B4A6B',
  },
  costTextShort: {
    color: '#C81E1E',
  },
  ownedText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12.5,
    lineHeight: 16,
    color: '#1B7F40',
  },
  forever: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: GAP,
    padding: 9,
    borderRadius: 14,
    backgroundColor: '#E2F5E8',
  },
  foreverText: {
    ...FONT_BODY,
    flex: 1,
    fontSize: 12.5,
    lineHeight: 15.5,
    color: '#1F4D31',
  },
  restore: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 72,
    height: 34,
    paddingHorizontal: 9,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
  },
  restoreText: {
    ...FONT_DISPLAY,
    fontSize: 13.5,
    lineHeight: 17,
    color: COMIC_NAVY,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: '#E2F5E8',
  },
  noticeText: {
    ...FONT_BODY,
    flex: 1,
    fontSize: 12.5,
    lineHeight: 15.5,
    color: '#1F4D31',
  },

  ad: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 12,
  },
  adTexts: {
    flex: 1,
  },
  adTitle: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 19,
    color: COMIC_NAVY,
  },
  adSubtitle: {
    ...FONT_LABEL,
    fontSize: 12.5,
    lineHeight: 15,
    color: COMIC_NAVY,
  },
  adReward: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 28,
    paddingLeft: 4,
    paddingRight: 9,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
  },
  adRewardIcon: {
    width: 20,
    height: 20,
    resizeMode: 'contain',
  },
  adRewardText: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 19,
    color: COMIC_NAVY,
  },

  // Just above the button for free coins
  toast: {
    position: 'absolute',
    left: PAGE_PADDING,
    right: PAGE_PADDING,
    bottom: 70,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: COMIC_NAVY,
  },
  toastText: {
    ...FONT_LABEL,
    fontSize: 13.5,
    lineHeight: 17,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  celebrationBackdrop: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    borderRadius: 23,
    overflow: 'hidden',
    backgroundColor: 'rgba(13, 22, 50, 0.72)',
  },
  celebration: {
    alignItems: 'center',
    gap: 12,
    width: '100%',
    maxWidth: 300,
    padding: 18,
    borderRadius: 22,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFF8ED',
  },
  celebrationBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#8B46D6',
  },
  celebrationBadgeText: {
    ...FONT_DISPLAY,
    fontSize: 14,
    lineHeight: 18,
    color: '#FFFFFF',
  },
  celebrationArt: {
    width: 92,
    height: 92,
    resizeMode: 'contain',
  },
  celebrationTitle: {
    ...FONT_DISPLAY,
    fontSize: 21,
    lineHeight: 26,
    color: COMIC_NAVY,
    textAlign: 'center',
  },
  celebrationSubtitle: {
    ...FONT_BODY,
    fontSize: 14,
    lineHeight: 18,
    color: '#3B4A6B',
    textAlign: 'center',
  },
  celebrationButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  celebrationButtonText: {
    ...FONT_DISPLAY,
    fontSize: 17,
    lineHeight: 21,
    color: '#FFFFFF',
  },
});

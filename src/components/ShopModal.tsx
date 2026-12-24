// src/components/ShopModal.tsx - Interactive Cosmetics & Currency Shop Modal for Rival Card
import React, { useState, useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableOpacityProps,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ArcadePressable, ArcadePressableProps } from './ui/ArcadePressable';
import { PopInView } from './ui/PopInView';
import { StatIcon } from './ui/StatIcon';
import {
  ShopCategory,
  ShopItem,
  SHOP_CATEGORIES,
  shopService,
  PlayerInventory,
  DEFAULT_INVENTORY,
  IAP_UNAVAILABLE_MESSAGE,
  getShopItemImageSource,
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
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import {
  adService,
  MAX_SHOP_REWARDED_ADS_PER_DAY,
  REWARDED_AD_COIN_PAYOUT,
  RewardedAdCooldownStatus,
} from '../services/adService';

interface TactileButtonProps extends Omit<ArcadePressableProps, 'pressScale'> {
  scaleTo?: number;
}

const TactileButton: React.FC<TactileButtonProps> = React.memo(({
  children,
  style,
  scaleTo = 0.95,
  ...props
}) => (
  <ArcadePressable
    pressScale={scaleTo}
    pressOpacity={0.9}
    inScrollView
    style={style}
    {...props}
  >
    {children}
  </ArcadePressable>
));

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
  const [selectedCategory, setSelectedCategory] = useState<ShopCategory>(initialCategory);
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
  const toastFadeAnim = useRef(new Animated.Value(0)).current;

  // Opens on the gem packs, and stays there while prices load, until the player scrolls or switches
  const itemsScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const categoryRowRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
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
      setSelectedCategory(initialCategory);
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

  const handleSelectCategory = (category: ShopCategory) => {
    isHoldingGemPacks.current = false;
    hapticsService.cardSelection();
    soundService.playCardSnap();
    setSelectedCategory(category);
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

  const handleClose = () => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    onClose();
  };

  const categoryItems = shopService.getItemsByCategory(selectedCategory);
  const vipAvatarItems =
    selectedCategory === 'avatars'
      ? categoryItems.filter((item) => item.isRealMoneyExclusive || item.unlockType === 'iap')
      : [];
  const progressionAvatarItems =
    selectedCategory === 'avatars'
      ? categoryItems.filter((item) => item.unlockType === 'level_coins')
      : [];
  const coinPackItems =
    selectedCategory === 'currency'
      ? categoryItems.filter((item) => item.packType === 'coins')
      : [];
  const gemPackItems =
    selectedCategory === 'currency'
      ? categoryItems.filter((item) => item.packType === 'gems')
      : [];

  const currentLevel = profile?.level ?? 1;
  const currentCoins = profile?.coins ?? 250;
  const currentGems = profile?.gems ?? 10;
  const equippedAvatarKey = normalizeAnyAvatarKey(profile?.avatarId) || 'fox';
  const unlockedAvatars = profile?.unlockedAvatars ?? ['fox', 'bot'];

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.backdrop}>
        <PopInView style={styles.shopCard}>
          {/* Header Row */}
          <View style={styles.headerRow}>
            <View style={styles.headerTitleRow}>
              <Ionicons name="bag-handle" size={20} color="#0F172A" />
              <Text style={styles.headerTitle}>RIVAL SHOP</Text>
            </View>

            {/* Currency Pill Cluster */}
            <View style={styles.currencyHeaderCluster}>
              <View style={styles.headerCoinPill}>
                <Text style={styles.currencyIcon}>🪙</Text>
                <Text style={styles.headerCoinText}>
                  {(profile?.coins ?? 250).toLocaleString()}
                </Text>
              </View>
              <View style={styles.headerGemPill}>
                <Text style={styles.currencyIcon}>💎</Text>
                <Text style={styles.headerGemText}>
                  {(profile?.gems ?? 10).toLocaleString()}
                </Text>
              </View>

              {/* Close Button */}
              <TouchableOpacity
                onPress={handleClose}
                style={styles.closeBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Close Shop"
              >
                <Ionicons name="close" size={16} color="#475569" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Toast Notification Banner */}
          {toastMessage && (
            <Animated.View style={[styles.toastBanner, { opacity: toastFadeAnim }]}>
              <Text style={styles.toastText}>{toastMessage}</Text>
            </Animated.View>
          )}

          {/* Category Selection Row */}
          <View style={styles.categoryRowWrapper}>
            <ScrollView
              ref={categoryRowRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.categoryScrollContent}
              onContentSizeChange={() => {
                // Coins & Gems is the last tab, out of view on phones
                if (initialCategory === 'currency') {
                  categoryRowRef.current?.scrollToEnd({ animated: false });
                }
              }}
            >
              {SHOP_CATEGORIES.map((cat) => {
                const isActive = cat.key === selectedCategory;
                return (
                  <TouchableOpacity
                    key={cat.key}
                    onPress={() => handleSelectCategory(cat.key)}
                    activeOpacity={0.8}
                    style={[
                      styles.categoryBox,
                      isActive ? styles.categoryBoxActive : styles.categoryBoxInactive,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={cat.label}
                    testID={`shop-category-${cat.key}`}
                  >
                    {cat.key === 'card_backs' ? (
                      <StatIcon
                        name="cards"
                        size={15}
                        framed={false}
                        color={isActive ? '#FFFFFF' : '#2563EB'}
                      />
                    ) : cat.key === 'avatars' ? (
                      <Ionicons
                        name="person"
                        size={15}
                        color={isActive ? '#FFFFFF' : '#7C3AED'}
                      />
                    ) : cat.key === 'emotes' ? (
                      <Ionicons
                        name="chatbubble-ellipses"
                        size={15}
                        color={isActive ? '#FFFFFF' : '#EA580C'}
                      />
                    ) : (
                      <Text style={styles.categoryIcon}>🪙</Text>
                    )}
                    <Text
                      style={[
                        styles.categoryLabel,
                        isActive ? styles.categoryLabelActive : styles.categoryLabelInactive,
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Non-Intrusive Rewarded Ad Banner (+100 Coins, max 5/day) */}
          <TactileButton
            onPress={handleWatchRewardedAd}
            disabled={isWatchingAd}
            style={[
              styles.rewardedAdBanner,
              !adCooldown.canWatch && styles.rewardedAdBannerCooldown,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Watch Ad for +${REWARDED_AD_COIN_PAYOUT} Coins`}
            testID="shop-watch-ad-btn"
          >
            <View style={styles.rewardedAdLeft}>
              <Ionicons name="play-circle" size={24} color="#F59E0B" />
              <View style={styles.rewardedAdTextCol}>
                <Text style={styles.rewardedAdTitle} numberOfLines={1}>
                  Watch Ad for +{REWARDED_AD_COIN_PAYOUT} Coins
                </Text>
                <Text style={styles.rewardedAdSub} numberOfLines={1}>
                  {isWatchingAd
                    ? 'Loading ad...'
                    : adCooldown.canWatch
                    ? 'Free Coins • Watch a short video'
                    : 'No more ads available for today'}
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.rewardedAdActionPill,
                !adCooldown.canWatch && styles.rewardedAdActionPillCooldown,
              ]}
            >
              {isWatchingAd ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={styles.rewardedAdActionText}>Loading ad...</Text>
                </View>
              ) : (
                <Text style={styles.rewardedAdActionText}>
                  {adCooldown.canWatch ? '🪙 +100' : 'DONE'}
                </Text>
              )}
            </View>
          </TactileButton>

          {/* Store Items Scroll Container */}
          <ScrollView
            ref={itemsScrollRef}
            onScrollBeginDrag={() => {
              isHoldingGemPacks.current = false;
            }}
            style={styles.itemsScrollContainer}
            contentContainerStyle={styles.itemsScrollWrap}
            showsVerticalScrollIndicator={false}
          >
            {selectedCategory === 'avatars' ? (
              <>
                {/* VIP Real-Money Store Exclusives */}
                <View style={styles.sectionHeaderRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <StatIcon name="crown" size={14} badgeSize={22} />
                    <Text style={styles.sectionHeaderTitle}>VIP STORE EXCLUSIVES</Text>
                  </View>
                  <View
                    style={[
                      styles.vipSeasonPill,
                      iapEnabled && styles.vipSeasonPillLive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.vipSeasonPillText,
                        iapEnabled && styles.vipSeasonPillLiveText,
                      ]}
                    >
                      {iapEnabled ? 'GOOGLE PLAY LIVE' : 'COMING SOON • v1.2.0'}
                    </Text>
                  </View>
                </View>

                <View style={styles.itemsGridContent}>
                  {vipAvatarItems.map((item) => {
                    const vipKey = (item.avatarKey || item.id) as VipAvatarKey;
                    const productDef = getIapProductByShopItemId(item.id);
                    const productId = item.googlePlayProductId || productDef?.productId || item.id;
                    const isVipUnlocked = isVipAvatarUnlocked(unlockedAvatars, vipKey);
                    const isVipEquipped = isVipUnlocked && equippedAvatarKey === vipKey;
                    const isItemPurchasing = purchasingProductId === productId;
                    const { displayPrice, isSkuActive } = resolveIapItemState(item);
                    const canBuyVip = iapEnabled && (!isIapCatalogLoaded || isSkuActive);

                    return (
                      <View
                        key={item.id}
                        style={[styles.itemCard, styles.vipItemCard]}
                        testID={`shop-item-${item.id}`}
                      >
                        <View style={styles.vipCrownTag}>
                          <Text style={styles.vipCrownTagText}>VIP EXCLUSIVE</Text>
                        </View>

                        <ItemPreviewBox item={item} />

                        <Text style={styles.itemTitle} numberOfLines={1}>
                          {item.name}
                        </Text>
                        {!isVipUnlocked && item.description ? (
                          <Text style={styles.itemDescription} numberOfLines={2}>
                            {item.description}
                          </Text>
                        ) : null}

                        <View style={styles.itemActionWrapper}>
                          {isVipEquipped ? (
                            <View
                              style={[styles.equippedBadge, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                              testID={`item-equipped-${item.id}`}
                            >
                              <Ionicons name="checkmark-circle" size={13} color="#15803D" />
                              <Text style={styles.equippedBadgeText}>EQUIPPED</Text>
                            </View>
                          ) : isVipUnlocked ? (
                            <TactileButton
                              onPress={() => handleEquipProgressionAvatar(item)}
                              style={styles.equipBtn}
                              accessibilityRole="button"
                              accessibilityLabel={`Equip ${item.name}`}
                              testID={`item-equip-btn-${item.id}`}
                            >
                              <Text style={styles.equipBtnText}>EQUIP</Text>
                            </TactileButton>
                          ) : canBuyVip ? (
                            <TactileButton
                              onPress={() => handleBuyItem(item)}
                              disabled={Boolean(purchasingProductId) || isRestoringPurchases}
                              style={styles.vipBuyBtn}
                              accessibilityRole="button"
                              accessibilityLabel={`Buy ${item.name} for ${displayPrice}`}
                              testID={`item-iap-btn-${item.id}`}
                            >
                              {isItemPurchasing ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                              ) : (
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                                  <StatIcon name="crown" size={13} framed={false} color="#FDE047" />
                                  <Text style={styles.vipBuyBtnText}>{displayPrice}</Text>
                                </View>
                              )}
                            </TactileButton>
                          ) : (
                            <TactileButton
                              onPress={() => handleBuyItem(item)}
                              disabled={iapEnabled && isIapCatalogLoaded && !isSkuActive}
                              style={[
                                styles.comingSoonBtn,
                                iapEnabled && isIapCatalogLoaded && !isSkuActive && styles.disabledBtn,
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel={`${item.name} Coming Soon VIP Exclusive`}
                              testID={`item-coming-soon-${item.id}`}
                            >
                              <Text style={styles.comingSoonBtnText}>COMING SOON</Text>
                            </TactileButton>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>

                {/* Level + Coin Unlockable Avatars (Excludes Guest Fox & Guest Bot starters) */}
                <View style={[styles.sectionHeaderRow, { marginTop: 10 }]}>
                  <Text style={styles.sectionHeaderTitle}>🪙 LEVEL + COIN / GEM AVATARS</Text>
                  <View style={styles.levelHeaderPill}>
                    <Text style={styles.levelHeaderPillText}>LVL {currentLevel} / 40</Text>
                  </View>
                </View>

                <View style={styles.itemsGridContent}>
                  {progressionAvatarItems.map((item) => {
                    const key = item.avatarKey || item.id;
                    const isUnlocked = isAvatarUnlocked(unlockedAvatars, key);
                    const isEquipped = isUnlocked && equippedAvatarKey === key;
                    const reqLevel = item.requiredLevel ?? 1;
                    const gemCost = item.gemCost ?? 0;
                    const isLevelLocked = !isUnlocked && currentLevel < reqLevel;
                    const canAfford =
                      currentCoins >= item.price.amount && currentGems >= gemCost;

                    return (
                      <View key={item.id} style={styles.itemCard} testID={`shop-item-${item.id}`}>
                        <View style={styles.itemCardShine} pointerEvents="none" />
                        <ItemPreviewBox item={item} />

                        <Text style={styles.itemTitle} numberOfLines={1}>
                          {item.name}
                        </Text>
                        {!isUnlocked && (
                          <Text style={styles.itemDescription} numberOfLines={2}>
                            {isLevelLocked
                              ? `Reach Level ${reqLevel} to unlock`
                              : item.description}
                          </Text>
                        )}

                        <View style={styles.itemActionWrapper}>
                          {isEquipped ? (
                            <View
                              style={[styles.equippedBadge, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                              testID={`item-equipped-${item.id}`}
                            >
                              <Ionicons name="checkmark-circle" size={13} color="#15803D" />
                              <Text style={styles.equippedBadgeText}>EQUIPPED</Text>
                            </View>
                          ) : isUnlocked ? (
                            <TactileButton
                              onPress={() => handleEquipProgressionAvatar(item)}
                              style={styles.equipBtn}
                              accessibilityRole="button"
                              accessibilityLabel={`Equip ${item.name}`}
                              testID={`item-equip-btn-${item.id}`}
                            >
                              <Text style={styles.equipBtnText}>EQUIP</Text>
                            </TactileButton>
                          ) : isLevelLocked ? (
                            <TactileButton
                              onPress={() => handleBuyItem(item)}
                              style={styles.unavailableBadge}
                              accessibilityRole="button"
                              accessibilityLabel={`${item.name} locked until Level ${reqLevel}`}
                              testID={`item-level-locked-${item.id}`}
                            >
                              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                                <Ionicons name="lock-closed" size={11} color="#475569" />
                                <Text style={styles.unavailableBadgeText}>{`LV. ${reqLevel}`}</Text>
                              </View>
                            </TactileButton>
                          ) : (
                            <TactileButton
                              onPress={() => handleBuyItem(item)}
                              disabled={isProcessing}
                              style={[
                                styles.buyBtn,
                                canAfford ? styles.buyBtnCoin : styles.buyBtnInsufficient,
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel={
                                gemCost > 0
                                  ? `Unlock ${item.name} for ${item.price.amount} coins and ${gemCost} gems`
                                  : `Unlock ${item.name} for ${item.price.amount} coins`
                              }
                              testID={`item-buy-btn-${item.id}`}
                            >
                              <View style={styles.dualCostRow}>
                                <Text style={styles.buyBtnPrice}>
                                  🪙 {item.price.amount.toLocaleString()}
                                </Text>
                                {gemCost > 0 && (
                                  <View style={styles.dualGemBadge}>
                                    <Text style={styles.dualGemText}>💎 {gemCost}</Text>
                                  </View>
                                )}
                              </View>
                            </TactileButton>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </>
            ) : selectedCategory === 'currency' ? (
              <>
                <View
                  style={[
                    styles.treasuryNoticeBanner,
                    iapEnabled && styles.treasuryLiveBanner,
                  ]}
                >
                  <Text
                    style={[
                      styles.treasuryNoticeTitle,
                      iapEnabled && styles.treasuryLiveTitle,
                    ]}
                  >
                    {iapEnabled
                      ? 'SECURED BY GOOGLE PLAY BILLING'
                      : 'GOOGLE PLAY BILLING • COMING SOON (v1.2.0)'}
                  </Text>
                  <Text
                    style={[
                      styles.treasuryNoticeSubtitle,
                      iapEnabled && styles.treasuryLiveSubtitle,
                    ]}
                  >
                    {iapEnabled
                      ? 'Coins & Gems credit immediately to your profile and cloud save.'
                      : 'Payments enabled after launch. Preview upcoming Coin & Gem bundles below.'}
                  </Text>
                </View>

                {/* Coin Packs Section */}
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionHeaderTitle}>🪙 COIN PACKS</Text>
                  <View style={[styles.vipSeasonPill, iapEnabled && styles.vipSeasonPillLive]}>
                    <Text
                      style={[
                        styles.vipSeasonPillText,
                        iapEnabled && styles.vipSeasonPillLiveText,
                      ]}
                    >
                      {iapEnabled ? 'INSTANT CREDIT' : 'COMING SOON'}
                    </Text>
                  </View>
                </View>

                <View style={styles.itemsGridContent}>
                  {coinPackItems.map((item) => {
                    const productDef = getIapProductByShopItemId(item.id);
                    const productId = item.googlePlayProductId || productDef?.productId || item.id;
                    const isItemPurchasing = purchasingProductId === productId;
                    const { displayPrice, isSkuActive } = resolveIapItemState(item);
                    const isInactiveSku = iapEnabled && isIapCatalogLoaded && !isSkuActive;

                    return (
                      <View
                        key={item.id}
                        style={[styles.itemCard, styles.coinPackCard]}
                        testID={`shop-item-${item.id}`}
                      >
                        <View style={styles.comingSoonTag}>
                          <Text style={styles.comingSoonTagText}>
                            {iapEnabled && !isInactiveSku ? 'COIN PACK' : 'COMING SOON'}
                          </Text>
                        </View>

                        <ItemPreviewBox item={item} />

                        <Text style={styles.itemTitle} numberOfLines={1}>
                          {item.name}
                        </Text>
                        {item.description ? (
                          <Text style={styles.itemDescription} numberOfLines={2}>
                            {item.description}
                          </Text>
                        ) : null}

                        <View style={styles.itemActionWrapper}>
                          <TactileButton
                            onPress={() => handleBuyItem(item)}
                            disabled={
                              iapEnabled &&
                              (isInactiveSku || Boolean(purchasingProductId) || isRestoringPurchases)
                            }
                            style={[styles.usdPriceBtn, isInactiveSku && styles.disabledBtn]}
                            accessibilityRole="button"
                            accessibilityLabel={
                              iapEnabled
                                ? isInactiveSku
                                  ? `${item.name} Coming Soon`
                                  : `Buy ${item.name} for ${displayPrice}`
                                : `${item.name} for ${item.usdPrice || '$0.99 USD'}, payments enabled after launch`
                            }
                            testID={`item-iap-btn-${item.id}`}
                          >
                            {isItemPurchasing ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <Text style={styles.usdPriceBtnText}>
                                {iapEnabled
                                  ? displayPrice
                                  : item.usdPrice || `$${item.price.amount.toFixed(2)} USD`}
                              </Text>
                            )}
                          </TactileButton>
                          {!iapEnabled && (
                            <Text style={styles.paymentsLaunchCaption}>
                              Payments enabled after launch
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>

                {/* Gem Packs Section */}
                <View
                  style={[styles.sectionHeaderRow, { marginTop: 10 }]}
                  onLayout={({ nativeEvent }) => {
                    gemPacksY.current = nativeEvent.layout.y;
                    showGemPacks();
                  }}
                >
                  <Text style={styles.sectionHeaderTitle}>💎 GEM PACKS</Text>
                  <View style={styles.gemPackHeaderPill}>
                    <Text style={styles.gemPackHeaderPillText}>
                      {iapEnabled ? 'INSTANT CREDIT' : 'v1.2.0'}
                    </Text>
                  </View>
                </View>

                <View style={styles.itemsGridContent}>
                  {gemPackItems.map((item) => {
                    const productDef = getIapProductByShopItemId(item.id);
                    const productId = item.googlePlayProductId || productDef?.productId || item.id;
                    const isItemPurchasing = purchasingProductId === productId;
                    const { displayPrice, isSkuActive } = resolveIapItemState(item);
                    const isInactiveSku = iapEnabled && isIapCatalogLoaded && !isSkuActive;

                    return (
                      <View
                        key={item.id}
                        style={[styles.itemCard, styles.gemPackCard]}
                        testID={`shop-item-${item.id}`}
                      >
                        <View style={styles.comingSoonTagGem}>
                          <Text style={styles.comingSoonTagGemText}>
                            {iapEnabled && !isInactiveSku ? 'GEM PACK' : 'COMING SOON'}
                          </Text>
                        </View>

                        <ItemPreviewBox item={item} />

                        <Text style={styles.itemTitle} numberOfLines={1}>
                          {item.name}
                        </Text>
                        {item.description ? (
                          <Text style={styles.itemDescription} numberOfLines={2}>
                            {item.description}
                          </Text>
                        ) : null}

                        <View style={styles.itemActionWrapper}>
                          <TactileButton
                            onPress={() => handleBuyItem(item)}
                            disabled={
                              iapEnabled &&
                              (isInactiveSku || Boolean(purchasingProductId) || isRestoringPurchases)
                            }
                            style={[styles.usdPriceBtnGem, isInactiveSku && styles.disabledBtn]}
                            accessibilityRole="button"
                            accessibilityLabel={
                              iapEnabled
                                ? isInactiveSku
                                  ? `${item.name} Coming Soon`
                                  : `Buy ${item.name} for ${displayPrice}`
                                : `${item.name} for ${item.usdPrice || '$0.99 USD'}, payments enabled after launch`
                            }
                            testID={`item-iap-btn-${item.id}`}
                          >
                            {isItemPurchasing ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <Text style={styles.usdPriceBtnText}>
                                {iapEnabled
                                  ? displayPrice
                                  : item.usdPrice || `$${item.price.amount.toFixed(2)} USD`}
                              </Text>
                            )}
                          </TactileButton>
                          {!iapEnabled && (
                            <Text style={styles.paymentsLaunchCaption}>
                              Payments enabled after launch
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </>
            ) : (
              <View style={styles.itemsGridContent}>
                {categoryItems.map((item) => {
                  const isOwned = inventory.ownedItemIds.includes(item.id);
                  const isEquipped = inventory.equippedItems[item.category] === item.id;

                  return (
                    <View key={item.id} style={styles.itemCard} testID={`shop-item-${item.id}`}>
                      {/* Glossy top shine highlight */}
                      <View style={styles.itemCardShine} pointerEvents="none" />

                      {/* Item Preview Box */}
                      <ItemPreviewBox item={item} />

                      {/* Title & Description */}
                      <Text style={styles.itemTitle} numberOfLines={1}>
                        {item.name}
                      </Text>
                      {item.description ? (
                        <Text style={styles.itemDescription} numberOfLines={2}>
                          {item.description}
                        </Text>
                      ) : null}

                      {/* Dynamic Action Button */}
                      <View style={styles.itemActionWrapper}>
                        {isEquipped ? (
                          <View
                            style={[styles.equippedBadge, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                            testID={`item-equipped-${item.id}`}
                          >
                            <Ionicons name="checkmark-circle" size={13} color="#15803D" />
                            <Text style={styles.equippedBadgeText}>EQUIPPED</Text>
                          </View>
                        ) : isOwned ? (
                          <TactileButton
                            onPress={() => handleEquipItem(item)}
                            style={styles.equipBtn}
                            accessibilityRole="button"
                            accessibilityLabel={`Equip ${item.name}`}
                            testID={`item-equip-btn-${item.id}`}
                          >
                            <Text style={styles.equipBtnText}>EQUIP</Text>
                          </TactileButton>
                        ) : item.purchasesUnavailable || item.isLocked ? (
                          <View style={styles.lockedItemCol}>
                            <Text style={styles.pricePlaceholderText}>
                              {item.price.currency === 'gems' ? '💎' : '🪙'}{' '}
                              {item.price.amount.toLocaleString()}
                            </Text>
                            <TactileButton
                              onPress={() => handleBuyItem(item)}
                              style={styles.unavailableBadge}
                              accessibilityRole="button"
                              accessibilityLabel="Purchases Unavailable"
                              testID={`item-unavailable-${item.id}`}
                            >
                              <Text style={styles.unavailableBadgeText}>UNAVAILABLE</Text>
                            </TactileButton>
                          </View>
                        ) : (
                          <TactileButton
                            onPress={() => handleBuyItem(item)}
                            disabled={isProcessing}
                            style={[
                              styles.buyBtn,
                              item.price.currency === 'gems' ? styles.buyBtnGem : styles.buyBtnCoin,
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel={`Buy ${item.name} for ${item.price.amount} ${item.price.currency}`}
                            testID={`item-buy-btn-${item.id}`}
                          >
                            <Text style={styles.buyBtnPrice}>
                              {item.price.currency === 'gems' ? '💎' : '🪙'}{' '}
                              {item.price.amount.toLocaleString()}
                            </Text>
                          </TactileButton>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {/* Store Footer: Restore Purchases (shown cleanly when IAP billing is configured) */}
          {iapEnabled && (
            <View style={styles.shopFooterRow}>
              <TactileButton
                onPress={handleRestorePurchases}
                disabled={isRestoringPurchases || Boolean(purchasingProductId)}
                style={styles.restorePurchasesBtn}
                accessibilityRole="button"
                accessibilityLabel="Restore Purchases"
                testID="shop-restore-purchases-btn"
              >
                {isRestoringPurchases ? (
                  <ActivityIndicator size="small" color="#4338CA" />
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Ionicons name="refresh" size={14} color="#4338CA" />
                    <Text style={styles.restorePurchasesText}>Restore Purchases</Text>
                  </View>
                )}
              </TactileButton>
            </View>
          )}

          {/* Purchase Success Celebration Overlay */}
          {celebration && (
            <View style={styles.celebrationOverlay} testID="shop-purchase-celebration">
              <ModalConfettiBurst active={Boolean(celebration)} />
              <View style={styles.celebrationCard}>
                <View style={styles.celebrationBadge}>
                  <Text style={styles.celebrationBadgeText}>{celebration.badgeText}</Text>
                </View>
                {celebration.unlockedAvatarId ? (
                  <AvatarIcon
                    avatarId={celebration.unlockedAvatarId}
                    size={84}
                    style={{ marginVertical: 10 }}
                  />
                ) : (
                  <View style={{ marginVertical: 10 }}>
                    {celebration.celebrationKind === 'crown' ? (
                      <StatIcon name="crown" size={44} framed={false} />
                    ) : celebration.celebrationKind === 'gems' ? (
                      <Text style={{ fontSize: 44 }}>💎</Text>
                    ) : celebration.celebrationKind === 'restore' ? (
                      <Ionicons name="sparkles" size={44} color="#7C3AED" />
                    ) : (
                      <Text style={{ fontSize: 44 }}>🪙</Text>
                    )}
                  </View>
                )}
                <Text style={styles.celebrationTitle}>{celebration.title}</Text>
                <Text style={styles.celebrationSubtitle}>{celebration.subtitle}</Text>
                <TactileButton
                  onPress={() => setCelebration(null)}
                  style={styles.celebrationDoneBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Awesome"
                  testID="shop-celebration-done-btn"
                >
                  <Text style={styles.celebrationDoneBtnText}>AWESOME!</Text>
                </TactileButton>
              </View>
            </View>
          )}
        </PopInView>
      </View>
    </Modal>
  );
};

// Item Preview Thumbnail based on Category
const ItemPreviewBox: React.FC<{ item: ShopItem }> = ({ item }) => {
  const { previewStyle, category } = item;
  const imageSource = item.image || getShopItemImageSource(item.id);

  if (category === 'avatars') {
    const knownAvatarKey = normalizeAnyAvatarKey(item.avatarKey || item.id);
    if (knownAvatarKey) {
      return (
        <AvatarIcon
          avatarId={knownAvatarKey}
          size={72}
          style={{ marginBottom: 8 }}
        />
      );
    }
    return (
      <View
        style={[
          styles.previewAvatarCircle,
          {
            backgroundColor: previewStyle.primaryColor,
            borderColor: previewStyle.borderColor || '#0F1142',
          },
        ]}
      >
        <Ionicons name="person" size={26} color="#FFFFFF" />
      </View>
    );
  }

  if (category === 'card_backs') {
    if (imageSource) {
      return (
        <View style={styles.previewCardBackImageFrame}>
          <Image
            source={imageSource}
            style={styles.previewArtworkImage}
            resizeMode="contain"
            accessibilityLabel={`${item.name} card back preview`}
          />
        </View>
      );
    }

    return (
      <View
        style={[
          styles.previewCardBack,
          {
            backgroundColor: previewStyle.primaryColor,
            borderColor: previewStyle.borderColor || '#CBD5E1',
          },
        ]}
      >
        <View style={styles.previewCardInner}>
          <StatIcon name="cards" size={22} framed={false} color="#FFFFFF" />
        </View>
      </View>
    );
  }

  if (category === 'currency') {
    const isGems = item.packType === 'gems';
    return (
      <View
        style={[
          styles.previewCurrencyBox,
          {
            backgroundColor: previewStyle.primaryColor,
            borderColor: previewStyle.borderColor || (isGems ? '#0284C7' : '#D97706'),
          },
        ]}
      >
        <Text style={styles.previewCurrencyEmoji}>{isGems ? '💎' : '🪙'}</Text>
        <View
          style={[
            styles.previewCurrencyAmountPill,
            { backgroundColor: previewStyle.secondaryColor || (isGems ? '#0284C7' : '#F59E0B') },
          ]}
        >
          <Text style={styles.previewCurrencyAmountText}>
            {previewStyle.text || item.name}
          </Text>
        </View>
      </View>
    );
  }

  // Clean standard emoji + quick-chat bubble styling for Emotes
  return (
    <View style={styles.previewEmoteWrapper}>
      <View
        style={[
          styles.previewEmoteBubble,
          {
            backgroundColor: previewStyle.primaryColor,
            borderColor: previewStyle.borderColor || '#1E293B',
          },
        ]}
      >
        {previewStyle.emoji ? (
          <Text style={styles.previewEmoteEmoji}>{previewStyle.emoji}</Text>
        ) : null}
        <Text style={styles.previewEmoteText} numberOfLines={1}>
          {previewStyle.text || item.name}
        </Text>
      </View>
      <View
        style={[
          styles.previewEmoteTail,
          {
            backgroundColor: previewStyle.primaryColor,
            borderColor: previewStyle.borderColor || '#1E293B',
          },
        ]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  shopCard: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '90%',
    backgroundColor: '#FEF6E9', // Warm cream matching design system
    borderRadius: 24,
    borderWidth: 3,
    borderColor: '#E2D9C8',
    padding: 16,
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 2,
    borderBottomColor: '#E2D9C8',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerIcon: {
    fontSize: 18,
  },
  headerTitle: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 19.5,
    color: '#0F172A',
    letterSpacing: 0.6,
  },
  currencyHeaderCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerCoinPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1.5,
    borderBottomWidth: 2.5,
    borderColor: '#F59E0B',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 4,
  },
  headerCoinText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 11.5,
    lineHeight: 14,
    color: '#92400E',
    fontVariant: ['tabular-nums'],
  },
  headerGemPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E0F2FE',
    borderWidth: 1.5,
    borderBottomWidth: 2.5,
    borderColor: '#38BDF8',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 4,
  },
  headerGemText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 11.5,
    lineHeight: 14,
    color: '#0369A1',
    fontVariant: ['tabular-nums'],
  },
  currencyIcon: {
    fontSize: 11,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E2D9C8',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 2,
  },
  closeBtnText: {
    fontSize: 13,
    color: '#475569',
    fontWeight: '900',
  },
  toastBanner: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 12,
    marginTop: 8,
    alignItems: 'center',
  },
  toastText: {
    ...FONT_LABEL,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#FACC15',
    textAlign: 'center',
  },
  categoryRowWrapper: {
    marginVertical: 10,
  },
  categoryScrollContent: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  categoryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 2,
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 6,
  },
  categoryBoxInactive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
    borderBottomWidth: 3.5,
  },
  categoryBoxActive: {
    backgroundColor: '#10B981',
    borderColor: '#059669',
    borderBottomWidth: 4,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  categoryIcon: {
    fontSize: 14,
  },
  categoryLabel: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
  },
  categoryLabelInactive: {
    color: '#334155',
  },
  categoryLabelActive: {
    color: '#FFFFFF',
  },
  rewardedAdBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFBEB',
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: '#F59E0B',
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 8,
    marginBottom: 10,
    gap: 8,
  },
  rewardedAdBannerCooldown: {
    backgroundColor: '#F1F5F9',
    borderColor: '#CBD5E1',
  },
  rewardedAdLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
  },
  rewardedAdIcon: {
    fontSize: 20,
  },
  rewardedAdTextCol: {
    flex: 1,
  },
  rewardedAdTitle: {
    ...FONT_DISPLAY,
    fontSize: 12.5,
    lineHeight: 15,
    color: '#92400E',
  },
  rewardedAdSub: {
    ...FONT_BODY,
    fontSize: 10,
    lineHeight: 12,
    color: '#B45309',
  },
  rewardedAdActionPill: {
    backgroundColor: '#10B981',
    borderBottomWidth: 2.5,
    borderColor: '#059669',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    minWidth: 66,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rewardedAdActionPillCooldown: {
    backgroundColor: '#94A3B8',
    borderColor: '#64748B',
  },
  rewardedAdActionText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  itemsScrollContainer: {
    maxHeight: 380,
  },
  itemsScrollWrap: {
    paddingBottom: 10,
  },
  itemsGridContent: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionHeaderTitle: {
    ...FONT_DISPLAY,
    fontSize: 11.5,
    lineHeight: 14,
    color: '#0F172A',
    letterSpacing: 0.5,
  },
  vipSeasonPill: {
    backgroundColor: '#EDE9FE',
    borderWidth: 1.5,
    borderColor: '#C4B5FD',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  vipSeasonPillText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9,
    lineHeight: 11,
    color: '#5B21B6',
    letterSpacing: 0.4,
  },
  vipSeasonPillLive: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  vipSeasonPillLiveText: {
    color: '#15803D',
  },
  gemPackHeaderPill: {
    backgroundColor: '#E0F2FE',
    borderWidth: 1.5,
    borderColor: '#7DD3FC',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  gemPackHeaderPillText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9,
    lineHeight: 11,
    color: '#0369A1',
    letterSpacing: 0.4,
  },
  levelHeaderPill: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  levelHeaderPillText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9.5,
    lineHeight: 11.5,
    color: '#15803D',
  },
  treasuryNoticeBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1.5,
    borderColor: '#FDE68A',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
    alignItems: 'center',
  },
  treasuryNoticeTitle: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10.5,
    lineHeight: 12.5,
    color: '#92400E',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  treasuryNoticeSubtitle: {
    ...FONT_BODY,
    fontSize: 10,
    lineHeight: 12,
    color: '#B45309',
    textAlign: 'center',
    marginTop: 2,
  },
  treasuryLiveBanner: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  treasuryLiveTitle: {
    color: '#047857',
  },
  treasuryLiveSubtitle: {
    color: '#065F46',
  },
  vipBuyBtn: {
    width: '100%',
    backgroundColor: '#4F46E5',
    borderBottomWidth: 3.5,
    borderColor: '#3730A3',
    borderRadius: 14,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#4338CA',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
  },
  vipBuyBtnText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#FDE047',
    letterSpacing: 0.4,
  },
  shopFooterRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1.5,
    borderTopColor: '#E2D9C8',
    alignItems: 'center',
  },
  restorePurchasesBtn: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1.5,
    borderColor: '#C7D2FE',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 6,
    minWidth: 158,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restorePurchasesText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#4338CA',
    letterSpacing: 0.4,
  },
  celebrationOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    zIndex: 40,
  },
  celebrationCard: {
    width: '100%',
    maxWidth: 310,
    backgroundColor: '#FFFDF7',
    borderRadius: 22,
    borderWidth: 3,
    borderColor: '#FACC15',
    padding: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 10,
    zIndex: 35,
  },
  celebrationBadge: {
    backgroundColor: '#312E81',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginBottom: 8,
  },
  celebrationBadgeText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10,
    lineHeight: 12,
    color: '#FDE047',
    letterSpacing: 0.7,
  },
  celebrationEmoji: {
    fontSize: 52,
    marginVertical: 8,
  },
  celebrationTitle: {
    ...FONT_DISPLAY,
    fontSize: 18,
    lineHeight: 22,
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 4,
  },
  celebrationSubtitle: {
    ...FONT_BODY,
    fontSize: 12.5,
    lineHeight: 15,
    color: '#475569',
    textAlign: 'center',
    marginBottom: 16,
  },
  celebrationDoneBtn: {
    width: '100%',
    minWidth: 190,
    backgroundColor: '#10B981',
    borderBottomWidth: 4,
    borderColor: '#047857',
    borderRadius: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  celebrationDoneBtnText: {
    ...FONT_DISPLAY,
    fontSize: 14,
    lineHeight: 17,
    color: '#FFFFFF',
    letterSpacing: 0.6,
  },
  vipItemCard: {
    backgroundColor: '#FFFDF5',
    borderColor: '#F59E0B',
    borderTopColor: '#FDE047',
  },
  coinPackCard: {
    backgroundColor: '#FFFDF5',
    borderColor: '#F59E0B',
    borderTopColor: '#FDE68A',
  },
  gemPackCard: {
    backgroundColor: '#F8FDFF',
    borderColor: '#38BDF8',
    borderTopColor: '#BAE6FD',
  },
  vipCrownTag: {
    backgroundColor: '#312E81',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 6,
  },
  vipCrownTagText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 8.5,
    lineHeight: 10.5,
    color: '#FDE047',
    letterSpacing: 0.6,
  },
  comingSoonTag: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 6,
  },
  comingSoonTagText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 8.5,
    lineHeight: 10.5,
    color: '#92400E',
    letterSpacing: 0.5,
  },
  comingSoonTagGem: {
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#38BDF8',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 6,
  },
  comingSoonTagGemText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 8.5,
    lineHeight: 10.5,
    color: '#0369A1',
    letterSpacing: 0.5,
  },
  comingSoonBtn: {
    width: '100%',
    backgroundColor: '#EDE9FE',
    borderWidth: 1.5,
    borderColor: '#C4B5FD',
    borderRadius: 999,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  comingSoonBtnText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10,
    lineHeight: 12,
    color: '#5B21B6',
    letterSpacing: 0.5,
  },
  usdPriceBtn: {
    width: '100%',
    backgroundColor: '#F59E0B',
    borderBottomWidth: 3.5,
    borderColor: '#B45309',
    borderRadius: 14,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  usdPriceBtnGem: {
    width: '100%',
    backgroundColor: '#0284C7',
    borderBottomWidth: 3.5,
    borderColor: '#0369A1',
    borderRadius: 14,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  usdPriceBtnText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  paymentsLaunchCaption: {
    ...FONT_BODY,
    fontSize: 8.5,
    lineHeight: 10.5,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
  },
  buyBtnInsufficient: {
    backgroundColor: '#F87171',
    borderColor: '#B91C1C',
  },
  itemCard: {
    width: '48%',
    backgroundColor: '#FFFDF9',
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#E2D9C8',
    borderTopWidth: 2.5,
    borderTopColor: '#FFFFFF',
    padding: 10,
    alignItems: 'center',
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
    position: 'relative',
    overflow: 'hidden',
  },
  itemCardShine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.7)',
  },
  previewCardBackImageFrame: {
    width: 72,
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  previewArtworkImage: {
    width: '100%',
    height: '100%',
  },
  previewCardBack: {
    width: 64,
    height: 88,
    borderRadius: 10,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 3,
  },
  previewCardInner: {
    width: 48,
    height: 70,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewCardBackIcon: {
    fontSize: 20,
  },
  previewAvatarCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2.5,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 3,
  },
  previewAvatarEmoji: {
    fontSize: 28,
  },
  previewCurrencyBox: {
    width: '100%',
    minHeight: 74,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 6,
    marginBottom: 8,
    gap: 5,
  },
  previewCurrencyEmoji: {
    fontSize: 26,
  },
  previewCurrencyAmountPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  previewCurrencyAmountText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  previewEmoteWrapper: {
    height: 66,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  previewEmoteBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  previewEmoteEmoji: {
    fontSize: 16,
  },
  previewEmoteText: {
    ...FONT_DISPLAY,
    fontSize: 12.5,
    lineHeight: 15,
    color: '#FFFFFF',
  },
  previewEmoteTail: {
    width: 10,
    height: 10,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '45deg' }],
    marginTop: -6,
  },
  itemTitle: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 2,
  },
  itemDescription: {
    ...FONT_BODY,
    fontSize: 9.5,
    lineHeight: 12,
    color: '#64748B',
    textAlign: 'center',
    minHeight: 26,
    marginBottom: 6,
  },
  itemActionWrapper: {
    width: '100%',
    marginTop: 4,
  },
  equippedBadge: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    borderRadius: 999,
    paddingVertical: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  equippedBadgeText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#15803D',
    letterSpacing: 0.4,
  },
  equipBtn: {
    backgroundColor: '#2563EB',
    borderBottomWidth: 3.5,
    borderColor: '#1D4ED8',
    borderRadius: 14,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1D4ED8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
  },
  equipBtnText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#FFFFFF',
    letterSpacing: 0.4,
  },
  buyBtn: {
    borderRadius: 14,
    borderBottomWidth: 3.5,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buyBtnCoin: {
    backgroundColor: '#F59E0B',
    borderColor: '#B45309',
    shadowColor: '#D97706',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
  },
  buyBtnGem: {
    backgroundColor: '#0284C7',
    borderColor: '#0369A1',
    shadowColor: '#0284C7',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
  },
  buyBtnPrice: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  dualCostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 5,
    paddingHorizontal: 4,
  },
  dualGemBadge: {
    backgroundColor: '#0284C7',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  dualGemText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10,
    lineHeight: 12,
    color: '#FFFFFF',
  },
  lockedItemCol: {
    width: '100%',
    alignItems: 'center',
  },
  pricePlaceholderText: {
    ...FONT_LABEL,
    fontSize: 10,
    lineHeight: 12,
    color: '#94A3B8',
    marginBottom: 3,
    textAlign: 'center',
  },
  unavailableBadge: {
    width: '100%',
    backgroundColor: '#E2E8F0',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingVertical: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unavailableBadgeText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10,
    lineHeight: 12,
    color: '#64748B',
    letterSpacing: 0.4,
  },
  disabledBtn: {
    opacity: 0.55,
  },
});

// src/components/PagedModal.tsx - Shared popup with tabs and swipeable pages: How to Play, Special Cards, Profile, Store
//
// The page area has one fixed size, so the popup and its buttons never move between pages.
import React from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Image, Modal, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { interpolateColor, useAnimatedStyle } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { FONT_DISPLAY } from '../styles/typography';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';
import { PopInView } from './ui/PopInView';
import { PagerDots, SwipePager, useSwipePager } from './ui/SwipePager';

const BORDER = 3;
const BOTTOM_BORDER = 7;
export const PAGE_PADDING = 14;
const TAB_GAP = 6;
const TAB_HEIGHT = 36;
const HEADER_HEIGHT = 54;
const FOOTER_HEIGHT = 66;
const PORTRAIT = { maxWidth: 430, margin: 14 };
const LANDSCAPE = { maxWidth: 740, margin: 10 };
const GUIDE_PAGE_HEIGHT = 436;
const LANDSCAPE_PAGE_HEIGHT = 250;
/** Phones narrower than this get slimmer margins, tabs and buttons. */
const COMPACT_WIDTH = 345;
const COMPACT_MARGIN = 8;
/** Book, title and close button beside the tabs when the phone lies on its side. */
const LANDSCAPE_HEADER_USED = 238;

export interface ModalPage {
  key: string;
  tab: string;
  /** Read out by screen readers, for example "Chapter 2, Action Cards". */
  accessibilityLabel: string;
  color: string;
  renderIcon: (color: string) => ReactNode;
  /** A page that opens another page takes `goTo`. Pages are counted from 1. */
  content: ReactNode | ((goTo: (page: number) => void) => ReactNode);
}

export interface PagedLayout {
  isLandscape: boolean;
  isCompact: boolean;
  pageWidth: number;
  pageHeight: number;
}

interface PagedLayoutOptions {
  /** Height of a page in portrait when the screen is tall enough. */
  portraitPageHeight?: number;
  /** False for a popup whose pages reach down to its edge (`footer={null}`). */
  hasFooter?: boolean;
}

/** The same numbers for every page: that is what keeps them equal. */
export function usePagedLayout({
  portraitPageHeight = GUIDE_PAGE_HEIGHT,
  hasFooter = true,
}: PagedLayoutOptions = {}): PagedLayout {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const isCompact = width < COMPACT_WIDTH;
  const { maxWidth, margin: normalMargin } = isLandscape ? LANDSCAPE : PORTRAIT;
  const pageHeight = isLandscape ? LANDSCAPE_PAGE_HEIGHT : portraitPageHeight;
  const margin = isCompact ? COMPACT_MARGIN : normalMargin;
  const chrome =
    HEADER_HEIGHT + (hasFooter ? FOOTER_HEIGHT : PAGE_PADDING) + BORDER + BOTTOM_BORDER + (isLandscape ? 0 : TAB_HEIGHT + PAGE_PADDING);
  const maxCardHeight = isLandscape ? height - margin * 2 : height * 0.9;
  return {
    isLandscape,
    isCompact,
    pageWidth: Math.min(width - margin * 2, maxWidth) - BORDER * 2,
    pageHeight: Math.floor(Math.min(pageHeight, maxCardHeight - chrome)),
  };
}

interface PageTabProps {
  page: ModalPage;
  index: number;
  width: number;
  isSelected: boolean;
  position: SharedValue<number>;
  onPress: () => void;
  testID: string;
}

const PageTab: React.FC<PageTabProps> = ({ page, index, width, isSelected, position, onPress, testID }) => {
  const textStyle = useAnimatedStyle(() => ({
    color: interpolateColor(Math.min(1, Math.abs(position.value - index)), [0, 1], ['#FFFFFF', COMIC_NAVY]),
  }));
  const whiteIconStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, Math.abs(position.value - index)),
  }));
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[styles.tab, { width }]}
      accessibilityRole="tab"
      aria-selected={isSelected}
      accessibilityLabel={page.accessibilityLabel}
      testID={testID}
    >
      <View>
        {page.renderIcon(page.color)}
        <Animated.View style={[styles.tabWhiteIcon, whiteIconStyle]}>{page.renderIcon('#FFFFFF')}</Animated.View>
      </View>
      <Animated.Text style={[styles.tabText, textStyle]} numberOfLines={1}>
        {page.tab}
      </Animated.Text>
    </TouchableOpacity>
  );
};

const PageTabs: React.FC<{
  pages: ModalPage[];
  width: number;
  currentPage: number;
  position: SharedValue<number>;
  onSelect: (page: number) => void;
  testIDPrefix: string;
}> = ({ pages, width, currentPage, position, onSelect, testIDPrefix }) => {
  const tabWidth = (width - TAB_GAP * (pages.length - 1)) / pages.length;
  const colors = pages.map(({ color }) => color);
  // One colored tile slides under the tabs together with the pages
  const tileStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value * (tabWidth + TAB_GAP) }],
    backgroundColor: interpolateColor(
      position.value,
      colors.map((_, i) => i),
      colors
    ),
  }));
  return (
    <View style={[styles.tabs, { width }]} accessibilityRole="tablist">
      {pages.map(({ key }) => (
        <View key={key} style={[styles.tabFace, { width: tabWidth }]} />
      ))}
      <Animated.View style={[styles.tabTile, { width: tabWidth }, tileStyle]} />
      <View style={styles.tabLabels}>
        {pages.map((page, i) => (
          <PageTab
            key={page.key}
            page={page}
            index={i}
            width={tabWidth}
            isSelected={currentPage === i + 1}
            position={position}
            onPress={() => onSelect(i + 1)}
            testID={`${testIDPrefix}-tab-${page.key}`}
          />
        ))}
      </View>
    </View>
  );
};

interface PagedCardProps {
  layout: PagedLayout;
  title: string;
  /** Picture that stands a little above the edge, at the left of the title. */
  art: ImageSourcePropType | ReactElement;
  pages: ModalPage[];
  initialPage: number;
  onClose: () => void;
  headerAction?: ReactNode;
  /** Stands under the pages. Left out, it is Back and Next, for popups that are read from start to end. */
  footer?: ReactNode;
  testIDPrefix: string;
}

const PagedCard: React.FC<PagedCardProps> = ({
  layout: { isLandscape, isCompact, pageWidth, pageHeight },
  title,
  art,
  pages,
  initialPage,
  onClose,
  headerAction,
  footer,
  testIDPrefix,
}) => {
  const { page, position, goTo, scrollRef, onScroll, onContentSizeChange } = useSwipePager(
    pages.length,
    pageWidth,
    initialPage,
    () => {
      hapticsService.cardSelection();
      soundService.playCardSnap();
    }
  );
  const isLastPage = page === pages.length;
  const tabs = (
    <PageTabs
      pages={pages}
      width={pageWidth - PAGE_PADDING * 2 - (isLandscape ? LANDSCAPE_HEADER_USED : 0)}
      currentPage={page}
      position={position}
      onSelect={goTo}
      testIDPrefix={testIDPrefix}
    />
  );

  return (
    <>
      <View style={styles.header}>
        {React.isValidElement(art) ? (
          art
        ) : (
          <Image source={art as ImageSourcePropType} fadeDuration={0} style={styles.art} resizeMode="contain" />
        )}
        <Text
          style={[styles.title, isCompact && styles.titleCompact]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {title}
        </Text>
        {isLandscape ? tabs : headerAction}
        <TouchableOpacity
          onPress={onClose}
          style={styles.closeButton}
          hitSlop={8}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
          testID={`${testIDPrefix}-close-btn`}
        >
          <Ionicons name="close" size={19} color={COMIC_NAVY} />
        </TouchableOpacity>
      </View>
      {!isLandscape && <View style={styles.tabsRow}>{tabs}</View>}

      <SwipePager
        ref={scrollRef}
        page={page}
        pageWidth={pageWidth}
        height={pageHeight}
        onScroll={onScroll}
        onContentSizeChange={onContentSizeChange}
      >
        {pages.map(({ key, content }) => (
          <React.Fragment key={key}>{typeof content === 'function' ? content(goTo) : content}</React.Fragment>
        ))}
      </SwipePager>

      {footer === null && <View style={styles.footerSpace} />}
      {footer && <View style={styles.footer}>{footer}</View>}
      {footer === undefined && (
      <View style={styles.footer}>
        <View style={page === 1 && styles.hidden} aria-hidden={page === 1}>
          <ComicButton
            width={isCompact ? 82 : 96}
            height={42}
            radius={14}
            faceColor="#FFFFFF"
            lipColor="#D9CDB6"
            onPress={() => goTo(page - 1)}
            disabled={page === 1}
            accessibilityLabel="Previous page"
            testID={`${testIDPrefix}-back-btn`}
          >
            <View style={styles.buttonContent}>
              <Ionicons name="arrow-back" size={16} color={COMIC_NAVY} />
              <Text style={[styles.buttonText, styles.backText]}>Back</Text>
            </View>
          </ComicButton>
        </View>
        <PagerDots colors={pages.map(({ color }) => color)} position={position} />
        <ComicButton
          width={isCompact ? 102 : 116}
          height={42}
          radius={14}
          faceColor="#22B45A"
          lipColor="#15803D"
          onPress={isLastPage ? onClose : () => goTo(page + 1)}
          accessibilityLabel={isLastPage ? 'Got it, close' : 'Next page'}
          testID={`${testIDPrefix}-next-btn`}
        >
          <View style={styles.buttonContent}>
            <Text style={styles.buttonText}>{isLastPage ? 'Got it!' : 'Next'}</Text>
            <Ionicons name={isLastPage ? 'checkmark' : 'arrow-forward'} size={17} color="#FFFFFF" />
          </View>
        </ComicButton>
      </View>
      )}
    </>
  );
};

export interface PagedModalProps extends Omit<PagedCardProps, 'initialPage'> {
  visible: boolean;
  initialPage?: number;
  /** Drawn over the whole popup, for example a question to confirm. */
  overlay?: ReactNode;
}

export const PagedModal: React.FC<PagedModalProps> = ({ visible, onClose, initialPage = 1, overlay, ...card }) => {
  const handleClose = () => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    onClose();
  };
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
        <PopInView style={[styles.card, { width: card.layout.pageWidth + BORDER * 2 }]}>
          <PagedCard {...card} initialPage={initialPage} onClose={handleClose} />
          {overlay}
        </PopInView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 22, 50, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: '#FFF8ED',
    borderRadius: 26,
    borderWidth: BORDER,
    borderBottomWidth: BOTTOM_BORDER,
    borderColor: COMIC_NAVY,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: HEADER_HEIGHT,
    paddingHorizontal: PAGE_PADDING,
    gap: 6,
  },
  // Stands a little above the edge of the popup
  art: {
    width: 48,
    height: 58,
    marginLeft: -8,
    marginTop: -20,
    transform: [{ rotate: '-7deg' }],
  },
  title: {
    ...FONT_DISPLAY,
    flex: 1,
    fontSize: 18.5,
    lineHeight: 23,
    color: COMIC_NAVY,
  },
  titleCompact: {
    fontSize: 14.5,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsRow: {
    height: TAB_HEIGHT + PAGE_PADDING,
    paddingHorizontal: PAGE_PADDING,
  },
  tabs: {
    flexDirection: 'row',
    height: TAB_HEIGHT,
    gap: TAB_GAP,
  },
  tabFace: {
    height: TAB_HEIGHT,
    borderRadius: 12,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: '#D9CDB6',
    backgroundColor: '#FFFFFF',
  },
  tabTile: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: TAB_HEIGHT,
    borderRadius: 12,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: COMIC_NAVY,
  },
  tabLabels: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    gap: TAB_GAP,
  },
  tab: {
    height: TAB_HEIGHT - 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabWhiteIcon: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  tabText: {
    ...FONT_DISPLAY,
    fontSize: 11.5,
    lineHeight: 15,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: FOOTER_HEIGHT,
    paddingHorizontal: PAGE_PADDING,
  },
  footerSpace: {
    height: PAGE_PADDING,
  },
  hidden: {
    opacity: 0,
  },
  buttonContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  buttonText: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  backText: {
    fontSize: 15,
    color: COMIC_NAVY,
  },
});

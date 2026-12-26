// src/components/ui/SwipePager.tsx - Equal-sized pages side by side: swipe them or move with buttons
//
// The first page is there at once, so the popup opens fast; the others follow right after it has opened, or on the
// first touch. The native ScrollView does the moving, so a page change never swaps content halfway. Dots and tabs follow `position` on the UI thread.
import React, { useEffect, useRef, useState } from 'react';
import type { ComponentRef, ReactNode, Ref, RefObject } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import type { ScrollHandlerProcessed, SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const NO_TARGET = -1;
/** The popup has finished its opening animation. */
const OPENING_MS = 280;
const NEXT_PAGE_MS = 60;
type ScrollViewRef = ComponentRef<typeof ScrollView>;

export interface SwipePagerState {
  /** Current page, counted from 1. */
  page: number;
  /** Where the pages stand right now, counted from 0. Halfway between page 1 and 2 it is 0.5. */
  position: SharedValue<number>;
  goTo: (page: number) => void;
  scrollRef: RefObject<ScrollViewRef | null>;
  onScroll: ScrollHandlerProcessed;
  onContentSizeChange: () => void;
}

export function useSwipePager(
  pageCount: number,
  pageWidth: number,
  initialPage: number,
  onPageChange: () => void
): SwipePagerState {
  const reduceMotion = useReducedMotion();
  const scrollRef = useRef<ScrollViewRef>(null);
  const [page, setPage] = useState(initialPage);
  const position = useSharedValue(initialPage - 1);
  // The page a button is scrolling to. The pages passed on the way are not reported.
  const target = useSharedValue(NO_TARGET);
  const reported = useSharedValue(initialPage - 1);

  const showPage = (nextPage: number) => {
    setPage(nextPage);
    onPageChange();
  };

  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      target.value = NO_TARGET;
    },
    onScroll: (event) => {
      position.value = event.contentOffset.x / pageWidth;
      const nearest = Math.min(pageCount - 1, Math.max(0, Math.round(position.value)));
      if (target.value !== NO_TARGET) {
        if (nearest === target.value) target.value = NO_TARGET;
        return;
      }
      if (nearest !== reported.value) {
        reported.value = nearest;
        scheduleOnRN(showPage, nearest + 1);
      }
    },
  });

  const goTo = (nextPage: number) => {
    if (nextPage < 1 || nextPage > pageCount || nextPage === page) return;
    target.value = nextPage - 1;
    reported.value = nextPage - 1;
    showPage(nextPage);
    scrollRef.current?.scrollTo({ x: (nextPage - 1) * pageWidth, animated: !reduceMotion });
  };

  // Runs once the pages have their size: opens on the first page to show, and stays on the same page
  // when the width changes (for example when the phone is turned)
  const onContentSizeChange = () => {
    scrollRef.current?.scrollTo({ x: (page - 1) * pageWidth, animated: false });
  };

  return { page, position, goTo, scrollRef, onScroll, onContentSizeChange };
}

interface SwipePagerProps {
  ref: Ref<ScrollViewRef>;
  page: number;
  pageWidth: number;
  height: number;
  onScroll: ScrollHandlerProcessed;
  onContentSizeChange: () => void;
  children: ReactNode;
}

export const SwipePager: React.FC<SwipePagerProps> = ({
  ref,
  page,
  pageWidth,
  height,
  onScroll,
  onContentSizeChange,
  children,
}) => {
  const [firstPage] = useState(page);
  const pageCount = React.Children.count(children);
  // How many of the other pages are there. They come one by one, so none of them holds up the screen for long
  const [extraPages, setExtraPages] = useState(0);
  const showAllPages = () => setExtraPages(pageCount);
  const hasAllPages = page !== firstPage;
  useEffect(() => {
    if (extraPages >= pageCount - 1) return;
    const timer = setTimeout(() => setExtraPages((n) => n + 1), extraPages === 0 ? OPENING_MS : NEXT_PAGE_MS);
    return () => clearTimeout(timer);
  }, [extraPages, pageCount]);
  // Once the player moved to another page they all stay, also after going back
  useEffect(() => {
    if (hasAllPages) setExtraPages(pageCount);
  }, [hasAllPages, pageCount]);

  return (
  <Animated.ScrollView
    onTouchStart={showAllPages}
    ref={ref}
    horizontal
    pagingEnabled
    bounces={false}
    overScrollMode="never"
    showsHorizontalScrollIndicator={false}
    keyboardShouldPersistTaps="handled"
    scrollEventThrottle={16}
    onScroll={onScroll}
    onContentSizeChange={onContentSizeChange}
    style={{ width: pageWidth, height, flexGrow: 0 }}
  >
    {React.Children.map(children, (child, i) => (
      // Screen readers only get the page that is on screen
      <View
        style={{ width: pageWidth, height }}
        aria-hidden={page !== i + 1}
        importantForAccessibility={page === i + 1 ? 'auto' : 'no-hide-descendants'}
      >
        {(hasAllPages || i + 1 === firstPage || (i + 1 < firstPage ? i + 1 : i) <= extraPages) && child}
      </View>
    ))}
  </Animated.ScrollView>
  );
};

const DOT = 8;
const ACTIVE_DOT = 24;
const DOT_COLOR = '#D9CDB6';

const PagerDot: React.FC<{ index: number; color: string; position: SharedValue<number> }> = ({
  index,
  color,
  position,
}) => {
  const dotStyle = useAnimatedStyle(() => {
    const distance = Math.min(1, Math.abs(position.value - index));
    return {
      width: interpolate(distance, [0, 1], [ACTIVE_DOT, DOT]),
      backgroundColor: interpolateColor(distance, [0, 1], [color, DOT_COLOR]),
    };
  });
  return <Animated.View style={[styles.dot, dotStyle]} />;
};

export const PagerDots: React.FC<{ colors: string[]; position: SharedValue<number> }> = ({ colors, position }) => (
  <View style={styles.dots}>
    {colors.map((color, i) => (
      <PagerDot key={i} index={i} color={color} position={position} />
    ))}
  </View>
);

const styles = StyleSheet.create({
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    height: DOT,
    borderRadius: DOT / 2,
  },
});

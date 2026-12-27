import { useEffect, useMemo, useRef, type ComponentRef, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
} from 'react-native';

import { MOTION } from '../design/tokens';

const MAX_SCALE = 5;
const MIN_LIVE_SCALE = 0.85;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 300;
const TAP_MS = 250;
const TAP_SLOP = 10;
const ZOOMED_EPS = 1.01;

type Transform = { s: number; x: number; y: number };
type Point = { x: number; y: number };
type Gesture = {
  mode: 'none' | 'pan' | 'pinch';
  start: Transform;
  dist: number;
  /** Content-local point under the pinch midpoint (relative to content center). */
  qx: number;
  qy: number;
  px: number;
  py: number;
};

function clampN(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure-JS pinch / double-tap / pan zoom for a single image (no native deps, so it
 * runs in Expo Go and ships over expo-updates). Same behaviour on iOS, Android, web.
 *
 * - Two-finger pinch zooms around the fingers' midpoint (1x – 5x).
 * - Double-tap toggles 2.5x at the tapped point.
 * - One-finger drag pans whenever the content overflows the area (zoomed, or
 *   a tall image at 1x). Otherwise touches are released so the parent
 *   pager / dismiss gestures keep working.
 */
export function ZoomableImageView({
  width,
  height,
  contentWidth,
  contentHeight,
  padTop = 0,
  padBottom = 0,
  active,
  onZoomChange,
  children,
}: {
  /** Size of the gesture area (the lightbox page). */
  width: number;
  height: number;
  /** Size of the content at 1x, centered in the gesture area. */
  contentWidth: number;
  contentHeight: number;
  /** Space kept clear by overlay bars when the content overflows vertically. */
  padTop?: number;
  padBottom?: number;
  /** When false the transform is reset (page swiped away). */
  active: boolean;
  /** Fired when zoom/pinch starts or the image returns to 1x. */
  onZoomChange?: (zoomed: boolean) => void;
  children: ReactNode;
}) {
  const sizeRef = useRef({ width, height, contentWidth, contentHeight, padTop, padBottom });
  sizeRef.current = { width, height, contentWidth, contentHeight, padTop, padBottom };

  /** Allowed translate range for a given scale. */
  const bounds = (s: number) => {
    const { width: W, height: H, contentWidth: cw, contentHeight: ch, padTop: pt, padBottom: pb } =
      sizeRef.current;
    const lx = Math.max(0, (cw * s - W) / 2);
    const overflowY = ch * s - (H - pt - pb);
    if (overflowY > 0) {
      const c = (pt - pb) / 2;
      return { minX: -lx, maxX: lx, minY: c - overflowY / 2, maxY: c + overflowY / 2 };
    }
    return { minX: -lx, maxX: lx, minY: 0, maxY: 0 };
  };
  /** 1x transform: tall content starts at its top edge. */
  const initial = (): Transform => ({ s: 1, x: 0, y: bounds(1).maxY });

  const init = initial();
  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(init.y)).current;

  const viewRef = useRef<ComponentRef<typeof View>>(null);
  const originRef = useRef<Point>({ x: 0, y: 0 });
  const cur = useRef<Transform>(init);
  const zoomedRef = useRef(false);
  const gesture = useRef<Gesture>({
    mode: 'none',
    start: init,
    dist: 1,
    qx: 0,
    qy: 0,
    px: 0,
    py: 0,
  });
  const tapRef = useRef<{ t: number; x: number; y: number; moved: boolean } | null>(null);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);

  const onZoomRef = useRef(onZoomChange);
  onZoomRef.current = onZoomChange;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const initialRef = useRef(initial);
  initialRef.current = initial;

  const responder = useMemo(() => {
    const reportZoom = (z: boolean) => {
      if (z === zoomedRef.current) return;
      zoomedRef.current = z;
      onZoomRef.current?.(z);
    };

    const clamp = (t: Transform, minScale = 1): Transform => {
      const s = clampN(t.s, minScale, MAX_SCALE);
      const b = boundsRef.current(Math.max(1, s));
      return { s, x: clampN(t.x, b.minX, b.maxX), y: clampN(t.y, b.minY, b.maxY) };
    };

    const canPan = (s: number) => {
      const b = boundsRef.current(s);
      return b.maxX > b.minX || b.maxY > b.minY;
    };

    const apply = (t: Transform) => {
      cur.current = t;
      scale.setValue(t.s);
      tx.setValue(t.x);
      ty.setValue(t.y);
    };

    const animateTo = (t: Transform, duration: number = MOTION.duration.fast) => {
      cur.current = t;
      const cfg = {
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: MOTION.nativeDriver,
      };
      Animated.parallel([
        Animated.timing(scale, { toValue: t.s, ...cfg }),
        Animated.timing(tx, { toValue: t.x, ...cfg }),
        Animated.timing(ty, { toValue: t.y, ...cfg }),
      ]).start();
      reportZoom(t.s > ZOOMED_EPS);
    };

    /** Keep the point under `m` (relative to area center) fixed while changing scale. */
    const zoomAround = (m: Point, s: number): Transform => {
      const c = cur.current;
      const qx = (m.x - c.x) / c.s;
      const qy = (m.y - c.y) / c.s;
      return clamp({ s, x: m.x - qx * s, y: m.y - qy * s });
    };

    /** Convert a window point to coordinates relative to the gesture-area center. */
    const rel = (pageX: number, pageY: number): Point => {
      const { width: W, height: H } = sizeRef.current;
      return {
        x: pageX - originRef.current.x - W / 2,
        y: pageY - originRef.current.y - H / 2,
      };
    };

    const begin = (e: GestureResponderEvent) => {
      const touches = e.nativeEvent.touches ?? [];
      const g = gesture.current;
      g.start = cur.current;
      if (touches.length >= 2) {
        const [a, b] = [touches[0], touches[1]];
        const m = rel((a.pageX + b.pageX) / 2, (a.pageY + b.pageY) / 2);
        g.mode = 'pinch';
        g.dist = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) || 1;
        g.qx = (m.x - g.start.x) / g.start.s;
        g.qy = (m.y - g.start.y) / g.start.s;
        if (tapRef.current) tapRef.current.moved = true;
        lastTapRef.current = null;
        reportZoom(true);
      } else if (touches.length === 1) {
        g.mode = canPan(g.start.s) ? 'pan' : 'none';
        g.px = touches[0].pageX;
        g.py = touches[0].pageY;
      } else {
        g.mode = 'none';
      }
    };

    const settle = (vx = 0, vy = 0) => {
      const wasPan = gesture.current.mode === 'pan';
      gesture.current.mode = 'none';
      const c = cur.current;
      if (c.s < 1) {
        animateTo(zoomAround({ x: 0, y: 0 }, 1));
        return;
      }
      if (wasPan && (Math.abs(vx) > 0.15 || Math.abs(vy) > 0.15)) {
        // Light momentum (gesture velocity is px/ms).
        animateTo(clamp({ s: c.s, x: c.x + vx * 220, y: c.y + vy * 220 }), 320);
        return;
      }
      const target = clamp(c);
      if (target.x !== c.x || target.y !== c.y || target.s !== c.s) animateTo(target);
      else reportZoom(target.s > ZOOMED_EPS);
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        viewRef.current?.measureInWindow((x, y) => {
          if (Number.isFinite(x) && Number.isFinite(y)) {
            originRef.current = { x, y };
          }
        });
        const t = e.nativeEvent.touches?.[0];
        tapRef.current = t ? { t: Date.now(), x: t.pageX, y: t.pageY, moved: false } : null;
        begin(e);
      },
      // A finger was added / removed: rebase the gesture so nothing jumps.
      onPanResponderStart: begin,
      onPanResponderEnd: (e) => {
        if ((e.nativeEvent.touches?.length ?? 0) > 0) begin(e);
      },
      onPanResponderMove: (e) => {
        const touches = e.nativeEvent.touches ?? [];
        const g = gesture.current;
        const tap = tapRef.current;
        if (tap && !tap.moved && touches[0]) {
          if (
            touches.length > 1 ||
            Math.hypot(touches[0].pageX - tap.x, touches[0].pageY - tap.y) > TAP_SLOP
          ) {
            tap.moved = true;
          }
        }
        // Second finger can arrive without a start event on some devices.
        if (touches.length >= 2 && g.mode !== 'pinch') {
          begin(e);
          return;
        }
        if (g.mode === 'pinch' && touches.length >= 2) {
          const [a, b] = [touches[0], touches[1]];
          const m = rel((a.pageX + b.pageX) / 2, (a.pageY + b.pageY) / 2);
          const dist = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) || 1;
          const s = clampN((g.start.s * dist) / g.dist, MIN_LIVE_SCALE, MAX_SCALE);
          apply(clamp({ s, x: m.x - g.qx * s, y: m.y - g.qy * s }, MIN_LIVE_SCALE));
        } else if (g.mode === 'pan' && touches.length === 1) {
          apply(
            clamp({
              s: g.start.s,
              x: g.start.x + touches[0].pageX - g.px,
              y: g.start.y + touches[0].pageY - g.py,
            }),
          );
        }
      },
      onPanResponderRelease: (e, gs) => {
        settle(gs.vx, gs.vy);
        const tap = tapRef.current;
        tapRef.current = null;
        const end = e.nativeEvent.changedTouches?.[0];
        if (!tap || tap.moved || !end || Date.now() - tap.t > TAP_MS) return;
        const now = Date.now();
        const prev = lastTapRef.current;
        if (
          prev &&
          now - prev.t < DOUBLE_TAP_MS &&
          Math.hypot(end.pageX - prev.x, end.pageY - prev.y) < 40
        ) {
          lastTapRef.current = null;
          if (cur.current.s > ZOOMED_EPS) {
            animateTo(zoomAround({ x: 0, y: 0 }, 1));
          } else {
            animateTo(zoomAround(rel(end.pageX, end.pageY), DOUBLE_TAP_SCALE));
          }
        } else {
          lastTapRef.current = { t: now, x: end.pageX, y: end.pageY };
        }
      },
      // Let the parent pager / dismiss gesture take over only at 1x.
      onPanResponderTerminationRequest: () =>
        gesture.current.mode !== 'pinch' && cur.current.s <= ZOOMED_EPS,
      onPanResponderTerminate: () => {
        tapRef.current = null;
        settle();
      },
      onShouldBlockNativeResponder: () => true,
    });
  }, [scale, tx, ty]);

  useEffect(() => {
    if (active) return;
    const t = initialRef.current();
    cur.current = t;
    zoomedRef.current = false;
    gesture.current.mode = 'none';
    scale.setValue(t.s);
    tx.setValue(t.x);
    ty.setValue(t.y);
  }, [active, scale, tx, ty]);

  // Layout changed (rotation / bars): re-seat at 1x.
  useEffect(() => {
    if (zoomedRef.current) return;
    const t = initialRef.current();
    cur.current = t;
    tx.setValue(t.x);
    ty.setValue(t.y);
  }, [width, height, contentWidth, contentHeight, padTop, padBottom, tx, ty]);

  return (
    <View
      ref={viewRef}
      collapsable={false}
      style={[styles.area, { width, height }]}
      {...responder.panHandlers}
    >
      <Animated.View
        pointerEvents="none"
        style={{
          width: contentWidth,
          height: contentHeight,
          transform: [{ translateX: tx }, { translateY: ty }, { scale }],
        }}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});

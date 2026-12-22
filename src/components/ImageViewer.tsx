import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image, Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useImageSize } from './imageSize';
import { Pressable } from './Pressable';

/**
 * Full-screen image, like the Photos app. It grows out of the picture you
 * tapped. Drag it and it follows your finger while the black fades away; let
 * go and it flies off the way you threw it (or springs back after a short
 * drag). Pinch or double-tap to zoom; while zoomed, a drag moves the picture.
 * Gestures run on the UI thread (react-native-gesture-handler + Reanimated).
 */

/** Where the picture sat on screen when it was tapped (it grows out of there and shrinks back into it). */
export type Rect = { x: number; y: number; w: number; h: number };

let show: ((v: { uri: string; from: Rect | null } | null) => void) | null = null;

/** Open an image full screen, growing out of `from` (its place on screen). */
export function viewImage(uri: string, from: Rect | null = null) {
  show?.({ uri, from });
}

/** Close the full-screen image, if one is open (another screen is about to open). */
export function closeImage() {
  show?.(null);
}

/** Mounted once, at the root of the app. */
export function ImageViewerHost() {
  const [open, setOpen] = useState<{ uri: string; from: Rect | null } | null>(null);
  useEffect(() => {
    show = setOpen;
    return () => {
      if (show === setOpen) show = null;
    };
  }, []);
  return (
    <Modal visible={!!open} transparent animationType="none" statusBarTranslucent onRequestClose={() => setOpen(null)}>
      {/* A Modal is its own native root: gestures need their own root view in it. */}
      <GestureHandlerRootView style={StyleSheet.absoluteFill}>
        {open ? <Viewer key={open.uri} uri={open.uri} from={open.from} onClose={() => setOpen(null)} /> : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

/** How far (points) or how fast (points/s) a drag must go to throw the picture away. */
const DISMISS_DISTANCE = 120;
const DISMISS_SPEED = 900;
const MAX_ZOOM = 4;
const SPRING = { damping: 24, stiffness: 260, mass: 0.9 };

function Viewer({ uri, from, onClose }: { uri: string; from: Rect | null; onClose: () => void }) {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { size } = useImageSize(uri);

  // The picture fitted to the screen, keeping its shape.
  const ratio = size ? size.w / size.h : from ? from.w / from.h : 1;
  const fw = Math.min(W, H * ratio);
  const fh = fw / ratio;
  // Where it starts: centered on the tapped picture, at its size.
  const startX = from ? from.x + from.w / 2 - W / 2 : 0;
  const startY = from ? from.y + from.h / 2 - H / 2 : 0;
  const startScale = from ? from.w / fw : 0.92;

  /** 0: at the tapped picture, 1: full screen */
  const enter = useSharedValue(0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const zoom = useSharedValue(1);
  const panStart = useSharedValue({ x: 0, y: 0 });
  const zoomStart = useSharedValue(1);

  useEffect(() => {
    enter.set(withSpring(1, SPRING));
  }, [enter]);

  /** Shrink back into the tapped picture (the close button). */
  const closeBack = () => {
    tx.set(withSpring(0, SPRING));
    ty.set(withSpring(0, SPRING));
    zoom.set(withSpring(1, SPRING));
    enter.set(
      withTiming(0, { duration: 230 }, (done) => {
        if (done) scheduleOnRN(onClose);
      }),
    );
  };

  const pan = usePanGesture({
    onActivate: () => {
      'worklet';
      panStart.set({ x: tx.get(), y: ty.get() });
    },
    onUpdate: (e) => {
      'worklet';
      tx.set(panStart.get().x + e.translationX);
      ty.set(panStart.get().y + e.translationY);
    },
    onDeactivate: (e) => {
      'worklet';
      if (zoom.get() > 1.01) {
        // Zoomed: keep the picture covering the screen where it can.
        const mx = Math.max(0, (fw * zoom.get() - W) / 2);
        const my = Math.max(0, (fh * zoom.get() - H) / 2);
        tx.set(withSpring(Math.min(mx, Math.max(-mx, tx.get())), SPRING));
        ty.set(withSpring(Math.min(my, Math.max(-my, ty.get())), SPRING));
        return;
      }
      const d = Math.hypot(tx.get(), ty.get());
      const v = Math.hypot(e.velocityX, e.velocityY);
      if (d > DISMISS_DISTANCE || v > DISMISS_SPEED) {
        // Throw it off the way it was going.
        const dx = v > 300 ? e.velocityX / v : tx.get() / Math.max(d, 1);
        const dy = v > 300 ? e.velocityY / v : ty.get() / Math.max(d, 1);
        const far = Math.max(W, H) * 1.2;
        tx.set(withTiming(tx.get() + dx * far, { duration: 220 }));
        ty.set(
          withTiming(ty.get() + dy * far, { duration: 220 }, (done) => {
            if (done) scheduleOnRN(onClose);
          }),
        );
      } else {
        tx.set(withSpring(0, SPRING));
        ty.set(withSpring(0, SPRING));
      }
    },
  });

  const pinch = usePinchGesture({
    onActivate: () => {
      'worklet';
      zoomStart.set(zoom.get());
    },
    onUpdate: (e) => {
      'worklet';
      zoom.set(Math.min(MAX_ZOOM * 1.2, Math.max(0.8, zoomStart.get() * e.scale)));
    },
    onDeactivate: () => {
      'worklet';
      if (zoom.get() < 1) {
        zoom.set(withSpring(1, SPRING));
        tx.set(withSpring(0, SPRING));
        ty.set(withSpring(0, SPRING));
      } else if (zoom.get() > MAX_ZOOM) zoom.set(withSpring(MAX_ZOOM, SPRING));
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      'worklet';
      if (zoom.get() > 1.01) {
        zoom.set(withSpring(1, SPRING));
        tx.set(withSpring(0, SPRING));
        ty.set(withSpring(0, SPRING));
      } else zoom.set(withSpring(2.5, SPRING));
    },
  });

  const gestures = useSimultaneousGestures(pan, pinch, doubleTap);

  const imageStyle = useAnimatedStyle(() => {
    const e = enter.get();
    const zoomed = zoom.get() > 1.01;
    // While dragging (not zoomed), the picture shrinks a little, as in Photos.
    const d = zoomed ? 0 : Math.hypot(tx.get(), ty.get());
    const shrink = Math.max(0.78, 1 - d / 1400);
    return {
      transform: [
        { translateX: startX * (1 - e) + tx.get() },
        { translateY: startY * (1 - e) + ty.get() },
        { scale: (startScale + (1 - startScale) * e) * zoom.get() * shrink },
      ],
    };
  });
  const backStyle = useAnimatedStyle(() => {
    const d = zoom.get() > 1.01 ? 0 : Math.hypot(tx.get(), ty.get());
    return { opacity: enter.get() * Math.max(0, 1 - d / 320) };
  });
  const chromeStyle = useAnimatedStyle(() => ({ opacity: enter.get() }));

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, s.back, backStyle]} />
      <GestureDetector gesture={gestures}>
        <Animated.View style={[StyleSheet.absoluteFill, s.center]}>
          <Animated.View style={imageStyle}>
            <Image source={{ uri }} style={{ width: fw, height: fh }} resizeMode="contain" accessibilityIgnoresInvertColors />
          </Animated.View>
        </Animated.View>
      </GestureDetector>
      <Animated.View style={[s.close, { top: insets.top + 8 }, chromeStyle]}>
        <Pressable onPress={closeBack} hitSlop={12} style={s.closeBtn} accessibilityLabel="Close the image">
          <Ionicons name="close" size={24} color="#fff" />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  back: { backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  close: { position: 'absolute', right: 16 },
  closeBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(60,60,60,0.7)', alignItems: 'center', justifyContent: 'center' },
});

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Modal, PanResponder, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Pressable } from './Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useImageSize } from './imageSize';

/**
 * Full-screen image, like the Photos app: tap an image in an open story to
 * see it on black. Drag it in any direction and let go to dismiss it (the
 * black fades as it moves away); a short drag springs back. Pinch to zoom
 * (iOS); while zoomed, a drag pans the picture instead.
 */

let show: ((uri: string) => void) | null = null;

/** Open an image full screen. */
export function viewImage(uri: string) {
  show?.(uri);
}

/** Mounted once, at the root of the app. */
export function ImageViewerHost() {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    show = setUri;
    return () => {
      if (show === setUri) show = null;
    };
  }, []);
  return (
    <Modal visible={!!uri} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setUri(null)}>
      {uri ? <Viewer key={uri} uri={uri} onClose={() => setUri(null)} /> : null}
    </Modal>
  );
}

/** How far (points) or how fast a drag must go to dismiss. */
const DISMISS_DISTANCE = 110;
const DISMISS_SPEED = 0.9;

function Viewer({ uri, onClose }: { uri: string; onClose: () => void }) {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { size } = useImageSize(uri);
  const [pan] = useState(() => new Animated.ValueXY());
  /** Distance dragged, for the fading background and the slight shrink. */
  const [dist] = useState(() => new Animated.Value(0));
  const zoom = useRef(1);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  // The responder reads the refs only inside its gesture callbacks, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      // One finger, not zoomed in, and moved a little: the drag is ours. Two fingers stay a pinch.
      onMoveShouldSetPanResponderCapture: (_, g) => zoom.current <= 1.01 && g.numberActiveTouches === 1 && Math.hypot(g.dx, g.dy) > 8,
      onPanResponderMove: (_, g) => {
        pan.setValue({ x: g.dx, y: g.dy });
        dist.setValue(Math.hypot(g.dx, g.dy));
      },
      onPanResponderRelease: (_, g) => {
        const d = Math.hypot(g.dx, g.dy);
        if (d > DISMISS_DISTANCE || Math.hypot(g.vx, g.vy) > DISMISS_SPEED) {
          // Fly off the way it was going.
          const k = 900 / Math.max(d, 1);
          Animated.parallel([
            Animated.timing(pan, { toValue: { x: g.dx * k, y: g.dy * k }, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
            Animated.timing(dist, { toValue: 900, duration: 220, useNativeDriver: true }),
          ]).start(() => close.current());
        } else {
          Animated.parallel([
            Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true, bounciness: 6 }),
            Animated.spring(dist, { toValue: 0, useNativeDriver: true, bounciness: 6 }),
          ]).start();
        }
      },
      onPanResponderTerminationRequest: () => false,
    }),
  );

  // Fit the picture to the screen, keeping its shape.
  const ratio = size ? size.w / size.h : 1;
  const w = Math.min(W, H * ratio);
  const h = w / ratio;

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, s.back, { opacity: dist.interpolate({ inputRange: [0, 350], outputRange: [1, 0], extrapolate: 'clamp' }) }]} />
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            transform: [
              ...pan.getTranslateTransform(),
              { scale: dist.interpolate({ inputRange: [0, 400], outputRange: [1, 0.82], extrapolate: 'clamp' }) },
            ],
          },
        ]}
        {...responder.panHandlers}
      >
        <ScrollView
          style={StyleSheet.absoluteFill}
          contentContainerStyle={{ width: W, height: H, alignItems: 'center', justifyContent: 'center' }}
          maximumZoomScale={4}
          minimumZoomScale={1}
          centerContent
          bouncesZoom
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(e) => {
            zoom.current = e.nativeEvent.zoomScale ?? 1;
          }}
        >
          <Image source={{ uri }} style={{ width: w, height: h }} resizeMode="contain" accessibilityIgnoresInvertColors />
        </ScrollView>
      </Animated.View>
      <Pressable onPress={onClose} hitSlop={12} style={[s.close, { top: insets.top + 8 }]} accessibilityLabel="Close the image">
        <Ionicons name="close" size={24} color="#fff" />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  back: { backgroundColor: '#000' },
  close: { position: 'absolute', right: 16, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(60,60,60,0.7)', alignItems: 'center', justifyContent: 'center' },
});

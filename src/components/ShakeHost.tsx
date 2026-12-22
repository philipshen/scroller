import * as Haptics from 'expo-haptics';
import { router, usePathname } from 'expo-router';
import { Accelerometer } from 'expo-sensors';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { captureScreen } from 'react-native-view-shot';
import { setShot } from '../lib/feedback';
import { shakeDetector } from '../lib/shake';
import { closeImage } from './ImageViewer';

const INTERVAL_MS = 80;
/** Screens where you type a password or a token: never in a picture, because feedback is public. */
const PRIVATE = ['/login', '/readwise', '/signin'];

/** Shake the phone anywhere in the app: take a screenshot and open the feedback form. */
export function ShakeHost() {
  const path = usePathname();
  const screen = useRef(path);
  useEffect(() => {
    screen.current = path;
  }, [path]);

  useEffect(() => {
    const isShake = shakeDetector();
    let sub: { remove: () => void } | null = null;
    const open = async () => {
      const from = screen.current;
      if (from === '/feedback') return;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // The picture first: the form would cover the screen. No picture: the form still opens.
      const jpeg = PRIVATE.includes(from) ? null : await captureScreen({ format: 'jpg', quality: 0.8, result: 'base64' }).catch(() => null);
      setShot(jpeg ? { jpeg: jpeg.replace(/\s/g, ''), screen: from } : null);
      // The image viewer is a layer above every screen: the form would open under it.
      closeImage();
      router.push({ pathname: '/feedback', params: { shot: '1' } });
    };
    // The sensor runs only while the app is on screen.
    const listen = (on: boolean) => {
      if (on && !sub) {
        Accelerometer.setUpdateInterval(INTERVAL_MS);
        sub = Accelerometer.addListener((r) => {
          if (isShake(r, Date.now())) void open();
        });
      } else if (!on) {
        sub?.remove();
        sub = null;
      }
    };
    listen(AppState.currentState === 'active');
    const state = AppState.addEventListener('change', (s) => listen(s === 'active'));
    return () => {
      state.remove();
      listen(false);
    };
  }, []);
  return null;
}

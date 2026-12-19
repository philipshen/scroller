import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useEffect, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { MenuHost } from '../components/ActionMenu';
import { DeviceReaderHost } from '../components/DeviceReaderHost';
import { EngineHost } from '../components/EngineHost';
import { ImageViewerHost } from '../components/ImageViewer';
import { RAIL_W } from '../components/StoryPage';
import { TAB_LIFT } from '../components/TabBar';
import { ToastHost } from '../components/Toast';
// Defines the background precache task: it must load with the app.
import { registerPrecache } from '../lib/precache';
import { pruneStorage } from '../lib/storage';
import { StoreProvider, useStore } from '../state/store';
import { DARK, FONT, LIGHT, ThemeContext, useTheme } from '../theme';

/** Dark or light, from the setting or from the phone. */
function ThemeProvider({ children }: { children: ReactNode }) {
  const { appearance, hydrated } = useStore();
  const system = useColorScheme();
  // Until the saved settings load, use dark: the server render and the first
  // browser render must match, and the server cannot know the phone's mode.
  const scheme = !hydrated ? 'dark' : appearance === 'system' ? (system === 'light' ? 'light' : 'dark') : appearance;
  return <ThemeContext.Provider value={scheme === 'light' ? LIGHT : DARK}>{children}</ThemeContext.Provider>;
}

function Screens() {
  const C = useTheme();
  const modal = {
    presentation: 'modal' as const,
    headerShown: true,
    headerStyle: { backgroundColor: C.surface },
    headerTintColor: C.text,
    headerTitleStyle: { fontFamily: FONT, fontWeight: '700' as const },
    headerShadowVisible: false,
  };
  return (
    <>
      <StatusBar style={C.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Screen name="(tabs)" options={{ title: 'Scroller' }} />
        <Stack.Screen name="settings" options={{ ...modal, title: 'Recommender settings' }} />
        <Stack.Screen name="login" options={{ ...modal, title: 'Hacker News account' }} />
        <Stack.Screen name="readwise" options={{ ...modal, title: 'Readwise' }} />
        <Stack.Screen name="signin" options={{ ...modal, title: 'Sign in' }} />
        <Stack.Screen
          name="site"
          options={{
            // The author's home page: half height, drag up for full height.
            presentation: 'formSheet',
            sheetAllowedDetents: [0.5, 1],
            sheetInitialDetentIndex: 0,
            sheetExpandsWhenScrolledToEdge: false,
            sheetGrabberVisible: true,
            sheetCornerRadius: 22,
            contentStyle: { backgroundColor: C.page },
          }}
        />
        <Stack.Screen
          name="author/[id]"
          options={{
            // About the author: half height, drag up for the full height.
            presentation: 'formSheet',
            sheetAllowedDetents: [0.55, 1],
            sheetInitialDetentIndex: 0,
            sheetExpandsWhenScrolledToEdge: true,
            sheetGrabberVisible: true,
            sheetCornerRadius: 22,
            contentStyle: { backgroundColor: C.page },
          }}
        />
        <Stack.Screen name="thread/[id]" options={{ ...modal, title: 'Thread' }} />
        <Stack.Screen
          name="about"
          options={{
            headerShown: true,
            title: 'About',
            headerStyle: { backgroundColor: C.page },
            headerTintColor: C.text,
            headerTitleStyle: { fontFamily: FONT, fontWeight: '700' },
            headerShadowVisible: false,
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="library"
          options={{
            headerShown: true,
            title: 'Saves & likes',
            headerStyle: { backgroundColor: C.page },
            headerTintColor: C.text,
            headerTitleStyle: { fontFamily: FONT, fontWeight: '700' },
            headerShadowVisible: false,
            headerBackButtonDisplayMode: 'minimal',
          }}
        />
        <Stack.Screen
          name="story/[id]"
          options={{ headerShown: true, title: '', headerStyle: { backgroundColor: C.page }, headerTintColor: C.text, headerShadowVisible: false }}
        />
        <Stack.Screen
          name="comments/[id]"
          options={{
            // A half sheet, like TikTok and Instagram; drag it up for the full height.
            presentation: 'formSheet',
            sheetAllowedDetents: [0.62, 1],
            sheetInitialDetentIndex: 0,
            sheetExpandsWhenScrolledToEdge: true,
            sheetGrabberVisible: true,
            sheetCornerRadius: 22,
            contentStyle: { backgroundColor: C.page },
          }}
        />
      </Stack>
      {/* Above the tab bar, and clear of the feed's action buttons. */}
      <ToastHost right={RAIL_W} bottom={TAB_LIFT} />
      {/* Option menus and prompts on Android (iOS uses the system's). */}
      <MenuHost />
      {/* Full-screen images (tap one in an open story). */}
      <ImageViewerHost />
      {/* The reader engine: turns fetched pages and PDFs into reader views (lib/engine). */}
      <EngineHost />
      {/* Reads a page in a full, hidden browser visit when its HTML alone is not enough (lib/deviceReader). */}
      <DeviceReaderHost />
    </>
  );
}

export default function RootLayout() {
  useEffect(() => {
    void registerPrecache();
    pruneStorage();
  }, []);
  return (
    // Gestures (the image viewer) need a root view around the app.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StoreProvider>
        <ThemeProvider>
          <Screens />
        </ThemeProvider>
      </StoreProvider>
    </GestureHandlerRootView>
  );
}

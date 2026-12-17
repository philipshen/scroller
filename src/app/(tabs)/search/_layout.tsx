import { Stack } from 'expo-router';
import { FONT, useTheme } from '../../../theme';

/** The search tab: a stack, so the screen gets the native header search bar. */
export default function SearchLayout() {
  const C = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: C.page },
        headerTintColor: C.text,
        headerTitleStyle: { fontFamily: FONT },
        headerLargeTitleStyle: { fontFamily: FONT },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: C.page },
      }}
    />
  );
}

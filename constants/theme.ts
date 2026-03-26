/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import { Platform } from 'react-native';

const tintColorLight = '#0a7ea4';
const tintColorDark = '#fff';

// BUBBLE Brand Colors - Bold and Vibrant
export const BubbleColors = {
  primary: '#8B2CFF', // User defined purple
  primaryLight: '#B07BFF', // Light purple for backgrounds
  accent: '#3A86FF', // Bright Blue accent
  success: '#06A77D', // Bold Green
  warning: '#FB5607', // Bold Orange
  danger: '#E53935', // User defined red
  background: '#000000', // User defined background
  surface: '#111111', // User defined cardDark
  surfaceLight: '#1E1E1E', // Lighter Dark
  text: '#FFFFFF', // Pure White
  textSecondary: '#A0A0A0', // User defined lightText
  textGrey: '#444444', // User defined greyText
  border: '#333333', // User defined borderColor
  shadow: 'rgba(139, 44, 255, 0.3)', // Purple shadow based on user defined purple
};

export const Colors = {
  light: {
    text: '#11181C',
    background: '#fff',
    tint: tintColorLight,
    icon: '#687076',
    tabIconDefault: '#687076',
    tabIconSelected: tintColorLight,
  },
  dark: {
    text: '#ECEDEE',
    background: '#000000',
    tint: tintColorDark,
    icon: '#9BA1A6',
    tabIconDefault: '#9BA1A6',
    tabIconSelected: tintColorDark,
  },
};

// Design System Constants for Bold Brand
export const DesignSystem = {
  borderRadius: {
    small: 12,
    medium: 20,
    large: 28,
    xl: 36,
    full: 999,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
  },
  shadow: {
    sm: {
      shadowColor: BubbleColors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.3,
      shadowRadius: 4,
      elevation: 3,
    },
    md: {
      shadowColor: BubbleColors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.4,
      shadowRadius: 8,
      elevation: 6,
    },
    lg: {
      shadowColor: BubbleColors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.5,
      shadowRadius: 12,
      elevation: 10,
    },
  },
  typography: {
    h1: {
      fontSize: 32,
      fontWeight: '900',
      letterSpacing: -0.5,
    },
    h2: {
      fontSize: 28,
      fontWeight: '800',
      letterSpacing: -0.3,
    },
    h3: {
      fontSize: 24,
      fontWeight: '800',
    },
    h4: {
      fontSize: 20,
      fontWeight: '700',
    },
    body: {
      fontSize: 16,
      fontWeight: '500',
    },
    caption: {
      fontSize: 14,
      fontWeight: '600',
    },
  },
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});

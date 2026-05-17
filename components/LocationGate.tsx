import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { BubbleColors, DesignSystem } from '@/constants/theme';

interface LocationGateProps {
  children: React.ReactNode;
}

export default function LocationGate({ children }: LocationGateProps) {
  const [permissionStatus, setPermissionStatus] = useState<'granted' | 'denied' | 'undetermined' | 'loading'>('loading');
  const [isRequesting, setIsRequesting] = useState(false);

  // Check current permission status on mount
  useEffect(() => {
    const checkPermission = async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status === 'granted') {
          setPermissionStatus('granted');
        } else if (status === 'denied') {
          setPermissionStatus('denied');
        } else {
          // 'undetermined' — never asked yet; show Enable button but NOT Open Settings
          setPermissionStatus('undetermined');
        }
      } catch (error) {
        console.error('[LocationGate] Error checking permission:', error);
        setPermissionStatus('undetermined');
      }
    };

    checkPermission();
  }, []);

  const handleEnableLocation = async () => {
    setIsRequesting(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      
      if (status === 'granted') {
        setPermissionStatus('granted');
      } else if (status === 'denied') {
        // User denied in the dialog — show option to open settings
        setPermissionStatus('denied');
      } else {
        setPermissionStatus('undetermined');
      }
    } catch (error) {
      console.error('[LocationGate] Error requesting permission:', error);
    } finally {
      setIsRequesting(false);
    }
  };

  const handleOpenSettings = () => {
    Linking.openSettings().catch((err) => {
      console.error('[LocationGate] Error opening settings:', err);
    });
  };

  // Permission granted — render children
  if (permissionStatus === 'granted') {
    return <>{children}</>;
  }

  // Permission loading
  if (permissionStatus === 'loading') {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={BubbleColors.primary} />
      </View>
    );
  }

  // Permission denied or undetermined — show fallback UI
  return (
    <View style={styles.container}>
      <View style={styles.fallbackCard}>
        {/* Icon */}
        <View style={styles.iconContainer}>
          <Ionicons name="location" size={64} color={BubbleColors.primary} />
        </View>

        {/* Title */}
        <Text style={styles.title}>Location Required</Text>

        {/* Description */}
        <Text style={styles.description}>
          We need your location to show events around you and unlock local discovery features.
        </Text>

        {/* Primary Button: Enable Location */}
        <TouchableOpacity
          style={[styles.button, styles.buttonPrimary]}
          onPress={handleEnableLocation}
          disabled={isRequesting}
        >
          {isRequesting ? (
            <ActivityIndicator color={BubbleColors.background} size="small" />
          ) : (
            <Text style={styles.buttonText}>Enable Location</Text>
          )}
        </TouchableOpacity>

        {/* Secondary Button: Open Settings (for permanently denied) */}
        {permissionStatus === 'denied' && (
          <TouchableOpacity
            style={[styles.button, styles.buttonSecondary]}
            onPress={handleOpenSettings}
            disabled={isRequesting}
          >
            <Text style={styles.buttonSecondaryText}>Open Settings</Text>
          </TouchableOpacity>
        )}

        {/* Helper Text */}
        <Text style={styles.helperText}>
          You can use Bubble without location to chat and create posts, but some features will be limited.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BubbleColors.background,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: DesignSystem.spacing.lg,
  },
  fallbackCard: {
    backgroundColor: BubbleColors.surface,
    borderRadius: DesignSystem.borderRadius.large,
    paddingVertical: DesignSystem.spacing.xl,
    paddingHorizontal: DesignSystem.spacing.lg,
    alignItems: 'center',
    maxWidth: 400,
    borderWidth: 1,
    borderColor: BubbleColors.border,
  },
  iconContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(139, 44, 255, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: DesignSystem.spacing.lg,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: BubbleColors.text,
    marginBottom: DesignSystem.spacing.md,
    textAlign: 'center',
  },
  description: {
    fontSize: 16,
    color: BubbleColors.textSecondary,
    textAlign: 'center',
    marginBottom: DesignSystem.spacing.lg,
    lineHeight: 24,
  },
  button: {
    borderRadius: DesignSystem.borderRadius.medium,
    paddingVertical: DesignSystem.spacing.md,
    paddingHorizontal: DesignSystem.spacing.lg,
    minWidth: 200,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: DesignSystem.spacing.md,
  },
  buttonPrimary: {
    backgroundColor: BubbleColors.primary,
  },
  buttonText: {
    color: BubbleColors.background,
    fontSize: 16,
    fontWeight: '700',
  },
  buttonSecondary: {
    backgroundColor: BubbleColors.surface,
    borderWidth: 1,
    borderColor: BubbleColors.primary,
  },
  buttonSecondaryText: {
    color: BubbleColors.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  helperText: {
    fontSize: 13,
    color: BubbleColors.textGrey,
    textAlign: 'center',
    marginTop: DesignSystem.spacing.md,
    lineHeight: 20,
  },
});

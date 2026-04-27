import React, { createContext, useContext, useState, useCallback } from 'react';
import {
    Text,
    StyleSheet,
    Animated,
    Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

export type ToastType = 'success' | 'error' | 'info' | 'warning' | 'notification';

interface ToastMessage {
    id: string;
    message: string;
    type: ToastType;
    duration?: number;
    onPress?: () => void;
}

interface ToastContextType {
    showToast: (message: string, type?: ToastType, duration?: number, onPress?: () => void) => void;
}

export const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function useToast() {
    const context = useContext(ToastContext);
    if (!context) {
        throw new Error('useToast must be used within ToastProvider');
    }
    return context;
}

const COLORS = {
    background: '#000000',
    surface: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    success: '#10B981',
    error: '#EF4444',
    warning: '#F59E0B',
    info: '#3B82F6',
};

function getColorForType(type: ToastType) {
    switch (type) {
        case 'success':
            return COLORS.success;
        case 'error':
            return COLORS.error;
        case 'warning':
            return COLORS.warning;
        case 'info':
            return COLORS.info;
        case 'notification':
            return COLORS.purple;
        default:
            return COLORS.purple;
    }
}

function getIconForType(type: ToastType) {
    switch (type) {
        case 'success':
            return 'checkmark-circle';
        case 'error':
            return 'close-circle';
        case 'warning':
            return 'alert-circle';
        case 'info':
            return 'information-circle';
        case 'notification':
            return 'notifications';
        default:
            return 'information-circle';
    }
}

interface ToastDisplayProps {
    toasts: ToastMessage[];
    onToastFinish: (id: string) => void;
}

function ToastDisplay({ toasts, onToastFinish }: ToastDisplayProps) {
    return (
        <>
            {toasts.map((toast) => (
                <ToastItem
                    key={toast.id}
                    toast={toast}
                    onFinish={() => onToastFinish(toast.id)}
                />
            ))}
        </>
    );
}

interface ToastItemProps {
    toast: ToastMessage;
    onFinish: () => void;
}

function ToastItem({ toast, onFinish }: ToastItemProps) {
    const [slideAnim] = useState(new Animated.Value(-100));

    React.useEffect(() => {
        // Slide in
        Animated.timing(slideAnim, {
            toValue: 0,
            duration: 300,
            useNativeDriver: true,
        }).start();

        // Slide out after duration
        const duration = toast.duration || 3000;
        const timerId = setTimeout(() => {
            Animated.timing(slideAnim, {
                toValue: -100,
                duration: 300,
                useNativeDriver: true,
            }).start(() => onFinish());
        }, duration);

        return () => clearTimeout(timerId);
    }, [slideAnim, toast.duration]);

    const accentColor = getColorForType(toast.type);
    const iconName = getIconForType(toast.type);

    return (
        <Animated.View
            style={[
                styles.toastContainer,
                {
                    transform: [{ translateY: slideAnim }],
                },
            ]}
        >
            <Pressable onPress={toast.onPress} style={[styles.toastContent, { borderLeftColor: accentColor }]}>
                <Ionicons
                    name={iconName as any}
                    size={20}
                    color={accentColor}
                    style={styles.toastIcon}
                />
                <Text style={styles.toastText}>{toast.message}</Text>
            </Pressable>
        </Animated.View>
    );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
    const [toasts, setToasts] = useState<ToastMessage[]>([]);

    const showToast = useCallback(
        (message: string, type: ToastType = 'info', duration?: number, onPress?: () => void) => {
            const id = `${Date.now()}-${Math.random()}`;
            console.log(`[FRONTEND: Toast] ${type.toUpperCase()}: ${message}`);

            setToasts((prev) => [...prev, { id, message, type, duration, onPress }]);
        },
        []
    );

    const removeToast = useCallback((id: string) => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
    }, []);

    return (
        <ToastContext.Provider value={{ showToast }}>
            {children}
            <SafeAreaView style={styles.toastOverlay} pointerEvents="box-none">
                <ToastDisplay toasts={toasts} onToastFinish={removeToast} />
            </SafeAreaView>
        </ToastContext.Provider>
    );
}

const styles = StyleSheet.create({
    toastOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        pointerEvents: 'box-none',
    },
    toastContainer: {
        marginHorizontal: 16,
        marginTop: 12,
    },
    toastContent: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: COLORS.surface,
        borderRadius: 12,
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderLeftWidth: 4,
    },
    toastIcon: {
        marginRight: 12,
    },
    toastText: {
        flex: 1,
        color: COLORS.white,
        fontSize: 14,
        fontWeight: '500',
        lineHeight: 20,
    },
});

export default ToastProvider;

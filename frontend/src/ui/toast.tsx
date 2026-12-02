import { useEffect, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useLayout } from './components';
import { Icon } from './icon';
import { color, font, radius } from './theme';

type Toast = { id: number; message: string; actionLabel?: string; onAction?: () => void };

let current: Toast | undefined;
let counter = 0;
const listeners = new Set<() => void>();

function emit(next: Toast | undefined) {
  current = next;
  listeners.forEach(listener => listener());
}

/** Shows a short notice at the bottom of the screen, optionally with one action such as "Annulla". Replaces the one on screen. */
export function showToast(message: string, action?: { label: string; onPress: () => void }) {
  emit({ id: ++counter, message, actionLabel: action?.label, onAction: action?.onPress });
}

export function dismissToast() {
  emit(undefined);
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => current;

/** Renders the notice requested with `showToast`. Mount it once, above the screens. */
export function ToastHost() {
  const toast = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { desktop } = useLayout();
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => { if (current?.id === toast.id) emit(undefined); }, 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  if (!toast) return null;
  return (
    <View pointerEvents="box-none" style={[styles.host, desktop ? styles.hostDesktop : styles.hostMobile]}>
      <View accessibilityRole="alert" style={styles.toast}>
        <Icon name="check" size={16} tint={color.positive} />
        <Text style={styles.message} numberOfLines={2}>{toast.message}</Text>
        {toast.actionLabel && (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { emit(undefined); toast.onAction?.(); }}>
            <Text style={styles.action}>{toast.actionLabel}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 16 },
  hostMobile: { bottom: 108 },
  hostDesktop: { bottom: 28 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, maxWidth: 420, paddingHorizontal: 16, borderRadius: radius.button,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  message: { flexShrink: 1, fontFamily: font.medium, fontSize: 14, color: color.text },
  action: { fontFamily: font.semibold, fontSize: 14, color: color.accent, paddingLeft: 6 },
});

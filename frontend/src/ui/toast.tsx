import { useEffect, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useLayout } from './components';
import { Icon } from './icon';
import { haptic } from './haptics';
import { color, elevation, font, palettes, radius, scheme } from './theme';

/** The pill uses the other theme's colours, so its "Annulla" takes that theme's accent and stays readable. */
const inverted = palettes[scheme === 'light' ? 'dark' : 'light'];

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
  haptic.success();
  emit({ id: ++counter, message, actionLabel: action?.label, onAction: action?.onPress });
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => current;
/** A notice with "Annulla" stays a little longer, so there is time to reach it. */
const action = (toast: Toast) => !!toast.actionLabel;

/** Renders the notice requested with `showToast`. Mount it once, above the screens. */
export function ToastHost() {
  const toast = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { desktop } = useLayout();
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => { if (current?.id === toast.id) emit(undefined); }, action(toast) ? 6000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  if (!toast) return null;
  return (
    <View pointerEvents="box-none" style={[styles.host, desktop ? styles.hostDesktop : styles.hostMobile]}>
      <View accessibilityRole="alert" style={styles.toast}>
        <Icon name="check" size={16} tint={color.bg} />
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
  hostMobile: { bottom: 116 },
  hostDesktop: { bottom: 28 },
  /** Inverted pill: light on the dark theme, dark on the light one, so it reads above any content. */
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, maxWidth: 420, paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: radius.pill, backgroundColor: color.text, boxShadow: elevation.float },
  message: { flexShrink: 1, fontFamily: font.medium, fontSize: 14, color: color.bg },
  action: { fontFamily: font.semibold, fontSize: 14, color: inverted.accent, paddingLeft: 6, paddingVertical: 6 },
});

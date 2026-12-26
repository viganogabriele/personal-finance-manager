import { useEffect, useEffectEvent, useState } from 'react';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { color, motion } from './theme';

const nativeDriver = Platform.OS !== 'web';

/** Read once: the system "reduce motion" setting. Layers then appear and disappear without movement. */
let reduceMotion = false;
void AccessibilityInfo.isReduceMotionEnabled?.().then(value => { reduceMotion = value; }).catch(() => undefined);
AccessibilityInfo.addEventListener?.('reduceMotionChanged', value => { reduceMotion = value; });

/** Whether the system asks for reduced motion (read at start and kept up to date). */
export function prefersReducedMotion() {
  return reduceMotion;
}

/**
 * Esc closes the layer on top (Web, desktop keyboards). Every open layer pushes its close action; the newest one wins,
 * so Esc inside a picker opened from a sheet closes the picker only.
 */
const escapeStack: { current: () => void }[] = [];
let escapeListening = false;
function listenForEscape() {
  if (escapeListening || Platform.OS !== 'web' || typeof window === 'undefined') return;
  escapeListening = true;
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !escapeStack.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    escapeStack[escapeStack.length - 1].current();
  }, true);
}

/** Whether a layer (sheet, dialog, picker) is open: page-level shortcuts leave Esc and Enter to it. */
export function hasOpenLayer() {
  return escapeStack.length > 0;
}

/** Registers `onClose` as the Esc action while `active` is true (Web only). Used by every layer and by full-page cards. */
export function useEscape(active: boolean, onClose: () => void) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!active) return;
    listenForEscape();
    const entry = { current: () => close() };
    escapeStack.push(entry);
    return () => {
      const index = escapeStack.lastIndexOf(entry);
      if (index >= 0) escapeStack.splice(index, 1);
    };
  }, [active]);
}

/** Close actions of the overlays on screen, so the app can dismiss them all (e.g. before the lock screen). */
const openOverlayClosers = new Set<() => void>();

/** Closes every open sheet, dialog, popover and menu. */
export function closeAllOverlays() {
  [...openOverlayClosers].forEach(close => close());
}

/** The iOS sheet curve: quick start, long soft landing. Used for every layer so they all move the same way. */
const enterCurve = Easing.bezier(0.32, 0.72, 0, 1);
const exitCurve = Easing.bezier(0.4, 0, 1, 1);

/**
 * Keeps a layer mounted while it animates out and drives its 0 → 1 progress.
 * `visible` false starts the exit; the layer unmounts only when the exit has finished, so it never flashes or jumps.
 */
export function usePresence(visible: boolean, { enter = motion.base, exit = motion.fast }: { enter?: number; exit?: number } = {}) {
  const [mounted, setMounted] = useState(visible);
  const [progress] = useState(() => new Animated.Value(visible ? 1 : 0));
  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: reduceMotion ? 0 : visible ? enter : exit,
      easing: visible ? enterCurve : exitCurve,
      useNativeDriver: nativeDriver,
    });
    animation.start(({ finished }) => { if (finished && !visible) setMounted(false); });
    return () => animation.stop();
  }, [visible, progress, enter, exit]);
  return { mounted: mounted || visible, progress };
}

/**
 * Every layer above the page (sheet, dialog, popover, menu) goes through here: one Modal, one veil and one motion.
 * - `sheet`: slides up from the bottom (phones).
 * - `center`: fades and grows slightly in the middle (dialogs, desktop windows).
 * - `popover`: fades and drops 4 px under its trigger, on a clear veil (desktop menus and pickers).
 * While closing, the last content is kept on screen: callers can reset their state (anchor, search) immediately.
 */
export function Overlay({ visible, onClose, variant, closeLabel, children, keyboard = true, style }: {
  visible: boolean;
  onClose: () => void;
  variant: 'sheet' | 'center' | 'popover';
  closeLabel: string;
  children: ReactNode;
  /** Lift the content above the keyboard on phones (forms). */
  keyboard?: boolean;
  /** Style of the full-screen frame that holds the card (alignment). */
  style?: StyleProp<ViewStyle>;
}) {
  const sheet = variant === 'sheet';
  const { mounted, progress } = usePresence(visible, sheet ? { enter: motion.sheet, exit: 240 } : { enter: motion.base, exit: motion.fast });
  // The content shown while the layer animates out: the last one it had while open.
  const [held, setHeld] = useState(children);
  if (visible && held !== children) setHeld(children);
  const [height, setHeight] = useState(0);
  useEscape(visible, onClose);
  const closeOverlay = useEffectEvent(onClose);
  useEffect(() => {
    if (!visible) return;
    const close = () => closeOverlay();
    openOverlayClosers.add(close);
    return () => { openOverlayClosers.delete(close); };
  }, [visible]);
  if (!mounted) return null;

  const veil = { opacity: progress };
  const card = sheet
    ? { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height || 700, 0] }) }] }
    : {
      opacity: progress,
      transform: [
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [variant === 'popover' ? 0.98 : 0.96, 1] }) },
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [variant === 'popover' ? -4 : 8, 0] }) },
      ],
    };
  const frame = [styles.frame, sheet ? styles.bottom : variant === 'center' ? styles.center : styles.top, style];
  const body = (
    <>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, variant !== 'popover' && styles.veil, veil]} />
      <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={StyleSheet.absoluteFill} />
      <Animated.View pointerEvents={visible ? 'box-none' : 'none'} onLayout={sheet ? event => setHeight(event.nativeEvent.layout.height) : undefined}
        style={[sheet ? styles.sheetSlot : variant === 'popover' ? StyleSheet.absoluteFill : styles.centerSlot, card]}>
        {visible ? children : held}
      </Animated.View>
    </>
  );
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {keyboard && Platform.OS !== 'web'
        ? <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={frame}>{body}</KeyboardAvoidingView>
        : <View style={frame}>{body}</View>}
    </Modal>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  bottom: { justifyContent: 'flex-end' },
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { justifyContent: 'flex-start' },
  veil: { backgroundColor: color.veil },
  sheetSlot: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'flex-end' },
  centerSlot: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
});

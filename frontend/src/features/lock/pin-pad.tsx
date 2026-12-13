import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { Icon } from '@/ui/icon';
import { color, font, radius, space, type } from '@/ui/theme';

const length = 6;
const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'delete'] as const;

/**
 * Six dots and a numeric keypad for the Web lock code (P7-01). On a computer the digits can also be typed. When the
 * sixth digit arrives `onComplete` runs; the pad clears itself afterwards, so a wrong code can be typed again.
 */
export function PinPad({ title, message, error, disabled, onComplete }: {
  title: string;
  message?: string;
  error?: string;
  disabled?: boolean;
  onComplete: (code: string) => Promise<void> | void;
}) {
  const { t } = useLanguage();
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const blocked = disabled || busy;
  const press = useRef<(key: string) => void>(() => {});

  press.current = (key: string) => {
    if (blocked) return;
    if (key === 'delete') { setDigits(current => current.slice(0, -1)); return; }
    if (!/^\d$/.test(key) || digits.length >= length) return;
    const next = digits + key;
    setDigits(next);
    if (next.length === length) {
      setBusy(true);
      void Promise.resolve(onComplete(next)).finally(() => { setDigits(''); setBusy(false); });
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const listener = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^\d$/.test(event.key)) press.current(event.key);
      else if (event.key === 'Backspace') press.current('delete');
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {!!message && <Text style={[type.caption, styles.center]}>{message}</Text>}
      <View accessibilityRole="text" accessibilityLabel={t('{0} cifre su 6', String(digits.length))} style={styles.dots}>
        {Array.from({ length }, (_, index) => (
          <View key={index} style={[styles.dot, index < digits.length && styles.dotFilled, !!error && digits.length === 0 && styles.dotError]} />
        ))}
      </View>
      <Text accessibilityRole={error ? 'alert' : undefined} style={[type.caption, styles.center, styles.error]}>{error ?? ' '}</Text>
      <View style={styles.keys}>
        {keys.map((key, index) => key === '' ? <View key={index} style={styles.key} /> : (
          <Pressable key={key} accessibilityRole="button" accessibilityLabel={key === 'delete' ? t('Cancella una cifra') : key}
            disabled={blocked || (key === 'delete' && !digits)} onPress={() => press.current(key)}
            style={({ pressed, hovered }) => [styles.key, styles.keyButton, (pressed || hovered) && !blocked && styles.keyPressed,
              key === 'delete' && styles.keyQuiet]}>
            {key === 'delete' ? <Icon name="backspace" size={22} tint={digits ? color.text : color.textMuted} />
              : <Text style={[styles.keyText, blocked && { color: color.textMuted }]}>{key}</Text>}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: space.md, width: '100%' },
  title: { ...type.heading, textAlign: 'center' },
  center: { textAlign: 'center', maxWidth: 320 },
  dots: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: color.textMuted },
  dotFilled: { backgroundColor: color.text, borderColor: color.text },
  dotError: { borderColor: color.negative },
  error: { color: color.negative, minHeight: 17 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', width: 3 * 76 + 2 * space.lg, gap: space.lg, rowGap: space.md },
  key: { width: 76, height: 64, alignItems: 'center', justifyContent: 'center' },
  keyButton: { borderRadius: radius.pill, backgroundColor: color.surfaceRaised },
  keyPressed: { backgroundColor: color.surfacePressed },
  keyQuiet: { backgroundColor: 'transparent' },
  keyText: { fontFamily: font.medium, fontSize: 26, color: color.text, fontVariant: ['tabular-nums'] },
});

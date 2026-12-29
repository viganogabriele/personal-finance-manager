import { memo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/ui/icon';
import { color, font, radius, withAlpha } from '@/ui/theme';

import { calculatorOperators } from './calculator';

/** Rows of the calculator keypad: digits on the left, operators in the last column. */
const rows = [
  ['7', '8', '9', '÷'],
  ['4', '5', '6', '×'],
  ['1', '2', '3', '−'],
  ['sep', '0', 'back', '+'],
] as const;

/**
 * Calculator keypad. Keys react on touch-down (`onPressIn`) and the component never re-renders while typing,
 * so it stays responsive on iPhone; `onKey` must be stable.
 */
export const Keypad = memo(function Keypad({ onKey, onClear, separator, backLabel, separatorLabel, keyHeight = 48 }: {
  onKey: (key: string) => void;
  onClear: () => void;
  separator: string;
  backLabel: string;
  separatorLabel: string;
  keyHeight?: number;
}) {
  // Touch-down types the key at once; the press event that follows is skipped. Where touch-down is not delivered
  // (some pointer devices) the press event types it instead, so a key is never typed twice or lost.
  const typedOnPressIn = useRef(false);
  return (
    <View style={styles.pad}>
      {rows.map((row, index) => (
        <View key={index} style={styles.row}>
          {row.map(key => {
            const operator = (calculatorOperators as readonly string[]).includes(key);
            return (
              <Pressable key={key} accessibilityRole="button" delayLongPress={450}
                accessibilityLabel={key === 'back' ? backLabel : key === 'sep' ? separatorLabel : key}
                onPressIn={() => { typedOnPressIn.current = true; onKey(key); }}
                onPress={() => { if (!typedOnPressIn.current) onKey(key); typedOnPressIn.current = false; }} onLongPress={key === 'back' ? onClear : undefined}
                style={({ pressed }) => [styles.key, { height: keyHeight }, operator && styles.operatorKey, pressed && { backgroundColor: color.surfacePressed }]}>
                {key === 'back' ? <Icon name="backspace" size={22} tint={color.text} />
                  : <Text style={[styles.keyText, operator && { color: color.accent, fontFamily: font.semibold }]}>{key === 'sep' ? separator : key}</Text>}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  pad: { gap: 6 },
  row: { flexDirection: 'row', gap: 6 },
  key: { flex: 1, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surfaceRaised },
  operatorKey: { backgroundColor: withAlpha(color.accent, 0.14) },
  keyText: { fontFamily: font.medium, fontSize: 24, color: color.text },
});

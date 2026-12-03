import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';

import { color, font } from '@/ui/theme';

export function LedgerAction({ label, onPress, selected, primary, disabled }: {
  label: string;
  onPress: () => void;
  selected?: boolean;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }}
      onPress={onPress} disabled={disabled}
      style={[controls.action, primary && controls.primary, selected && controls.selected, disabled && controls.disabled]}>
      <Text style={[primary ? controls.primaryText : selected ? controls.selectedText : controls.actionText, disabled && controls.disabledText]}>{label}</Text>
    </Pressable>
  );
}

export function LedgerField({ label, style, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={controls.field}>
      <Text style={controls.secondary}>{label}</Text>
      <TextInput {...props} accessibilityLabel={label} placeholderTextColor={color.textMuted} style={[controls.input, style]} />
    </View>
  );
}

export const controls = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { alignSelf: 'center', width: '100%', maxWidth: 760, padding: 16, paddingBottom: 48, gap: 14 },
  title: { color: color.text, fontSize: 28, fontFamily: font.bold, letterSpacing: -0.8 },
  heading: { color: color.text, fontSize: 17, fontFamily: font.semibold },
  body: { color: color.text, fontSize: 15, fontFamily: font.regular },
  secondary: { color: color.textSecondary, fontSize: 13, fontFamily: font.regular },
  link: { color: color.accent, fontSize: 15, fontFamily: font.medium },
  warning: { color: color.negative, fontSize: 14, fontFamily: font.regular },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  card: { backgroundColor: color.surface, borderRadius: 22, borderWidth: 1, borderColor: color.border, padding: 14, gap: 10 },
  action: { minHeight: 40, justifyContent: 'center', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 14,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border, alignSelf: 'flex-start' },
  actionText: { color: color.text, fontSize: 14, fontFamily: font.medium },
  primary: { backgroundColor: color.selected, borderColor: color.selected, alignSelf: 'stretch', minHeight: 50, borderRadius: 16 },
  selected: { backgroundColor: color.selected, borderColor: color.selected },
  selectedText: { color: color.onSelected, fontSize: 14, fontFamily: font.semibold },
  disabled: { backgroundColor: color.disabledBg, borderColor: color.disabledBg },
  disabledText: { color: color.disabledText },
  primaryText: { color: color.onSelected, fontSize: 15, fontFamily: font.semibold },
  field: { gap: 6 },
  input: { minHeight: 46, color: color.text, borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset,
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, fontFamily: font.regular, fontSize: 15 },
});

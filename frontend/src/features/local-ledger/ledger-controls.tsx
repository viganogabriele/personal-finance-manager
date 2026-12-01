import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';

import { palette } from './presentation';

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
      <Text style={primary ? controls.primaryText : controls.link}>{label}</Text>
    </Pressable>
  );
}

export function LedgerField({ label, style, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={controls.field}>
      <Text style={controls.secondary}>{label}</Text>
      <TextInput {...props} accessibilityLabel={label} placeholderTextColor={palette.secondary} style={[controls.input, style]} />
    </View>
  );
}

export const controls = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  content: { alignSelf: 'center', width: '100%', maxWidth: 560, padding: 20, gap: 12 },
  title: { color: palette.text, fontSize: 30, fontWeight: '700' },
  heading: { color: palette.text, fontSize: 18, fontWeight: '700' },
  body: { color: palette.text, fontSize: 15 },
  secondary: { color: palette.secondary, fontSize: 14 },
  link: { color: palette.lavender, fontSize: 15, fontWeight: '600' },
  warning: { color: palette.warning, fontSize: 14 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  card: { backgroundColor: palette.panel, borderRadius: 12, padding: 12, gap: 8 },
  action: { minHeight: 44, justifyContent: 'center', padding: 8, borderRadius: 8 },
  primary: { backgroundColor: palette.accent, alignItems: 'center' },
  selected: { backgroundColor: '#39342e' },
  disabled: { opacity: 0.5 },
  primaryText: { color: palette.accentText, fontSize: 16, fontWeight: '700' },
  field: { gap: 4 },
  input: { minHeight: 44, color: palette.text, borderWidth: 1, borderColor: palette.border, padding: 8, borderRadius: 8 },
});

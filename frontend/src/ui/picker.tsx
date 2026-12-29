import { Fragment, useMemo, useRef, useState } from 'react';
import type { ComponentRef, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLanguage } from '@/i18n/use-language';

import { selectedProps } from './a11y';
import { IconBadge, useLayout } from './components';
import { haptic } from './haptics';
import { Icon } from './icon';
import { Overlay } from './overlay';
import type { IconName } from './icon';
import { color, elevation, font, radius, space, type, withAlpha } from './theme';

/** One choice of a picker. `section` groups rows under a small heading ("Recenti", "Tutte"). */
export type PickerOption<T extends string = string> = {
  value: T;
  label: string;
  subtitle?: string;
  icon?: IconName;
  /** Colour of the icon (category, account): the row shows the real colour, not a grey bank icon. */
  tint?: string;
  /** Custom leading element, e.g. a person's avatar. Replaces the icon. */
  leading?: ReactNode;
  /** Small element on the right before the check mark, e.g. a balance. */
  right?: ReactNode;
  section?: string;
  /** Extra words the search looks at (currency names, account currency). */
  keywords?: string;
  disabled?: boolean;
};

/** Where the desktop popover hangs: the trigger's box in window coordinates. */
export type PickerAnchor = { x: number; y: number; width: number; height: number };

const popoverWidth = 320;
/** More choices than this get a search field. */
const searchFrom = 7;

/**
 * The one selector of the app (DESIGN.md → Picker): a card from the bottom with a grab handle on phones and a
 * popover anchored under its trigger on desktop. Single choice: a tap chooses and closes. Esc or the veil close it.
 */
export function Picker<T extends string>({ visible, onClose, title, options, value, onChange, anchor, onReset, resetLabel, searchPlaceholder, searchable: searchOverride, footer, allOption }: {
  visible: boolean;
  onClose: () => void;
  title: string;
  options: readonly PickerOption<T>[];
  value?: T;
  onChange: (value: T) => void;
  /** Desktop only: the trigger's box. Without it the picker opens as a window in the middle. */
  anchor?: PickerAnchor;
  /** Shows "Azzera" in the header (e.g. back to "Tutti i conti"). */
  onReset?: () => void;
  resetLabel?: string;
  searchPlaceholder?: string;
  /** Default: a search field from 8 choices on. Off for lists that are read in order, like months. */
  searchable?: boolean;
  /** Extra controls under the list (rare: a date range). */
  footer?: ReactNode;
  /** The "no filter" choice ("Tutte le categorie"): always the first row, selected when nothing else is. */
  allOption?: { value: T; label: string };
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchable = searchOverride ?? options.length > searchFrom;

  // The search starts empty every time the picker opens.
  const dismiss = () => { setQuery(''); onClose(); };

  const shown = useMemo(() => {
    const term = query.trim().toLocaleLowerCase(language);
    if (!term) return options;
    return options.filter(option => `${option.label} ${option.subtitle ?? ''} ${option.keywords ?? ''}`.toLocaleLowerCase(language).includes(term));
  }, [options, query, language]);

  function choose(option: PickerOption<T>) {
    if (option.disabled) return;
    haptic.select();
    onChange(option.value);
    dismiss();
  }

  function reset() {
    haptic.select();
    onReset?.();
    dismiss();
  }

  // Rows grouped by section, in the order the sections first appear. While searching, sections are dropped.
  const groups = useMemo(() => {
    if (query.trim()) return [{ section: '', rows: shown }];
    const order: { section: string; rows: PickerOption<T>[] }[] = [];
    for (const option of shown) {
      const section = option.section ?? '';
      const group = order.find(item => item.section === section) ?? order[order.push({ section, rows: [] }) - 1];
      group.rows.push(option);
    }
    return order;
  }, [shown, query]);

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" numberOfLines={1} style={[type.heading, { flex: 1 }]}>{title}</Text>
      {onReset && (
        <Pressable accessibilityRole="button" accessibilityLabel={resetLabel ?? t('Azzera')} onPress={reset} hitSlop={8} style={styles.reset}>
          <Text style={styles.resetText}>{resetLabel ?? t('Azzera')}</Text>
        </Pressable>
      )}
      {!desktop && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Chiudi')} onPress={dismiss} hitSlop={8} style={styles.close}>
          <Icon name="close" size={15} tint={color.text} />
        </Pressable>
      )}
    </View>
  );

  const search = searchable && (
    <View style={[styles.search, searchFocused && styles.searchFocused]}>
      <Icon name="search" size={16} tint={color.textSecondary} />
      <TextInput value={query} onChangeText={setQuery} onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)} autoFocus={desktop} autoCorrect={false} placeholder={searchPlaceholder ?? t('Cerca')}
        accessibilityLabel={searchPlaceholder ?? t('Cerca')} placeholderTextColor={color.textMuted} style={styles.searchInput} />
      {!!query && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Cancella ricerca')} onPress={() => setQuery('')} hitSlop={8}>
          <Icon name="close" size={14} tint={color.textSecondary} />
        </Pressable>
      )}
    </View>
  );

  const list = (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false} style={{ flexGrow: 0, flexShrink: 1 }}>
      {allOption && !query.trim() && (
        <View style={styles.allRow}>
          <PickerRow option={{ value: allOption.value, label: allOption.label, icon: 'grid' }} selected={value === allOption.value}
            onPress={() => choose({ value: allOption.value, label: allOption.label })} />
        </View>
      )}
      {groups.map(group => (
        <Fragment key={group.section || 'all'}>
          {!!group.section && <Text accessibilityRole="header" style={styles.section}>{group.section}</Text>}
          {group.rows.map(option => (
            <PickerRow key={option.value} option={option} selected={option.value === value} onPress={() => choose(option)} />
          ))}
        </Fragment>
      ))}
      {shown.length === 0 && <Text style={[type.caption, styles.nothing]}>{t('Nessun risultato')}</Text>}
    </ScrollView>
  );

  // Desktop popover: under the trigger, kept inside the window; it opens upwards when there is no room below.
  // Keep the last position while the popover fades out (the caller clears its anchor on close).
  const [held, setHeld] = useState(anchor);
  if (anchor && anchor !== held) setHeld(anchor);
  const popover = (() => {
    const anchor = held;
    if (!desktop || !anchor) return undefined;
    const width = Math.max(popoverWidth, Math.min(anchor.width, 420));
    const left = Math.max(16, Math.min(anchor.x, window.width - width - 16));
    const below = window.height - (anchor.y + anchor.height) - 24;
    const above = anchor.y - 24;
    if (below >= 280 || below >= above) return { left, width, top: anchor.y + anchor.height + 6, maxHeight: Math.min(520, below) };
    return { left, width, bottom: window.height - anchor.y + 6, maxHeight: Math.min(520, above) };
  })();

  return (
    <Overlay visible={visible} onClose={dismiss} variant={desktop ? (popover ? 'popover' : 'center') : 'sheet'} closeLabel={t('Chiudi')}>
      {desktop ? (
        <View accessibilityViewIsModal role="dialog" aria-label={title} style={[styles.popover, popover ?? styles.window]}>
          {header}
          {search}
          {list}
          {footer}
        </View>
      ) : (
        <View accessibilityViewIsModal role="dialog" aria-label={title}
          style={[styles.sheet, searchable && styles.sheetTall, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.grab} />
          {header}
          {search}
          {list}
          {footer}
        </View>
      )}
    </Overlay>
  );
}

function PickerRow<T extends string>({ option, selected, onPress }: { option: PickerOption<T>; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={option.label} accessibilityState={{ disabled: option.disabled }}
      {...selectedProps(selected)} disabled={option.disabled} onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surfacePressed }, selected && styles.rowSelected,
        option.disabled && { opacity: 0.5 }]}>
      {option.leading ?? (option.icon && <IconBadge icon={option.icon} tint={option.tint ?? color.textSecondary} size={36}
        background={option.tint ? undefined : color.surfaceRaised} />)}
      <View style={styles.rowCopy}>
        <Text numberOfLines={1} style={[type.bodyStrong, selected && { fontFamily: font.semibold }]}>{option.label}</Text>
        {!!option.subtitle && <Text numberOfLines={1} style={type.caption}>{option.subtitle}</Text>}
      </View>
      {option.right}
      <View style={styles.check}>{selected && <Icon name="check" size={17} tint={color.accent} />}</View>
    </Pressable>
  );
}

/** Opens a picker anchored to the element that holds `ref` (desktop popover position). */
export function usePickerAnchor() {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<PickerAnchor>();
  function open() {
    const node = ref.current;
    if (!node?.measureInWindow) { setAnchor({ x: 0, y: 0, width: 0, height: 0 }); return; }
    node.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
  }
  return { ref, anchor, open, close: () => setAnchor(undefined), visible: !!anchor };
}

/**
 * Filter chip that opens a picker: "Conto ▾" when nothing is chosen, the chosen name on a light pill otherwise.
 * Its accessible name is the text it shows, so tests and screen readers find "Conto" or "Revolut USD".
 */
export function FilterChip<T extends string>({ placeholder, title, options, value, onChange, icon, emptyValue, allLabel }: {
  placeholder: string;
  title?: string;
  options: readonly PickerOption<T>[];
  value: T;
  onChange: (value: T) => void;
  icon?: IconName;
  /** The value that means "no filter" (default ''). */
  emptyValue?: T;
  /** Name of the first row, the one without filter: "Tutte le categorie". */
  allLabel?: string;
}) {
  const { t } = useLanguage();
  const { ref, anchor, open, close, visible } = usePickerAnchor();
  const empty = (emptyValue ?? '') as T;
  const active = value !== empty;
  const chosen = options.find(option => option.value === value);
  const label = active && chosen ? chosen.label : placeholder;
  return (
    <>
      <View ref={ref} style={[styles.chip, active && styles.chipActive]}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} aria-expanded={visible} aria-haspopup="listbox"
          onPress={open} hitSlop={4}
          style={({ pressed }) => [styles.chipMain, active && empty === '' && styles.chipMainClearable, pressed && { opacity: 0.85 }]}>
          {(icon || (active && chosen?.icon)) && <Icon name={(active && chosen?.icon) || icon!} size={16}
            tint={active ? color.onSelected : chosen?.tint ?? color.textSecondary} />}
          <Text numberOfLines={1} style={[styles.chipText, active && { color: color.onSelected }]}>{label}</Text>
          {!(active && empty === '') && <Icon name="chevronDown" size={13} tint={active ? color.onSelected : color.textSecondary} />}
        </Pressable>
        {active && empty === '' && (
          // An active filter is removed right here, without opening the list (sibling Pressable avoids nested buttons).
          <Pressable accessibilityRole="button" accessibilityLabel={t('Togli il filtro {0}', label)} hitSlop={11} onPress={() => onChange(empty)}
            style={styles.chipClear}>
            <Icon name="close" size={11} tint={color.onSelected} />
          </Pressable>
        )}
      </View>
      {empty === '' ? (
        <Picker visible={visible} onClose={close} anchor={anchor} title={title ?? placeholder} options={options.filter(option => option.value !== empty)} value={value}
          onChange={onChange} allOption={{ value: empty, label: allLabel ?? options.find(option => option.value === empty)?.label ?? placeholder }} />
      ) : (
        // A default that is a real choice (the main currency) stays among the others.
        <Picker visible={visible} onClose={close} anchor={anchor} title={title ?? placeholder} options={options} value={value} onChange={onChange} />
      )}
    </>
  );
}

/**
 * Form field that opens a picker: label above, the chosen option (icon, colour, name) in a 52 pt box with ▾.
 * Replaces the walls of chips for accounts, categories, people and currencies.
 */
export function SelectField<T extends string>({ label, title, options, value, onChange, placeholder, disabled, searchPlaceholder, onReset, resetLabel }: {
  label: string;
  title?: string;
  options: readonly PickerOption<T>[];
  value?: T;
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  searchPlaceholder?: string;
  onReset?: () => void;
  resetLabel?: string;
}) {
  const { t } = useLanguage();
  const { ref, anchor, open, close, visible } = usePickerAnchor();
  const chosen = options.find(option => option.value === value);
  const shown = chosen?.label ?? placeholder ?? t('Scegli');
  return (
    <View style={{ gap: 6 }}>
      <Text style={type.label}>{label}</Text>
      <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} aria-haspopup="listbox"
        accessibilityState={{ disabled }} disabled={disabled} onPress={open}
        style={({ pressed }) => [styles.field, pressed && { backgroundColor: color.surfacePressed }, disabled && styles.fieldDisabled]}>
        {chosen?.leading ?? (chosen?.icon && <IconBadge icon={chosen.icon} tint={chosen.tint ?? color.textSecondary} size={30}
          background={chosen.tint ? undefined : color.surfaceRaised} />)}
        <View style={styles.rowCopy}>
          <Text numberOfLines={1} style={[type.bodyStrong, !chosen && { color: color.textMuted, fontFamily: font.regular }]}>{shown}</Text>
          {!!chosen?.subtitle && <Text numberOfLines={1} style={type.caption}>{chosen.subtitle}</Text>}
        </View>
        <Icon name="chevronDown" size={14} tint={color.textSecondary} />
      </Pressable>
      <Picker visible={visible} onClose={close} anchor={anchor} title={title ?? label} options={options} value={value}
        onChange={onChange} searchPlaceholder={searchPlaceholder} onReset={onReset} resetLabel={resetLabel} />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: color.sheet, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderTopWidth: 1,
    borderColor: color.border, paddingHorizontal: space.lg, paddingTop: 8, maxHeight: '86%', gap: space.sm },
  /** With a search field the card keeps its height while the list filters (no jumps). */
  sheetTall: { height: '80%' },
  popover: { position: 'absolute', backgroundColor: color.sheet, borderRadius: 18, borderWidth: 1, borderColor: color.borderStrong, padding: 8,
    gap: 6, boxShadow: elevation.float },
  window: { position: 'relative', width: 448, maxWidth: '92%', maxHeight: '80%', borderRadius: radius.dialog, padding: 16 },
  grab: { width: 38, height: 5, borderRadius: 3, backgroundColor: color.surfacePressed, alignSelf: 'center', marginBottom: 6 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40, paddingHorizontal: 6 },
  reset: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 },
  resetText: { fontFamily: font.semibold, fontSize: 14, color: color.accent },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  search: { minHeight: 44, borderRadius: 14, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border, paddingHorizontal: 12,
    flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 2 },
  searchFocused: { borderColor: color.accent },
  /** The focus is shown by the field's box, not by the browser outline inside it. */
  searchInput: { flex: 1, minHeight: 42, color: color.text, fontFamily: font.regular, fontSize: 15, outlineStyle: 'none' } as object,
  section: { fontFamily: font.semibold, fontSize: 11.5, letterSpacing: 0.4, textTransform: 'uppercase', color: color.textMuted,
    paddingHorizontal: 10, paddingTop: 12, paddingBottom: 4 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 6, borderRadius: radius.row },
  rowSelected: { backgroundColor: withAlpha(color.accent, 0.12) },
  allRow: { paddingBottom: 6, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: color.border },
  rowCopy: { flex: 1, minWidth: 0, gap: 1 },
  check: { width: 20, alignItems: 'center' },
  nothing: { textAlign: 'center', paddingVertical: 24 },
  chip: { minHeight: 40, borderRadius: radius.pill, backgroundColor: color.surfaceRaised, flexDirection: 'row', alignItems: 'center',
    gap: 2, borderWidth: 1, borderColor: color.border, maxWidth: 240 },
  chipMain: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minHeight: 38, paddingHorizontal: 14, borderRadius: radius.pill },
  chipMainClearable: { paddingRight: 4 },
  chipActive: { backgroundColor: color.selected, borderColor: color.selected },
  chipClear: { width: 22, height: 22, borderRadius: 11, marginRight: 8, backgroundColor: withAlpha(color.onSelected, 0.14), alignItems: 'center', justifyContent: 'center' },
  chipText: { flexShrink: 1, fontFamily: font.semibold, fontSize: 14, color: color.text },
  field: { minHeight: 52, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset, paddingHorizontal: 12,
    paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 10 },
  fieldDisabled: { backgroundColor: color.disabledBg, borderColor: color.disabledBg },
});

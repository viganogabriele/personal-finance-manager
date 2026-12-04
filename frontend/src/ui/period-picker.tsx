import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canShift, isCurrent, periodLabel, resolvePeriod, shiftSelection, thisMonth } from '@/features/period/period';
import type { PeriodMode, PeriodSelection } from '@/features/period/period';
import { today as todayText } from '@/features/local-ledger/presentation';
import { useLanguage } from '@/i18n/use-language';

import { Button, useLayout } from './components';
import { CalendarGrid } from './date-picker';
import { monthLabel, shiftDay } from './format';
import { haptic } from './haptics';
import { Icon } from './icon';
import type { IconName } from './icon';
import { Overlay } from './overlay';
import { usePickerAnchor } from './picker';
import { color, elevation, font, radius, space, type, withAlpha } from './theme';

const modes: { mode: PeriodMode; label: string; icon: IconName }[] = [
  { mode: 'day', label: 'Giorno', icon: 'calendar' },
  { mode: 'week', label: 'Settimana', icon: 'calendar' },
  { mode: 'month', label: 'Mese', icon: 'calendar' },
  { mode: 'year', label: 'Anno', icon: 'calendar' },
  { mode: 'range', label: 'Intervallo', icon: 'transfer' },
  { mode: 'all', label: 'Tutto', icon: 'list' },
];

const panelWidth = 372;

/**
 * The period selector of the app (1Money-style): ‹ label ▾ › in the page, and a panel with day, week, month, year,
 * custom range and everything. A popover under the label on desktop, a card from the bottom on phones.
 * `variant="title"` makes the label the page title (Categorie, Analisi); `chip` is a compact pill for toolbars.
 * The accessible name of the label is "Periodo" so tests and screen readers find it on every page.
 */
export function PeriodControl({ value, onChange, variant = 'chip', firstYear, extra }: {
  value: PeriodSelection;
  onChange: (value: PeriodSelection) => void;
  variant?: 'title' | 'chip';
  /** Earliest year offered (the first movement); default five years back. */
  firstYear?: number;
  /** Rendered after the arrows (e.g. a subtitle). */
  extra?: ReactNode;
}) {
  const { t, language } = useLanguage();
  const today = todayText();
  const { ref, anchor, open, close, visible } = usePickerAnchor();
  const label = periodLabel(value, language, today, t);
  const shiftable = canShift(value);
  const atPresent = isCurrent(value, today);
  const step = (delta: number) => { haptic.select(); onChange(shiftSelection(value, delta)); };

  const arrows = shiftable && (
    <View style={styles.arrows}>
      <ArrowButton icon="back" label={t('Periodo precedente')} onPress={() => step(-1)} />
      <ArrowButton icon="forward" label={t('Periodo successivo')} onPress={() => step(1)} disabled={atPresent && value.mode !== 'month' && value.mode !== 'year'} />
    </View>
  );

  return (
    <View style={styles.control}>
      {variant === 'title' ? (
        <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={t('Periodo')} accessibilityHint={label} aria-haspopup="dialog"
          aria-expanded={visible} onPress={open} hitSlop={6} style={({ pressed, hovered }) => [styles.title, (pressed || hovered) && styles.titleHover]}>
          <Text numberOfLines={1} style={[type.title, { flexShrink: 1 }]}>{label}</Text>
          <View style={[styles.caret, visible && styles.caretOpen]}><Icon name="chevronDown" size={14} tint={color.text} /></View>
        </Pressable>
      ) : (
        <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={t('Periodo')} accessibilityHint={label} aria-haspopup="dialog"
          aria-expanded={visible} onPress={open} hitSlop={4} style={({ pressed, hovered }) => [styles.chip, (pressed || hovered || visible) && styles.chipHover]}>
          <Icon name="calendar" size={15} tint={color.textSecondary} />
          <Text numberOfLines={1} style={styles.chipText}>{label}</Text>
          <Icon name="chevronDown" size={13} tint={color.textSecondary} />
        </Pressable>
      )}
      {arrows}
      {extra}
      <PeriodPanel visible={visible} onClose={close} anchor={anchor} value={value} firstYear={firstYear}
        onChange={next => { onChange(next); close(); }} />
    </View>
  );
}

function ArrowButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ pressed, hovered }) => [styles.arrow, (pressed || hovered) && !disabled && styles.arrowHover, disabled && { opacity: 0.35 }]}>
      <Icon name={icon} size={15} tint={color.text} />
    </Pressable>
  );
}

/** The panel itself: mode chips on top, the matching chooser below. Day, week, month and year apply with one tap. */
export function PeriodPanel({ visible, onClose, anchor, value, onChange, firstYear }: {
  visible: boolean;
  onClose: () => void;
  anchor?: { x: number; y: number; width: number; height: number };
  value: PeriodSelection;
  onChange: (value: PeriodSelection) => void;
  firstYear?: number;
}) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const today = todayText();
  const [mode, setMode] = useState<PeriodMode>(value.mode);
  const [opened, setOpened] = useState(visible);
  // Every opening starts from the current choice.
  if (visible !== opened) {
    setOpened(visible);
    if (visible) setMode(value.mode);
  }

  const apply = (next: PeriodSelection) => { haptic.select(); onChange(next); };
  const notCurrentMonth = !(value.mode === 'month' && value.anchor.slice(0, 7) === today.slice(0, 7));

  const body = (
    <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[type.heading, { flex: 1 }]}>{t('Periodo')}</Text>
        {notCurrentMonth && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('Questo mese')} onPress={() => apply(thisMonth(today))} hitSlop={8} style={styles.reset}>
            <Text style={styles.resetText}>{t('Questo mese')}</Text>
          </Pressable>
        )}
        {!desktop && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('Chiudi')} onPress={onClose} hitSlop={8} style={styles.close}>
            <Icon name="close" size={15} tint={color.text} />
          </Pressable>
        )}
      </View>
      <View accessibilityRole="tablist" style={styles.modes}>
        {modes.map(item => {
          const selected = item.mode === mode;
          return (
            <Pressable key={item.mode} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={t(item.label)}
              onPress={() => {
                haptic.select();
                if (item.mode === 'all') apply({ ...value, mode: 'all' });
                else setMode(item.mode);
              }}
              style={({ hovered }) => [styles.mode, hovered && !selected && styles.modeHover, selected && styles.modeSelected]}>
              <Text numberOfLines={1} style={[styles.modeText, selected && { color: color.onSelected }]}>{t(item.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      <ScrollView bounces={false} showsVerticalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: space.sm }}>
        <ModeBody mode={mode} value={value} today={today} firstYear={firstYear} apply={apply} />
      </ScrollView>
    </>
  );

  // Desktop popover: under the trigger, inside the window; upwards when there is no room below.
  const position = (() => {
    if (!desktop || !anchor) return undefined;
    const left = Math.max(16, Math.min(anchor.x, window.width - panelWidth - 16));
    const below = window.height - (anchor.y + anchor.height) - 20;
    if (below >= 420 || below >= anchor.y) return { left, top: anchor.y + anchor.height + 8, maxHeight: below };
    return { left, bottom: window.height - anchor.y + 8, maxHeight: anchor.y - 20 };
  })();

  return (
    <Overlay visible={visible} onClose={onClose} variant={desktop ? (position ? 'popover' : 'center') : 'sheet'} closeLabel={t('Chiudi')}>
      {desktop ? (
        <View accessibilityViewIsModal role="dialog" aria-label={t('Periodo')} style={[styles.popover, position ?? styles.window]}>{body}</View>
      ) : (
        <View accessibilityViewIsModal role="dialog" aria-label={t('Periodo')} style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.grab} />
          {body}
        </View>
      )}
    </Overlay>
  );
}

function ModeBody({ mode, value, today, firstYear, apply }: {
  mode: PeriodMode;
  value: PeriodSelection;
  today: string;
  firstYear?: number;
  apply: (value: PeriodSelection) => void;
}) {
  const { t, language } = useLanguage();
  const current = resolvePeriod(value);
  const [year, setYear] = useState(Number((value.mode === 'month' || value.mode === 'year' ? value.anchor : today).slice(0, 4)));
  const [start, setStart] = useState<string>();
  const thisYear = Number(today.slice(0, 4));
  const earliest = Math.min(firstYear ?? thisYear - 5, thisYear);

  switch (mode) {
    case 'day':
      return (
        <>
          <Shortcuts items={[
            { label: t('Oggi'), selected: value.mode === 'day' && value.anchor === today, onPress: () => apply({ ...value, mode: 'day', anchor: today }) },
            { label: t('Ieri'), selected: value.mode === 'day' && value.anchor === shiftDay(today, -1), onPress: () => apply({ ...value, mode: 'day', anchor: shiftDay(today, -1) }) },
          ]} />
          <CalendarGrid value={value.mode === 'day' ? value.anchor : today} showSelection={value.mode === 'day'}
            onChange={date => apply({ ...value, mode: 'day', anchor: date })} />
        </>
      );
    case 'week':
      return (
        <>
          <Shortcuts items={[
            { label: t('Questa settimana'), selected: value.mode === 'week' && isCurrent(value, today), onPress: () => apply({ ...value, mode: 'week', anchor: today }) },
            { label: t('Settimana scorsa'), onPress: () => apply({ ...value, mode: 'week', anchor: shiftDay(today, -7) }) },
          ]} />
          <Text style={[type.caption, styles.hint]}>{t('Tocca un giorno per scegliere la sua settimana.')}</Text>
          <CalendarGrid value={value.anchor} highlight={value.mode === 'week' ? current ?? undefined : undefined} showSelection={false}
            onChange={date => apply({ ...value, mode: 'week', anchor: date })} />
        </>
      );
    case 'month':
      return (
        <View style={styles.calendarBox}>
          <YearHeader year={year} setYear={setYear} min={earliest} max={thisYear + 1} />
          <View style={styles.monthGrid}>
            {Array.from({ length: 12 }, (_, index) => {
              const month = `${year}-${String(index + 1).padStart(2, '0')}`;
              const selected = value.mode === 'month' && value.anchor.slice(0, 7) === month;
              const now = today.slice(0, 7) === month;
              const name = monthLabel(month, language, false);
              return (
                <Cell key={month} label={name.slice(0, 3)} accessibilityLabel={monthLabel(month, language, true)} selected={selected} marked={now}
                  muted={month > today.slice(0, 7)} onPress={() => apply({ ...value, mode: 'month', anchor: `${month}-01` })} />
              );
            })}
          </View>
        </View>
      );
    case 'year': {
      const years = Array.from({ length: thisYear + 1 - earliest + 1 }, (_, index) => thisYear + 1 - index);
      return (
        <View style={[styles.calendarBox, styles.monthGrid]}>
          {years.map(item => (
            <Cell key={item} label={String(item)} selected={value.mode === 'year' && value.anchor.startsWith(String(item))} marked={item === thisYear}
              muted={item > thisYear} onPress={() => apply({ ...value, mode: 'year', anchor: `${item}-01-01` })} />
          ))}
        </View>
      );
    }
    case 'range': {
      const band = start ? { from: start, to: start } : value.mode === 'range' ? current ?? undefined : undefined;
      const last = (days: number) => apply({ ...value, mode: 'range', anchor: shiftDay(today, -(days - 1)), range: { from: shiftDay(today, -(days - 1)), to: today } });
      return (
        <>
          <Shortcuts items={[
            { label: t('Ultimi 7 giorni'), onPress: () => last(7) },
            { label: t('Ultimi 30 giorni'), onPress: () => last(30) },
            { label: t('Ultimi 90 giorni'), onPress: () => last(90) },
          ]} />
          <Text style={[type.caption, styles.hint]}>{start ? t('Ora tocca il giorno finale.') : t('Tocca il giorno iniziale, poi quello finale.')}</Text>
          <CalendarGrid value={band?.from ?? today} highlight={band} showSelection={false} onChange={date => {
            haptic.select();
            if (!start) { setStart(date); return; }
            const from = date < start ? date : start;
            const to = date < start ? start : date;
            setStart(undefined);
            apply({ ...value, mode: 'range', anchor: from, range: { from, to } });
          }} />
          {start && <Button label={t('Solo questo giorno')} variant="secondary" compact onPress={() => apply({ ...value, mode: 'day', anchor: start })} />}
        </>
      );
    }
    default:
      return null;
  }
}

function Shortcuts({ items }: { items: { label: string; selected?: boolean; onPress: () => void }[] }) {
  return (
    <View style={styles.shortcuts}>
      {items.map(item => (
        <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected: item.selected }} onPress={item.onPress}
          style={({ hovered, pressed }) => [styles.shortcut, (hovered || pressed) && styles.shortcutHover, item.selected && styles.shortcutSelected]}>
          <Text numberOfLines={1} style={[styles.shortcutText, item.selected && { color: color.accent }]}>{item.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function YearHeader({ year, setYear, min, max }: { year: number; setYear: (year: number) => void; min: number; max: number }) {
  const { t } = useLanguage();
  return (
    <View style={styles.yearHeader}>
      <ArrowButton icon="back" label={t('Anno precedente')} onPress={() => setYear(year - 1)} disabled={year <= min} />
      <Text style={styles.yearTitle}>{year}</Text>
      <ArrowButton icon="forward" label={t('Anno successivo')} onPress={() => setYear(year + 1)} disabled={year >= max} />
    </View>
  );
}

function Cell({ label, accessibilityLabel, selected, marked, muted, onPress }: {
  label: string;
  accessibilityLabel?: string;
  selected: boolean;
  marked: boolean;
  muted?: boolean;
  onPress: () => void;
}) {
  return (
    <View style={styles.cellSlot}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} aria-selected={selected} onPress={onPress}
        style={({ hovered, pressed }) => [styles.cell, (hovered || pressed) && !selected && styles.cellHover, marked && styles.cellMarked, selected && styles.cellSelected]}>
        <Text style={[styles.cellText, muted && { color: color.textSecondary }, selected && { color: color.onAccent, fontFamily: font.semibold }]}>{label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  control: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1, minWidth: 0 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, flexShrink: 1, minWidth: 0, borderRadius: radius.button,
    paddingRight: 4 },
  titleHover: { opacity: 0.85 },
  caret: { width: 26, height: 26, borderRadius: radius.round, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  caretOpen: { transform: [{ rotate: '180deg' }] },
  chip: { minHeight: 40, borderRadius: radius.pill, paddingHorizontal: 14, backgroundColor: color.surfaceRaised, flexDirection: 'row',
    alignItems: 'center', gap: 7, borderWidth: 1, borderColor: color.border, flexShrink: 1, minWidth: 0 },
  chipHover: { backgroundColor: color.surfacePressed },
  chipText: { flexShrink: 1, fontFamily: font.semibold, fontSize: 14, color: color.text },
  arrows: { flexDirection: 'row', gap: 4 },
  arrow: { width: 34, height: 34, borderRadius: radius.round, backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border,
    alignItems: 'center', justifyContent: 'center' },
  arrowHover: { backgroundColor: color.surfacePressed },
  popover: { position: 'absolute', width: panelWidth, backgroundColor: color.sheet, borderRadius: 20, borderWidth: 1, borderColor: color.borderStrong,
    padding: 12, gap: 10, boxShadow: elevation.float },
  window: { position: 'relative', alignSelf: 'center', maxHeight: '86%' },
  sheet: { backgroundColor: color.sheet, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderTopWidth: 1,
    borderColor: color.border, paddingHorizontal: space.lg, paddingTop: 8, maxHeight: '90%', gap: 10 },
  grab: { width: 38, height: 5, borderRadius: 3, backgroundColor: color.surfacePressed, alignSelf: 'center', marginBottom: 2 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 36, paddingHorizontal: 4 },
  reset: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 6 },
  resetText: { fontFamily: font.semibold, fontSize: 14, color: color.accent },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  mode: { flexGrow: 1, flexBasis: '30%', minHeight: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  modeHover: { backgroundColor: color.surfacePressed },
  modeSelected: { backgroundColor: color.selected, borderColor: color.selected },
  modeText: { fontFamily: font.semibold, fontSize: 13.5, color: color.text },
  hint: { paddingHorizontal: 4 },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  shortcut: { minHeight: 34, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: withAlpha(color.accent, 0.1) },
  shortcutHover: { backgroundColor: withAlpha(color.accent, 0.18) },
  shortcutSelected: { borderWidth: 1, borderColor: color.accent },
  shortcutText: { fontFamily: font.semibold, fontSize: 13, color: color.text },
  calendarBox: { padding: 10, borderRadius: 22, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border, gap: 6 },
  yearHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4 },
  yearTitle: { fontFamily: font.semibold, fontSize: 17, color: color.text, fontVariant: ['tabular-nums'] },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  cellSlot: { width: '33.33%', padding: 4 },
  cell: { minHeight: 46, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center' },
  cellHover: { backgroundColor: color.surfaceRaised },
  cellMarked: { borderWidth: 1.5, borderColor: color.accent },
  cellSelected: { backgroundColor: color.accent, borderColor: color.accent },
  cellText: { fontFamily: font.medium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'] },
});

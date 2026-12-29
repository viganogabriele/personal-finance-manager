import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canShift, isCurrent, periodLabel, resolvePeriod, shiftSelection } from '@/features/period/period';
import type { PeriodMode, PeriodSelection } from '@/features/period/period';
import { today as todayText } from '@/features/local-ledger/presentation';
import { useLanguage } from '@/i18n/use-language';

import { selectedProps } from './a11y';
import { Button, IconBadge, useLayout } from './components';
import { CalendarGrid } from './date-picker';
import { monthLabel, shiftDay } from './format';
import { haptic } from './haptics';
import { Icon } from './icon';
import type { IconName } from './icon';
import { Overlay } from './overlay';
import { usePickerAnchor } from './picker';
import { color, elevation, font, radius, space, type } from './theme';

const modes: { mode: PeriodMode; label: string }[] = [
  { mode: 'day', label: 'Giorno' },
  { mode: 'week', label: 'Settimana' },
  { mode: 'month', label: 'Mese' },
  { mode: 'year', label: 'Anno' },
  { mode: 'range', label: 'Intervallo' },
  { mode: 'all', label: 'Tutto' },
];

const panelWidth = 452;
/** Height of the chooser box: the same for every mode, so switching mode never resizes the panel. */
const boxHeight = 352;
/** Years shown on one page of the year grid. */
const yearPage = 12;

/**
 * The period selector of the app: one card with the period (tap to choose) and, beside it, a ‹ › stepper of the same
 * height to move by one day, week, month or year. The card opens a panel anchored to it: mode, a chooser that keeps
 * one size for every mode, and "Applica". Nothing changes until "Applica", so a wrong tap is harmless.
 * `variant="title"` is the large version used as the page title (Categorie, Analisi); `chip` fits toolbars.
 * The accessible name of the card is "Periodo" so tests and screen readers find it on every page.
 */
export function PeriodControl({ value, onChange, variant = 'chip', firstYear, extra }: {
  value: PeriodSelection;
  onChange: (value: PeriodSelection) => void;
  variant?: 'title' | 'chip';
  /** Earliest year offered (the first movement); default five years back. */
  firstYear?: number;
  /** Rendered after the stepper. */
  extra?: ReactNode;
}) {
  const { t, language } = useLanguage();
  const today = todayText();
  const { ref, anchor, open, close, visible } = usePickerAnchor();
  const label = periodLabel(value, language, today, t);
  const shiftable = canShift(value);
  const atPresent = isCurrent(value, today);
  const large = variant === 'title';
  const { desktop } = useLayout();
  const compactTitle = large && !desktop;
  const step = (delta: number) => { haptic.select(); onChange(shiftSelection(value, delta)); };

  return (
    <View style={styles.control}>
      <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={t('Periodo')} accessibilityHint={label} aria-haspopup="dialog"
        aria-expanded={visible} onPress={open} hitSlop={4}
        style={({ pressed, hovered }) => [styles.card, large && styles.cardLarge, compactTitle && styles.phoneTitle, (pressed || hovered || visible) && styles.cardHover]}>
        {!compactTitle && <Icon name="calendar" size={large ? 18 : 15} tint={color.textSecondary} />}
        <Text numberOfLines={compactTitle ? 2 : 1} style={[styles.cardText, large && !compactTitle && styles.cardTextLarge]}>{label}</Text>
        <View style={visible && styles.flipped}><Icon name="chevronDown" size={large ? 15 : 13} tint={color.textSecondary} /></View>
      </Pressable>
      {shiftable && (
        <View style={[styles.stepper, large && styles.stepperLarge]}>
          <StepButton icon="back" label={t('Periodo precedente')} onPress={() => step(-1)} large={large} />
          <View style={styles.stepDivider} />
          <StepButton icon="forward" label={t('Periodo successivo')} onPress={() => step(1)} large={large}
            disabled={atPresent && value.mode !== 'month' && value.mode !== 'year'} />
        </View>
      )}
      {extra}
      <PeriodPanel visible={visible} onClose={close} anchor={anchor} value={value} firstYear={firstYear}
        onChange={next => { onChange(next); close(); }} />
    </View>
  );
}

function StepButton({ icon, label, onPress, disabled, large }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; large?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed, hovered }) => [styles.step, large && styles.stepLarge, (pressed || hovered) && !disabled && styles.stepHover, disabled && { opacity: 0.35 }]}>
      <Icon name={icon} size={large ? 17 : 15} tint={color.text} />
    </Pressable>
  );
}

/** The selection a mode starts from when it is picked: the same moment, seen with the new unit. */
function draftFor(mode: PeriodMode, current: PeriodSelection, today: string): PeriodSelection {
  const anchor = current.mode === 'all' ? today : current.mode === 'range' ? current.range.from : current.anchor;
  if (mode === 'range') {
    const period = resolvePeriod(current) ?? { from: shiftDay(today, -29), to: today };
    return { ...current, mode, anchor: period.from, range: period };
  }
  if (mode === 'month') return { ...current, mode, anchor: `${anchor.slice(0, 7)}-01` };
  if (mode === 'year') return { ...current, mode, anchor: `${anchor.slice(0, 4)}-01-01` };
  return { ...current, mode, anchor };
}

/**
 * The panel: mode tabs, shortcuts, the chooser (calendar, months or years, all in one box of the same size) and a footer
 * with the chosen period and "Applica". A popover hanging from its card on desktop, a card from the bottom on phones.
 */
export function PeriodPanel({ visible, onClose, anchor, value, onChange, firstYear }: {
  visible: boolean;
  onClose: () => void;
  anchor?: { x: number; y: number; width: number; height: number };
  value: PeriodSelection;
  onChange: (value: PeriodSelection) => void;
  firstYear?: number;
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const today = todayText();
  const [draft, setDraft] = useState(value);
  const [rangeStart, setRangeStart] = useState<string>();
  const [opened, setOpened] = useState(visible);
  // Every opening starts from the period on screen.
  if (visible !== opened) {
    setOpened(visible);
    if (visible) { setDraft(value); setRangeStart(undefined); }
  }

  const pick = (next: PeriodSelection) => { haptic.select(); setDraft(next); };
  const thisYear = Number(today.slice(0, 4));
  const earliest = Math.min(firstYear ?? thisYear - 5, thisYear);
  const label = rangeStart ? t('Ora scegli il giorno finale') : periodLabel(draft, language, today, t);
  const unchanged = !rangeStart && draft.mode === value.mode && JSON.stringify(resolvePeriod(draft)) === JSON.stringify(resolvePeriod(value));

  const body = (
    <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[type.heading, { flex: 1 }]}>{t('Periodo')}</Text>
        {!desktop && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('Chiudi')} onPress={onClose} hitSlop={8} style={styles.close}>
            <Icon name="close" size={15} tint={color.text} />
          </Pressable>
        )}
      </View>
      <View accessibilityRole="tablist" style={styles.modes}>
        {modes.map(item => {
          const selected = item.mode === draft.mode;
          return (
            <Pressable key={item.mode} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={t(item.label)}
              onPress={() => { haptic.select(); setRangeStart(undefined); setDraft(draftFor(item.mode, draft, today)); }}
              style={({ hovered }) => [styles.mode, !desktop && styles.modePhone, hovered && !selected && styles.modeHover, selected && styles.modeSelected]}>
              <Text numberOfLines={1} style={[styles.modeText, selected && { color: color.text }]}>{t(item.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Chooser draft={draft} today={today} earliest={earliest} rangeStart={rangeStart} setRangeStart={setRangeStart} pick={pick} />
      <View style={[styles.footer, !desktop && styles.footerPhone]}>
        <View style={styles.footerCopy}>
          <Text style={type.caption}>{t('Selezionato')}</Text>
          <Text numberOfLines={1} style={styles.footerLabel}>{label}</Text>
        </View>
        {desktop && <Button label={t('Annulla')} variant="ghost" compact onPress={onClose} />}
        <Button label={t('Applica')} icon="check" compact={desktop} disabled={!!rangeStart}
          style={!desktop ? { alignSelf: 'stretch' } : undefined}
          onPress={() => { haptic.select(); if (unchanged) onClose(); else onChange(draft); }} />
      </View>
    </>
  );

  // Desktop popover: hangs from its card (a small tip points at it), kept inside the window.
  const position = (() => {
    if (!desktop || !anchor) return undefined;
    const left = Math.max(16, Math.min(anchor.x, window.width - panelWidth - 16));
    const maxHeight = Math.max(320, window.height - 32);
    const below = anchor.y + anchor.height + 10;
    const fitsBelow = window.height - below >= 420;
    const top = fitsBelow ? below : Math.max(16, Math.min(below, window.height - Math.min(600, maxHeight) - 16));
    return { left, top, maxHeight: Math.max(300, window.height - top - 16), tip: fitsBelow ? Math.max(18, Math.min(panelWidth - 30, anchor.x + 22 - left)) : undefined };
  })();

  return (
    <Overlay visible={visible} onClose={onClose} variant={desktop ? (position ? 'popover' : 'center') : 'sheet'} closeLabel={t('Chiudi')}>
      {desktop ? (
        <View accessibilityViewIsModal role="dialog" aria-label={t('Periodo')}
          style={[styles.popover, position ? { left: position.left, top: position.top, maxHeight: position.maxHeight } : [styles.window, { maxHeight: Math.max(320, window.height - 32) }]]}>
          {position?.tip !== undefined && <View pointerEvents="none" style={[styles.tip, { left: position.tip }]} />}
          <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {body}
          </ScrollView>
        </View>
      ) : (
        <View accessibilityViewIsModal role="dialog" aria-label={t('Periodo')} style={[styles.sheet, { maxHeight: '92%', paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.grab} />
          <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {body}
          </ScrollView>
        </View>
      )}
    </Overlay>
  );
}

/** Shortcuts and the chooser of the current mode, in a box that keeps its size. */
function Chooser({ draft, today, earliest, rangeStart, setRangeStart, pick }: {
  draft: PeriodSelection;
  today: string;
  earliest: number;
  rangeStart?: string;
  setRangeStart: (date: string | undefined) => void;
  pick: (value: PeriodSelection) => void;
}) {
  const { t, language } = useLanguage();
  const current = resolvePeriod(draft);
  const thisYear = Number(today.slice(0, 4));
  const anchorYear = Number((draft.mode === 'all' ? today : draft.anchor).slice(0, 4));
  const [year, setYear] = useState(anchorYear);
  const [yearsEnd, setYearsEnd] = useState(thisYear + 1);
  useEffect(() => {
    if (Number.isFinite(anchorYear)) setYear(anchorYear);
  }, [anchorYear]);
  const same = (next: PeriodSelection) => JSON.stringify(resolvePeriod(next)) === JSON.stringify(current) && next.mode === draft.mode;
  const last = (days: number): PeriodSelection => ({ ...draft, mode: 'range', anchor: shiftDay(today, -(days - 1)), range: { from: shiftDay(today, -(days - 1)), to: today } });
  const month = (offset: number) => {
    const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + offset);
    return { ...draft, mode: 'month' as const, anchor: date.toISOString().slice(0, 10) };
  };

  const shortcuts: { label: string; value: PeriodSelection }[] = {
    day: [{ label: t('Oggi'), value: { ...draft, mode: 'day' as const, anchor: today } }, { label: t('Ieri'), value: { ...draft, mode: 'day' as const, anchor: shiftDay(today, -1) } }],
    week: [{ label: t('Questa settimana'), value: { ...draft, mode: 'week' as const, anchor: today } }, { label: t('Settimana scorsa'), value: { ...draft, mode: 'week' as const, anchor: shiftDay(today, -7) } }],
    month: [{ label: t('Questo mese'), value: month(0) }, { label: t('Mese scorso'), value: month(-1) }],
    year: [{ label: t('Quest’anno'), value: { ...draft, mode: 'year' as const, anchor: `${thisYear}-01-01` } }, { label: t('Anno scorso'), value: { ...draft, mode: 'year' as const, anchor: `${thisYear - 1}-01-01` } }],
    range: [{ label: t('Ultimi 7 giorni'), value: last(7) }, { label: t('Ultimi 30 giorni'), value: last(30) }, { label: t('Ultimi 90 giorni'), value: last(90) }],
    all: [],
  }[draft.mode];

  let chooser: ReactNode;
  switch (draft.mode) {
    case 'day':
    case 'week':
    case 'range': {
      const band = rangeStart ? { from: rangeStart, to: rangeStart } : draft.mode === 'day' ? undefined : current ?? undefined;
      chooser = (
        <CalendarGrid key={draft.mode} fixed value={draft.mode === 'range' ? draft.range.from : draft.anchor} highlight={band} showSelection={draft.mode === 'day'}
          style={styles.box}
          onChange={date => {
            if (draft.mode === 'day') return pick({ ...draft, anchor: date });
            if (draft.mode === 'week') return pick({ ...draft, anchor: date });
            haptic.select();
            if (!rangeStart) { setRangeStart(date); return; }
            const from = date < rangeStart ? date : rangeStart;
            const to = date < rangeStart ? rangeStart : date;
            setRangeStart(undefined);
            pick({ ...draft, anchor: from, range: { from, to } });
          }} />
      );
      break;
    }
    case 'month':
      chooser = (
        <View style={[styles.box, styles.gridBox]}>
          <GridHeader title={String(year)} previous={t('Anno precedente')} next={t('Anno successivo')}
            onPrevious={year > earliest ? () => setYear(year - 1) : undefined} onNext={year < thisYear + 1 ? () => setYear(year + 1) : undefined} />
          <View style={styles.cells}>
            {Array.from({ length: 12 }, (_, index) => {
              const key = `${year}-${String(index + 1).padStart(2, '0')}`;
              return (
                <Cell key={key} label={monthLabel(key, language, false).slice(0, 3)} accessibilityLabel={monthLabel(key, language, true)}
                  selected={draft.mode === 'month' && draft.anchor.slice(0, 7) === key} marked={today.slice(0, 7) === key} muted={key > today.slice(0, 7)}
                  onPress={() => pick({ ...draft, anchor: `${key}-01` })} />
              );
            })}
          </View>
        </View>
      );
      break;
    case 'year': {
      const years = Array.from({ length: yearPage }, (_, index) => yearsEnd - yearPage + 1 + index);
      chooser = (
        <View style={[styles.box, styles.gridBox]}>
          <GridHeader title={`${years[0]} - ${years[years.length - 1]}`} previous={t('Anni precedenti')} next={t('Anni successivi')}
            onPrevious={years[0] > earliest ? () => setYearsEnd(yearsEnd - yearPage) : undefined}
            onNext={yearsEnd < thisYear + 1 ? () => setYearsEnd(yearsEnd + yearPage) : undefined} />
          <View style={styles.cells}>
            {years.map(item => (
              <Cell key={item} label={String(item)} selected={draft.anchor.startsWith(String(item))} marked={item === thisYear}
                muted={item > thisYear} disabled={item < earliest} onPress={() => pick({ ...draft, anchor: `${item}-01-01` })} />
            ))}
          </View>
        </View>
      );
      break;
    }
    default:
      chooser = (
        <View style={[styles.box, styles.allBox]}>
          <IconBadge icon="list" tint={color.accent} size={52} />
          <Text style={[type.heading, { textAlign: 'center' }]}>{t('Tutti i movimenti')}</Text>
          <Text style={[type.caption, { textAlign: 'center', maxWidth: 260 }]}>{t('Dal primo movimento registrato fino a oggi.')}</Text>
        </View>
      );
  }

  return (
    <>
      <View style={styles.shortcuts}>
        {shortcuts.map(item => {
          const selected = !rangeStart && same(item.value);
          return (
            <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={item.label} {...selectedProps(selected)}
              onPress={() => { setRangeStart(undefined); pick(item.value); }}
              style={({ hovered, pressed }) => [styles.shortcut, (hovered || pressed) && styles.shortcutHover, selected && styles.shortcutSelected]}>
              <Text numberOfLines={1} style={[styles.shortcutText, selected && { color: color.onSelected }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {chooser}
    </>
  );
}

function GridHeader({ title, previous, next, onPrevious, onNext }: {
  title: string; previous: string; next: string; onPrevious?: () => void; onNext?: () => void;
}) {
  return (
    <View style={styles.gridHeader}>
      <Pressable accessibilityRole="button" accessibilityLabel={previous} accessibilityState={{ disabled: !onPrevious }} disabled={!onPrevious}
        onPress={onPrevious} hitSlop={4} style={[styles.nav, !onPrevious && { opacity: 0.35 }]}>
        <Icon name="back" size={16} tint={color.text} />
      </Pressable>
      <Text style={styles.gridTitle}>{title}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={next} accessibilityState={{ disabled: !onNext }} disabled={!onNext}
        onPress={onNext} hitSlop={4} style={[styles.nav, !onNext && { opacity: 0.35 }]}>
        <Icon name="forward" size={16} tint={color.text} />
      </Pressable>
    </View>
  );
}

function Cell({ label, accessibilityLabel, selected, marked, muted, disabled, onPress }: {
  label: string;
  accessibilityLabel?: string;
  selected: boolean;
  marked: boolean;
  muted?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <View style={styles.cellSlot}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} {...selectedProps(!!selected)} disabled={disabled} onPress={onPress}
        style={({ hovered, pressed }) => [styles.cell, (hovered || pressed) && !selected && styles.cellHover, marked && styles.cellMarked,
          selected && styles.cellSelected, disabled && { opacity: 0.3 }]}>
        <Text style={[styles.cellText, muted && { color: color.textSecondary }, selected && { color: color.onAccent, fontFamily: font.semibold }]}>{label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  control: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1, minWidth: 0 },
  card: { height: 40, borderRadius: radius.pill, paddingHorizontal: 14, backgroundColor: color.surfaceRaised, flexDirection: 'row',
    alignItems: 'center', gap: 8, borderWidth: 1, borderColor: color.border, flexShrink: 1, minWidth: 0 },
  cardLarge: { height: 48, paddingHorizontal: 18, gap: 10, backgroundColor: color.surface, boxShadow: elevation.card },
  phoneTitle: { height: 'auto', minHeight: 48, paddingHorizontal: space.sm, paddingVertical: space.xs, gap: space.xs },
  cardHover: { backgroundColor: color.surfacePressed, borderColor: color.borderStrong },
  cardText: { flexShrink: 1, fontFamily: font.semibold, fontSize: 14, color: color.text },
  cardTextLarge: { fontSize: 19, letterSpacing: -0.3 },
  flipped: { transform: [{ rotate: '180deg' }] },
  stepper: { height: 40, flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill, backgroundColor: color.surfaceRaised,
    borderWidth: 1, borderColor: color.border, overflow: 'hidden' },
  stepperLarge: { height: 48, backgroundColor: color.surface, boxShadow: elevation.card },
  step: { width: 40, height: '100%', alignItems: 'center', justifyContent: 'center' },
  stepLarge: { width: 46 },
  stepHover: { backgroundColor: color.surfacePressed },
  stepDivider: { width: 1, height: '56%', backgroundColor: color.border },
  popover: { position: 'absolute', width: panelWidth, backgroundColor: color.sheet, borderRadius: radius.dialog, borderWidth: 1, borderColor: color.borderStrong,
    padding: 14, gap: 12, boxShadow: elevation.float },
  tip: { position: 'absolute', top: -7, width: 13, height: 13, backgroundColor: color.sheet, borderLeftWidth: 1, borderTopWidth: 1,
    borderColor: color.borderStrong, transform: [{ rotate: '45deg' }] },
  window: { position: 'relative', alignSelf: 'center' },
  sheet: { backgroundColor: color.sheet, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderTopWidth: 1,
    borderColor: color.border, paddingHorizontal: space.lg, paddingTop: 8, gap: 12 },
  grab: { width: 38, height: 5, borderRadius: 3, backgroundColor: color.surfacePressed, alignSelf: 'center', marginBottom: 2 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32, paddingHorizontal: 2 },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  // One row of six on desktop, two rows of three on phones: the names are never cut.
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 3, borderRadius: 20, backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  mode: { flexGrow: 1, flexBasis: 0, minHeight: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  modePhone: { flexBasis: '31%' },
  modeHover: { backgroundColor: color.surfacePressed },
  modeSelected: { backgroundColor: color.surfacePressed, boxShadow: elevation.card },
  modeText: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, minHeight: 34 },
  shortcut: { minHeight: 34, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: color.surfaceRaised,
    borderWidth: 1, borderColor: color.border },
  shortcutHover: { backgroundColor: color.surfacePressed },
  shortcutSelected: { backgroundColor: color.selected, borderColor: color.selected },
  shortcutText: { fontFamily: font.semibold, fontSize: 13, color: color.text },
  box: { height: boxHeight, paddingVertical: 12, paddingHorizontal: 10, borderRadius: 22, backgroundColor: color.surfaceInset, borderWidth: 1,
    borderColor: color.border, gap: 6 },
  gridBox: { justifyContent: 'flex-start' },
  allBox: { alignItems: 'center', justifyContent: 'center', gap: space.sm },
  gridHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2, paddingBottom: 6 },
  gridTitle: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, color: color.text, fontVariant: ['tabular-nums'] },
  nav: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  cells: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'stretch' },
  cellSlot: { width: '33.33%', height: '25%', padding: 4 },
  cell: { flex: 1, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center' },
  cellHover: { backgroundColor: color.surfaceRaised },
  cellMarked: { borderWidth: 1.5, borderColor: color.accent },
  cellSelected: { backgroundColor: color.accent, borderColor: color.accent },
  cellText: { fontFamily: font.medium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'] },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: 4 },
  footerPhone: { flexDirection: 'column', alignItems: 'stretch' },
  footerCopy: { flex: 1, minWidth: 0, gap: 1, paddingHorizontal: 2 },
  footerLabel: { fontFamily: font.semibold, fontSize: 15, color: color.text },
});

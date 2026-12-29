import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { useLanguage } from '@/i18n/use-language';

import { selectedProps } from './a11y';
import { Chip } from './components';
import { dayLabel, monthLabel, shiftDay, shiftMonth, shortDayLabel } from './format';
import { Icon } from './icon';
import { color, font, radius, withAlpha } from './theme';

function localToday() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Month grid starting on Monday. Dates are YYYY-MM-DD strings. */
export function CalendarGrid({ value, onChange, min, max, occurrenceCounts, showSelection = true, twoWeeks = false, highlight, fixed = false, style }: {
  value: string;
  /** Days shaded as one band (a week or a custom range); its ends get the accent circle. */
  highlight?: { from: string; to: string };
  onChange: (date: string) => void;
  min?: string;
  max?: string;
  occurrenceCounts?: ReadonlyMap<string, number>;
  showSelection?: boolean;
  /** Show only the two weeks that start on the Monday of the week of `min`, with no month navigation. */
  twoWeeks?: boolean;
  /** Always six rows of slightly smaller days: the box keeps one height whatever the month (period panel). */
  fixed?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { t, language } = useLanguage();
  const targetMonth = (highlight?.from ?? value).slice(0, 7);
  const [month, setMonth] = useState(targetMonth);
  useEffect(() => {
    if (/^\d{4}-\d{2}$/.test(targetMonth)) setMonth(targetMonth);
  }, [targetMonth]);
  const first = new Date(`${month}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const days = end.getUTCDate();
  const cells: (string | null)[] = [...Array(offset).fill(null)];
  for (let day = 1; day <= days; day++) cells.push(`${month}-${String(day).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  if (fixed) while (cells.length < 42) cells.push(null);
  if (twoWeeks) {
    const start = new Date(`${min ?? value}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    cells.length = 0;
    for (let day = 0; day < 14; day++) {
      cells.push(new Date(start.getTime() + day * 86_400_000).toISOString().slice(0, 10));
    }
  }
  const today = localToday();
  const firstMonth = occurrenceCounts && min?.slice(0, 7);
  const lastMonth = occurrenceCounts && max?.slice(0, 7);
  const previousDisabled = Boolean(firstMonth && month <= firstMonth);
  const nextDisabled = Boolean(lastMonth && month >= lastMonth);
  const weekdays = language === 'it' ? ['L', 'M', 'M', 'G', 'V', 'S', 'D'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return (
    <View style={[styles.calendar, style]}>
      {!twoWeeks && <View style={styles.calendarHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Mese precedente')} hitSlop={4}
          disabled={previousDisabled} onPress={() => setMonth(shiftMonth(month, -1))} style={styles.nav}>
          <Icon name="back" size={16} tint={previousDisabled ? color.textMuted : color.text} />
        </Pressable>
        <Text style={styles.calendarTitle}>{monthLabel(month, language)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Mese successivo')} hitSlop={8}
          disabled={nextDisabled} onPress={() => setMonth(shiftMonth(month, 1))} style={styles.nav}>
          <Icon name="forward" size={16} tint={nextDisabled ? color.textMuted : color.text} />
        </Pressable>
      </View>}
      <View style={styles.week}>
        {weekdays.map((day, index) => <Text key={index} style={styles.weekday}>{day}</Text>)}
      </View>
      <View style={styles.grid}>
        {cells.map((date, index) => {
          if (!date) return <View key={`empty-${index}`} style={[styles.cell, fixed && styles.cellFixed]} />;
          const inBand = !!highlight && date >= highlight.from && date <= highlight.to;
          const selected = highlight ? date === highlight.from || date === highlight.to : showSelection && date === value;
          const column = index % 7;
          const disabled = Boolean((min && date < min) || (max && date > max));
          const count = occurrenceCounts?.get(date) ?? 0;
          const label = dayLabel(date, language);
          return (
            <Pressable key={date} accessibilityRole="button"
              accessibilityLabel={count ? t(count === 1 ? '{0}, {1} scadenza' : '{0}, {1} scadenze', label, count) : label}
              {...selectedProps(selected)}
              disabled={disabled} onPress={() => onChange(date)} style={[styles.cell, fixed && styles.cellFixed]}>
              {inBand && highlight!.from !== highlight!.to && (
                <View pointerEvents="none" style={[styles.band,
                  (date === highlight!.from || column === 0) && styles.bandStart,
                  (date === highlight!.to || column === 6) && styles.bandEnd,
                  date === highlight!.from && { left: '50%' }, date === highlight!.to && { right: '50%' }]} />
              )}
              <View style={[styles.day, fixed && styles.dayFixed, date === today && styles.today, selected && styles.selected]}>
                <Text style={[styles.dayText, date > today && { color: color.textSecondary }, disabled && { color: color.textMuted }, selected && { color: color.onAccent, fontFamily: font.semibold }]}>{Number(date.slice(8))}</Text>
                {count > 0 && <View style={[styles.marker, selected && styles.selectedMarker]} />}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Today / yesterday chips plus a button that opens the month calendar. */
export function DatePicker({ value, onChange, min, max, label: fieldLabel }: { value: string; onChange: (date: string) => void; min?: string; max?: string; label?: string }) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const today = localToday();
  const yesterday = shiftDay(today, -1);
  let label = value || fieldLabel || t('Scegli data');
  try {
    if (value) label = shortDayLabel(value, language, today.slice(0, 4));
  } catch {
    // Keep the raw value while it is incomplete.
  }
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.row}>
        {(!min || today >= min) && (!max || today <= max) && <Chip label={t('Oggi')} selected={value === today} onPress={() => { onChange(today); setOpen(false); }} />}
        {(!min || yesterday >= min) && (!max || yesterday <= max) && <Chip label={t('Ieri')} selected={value === yesterday} onPress={() => { onChange(yesterday); setOpen(false); }} />}
        <Pressable accessibilityRole="button" accessibilityLabel={fieldLabel ?? t('Scegli data')} accessibilityHint={value ? dayLabel(value, language) : label} aria-expanded={open}
          onPress={() => setOpen(!open)} style={[styles.dateButton, open && { borderColor: color.textSecondary }]}>
          <Icon name="calendar" size={15} tint={color.textSecondary} />
          <Text style={styles.dateText} numberOfLines={1}>{label}</Text>
          <Icon name={open ? 'close' : 'chevronDown'} size={14} tint={color.textSecondary} />
        </Pressable>
      </View>
      {open && <CalendarGrid value={value || today} min={min} max={max} onChange={date => { onChange(date); setOpen(false); }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  dateButton: { flex: 1, minWidth: 140, minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14,
    borderRadius: radius.pill, backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  dateText: { flex: 1, fontFamily: font.semibold, fontSize: 14, color: color.text },
  calendar: { paddingVertical: 14, paddingHorizontal: 10, borderRadius: 22, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border, gap: 6 },
  calendarHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2, paddingBottom: 6 },
  calendarTitle: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, color: color.text },
  nav: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', fontFamily: font.semibold, fontSize: 12, lineHeight: 16, paddingBottom: 4, color: color.textSecondary },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 46, alignItems: 'center', justifyContent: 'center' },
  day: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  cellFixed: { height: 40 },
  dayFixed: { width: 36, height: 36, borderRadius: 18 },
  today: { borderWidth: 1.5, borderColor: color.accent },
  selected: { backgroundColor: color.accent, borderColor: color.accent },
  band: { position: 'absolute', left: 0, right: 0, top: 2, bottom: 2, backgroundColor: withAlpha(color.accent, 0.18) },
  bandStart: { borderTopLeftRadius: 21, borderBottomLeftRadius: 21 },
  bandEnd: { borderTopRightRadius: 21, borderBottomRightRadius: 21 },
  dayText: { fontFamily: font.medium, fontSize: 16, lineHeight: 20, color: color.text, fontVariant: ['tabular-nums'] },
  marker: { position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: color.orange },
  selectedMarker: { backgroundColor: color.onAccent },
});

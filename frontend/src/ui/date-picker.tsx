import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';

import { Chip } from './components';
import { dayLabel, monthLabel, shiftDay, shiftMonth } from './format';
import { Icon } from './icon';
import { color, font } from './theme';

function localToday() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Month grid starting on Monday. Dates are YYYY-MM-DD strings. */
export function CalendarGrid({ value, onChange, min, max }: { value: string; onChange: (date: string) => void; min?: string; max?: string }) {
  const { t, language } = useLanguage();
  const [month, setMonth] = useState(value.slice(0, 7));
  const first = new Date(`${month}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(offset).fill(null)];
  for (let day = 1; day <= days; day++) cells.push(`${month}-${String(day).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  const today = localToday();
  const weekdays = language === 'it' ? ['L', 'M', 'M', 'G', 'V', 'S', 'D'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return (
    <View style={styles.calendar}>
      <View style={styles.calendarHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Mese precedente')} hitSlop={8} onPress={() => setMonth(shiftMonth(month, -1))} style={styles.nav}>
          <Icon name="back" size={16} tint={color.text} />
        </Pressable>
        <Text style={styles.calendarTitle}>{monthLabel(month, language)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Mese successivo')} hitSlop={8} onPress={() => setMonth(shiftMonth(month, 1))} style={styles.nav}>
          <Icon name="forward" size={16} tint={color.text} />
        </Pressable>
      </View>
      <View style={styles.week}>
        {weekdays.map((day, index) => <Text key={index} style={styles.weekday}>{day}</Text>)}
      </View>
      <View style={styles.grid}>
        {cells.map((date, index) => {
          if (!date) return <View key={`empty-${index}`} style={styles.cell} />;
          const selected = date === value;
          const disabled = Boolean((min && date < min) || (max && date > max));
          return (
            <Pressable key={date} accessibilityRole="button" accessibilityLabel={dayLabel(date, language)} aria-selected={selected}
              disabled={disabled} onPress={() => onChange(date)} style={styles.cell}>
              <View style={[styles.day, date === today && styles.today, selected && styles.selected]}>
                <Text style={[styles.dayText, disabled && { color: color.textMuted }, selected && { color: color.black }]}>{Number(date.slice(8))}</Text>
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
    if (value) label = dayLabel(value, language);
  } catch {
    // Keep the raw value while it is incomplete.
  }
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.row}>
        {(!min || today >= min) && (!max || today <= max) && <Chip label={t('Oggi')} selected={value === today} onPress={() => { onChange(today); setOpen(false); }} />}
        {(!min || yesterday >= min) && (!max || yesterday <= max) && <Chip label={t('Ieri')} selected={value === yesterday} onPress={() => { onChange(yesterday); setOpen(false); }} />}
        <Pressable accessibilityRole="button" accessibilityLabel={fieldLabel ?? t('Scegli data')} accessibilityHint={label} aria-expanded={open}
          onPress={() => setOpen(!open)} style={[styles.dateButton, open && { borderColor: color.textSecondary }]}>
          <Icon name="calendar" size={15} tint={color.textSecondary} />
          <Text style={styles.dateText} numberOfLines={1}>{label}</Text>
          <Icon name={open ? 'close' : 'forward'} size={14} tint={color.textSecondary} />
        </Pressable>
      </View>
      {open && <CalendarGrid value={value || today} min={min} max={max} onChange={date => { onChange(date); setOpen(false); }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  dateButton: { flex: 1, minWidth: 170, minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12,
    borderRadius: 17, backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  dateText: { flex: 1, fontFamily: font.medium, fontSize: 13, color: color.text },
  calendar: { padding: 12, borderRadius: 18, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border, gap: 8 },
  calendarHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calendarTitle: { fontFamily: font.semibold, fontSize: 15, color: color.text },
  nav: { width: 32, height: 32, borderRadius: 10, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', fontFamily: font.medium, fontSize: 11, color: color.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center' },
  day: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1, borderColor: color.textSecondary },
  selected: { backgroundColor: color.white, borderColor: color.white },
  dayText: { fontFamily: font.medium, fontSize: 14, color: color.text },
});

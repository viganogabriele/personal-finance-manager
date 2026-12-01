import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { Link } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calendarOccurrences, dayOffset, projectBalance } from '@/domain/ledger/forecast';
import type { Recurrence, Scenario } from '@/domain/ledger/forecast';
import { parseMoney } from '@/domain/ledger/money';
import { controls, LedgerAction } from '@/features/local-ledger/ledger-controls';

const start = parseAccountingDate('2026-11-30');
const end = dayOffset(start, 29);
const opening = parseMoney('530', 'EUR');
const schedule: Recurrence[] = [
  { id: 'bills', account_id: 'demo', name: 'Bollette', kind: 'expense', frequency: 'once',
    starts_on: dayOffset(start, 2), amount_minor: 42000, estimated: 0 },
  { id: 'salary', account_id: 'demo', name: 'Stipendio', kind: 'income', frequency: 'once',
    starts_on: dayOffset(start, 5), amount_minor: 220000, estimated: 0 },
];
const occurrences = calendarOccurrences(schedule, [], start, end);
const extra: Scenario = { kind: 'add', accountId: 'demo', date: dayOffset(start, 4), amountMinor: 18000 };

export default function DemoScreen() {
  const { t, formatDelta, dateFormat } = useLedgerPresentation();
  const [scenario, setScenario] = useState(false);
  const projection = projectBalance('demo', opening, occurrences, start, end, scenario ? extra : undefined);

  return (
    <SafeAreaView style={controls.screen}>
      <ScrollView contentContainerStyle={controls.content}>
        <Link href="/" style={controls.link}>{t('‹ Oggi')}</Link>
        <Text accessibilityRole="header" style={controls.title}>{t('Demo Quadra')}</Text>
        <Text style={controls.body}>{t('Esplora una previsione con dati di esempio. Il tuo archivio resta intatto.')}</Text>
        <View style={controls.card}>
          <Text accessibilityRole="header" style={controls.heading}>{t('Minimo a 30 giorni')}</Text>
          <Text accessibilityLiveRegion="polite" style={controls.title}>{formatDelta(projection.min)}</Text>
          <Text style={controls.secondary}>{t('Saldo di partenza')} {formatDelta(opening)}</Text>
          <LedgerAction label={scenario ? t('Chiudi scenario demo') : t('Simula una spesa di 180 €')}
            primary onPress={() => setScenario(current => !current)} />
        </View>
        {projection.days.map(day => <View style={controls.card} key={day.date}>
          <Text accessibilityRole="header" style={controls.heading}>
            {dateFormat.format(new Date(`${day.date}T00:00:00Z`))} · {formatDelta(day.closing)}
          </Text>
          {day.changes.map(change => <Text style={controls.body} key={change.id}>
            {t(change.label)} · {formatDelta({ minorUnits: change.delta, currency: opening.currency })}
          </Text>)}
        </View>)}
        <Link href="/movement" style={controls.link}>{t('Inizia con un movimento')}</Link>
        <Link href="/import" style={controls.link}>{t('Importa storico da 1Money')}</Link>
      </ScrollView>
    </SafeAreaView>
  );
}

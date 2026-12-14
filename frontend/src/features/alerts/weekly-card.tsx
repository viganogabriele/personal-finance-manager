import type { Href } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { categoryLook } from '@/features/categories/appearance';
import { occurrenceHref } from '@/features/commitments/upcoming';
import { primaryCurrency } from '@/features/insights/summary';
import { weekStart, weeklySummary } from '@/features/insights/weekly';
import type { Alert } from '@/features/insights/weekly';
import { today as todayText } from '@/features/local-ledger/presentation';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Amount, Card, CardHeader, IconButton, ListRow } from '@/ui/components';
import { formatAmount } from '@/ui/format';
import type { IconName } from '@/ui/icon';
import { color, space, type } from '@/ui/theme';

import { dismissWeek, useAlertSettings } from './settings';
import { alertText } from './text';

const alertIcons: Record<Alert['type'], { icon: IconName; tint: string }> = {
  budget: { icon: 'target', tint: color.warning },
  unusual: { icon: 'expense', tint: color.negative },
  low_balance: { icon: 'balance', tint: color.negative },
  refund_waiting: { icon: 'people', tint: color.warning },
};

/**
 * P7-05 · "La tua settimana" on Home: the last 7 days against the usual week, the category that grew most, budgets at
 * risk, what is due in the next 7 days, refunds awaited for over a month and the other alerts that are on. Every row
 * opens its screen. Closed, the card comes back the next week. On the Web these are the alerts (no notifications).
 */
export function WeeklyCard({ snapshot }: { snapshot: LedgerSnapshot }) {
  const { t, language } = useLanguage();
  const settings = useAlertSettings();
  const now = todayText();
  const currency = primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency);
  const summary = useMemo(() => weeklySummary({
    accounts: snapshot.accounts, movements: snapshot.entries.map(entry => entry.movement), reimbursements: snapshot.reimbursements,
    budgets: snapshot.budgets, recurrences: snapshot.recurrences, occurrenceExceptions: snapshot.occurrenceExceptions,
    today: parseAccountingDate(now), currency,
  }), [snapshot, now, currency]);
  const week = weekStart(parseAccountingDate(now));
  if (settings.dismissedWeek === week) return null;
  const hasHistory = snapshot.entries.some(entry => entry.movement.type === 'expense');
  if (!hasHistory) return null;

  const categories = new Map(snapshot.categories.map(category => [category.id, category]));
  const context = {
    t, language, amounts: true, short: true,
    categoryName: (id: string | null) => (id ? categories.get(id)?.name ?? '?' : t('Senza categoria')),
    accountName: (id: string) => snapshot.accounts.find(item => item.id === id)?.name ?? '?',
    personName: (id: string) => snapshot.reimbursements.people.find(item => item.id === id)?.name ?? '?',
  };
  const money = (minorUnits: bigint) => ({ currency, minorUnits });
  const percent = summary.change === undefined ? undefined : Math.round(summary.change * 100);

  const alerts = summary.alerts.filter(alert => settings.types[alert.type]);
  const refunds = alerts.filter((alert): alert is Extract<Alert, { type: 'refund_waiting' }> => alert.type === 'refund_waiting');
  const others = alerts.filter(alert => alert.type !== 'refund_waiting');
  const refundTotal = refunds.filter(alert => alert.currency === currency).reduce((sum, alert) => sum + alert.remaining, 0n);
  // What leaves the accounts in the next days (incomes are not "due").
  const due = summary.upcoming.items.filter(item => item.occurrence.rule.kind === 'expense');
  const dueOut = summary.upcoming.outgoing.get(currency) ?? 0;
  const grown = summary.grown;
  const grownLook = grown && categoryLook(grown.categoryId ? categories.get(grown.categoryId) : undefined, 'expense');

  return (
    <Card>
      <CardHeader icon="flow" title={t('La tua settimana')}
        right={<IconButton icon="close" label={t('Chiudi fino alla prossima settimana')} onPress={() => dismissWeek(week)} />} />
      <View style={styles.flush}>
        <ListRow flat icon="expense" tint={color.negative} title={t('Speso negli ultimi 7 giorni')}
          subtitle={summary.average > 0n
            ? t('Di solito {0}', formatAmount(money(summary.average), language)) + (percent ? ` · ${percent > 0 ? '+' : '−'}${Math.abs(percent)} %` : '')
            : t('Nelle 8 settimane prima non c’erano spese')}
          right={<Amount value={money(summary.spent > 0n ? -summary.spent : 0n)} signed tone="negative" />}
          href={{ pathname: '/movements', params: { kind: 'expense', period: `${summary.from}..${summary.to}`, currency, basis: 'personal' } } as Href} />
        {grown && grownLook && (
          <ListRow flat icon={grownLook.icon} tint={grownLook.color} title={t('{0} cresce di più', context.categoryName(grown.categoryId))}
            subtitle={t('{0}, di solito {1}', formatAmount(money(grown.current), language), formatAmount(money(grown.usual), language))}
            href={{ pathname: '/movements', params: { kind: 'expense', period: `${summary.from}..${summary.to}`, category: grown.categoryId ?? 'none', basis: 'personal' } } as Href} />
        )}
        {others.map(alert => {
          const text = alertText(alert, context);
          const tint = alert.type === 'budget' && alert.level === 100 ? color.negative : alertIcons[alert.type].tint;
          return <ListRow key={alert.key} flat icon={alertIcons[alert.type].icon} tint={tint} title={text.title} subtitle={text.body}
            href={text.href as Href} />;
        })}
        {due.length > 0 && (
          <ListRow flat icon="calendar" tint={color.accent} title={t('Scadenze in 7 giorni')}
            subtitle={due.length === 1 ? `${due[0]!.occurrence.rule.name}` : t('{0} scadenze', String(due.length))}
            right={dueOut ? <Amount value={{ currency, minorUnits: -dueOut }} signed /> : undefined}
            href={(due.length === 1 ? occurrenceHref(due[0]!) : '/forecast') as Href} />
        )}
        {refunds.length > 0 && (
          <ListRow flat icon="people" tint={color.warning}
            title={refunds.length === 1 ? t('1 rimborso atteso da più di 30 giorni') : t('{0} rimborsi attesi da più di 30 giorni', String(refunds.length))}
            subtitle={refunds.length === 1 ? alertText(refunds[0]!, context).body : refunds.map(alert => context.personName(alert.personId)).filter((name, index, all) => all.indexOf(name) === index).join(', ')}
            right={refundTotal > 0n ? <Amount value={money(refundTotal)} /> : undefined}
            href={(refunds.length === 1 ? alertText(refunds[0]!, context).href : '/reimbursements') as Href} />
        )}
      </View>
      <Text style={type.caption}>{t('Conta solo la tua parte delle spese. Gli avvisi si scelgono in Impostazioni.')}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  flush: { marginHorizontal: -10 },
});

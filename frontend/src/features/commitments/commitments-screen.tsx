import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { dayOffset } from '@/domain/ledger/forecast';
import type { Recurrence } from '@/domain/ledger/forecast';
import { parseCurrencyCode } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { categoryAppearance } from '@/features/categories/appearance';
import { lookups, movementVisual } from '@/features/insights/rows';
import { primaryCurrency } from '@/features/insights/summary';
import { today } from '@/features/local-ledger/presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import {
  Amount, Button, Card, CardHeader, Columns, EmptyState, IconBadge, IconButton, KpiTile, PageHeader, PersonAvatar, Screen, useLayout,
} from '@/ui/components';
import { CalendarGrid } from '@/ui/date-picker';
import { formatAmount, shortDate } from '@/ui/format';
import type { IconName } from '@/ui/icon';
import { Icon } from '@/ui/icon';
import { color, radius, space, type as typography } from '@/ui/theme';

import { AwaitingAmount, CommitRow, GroupTitle, awaitingTint, sortedTotals } from './parts';
import { commitmentsSummary } from './summary';
import type { CurrencyTotals } from './summary';

const loansHref = { pathname: '/debts', params: { direction: 'receivable' } } as const;
const newLoanHref = { pathname: '/debts', params: { direction: 'receivable', new: '1' } } as const;
const newDebtHref = { pathname: '/debts', params: { new: '1' } } as const;
const newSubscriptionHref = { pathname: '/subscriptions', params: { new: '1' } } as const;
const newRecurrenceHref = { pathname: '/forecast', params: { new: '1' } } as const;
/** How many rows a section shows before "Tutto". */
const preview = 5;

/** Where money owed to you, money you lent, money you owe and recurring payments live. */
export default function CommitmentsScreen() {
  const { t } = useLanguage();
  const { state, retry } = useLocalSnapshot();
  if (state.status !== 'ready') {
    return (
      <Screen>
        <PageHeader title={t('Impegni')} />
        <Card>
          <EmptyState icon={state.status === 'error' ? 'close' : 'inbox'}
            title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
            action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} />
        </Card>
      </Screen>
    );
  }
  return <Commitments snapshot={state.snapshot} />;
}

type Snapshot = Extract<ReturnType<typeof useLocalSnapshot>['state'], { status: 'ready' }>['snapshot'];

function Commitments({ snapshot }: { snapshot: Snapshot }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const [calendarDay, setCalendarDay] = useState<string>();
  const day = today();
  const summary = useMemo(() => commitmentsSummary(snapshot, parseAccountingDate(day)), [snapshot, day]);
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const fallback: CurrencyCode = parseCurrencyCode(snapshot.preferences.primary_currency ?? primaryCurrency(snapshot.accounts));
  const money = (currency: CurrencyCode, minorUnits: number) => formatAmount({ currency, minorUnits }, language);

  const totals = (values: CurrencyTotals, awaiting = false) => (
    <View style={styles.totals}>
      {sortedTotals(values, fallback).map(([currency, minorUnits]) => (
        <Amount key={currency} value={{ currency, minorUnits }} size={22} style={awaiting && minorUnits ? { color: awaitingTint } : undefined} />
      ))}
    </View>
  );

  // Summary: the four figures, each opening its page. Money that has to come back is amber (AUDIT IMP-04).
  const tiles = (
    <View style={styles.tiles}>
      <KpiTile icon="arrowDown" tint={awaitingTint} label={t('Da ricevere')} href="/reimbursements">{totals(summary.receivableTotals, true)}</KpiTile>
      <KpiTile icon="people" tint={color.blue} label={t('Prestiti fatti')} href={loansHref}>{totals(summary.lentTotals, true)}</KpiTile>
      <KpiTile icon="bank" tint={color.negative} label={t('Da pagare')} href="/debts">{totals(summary.owedTotals)}</KpiTile>
      <KpiTile icon="repeat" tint={color.purple} label={t('Ricorrenti al mese')} href="/subscriptions">{totals(summary.monthlyTotals)}</KpiTile>
    </View>
  );

  const personHref = (id: string): Href => ({ pathname: '/person', params: { id } });
  const personFacts = (id: string) => {
    const shares = summary.receivable.filter(share => share.person.id === id).length;
    const loans = summary.lent.filter(loan => loan.person?.id === id).length;
    return [shares ? t(shares === 1 ? '1 spesa' : '{0} spese', shares) : '', loans ? t(loans === 1 ? '1 prestito' : '{0} prestiti', loans) : '']
      .filter(Boolean).join(' · ');
  };

  // People: a strip of cards on iPhone, a list card on desktop (AUDIT IMP-01). Amounts without "+", in amber (IMP-05).
  const peopleStrip = summary.peopleOwing.length > 0 && (
    <View style={{ gap: space.sm }}>
      <GroupTitle>{t('Persone')}</GroupTitle>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.people} style={styles.peopleBleed}>
        {summary.peopleOwing.map(({ person, totals: owing }) => (
          <Link key={person.id} href={personHref(person.id)} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={person.name} style={styles.person}>
              <PersonAvatar name={person.name} tint={personColor(person)} size={44} />
              <Text numberOfLines={1} style={typography.bodyStrong}>{person.name}</Text>
              {[...owing].map(([currency, units]) => (
                <Text key={currency} numberOfLines={1} style={[typography.caption, styles.personAmount]}>{money(currency, units)}</Text>
              ))}
            </Pressable>
          </Link>
        ))}
        <Link href="/people" asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={t('Nuova persona')} style={styles.personNew}>
            <View style={styles.personPlus}><Icon name="plus" size={20} tint={color.textSecondary} /></View>
            <Text numberOfLines={1} style={typography.caption}>{t('Nuova')}</Text>
          </Pressable>
        </Link>
      </ScrollView>
    </View>
  );
  const peopleCard = summary.peopleOwing.length > 0 && (
    <Card>
      <CardHeader icon="people" title={t('Persone')} right={<IconButton icon="plus" label={t('Nuova persona')} href="/people" />} />
      <View>
        {summary.peopleOwing.map(({ person, totals: owing }, index) => (
          <CommitRow key={person.id} first={index === 0} href={personHref(person.id)} title={person.name} subtitle={personFacts(person.id)}
            leading={<PersonAvatar name={person.name} tint={personColor(person)} size={38} />}
            right={[...owing].map(([currency, units]) => <AwaitingAmount key={currency} currency={currency} minorUnits={units} />)} />
        ))}
      </View>
    </Card>
  );

  const more = (count: number, href: Href) => count > preview
    ? <Button label={t('Mostra tutti ({0})', count)} variant="ghost" compact href={href} /> : null;

  const receivable = summary.receivable.length > 0 && (
    <Card>
      <CardHeader icon="arrowDown" title={t('Da ricevere')} action={t('Tutto')} href="/reimbursements" />
      <View>
        {summary.receivable.slice(0, preview).map((share, index) => {
          const visual = movementVisual(share.expense, lookup, t);
          const partial = share.received > 0;
          return (
            <CommitRow key={share.id} first={index === 0} href={personHref(share.person.id)} title={visual.title}
              leading={<IconBadge icon={visual.icon} tint={visual.tint} />}
              subtitle={[share.person.name, shortDate(share.expense.date, language),
                partial ? t('restituiti {0} di {1}', money(share.currency, share.received), money(share.currency, share.total)) : undefined]
                .filter(Boolean).join(' · ')}
              progress={partial ? share.received / share.total : undefined}
              right={<AwaitingAmount currency={share.currency} minorUnits={share.remaining} />} />
          );
        })}
      </View>
      {more(summary.receivable.length, '/reimbursements')}
    </Card>
  );

  const loanCard = (kind: 'lent' | 'owed') => {
    const lent = kind === 'lent';
    const loans = lent ? summary.lent : summary.owed;
    if (!loans.length) return null;
    const href: Href = lent ? loansHref : '/debts';
    const tint = lent ? color.blue : color.negative;
    return (
      <Card>
        <CardHeader icon={lent ? 'people' : 'bank'} title={t(lent ? 'Prestiti fatti' : 'Da pagare')}
          right={<IconButton icon="plus" label={t(lent ? 'Nuovo prestito' : 'Nuovo debito')} href={lent ? newLoanHref : newDebtHref} />} />
        <View>
          {loans.slice(0, preview).map((loan, index) => {
            const settled = loan.original - loan.remaining;
            const who = loan.person?.name;
            return (
              <CommitRow key={loan.account.id} first={index === 0} title={lent && who ? who : loan.account.name}
                href={{ pathname: '/debts', params: { ...(lent ? { direction: 'receivable' } : {}), id: loan.account.id } }}
                leading={lent && loan.person
                  ? <PersonAvatar name={loan.person.name} tint={personColor(loan.person)} size={38} />
                  : <IconBadge icon={lent ? 'people' : 'bank'} tint={tint} />}
                subtitle={settled > 0 ? t(lent ? 'restituiti {0} di {1}' : 'pagati {0} di {1}', money(loan.currency, settled), money(loan.currency, loan.original))
                  : [lent && who ? loan.account.name : who, t('{0} all’inizio', money(loan.currency, loan.original))].filter(Boolean).join(' · ')}
                progress={settled > 0 ? settled / loan.original : undefined} progressTint={lent ? color.positive : color.blue}
                right={lent ? <AwaitingAmount currency={loan.currency} minorUnits={loan.remaining} />
                  : <Amount value={{ currency: loan.currency, minorUnits: loan.remaining }} size={16} />} />
            );
          })}
        </View>
        {more(loans.length, href)}
      </Card>
    );
  };

  const everyLabel = (rule: Recurrence) => t(rule.subscription_months === 12 || rule.cadence === 'yearly' ? 'ogni anno'
    : rule.cadence === 'weekly' ? 'ogni settimana' : rule.cadence === 'quarterly' ? 'ogni trimestre' : 'ogni mese');
  const recurring = summary.recurring.length > 0 && (
    <Card>
      <CardHeader icon="repeat" title={t('Ricorrenti')} right={<IconButton icon="plus" label={t('Nuovo abbonamento')} href={newSubscriptionHref} />} />
      <View>
        {summary.recurring.map((item, index) => {
          const look = categoryAppearance(item.rule.name);
          const perPayment = item.rule.subscription_months !== 1 && item.monthly !== item.rule.amount_minor;
          const href: Href = item.rule.subscription_months ? { pathname: '/subscriptions', params: { id: item.rule.id } }
            : { pathname: '/forecast', params: { account: item.account.id, from: item.next?.date ?? day } };
          return (
            <CommitRow key={item.rule.id} first={index === 0} href={href} title={item.rule.name}
              leading={<IconBadge icon={look.icon as IconName} tint={look.color} />}
              subtitle={[item.next ? shortDate(item.next.date, language) : undefined,
                perPayment ? `${money(item.currency, item.rule.amount_minor)} ${everyLabel(item.rule)}` : everyLabel(item.rule),
                item.account.name].filter(Boolean).join(' · ')}
              right={<Amount value={{ currency: item.currency, minorUnits: item.monthly }} size={16} />}
              rightSub={perPayment ? t('al mese') : undefined} />
          );
        })}
      </View>
    </Card>
  );

  const accountById = new Map(summary.recurring.map(item => [item.account.id, item.account]));
  const counts = new Map<string, number>();
  for (const item of summary.calendar) counts.set(item.date, (counts.get(item.date) ?? 0) + 1);
  const dayItems = calendarDay ? summary.calendar.filter(item => item.date === calendarDay) : [];
  const fortnight = desktop && summary.recurring.length > 0 && (
    <Card>
      <CardHeader icon="calendar" title={t('Prossime due settimane')} />
      <CalendarGrid twoWeeks value={calendarDay ?? day} min={day} max={dayOffset(parseAccountingDate(day), 13)}
        occurrenceCounts={counts} showSelection={Boolean(calendarDay)}
        onChange={date => setCalendarDay(calendarDay === date ? undefined : date)} />
      {!calendarDay ? <Text style={typography.caption}>{t(summary.calendar.length ? 'Tocca un giorno con il punto per vedere cosa scade.' : 'Nessuna scadenza in questo periodo.')}</Text> : dayItems.length === 0 ? <Text style={typography.caption}>{t('Nessuna scadenza in questo periodo.')}</Text> : (
        <View>
          {dayItems.map((item, index) => {
            const account = accountById.get(item.rule.account_id);
            const look = categoryAppearance(item.rule.name);
            return (
              <CommitRow key={item.id} first={index === 0} title={item.rule.name} subtitle={shortDate(item.date, language)}
                leading={<IconBadge icon={look.icon as IconName} tint={look.color} />}
                right={account && <Amount value={{ currency: account.currency, minorUnits: item.amountMinor }} size={16} />} />
            );
          })}
        </View>
      )}
    </Card>
  );

  // What can still be added: the same rows in the empty page and under the lists, one style for every kind (AUDIT IMP-02, IMP-03).
  const starters: { key: string; icon: IconName; tint: string; title: string; body: string; href: Href; shown: boolean }[] = [
    { key: 'split', icon: 'arrowDown', tint: awaitingTint, title: t('Spesa divisa'), href: '/movement', shown: summary.receivable.length === 0,
      body: t('Hai pagato anche per altri? Nella spesa scegli «Dividi»: qui vedi chi deve restituirti la sua parte.') },
    { key: 'loan', icon: 'people', tint: color.blue, title: t('Nuovo prestito'), href: newLoanHref, shown: summary.lent.length === 0,
      body: t('Soldi che hai prestato a qualcuno e che devono tornare.') },
    { key: 'debt', icon: 'bank', tint: color.negative, title: t('Nuovo debito'), href: newDebtHref, shown: summary.owed.length === 0,
      body: t('Un mutuo, un finanziamento o soldi che devi a qualcuno.') },
    { key: 'subscription', icon: 'subscription', tint: color.purple, title: t('Nuovo abbonamento'), href: newSubscriptionHref,
      shown: summary.recurring.length === 0, body: t('Musica, palestra, telefono: Quadra ti avvisa prima del rinnovo.') },
    { key: 'recurrence', icon: 'repeat', tint: color.orange, title: t('Nuova ricorrenza'), href: newRecurrenceHref, shown: true,
      body: t('Affitto, bollette, stipendio: entrano nel calendario e nella previsione.') },
  ];
  const starterRows = (rows: typeof starters) => (
    <View>
      {rows.map((item, index) => (
        <CommitRow key={item.key} first={index === 0} href={item.href} title={item.title} subtitle={item.body}
          leading={<IconBadge icon={item.icon} tint={item.tint} />} />
      ))}
    </View>
  );
  const addCard = (
    <Card>
      <CardHeader icon="plus" title={t('Aggiungi')} />
      {starterRows(starters.filter(item => item.shown))}
    </Card>
  );

  if (summary.empty) {
    const intro = (
      <Card style={desktop && styles.fill}>
        <EmptyState icon="commitments" title={t('Niente in sospeso')}
          body={t('Qui trovi i soldi che devono tornare a te, quelli che devi tu e le spese che si ripetono.')} />
      </Card>
    );
    const choices = (
      <Card style={desktop && styles.fill}>
        <CardHeader icon="plus" title={t('Cosa vuoi tenere d’occhio?')} />
        {starterRows(starters)}
      </Card>
    );
    return (
      <Screen>
        <PageHeader title={t('Impegni')} />
        {desktop ? <View style={styles.emptyRow}><View style={{ flex: 1 }}>{intro}</View><View style={{ flex: 1.3 }}>{choices}</View></View>
          : <>{intro}{choices}</>}
      </Screen>
    );
  }

  return (
    <Screen>
      <PageHeader title={t('Impegni')} />
      {tiles}
      {desktop ? (
        <Columns ratios={[1.45, 1]}>
          {[
            <View key="lists" style={styles.column}>{receivable}{loanCard('lent')}{loanCard('owed')}{addCard}</View>,
            <View key="side" style={styles.column}>{peopleCard}{fortnight}{recurring}</View>,
          ]}
        </Columns>
      ) : (
        <>
          {peopleStrip}
          {receivable}
          {loanCard('lent')}
          {loanCard('owed')}
          {recurring}
          {addCard}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  totals: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.sm },
  peopleBleed: { marginHorizontal: -16 },
  people: { gap: space.md, paddingHorizontal: 16 },
  person: { width: 104, height: 120, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface,
    alignItems: 'center', justifyContent: 'center', gap: 4, padding: space.md },
  personAmount: { color: awaitingTint, fontFamily: typography.bodyStrong.fontFamily },
  personNew: { width: 104, height: 120, borderRadius: radius.card, borderWidth: 1, borderStyle: 'dashed', borderColor: color.borderStrong,
    alignItems: 'center', justifyContent: 'center', gap: 4, padding: space.md },
  personPlus: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  column: { gap: space.lg },
  emptyRow: { flexDirection: 'row', gap: space.lg, alignItems: 'stretch' },
  fill: { flex: 1, justifyContent: 'center' },
});

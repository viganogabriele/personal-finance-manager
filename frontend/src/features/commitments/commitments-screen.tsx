import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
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
  Amount, Button, Card, CardHeader, Columns, EmptyState, IconBadge, IconButton, KpiTile, PageHeader, PersonAvatar, ProgressBar, Screen, Sheet,
  useLayout,
} from '@/ui/components';
import { CalendarGrid } from '@/ui/date-picker';
import { formatAmount, shortDate } from '@/ui/format';
import type { IconName } from '@/ui/icon';
import { Icon } from '@/ui/icon';
import { color, radius, space, type as typography } from '@/ui/theme';

import { commitmentsSummary } from './summary';
import type { CurrencyTotals } from './summary';

const loansHref = { pathname: '/debts', params: { direction: 'receivable' } } as const;
const newLoanHref = { pathname: '/debts', params: { direction: 'receivable', new: '1' } } as const;
const newDebtHref = { pathname: '/debts', params: { new: '1' } } as const;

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
  const [help, setHelp] = useState(false);
  const [calendarDay, setCalendarDay] = useState<string>();
  const day = today();
  const summary = useMemo(() => commitmentsSummary(snapshot, parseAccountingDate(day)), [snapshot, day]);
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const fallback: CurrencyCode = parseCurrencyCode(snapshot.preferences.primary_currency ?? primaryCurrency(snapshot.accounts));
  const money = (currency: CurrencyCode, minorUnits: number) => formatAmount({ currency, minorUnits }, language);

  const totals = (values: CurrencyTotals, size = 24, tone?: 'positive') => {
    const entries = values.size ? [...values].sort(([a], [b]) => (a === fallback ? -1 : b === fallback ? 1 : a.localeCompare(b))) : [[fallback, 0] as const];
    return (
      <View style={styles.totals}>
        {entries.map(([currency, minorUnits]) => <Amount key={currency} value={{ currency, minorUnits }} size={size} tone={tone} />)}
      </View>
    );
  };

  const tiles = (
    <View style={styles.tiles}>
      <KpiTile icon="arrowDown" tint={color.positive} label={t('Da ricevere')} href="/reimbursements">
        {totals(summary.receivableTotals, 22, summary.receivableTotals.size ? 'positive' : undefined)}
      </KpiTile>
      <KpiTile icon="people" tint={color.blue} label={t('Prestiti fatti')} href={loansHref}>{totals(summary.lentTotals, 22)}</KpiTile>
      <KpiTile icon="bank" tint={color.negative} label={t('Da pagare')} href="/debts">{totals(summary.owedTotals, 22)}</KpiTile>
      <KpiTile icon="repeat" tint={color.purple} label={t('Ricorrenti')} href="/subscriptions">
        <View style={styles.perMonth}>{totals(summary.monthlyTotals, 22)}<Text style={typography.caption}>{t('/mese')}</Text></View>
      </KpiTile>
    </View>
  );

  const personCards = !desktop && summary.peopleOwing.length > 0 && (
    <View style={{ gap: space.sm }}>
      <Text style={styles.groupTitle}>{t('Persone')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.people} style={styles.peopleBleed}>
        {summary.peopleOwing.map(({ person, totals: owing }) => (
          <Link key={person.id} href={{ pathname: '/person', params: { id: person.id } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={person.name} style={styles.person}>
              <PersonAvatar name={person.name} tint={personColor(person)} size={44} />
              <Text numberOfLines={1} style={typography.bodyStrong}>{person.name}</Text>
              {[...owing].map(([currency, units]) => (
                <Text key={currency} numberOfLines={1} style={[typography.caption, { color: color.positive, fontFamily: typography.bodyStrong.fontFamily }]}>
                  {`+${money(currency, units)}`}
                </Text>
              ))}
            </Pressable>
          </Link>
        ))}
        <Link href="/people" asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={t('Nuova persona')} style={styles.personNew}>
            <Icon name="plus" size={22} tint={color.textSecondary} />
          </Pressable>
        </Link>
      </ScrollView>
    </View>
  );

  const empty = (body: string, action: ReactNode) => (
    <View style={styles.sectionEmpty}>
      <Text style={typography.caption}>{body}</Text>
      <View style={styles.row}>{action}</View>
    </View>
  );
  const rowLink = (key: string, href: Href, label: string, children: ReactNode) => (
    <Link key={key} href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={label}>{({ pressed }) => (
      <View style={[styles.item, pressed && { backgroundColor: color.surfacePressed }]}>{children}</View>
    )}</Pressable></Link>
  );
  const plus = (label: string, href: Href) => <IconButton icon="plus" label={label} href={href} />;

  const byPerson = [...summary.peopleOwing].flatMap(({ person }) => {
    const shares = summary.receivable.filter(share => share.person.id === person.id);
    return shares.length ? [{ person, shares }] : [];
  });
  const receivable = (
    <Card>
      <CardHeader icon="arrowDown" title={t('Da ricevere')}
        right={desktop && summary.receivable.length > 0 ? <Button label={t('Ha pagato')} icon="plus" variant="secondary" compact href="/reimbursements" /> : undefined}
        action={!desktop && summary.receivable.length > 0 ? t('Tutto') : undefined} href="/reimbursements" />
      {summary.receivable.length === 0 ? empty(
        t('Quando paghi per qualcuno, registra la spesa e indica chi ti rimborsa.'),
        <Button label={t('Come funziona')} icon="help" variant="secondary" compact onPress={() => setHelp(true)} />,
      ) : byPerson.map(({ person, shares }) => (
        <View key={person.id} style={{ gap: 2 }}>
          <View style={styles.personHead}>
            <Link href={{ pathname: '/person', params: { id: person.id } }} asChild>
              <Pressable accessibilityRole="link" accessibilityLabel={person.name} style={styles.personLink}>
                <PersonAvatar name={person.name} tint={personColor(person)} size={30} />
                <Text style={[typography.bodyStrong, { flex: 1 }]} numberOfLines={1}>{person.name}</Text>
              </Pressable>
            </Link>
            <View style={{ alignItems: 'flex-end' }}>
              {[...summary.peopleOwing.find(item => item.person.id === person.id)!.totals].map(([currency, units]) => (
                <Amount key={currency} value={{ currency, minorUnits: units }} size={16} tone="positive" dim={false} />
              ))}
            </View>
          </View>
          {shares.map(share => {
            const visual = movementVisual(share.expense, lookup, t);
            const partial = share.received > 0;
            const subtitle = partial
              ? t('{0} · restano {1}', shortDate(share.expense.date, language), money(share.currency, share.remaining))
              : share.total < share.expense.amount.minorUnits
                ? t('{0} · parte di {1}', shortDate(share.expense.date, language), money(share.currency, share.expense.amount.minorUnits))
                : shortDate(share.expense.date, language);
            return rowLink(share.id, { pathname: '/reimbursements', params: { expense: share.expense.id } }, visual.title, (
              <>
                <IconBadge icon={visual.icon} tint={visual.tint} />
                <View style={styles.copy}>
                  <Text numberOfLines={1} style={typography.bodyStrong}>{visual.title}</Text>
                  <Text numberOfLines={1} style={typography.caption}>{subtitle}</Text>
                  {partial && <ProgressBar value={share.received / share.total} tint={color.positive} />}
                </View>
                <Amount value={{ currency: share.currency, minorUnits: share.remaining }} size={16} />
              </>
            ));
          })}
        </View>
      ))}
    </Card>
  );

  const loanCard = (kind: 'lent' | 'owed') => {
    const lent = kind === 'lent';
    const loans = lent ? summary.lent : summary.owed;
    const href: Href = lent ? loansHref : '/debts';
    const title = t(lent ? 'Prestiti fatti' : 'Da pagare');
    const add = t(lent ? 'Nuovo prestito' : 'Nuovo debito');
    const tint = lent ? color.blue : color.negative;
    return (
      <Card>
        <CardHeader icon={lent ? 'people' : 'bank'} title={title} right={loans.length ? plus(add, lent ? newLoanHref : newDebtHref) : undefined} />
        {loans.length === 0 ? empty(
          t(lent ? 'Soldi che hai prestato a un amico e che ti deve restituire.' : 'Un mutuo, un finanziamento o un debito verso qualcuno.'),
          <Button label={add} icon="plus" variant="secondary" compact href={lent ? newLoanHref : newDebtHref} />,
        ) : loans.map(loan => {
          const settled = loan.original - loan.remaining;
          const who = loan.person?.name ?? '';
          return rowLink(loan.account.id, href, loan.account.name, (
            <>
              {lent && loan.person
                ? <PersonAvatar name={loan.person.name} tint={personColor(loan.person)} size={38} />
                : <IconBadge icon={lent ? 'people' : 'bank'} tint={tint} />}
              <View style={styles.copy}>
                <Text numberOfLines={1} style={typography.bodyStrong}>{lent && who ? who : loan.account.name}</Text>
                <Text numberOfLines={2} style={typography.caption}>
                  {t(lent ? 'restituiti {0} di {1}' : 'pagati {0} di {1}', money(loan.currency, settled), money(loan.currency, loan.original))}
                </Text>
                <ProgressBar value={loan.original ? settled / loan.original : 0} tint={tint} />
              </View>
              <Amount value={{ currency: loan.currency, minorUnits: loan.remaining }} size={16} />
            </>
          ));
        })}
      </Card>
    );
  };

  const everyLabel = (rule: Recurrence) => t(rule.subscription_months === 12 || rule.cadence === 'yearly' ? 'ogni anno'
    : rule.cadence === 'weekly' ? 'ogni settimana' : rule.cadence === 'quarterly' ? 'ogni trimestre' : 'ogni mese');
  const newRecurrence = { pathname: '/forecast', params: { new: '1' } } as const;
  const recurring = (
    <Card>
      <CardHeader icon="repeat" title={t('Ricorrenti')} right={summary.recurring.length ? plus(t('Nuova ricorrenza'), newRecurrence) : undefined} />
      {summary.recurring.length === 0 ? empty(
        t('Abbonamenti, affitto, bollette: Quadra ti avvisa prima.'),
        <>
          <Button label={t('Nuovo abbonamento')} icon="plus" variant="secondary" compact href={{ pathname: '/subscriptions', params: { new: '1' } }} />
          <Button label={t('Nuova ricorrenza')} icon="plus" variant="secondary" compact href={newRecurrence} />
        </>,
      ) : summary.recurring.map(item => {
        const look = categoryAppearance(item.rule.name);
        const perPayment = item.rule.subscription_months !== 1 && item.monthly !== item.rule.amount_minor;
        const href: Href = item.rule.subscription_months ? '/subscriptions'
          : { pathname: '/forecast', params: { account: item.account.id, from: item.next?.date ?? day } };
        return rowLink(item.rule.id, href, item.rule.name, (
          <>
            <IconBadge icon={look.icon as IconName} tint={look.color} />
            <View style={styles.copy}>
              <Text numberOfLines={1} style={typography.bodyStrong}>{item.rule.name}</Text>
              <Text numberOfLines={2} style={typography.caption}>
                {[item.next ? shortDate(item.next.date, language) : undefined,
                  perPayment ? `${money(item.currency, item.rule.amount_minor)} ${everyLabel(item.rule)}` : everyLabel(item.rule),
                  item.account.name].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Amount value={{ currency: item.currency, minorUnits: item.monthly }} size={16} />
              {perPayment && <Text numberOfLines={1} style={typography.caption}>{t('/mese')}</Text>}
            </View>
          </>
        ));
      })}
    </Card>
  );

  const accountById = new Map(summary.recurring.map(item => [item.account.id, item.account]));
  const counts = new Map<string, number>();
  for (const item of summary.calendar) counts.set(item.date, (counts.get(item.date) ?? 0) + 1);
  const dayItems = calendarDay ? summary.calendar.filter(item => item.date === calendarDay) : summary.calendar;
  const fortnight = desktop && summary.recurring.length > 0 && (
    <Card>
      <CardHeader icon="calendar" title={t('Prossime due settimane')} />
      <CalendarGrid twoWeeks value={calendarDay ?? day} min={day} max={dayOffset(parseAccountingDate(day), 13)}
        occurrenceCounts={counts} showSelection={Boolean(calendarDay)}
        onChange={date => setCalendarDay(calendarDay === date ? undefined : date)} />
      {dayItems.length === 0 ? <Text style={typography.caption}>{t('Nessuna scadenza in questo periodo.')}</Text> : dayItems.map(item => {
        const account = accountById.get(item.rule.account_id);
        const look = categoryAppearance(item.rule.name);
        return (
          <View key={item.id} style={styles.item}>
            <IconBadge icon={look.icon as IconName} tint={look.color} />
            <View style={styles.copy}>
              <Text numberOfLines={1} style={typography.bodyStrong}>{item.rule.name}</Text>
              <Text numberOfLines={1} style={typography.caption}>{shortDate(item.date, language)}</Text>
            </View>
            {account && <Amount value={{ currency: account.currency, minorUnits: item.amountMinor }} size={16} />}
          </View>
        );
      })}
    </Card>
  );

  return (
    <Screen>
      <PageHeader title={t('Impegni')} subtitle={summary.empty ? t('Qui trovi i soldi che devono tornare a te, quelli che devi tu e le spese che si ripetono.') : undefined} />
      {!summary.empty && tiles}
      {personCards}
      <Columns ratios={[1, 1, 1]}>
        {[
          <View key="receivable" style={styles.column}>{receivable}</View>,
          <View key="loans" style={styles.column}>{loanCard('lent')}{loanCard('owed')}</View>,
          <View key="recurring" style={styles.column}>{fortnight}{recurring}</View>,
        ]}
      </Columns>
      <Sheet visible={help} onClose={() => setHelp(false)} title={t('Da ricevere')}>
        <Text style={typography.body}>{t('Quando paghi una spesa anche per altri, aprila e indica chi ti rimborsa e quanto.')}</Text>
        <Text style={typography.body}>{t('Qui vedi quanto ti devono, persona per persona, finché non registri il rimborso ricevuto.')}</Text>
        <Button label={t('Registra rimborso')} variant="light" href="/reimbursements" />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  totals: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.sm },
  perMonth: { flexDirection: 'row', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' },
  groupTitle: { ...typography.label, textTransform: 'uppercase', letterSpacing: 0.5, marginLeft: 4 },
  peopleBleed: { marginHorizontal: -16 },
  people: { gap: space.md, paddingHorizontal: 16 },
  person: { width: 100, minHeight: 112, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface,
    alignItems: 'center', justifyContent: 'center', gap: 4, padding: space.md },
  personNew: { width: 72, minHeight: 112, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, borderStyle: 'dashed',
    alignItems: 'center', justifyContent: 'center' },
  personLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minWidth: 0 },
  personHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 8, paddingHorizontal: 4, borderRadius: radius.row },
  copy: { flex: 1, gap: 3, minWidth: 0 },
  column: { gap: space.lg },
  sectionEmpty: { gap: space.md },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
});

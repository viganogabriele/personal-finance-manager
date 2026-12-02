import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { CurrencyCode } from '@/domain/ledger/money';
import { lookups, movementVisual } from '@/features/insights/rows';
import { primaryCurrency } from '@/features/insights/summary';
import { today } from '@/features/local-ledger/presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import {
  ActionButton, Amount, Button, Card, CardHeader, Columns, EmptyState, IconBadge, ListRow, PageHeader, PersonAvatar, ProgressBar, Screen,
  Segmented, Sheet, useLayout,
} from '@/ui/components';
import { formatAmount, shortDate } from '@/ui/format';
import { color, radius, space, type } from '@/ui/theme';

import { personPage } from './person';
import { ReceiveSheet } from './receive-sheet';

export default function PersonScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/commitments'));
  if (state.status !== 'ready') {
    return (
      <Screen tabBar={false}>
        <PageHeader title={t('Persona')} back={back} />
        <Card><EmptyState icon={state.status === 'error' ? 'close' : 'inbox'}
          title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
          action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} /></Card>
      </Screen>
    );
  }
  const { archive, snapshot } = state;
  const refresh = async () => setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
  return <Person snapshot={snapshot} archive={archive} id={id} back={back} refresh={refresh} />;
}

function Person({ snapshot, archive, id, back, refresh }: {
  snapshot: LedgerSnapshot; archive: Parameters<typeof ReceiveSheet>[0]['archive']; id?: string; back: () => void; refresh: () => Promise<void>;
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const [tab, setTab] = useState<'open' | 'settled'>('open');
  const [receive, setReceive] = useState(false);
  const [summary, setSummary] = useState(false);
  const person = snapshot.reimbursements.people.find(item => item.id === id);
  const day = today();
  const page = useMemo(() => person ? personPage(snapshot, person.id, parseAccountingDate(day)) : undefined, [snapshot, person, day]);
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const fallback: CurrencyCode = (snapshot.preferences.primary_currency ?? primaryCurrency(snapshot.accounts)) as CurrencyCode;
  const money = (currency: CurrencyCode, minorUnits: number) => formatAmount({ currency, minorUnits }, language);

  if (!person || !page) {
    return (
      <Screen tabBar={false}>
        <PageHeader title={t('Persona')} back={back} />
        <Card><EmptyState icon="people" title={t('Persona non trovata.')} /></Card>
      </Screen>
    );
  }

  const owing = [...page.owing].sort(([a], [b]) => (a === fallback ? -1 : b === fallback ? 1 : a.localeCompare(b)));
  const hasDebt = owing.length > 0;
  const loanHref = { pathname: '/debts', params: { direction: 'receivable', new: '1', person: person.name } } as const;

  const hero = (
    <View style={styles.hero}>
      <PersonAvatar name={person.name} tint={personColor(person)} size={72} />
      <Text accessibilityRole="header" style={type.title}>{person.name}</Text>
      <Text style={type.caption}>{t(hasDebt ? 'Ti deve' : 'Non ti deve niente')}</Text>
      {(hasDebt ? owing : [[fallback, 0] as const]).map(([currency, units]) => (
        <Amount key={currency} value={{ currency, minorUnits: units }} size={40} tone={hasDebt ? 'positive' : undefined} />
      ))}
      <View style={styles.actions}>
        <ActionButton icon="download" label={t('Ha pagato')} active disabled={!hasDebt} onPress={() => setReceive(true)} />
        <ActionButton icon="people" label={t('Prestito')} href={loanHref} />
        <ActionButton icon="upload" label={t('Riepilogo')} disabled={!hasDebt && page.settled.length === 0} onPress={() => setSummary(true)} />
      </View>
    </View>
  );

  const shareRows: (typeof page.open[number] | typeof page.settled[number])[] = tab === 'open' ? page.open : page.settled;
  const list = (
    <Card>
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'open', label: `${t('Da ricevere')} · ${page.open.length}` },
        { value: 'settled', label: `${t('Saldati')} · ${page.settled.length}` },
      ]} />
      {shareRows.length === 0 ? (
        <Text style={[type.caption, { paddingVertical: space.md, textAlign: 'center' }]}>
          {t(tab === 'open' ? 'Nessuna spesa aperta: ti ha restituito tutto.' : 'Ancora nessuna quota saldata.')}
        </Text>
      ) : shareRows.map(share => {
        const visual = movementVisual(share.expense, lookup, t);
        const received = 'received' in share ? share.received : share.total;
        const shown = 'remaining' in share ? share.remaining : share.total;
        return (
          <Link key={share.id} href={{ pathname: '/movement', params: { id: share.expense.id } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={visual.title} style={styles.shareRow}>
              <IconBadge icon={visual.icon} tint={visual.tint} />
              <View style={styles.copy}>
                <Text numberOfLines={1} style={type.bodyStrong}>{visual.title}</Text>
                <Text numberOfLines={1} style={type.caption}>
                  {t('{0} · ricevuti {1} di {2}', shortDate(share.expense.date, language), money(share.currency, received), money(share.currency, share.total))}
                </Text>
                <ProgressBar value={share.total ? received / share.total : 1} tint={color.positive} />
              </View>
              <Amount value={{ currency: share.currency, minorUnits: shown }} size={16} />
            </Pressable>
          </Link>
        );
      })}
    </Card>
  );

  const receipts = (
    <View style={{ gap: space.sm }}>
      <Text style={styles.groupTitle}>{t('Ultimi rimborsi')}</Text>
      <Card>
        {page.receipts.length === 0 ? <Text style={type.caption}>{t('Nessun rimborso ricevuto da {0}.', person.name)}</Text>
          : page.receipts.slice(0, 5).map(item => {
            const account = lookup.accounts.get(item.payment.accountId);
            return (
              <ListRow key={item.payment.id} icon="download" tint={color.positive}
                title={t('Rimborso')} href={{ pathname: '/movement', params: { id: item.payment.id } }}
                subtitle={[shortDate(item.payment.date, language), account?.name, t(item.shares === 1 ? '1 spesa' : '{0} spese', item.shares)].filter(Boolean).join(' · ')}
                right={<Amount value={{ currency: item.payment.amount.currency, minorUnits: item.amount }} signed tone="positive" size={16} />} />
            );
          })}
      </Card>
    </View>
  );

  const loans = page.loans.length > 0 && (
    <Card>
      <CardHeader icon="people" title={t('Prestiti fatti')} />
      {page.loans.map(loan => (
        <ListRow key={loan.account.id} icon="people" tint={color.blue} title={loan.account.name}
          subtitle={t('restituiti {0} di {1}', money(loan.currency, loan.original - loan.remaining), money(loan.currency, loan.original))}
          right={<Amount value={{ currency: loan.currency, minorUnits: loan.remaining }} size={16} />}
          href={{ pathname: '/debts', params: { direction: 'receivable' } }} />
      ))}
    </Card>
  );

  const text = [
    t('Ciao {0}, ecco cosa mi devi:', person.name),
    ...page.open.map(share => `• ${shortDate(share.expense.date, language)} ${movementVisual(share.expense, lookup, t).title}: ${money(share.currency, share.remaining)}`),
    ...owing.map(([currency, units]) => `${t('Totale')}: ${money(currency, units)}`),
  ].join('\n');

  return (
    <Screen tabBar={false} maxWidth={desktop ? 1100 : 760}>
      <PageHeader title={desktop ? person.name : ''} back={back} />
      {desktop ? (
        <Columns ratios={[1, 1.5]}>{[
          <Card key="hero">{hero}</Card>,
          <View key="lists" style={{ gap: space.lg }}>{list}{loans}{receipts}</View>,
        ]}</Columns>
      ) : (
        <>{hero}{list}{loans}{receipts}</>
      )}
      <ReceiveSheet visible={receive} onClose={() => setReceive(false)} snapshot={snapshot} archive={archive} personId={person.id} onDone={refresh} />
      <Sheet visible={summary} onClose={() => setSummary(false)} title={t('Riepilogo')}>
        <View style={styles.summary}><Text selectable style={type.body}>{text}</Text></View>
        <Button label={t('Condividi')} icon="upload" onPress={() => { void Share.share({ message: text }).catch(() => undefined); }} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.xs, paddingVertical: space.sm },
  actions: { flexDirection: 'row', justifyContent: 'space-around', alignSelf: 'stretch', marginTop: space.lg },
  groupTitle: { ...type.label, textTransform: 'uppercase', letterSpacing: 0.5, marginLeft: 4 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 8, paddingHorizontal: 4 },
  copy: { flex: 1, gap: 3, minWidth: 0 },
  summary: { backgroundColor: color.surfaceInset, borderRadius: radius.inset, padding: space.lg },
});

import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { isInvestmentAccount } from '@/domain/ledger/investments';
import type { PaymentDraft } from '@/domain/ledger/payment-draft';
import { cardKey, parseWalletCards } from '@/domain/ledger/wallet';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { accountOptions } from '@/features/pickers/options';
import { useLanguage } from '@/i18n/use-language';
import { ArchiveStatus, Button, Card, CardHeader, Columns, Field, IconBadge, PageHeader, Screen, Segmented } from '@/ui/components';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { SelectField } from '@/ui/picker';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';
import { showToast } from '@/ui/toast';

type Step = { icon: IconName; title: string; body: string; screen: string[] };
type GuidePlatform = 'ios' | 'android';

const iosSteps: Step[] = [
  { icon: 'repeat', title: 'Apri Comandi Rapidi', body: 'Tocca Automazione in basso, poi Nuova automazione (o +).',
    screen: ['Comandi Rapidi', 'Automazione', '+ Nuova automazione'] },
  { icon: 'contactless', title: 'Scegli «Transazione»', body: 'Seleziona le carte di Wallet da seguire e scegli «Esegui immediatamente», così non chiede conferma a ogni pagamento.',
    screen: ['Transazione', 'Carte: tutte le carte', 'Esegui immediatamente ✓'] },
  { icon: 'plus', title: 'Aggiungi l’azione di Quadra', body: 'Tocca «Nuova automazione vuota», cerca «Quadra» e scegli «Aggiungi bozza di spesa».',
    screen: ['Cerca azioni: Quadra', 'Quadra', 'Aggiungi bozza di spesa'] },
  { icon: 'edit', title: 'Collega i campi', body: 'Tocca ogni campo dell’azione e scegli la variabile della transazione indicata qui sotto.',
    screen: ['Esercente → Esercente', 'Importo → Importo', 'Alias della carta → Carta o pass'] },
  { icon: 'check', title: 'Prova', body: 'Paga qualcosa con l’iPhone, poi apri Quadra: la spesa è in «Da rivedere», da confermare con un tocco.',
    screen: ['Da rivedere', 'Bar Centrale, 1,50 €', 'Conferma'] },
];

const androidSteps: Step[] = [
  { icon: 'plus', title: 'Riquadro Impostazioni rapide', body: 'Abbassa la tendina di Android, tocca la matita per modificare i riquadri e trascina «Nuova spesa» tra quelli attivi.',
    screen: ['Impostazioni rapide', 'Quadra', '+ Nuova spesa'] },
  { icon: 'receipt', title: 'Condividi con Quadra', body: 'Da Galleria, file o app di pagamento scegli Condividi e seleziona Quadra: le foto aprono lo scontrino, i testi compilano la spesa.',
    screen: ['Condividi', 'Quadra', 'Scontrino o spesa compilata'] },
  { icon: 'grid', title: 'Widget e scorciatoie dell’icona', body: 'Tieni premuta l’icona di Quadra per aprire subito Nuova spesa, Nuova entrata o Scontrino, oppure aggiungi i widget sulla schermata Home.',
    screen: ['Tieni premuto Quadra', 'Nuova spesa, Nuova entrata, Scontrino', 'Widget Spese e Conti'] },
  { icon: 'contactless', title: 'Automazione pagamenti (facoltativa)', body: 'Con MacroDroid, Tasker o Automate puoi aprire il link di bozza quando arriva una notifica di Google Wallet: la spesa finisce in «Da rivedere».',
    screen: ['Notifica pagamento', 'Apri URL quadra://draft', 'Da rivedere, Conferma'] },
];

const iosFields: [string, string][] = [
  ['Esercente', 'Esercente (Merchant)'],
  ['Importo', 'Importo (Amount)'],
  ['Valuta ISO', 'lascia vuoto: la ricava dall’importo'],
  ['Data contabile', 'Data corrente, formato «yyyy-MM-dd»'],
  ['Alias della carta', 'Carta o pass (Card or Pass)'],
  ['ID transazione', 'lascia vuoto se non disponibile'],
];

const androidParams: [string, string][] = [
  ['Link', 'quadra://draft?merchant=…&amount=…&card=…'],
  ['merchant', 'Nome del negozio (obbligatorio o amount)'],
  ['amount', 'Importo, es. 12.50 oppure 12,50 €'],
  ['currency', 'Facoltativo, es. EUR (ricavata dall’importo se presente)'],
  ['card', 'Nome della carta per abbinare il conto qui accanto'],
  ['date / txId', 'Facoltativi: data YYYY-MM-DD e ID transazione'],
];

/**
 * Automatic payment capture & system shortcuts (P3-02 on iOS, Android Quick Settings / Share / draft link on Android,
 * and unified iPhone + Android hub on Web). Shares the `wallet_cards` card-to-account mapping across all devices.
 */
export default function ApplePayScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { state, setState, retry } = useLocalSnapshot();
  const [drafts, setDrafts] = useState<PaymentDraft[]>([]);
  const [newCard, setNewCard] = useState('');
  const [busy, setBusy] = useState(false);
  const [guideTab, setGuideTab] = useState<GuidePlatform>(Platform.OS === 'android' ? 'android' : 'ios');
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));
  const archive = state.status === 'ready' ? state.archive : undefined;

  useEffect(() => {
    if (!archive) return;
    let active = true;
    void archive.listDrafts().then(list => { if (active) setDrafts(list); }).catch(() => {});
    return () => { active = false; };
  }, [archive]);

  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const links = parseWalletCards(snapshot?.preferences.wallet_cards);
  const names = new Map<string, string>();
  for (const draft of drafts) {
    const key = draft.source === 'wallet' && draft.details.cardAlias ? cardKey(draft.details.cardAlias) : '';
    if (key && key.length <= 60) names.set(key, draft.details.cardAlias!);
  }
  for (const key of Object.keys(links)) if (!names.has(key)) names.set(key, key.charAt(0).toUpperCase() + key.slice(1));
  const cards = [...names].sort((a, b) => a[1].localeCompare(b[1]));
  const accounts = snapshot?.accounts.filter(account => !account.archived && !isInvestmentAccount(account)) ?? [];
  const preferred = accounts.find(account => account.id === snapshot?.preferences.default_account) ?? accounts[0];

  const running = useRef(false);

  async function link(key: string, accountId: string) {
    if (!archive || state.status !== 'ready' || running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const next = { ...links };
      if (accountId) next[key] = accountId;
      else delete next[key];
      await archive.savePreference('wallet_cards', JSON.stringify(next));
      setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
    } catch {
      showToast(t('Impossibile salvare il collegamento.'), undefined, 'error');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function addCard() {
    const key = cardKey(newCard);
    if (!key || key.length > 60) return;
    setNewCard('');
    void link(key, links[key] ?? preferred?.id ?? '');
  }

  const showingAndroid = Platform.OS === 'android' || (Platform.OS === 'web' && guideTab === 'android');
  const activeSteps = showingAndroid ? androidSteps : iosSteps;
  const activeFields = showingAndroid ? androidParams : iosFields;

  const pageTitle = Platform.OS === 'ios'
    ? t('Collega Apple Pay')
    : Platform.OS === 'android'
      ? t('Pagamenti automatici e scorciatoie')
      : t('Pagamenti automatici');

  const pageSubtitle = Platform.OS === 'ios'
    ? t('Ogni pagamento con l’iPhone arriva in «Da rivedere»')
    : Platform.OS === 'android'
      ? t('Riquadro rapido, Condividi con Quadra, widget e bozze automatiche')
      : t('Collega i pagamenti da iPhone o Android in «Da rivedere»');

  const guide = (
    <Card>
      <CardHeader icon="contactless" title={showingAndroid ? t('Funzioni rapide su Android') : t('Come si collega')} />
      {Platform.OS === 'web' && (
        <Segmented<GuidePlatform>
          value={guideTab}
          onChange={setGuideTab}
          options={[{ value: 'ios', label: t('iPhone') }, { value: 'android', label: t('Android') }]}
        />
      )}
      <Text style={type.caption}>
        {showingAndroid
          ? t('Sull’app Android installata hai riquadro Impostazioni rapide, Condividi con Quadra, widget, scorciatoie dell’icona e il link di automazione per Google Wallet.')
          : t('Una volta sola, in Comandi Rapidi sull’iPhone. Serve Quadra installata (build di sviluppo o TestFlight): non funziona in Expo Go né sul Web.')}
      </Text>
      <View style={{ gap: space.lg }}>
        {activeSteps.map((step, index) => (
          <View key={step.title} style={styles.step}>
            <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{index + 1}</Text></View>
            <View style={{ flex: 1, gap: space.sm, minWidth: 0 }}>
              <Text style={type.bodyStrong}>{t(step.title)}</Text>
              <Text style={type.caption}>{t(step.body)}</Text>
              <View style={styles.screen} accessibilityLabel={step.screen.map(line => t(line)).join(', ')}>
                {step.screen.map((line, row) => (
                  <View key={line} style={[styles.screenRow, row === step.screen.length - 1 && styles.screenTarget]}>
                    {row === 0 && <Icon name={step.icon} size={14} tint={color.textSecondary} />}
                    <Text numberOfLines={1} style={[styles.screenText, row === step.screen.length - 1 && { color: color.accent }]}>{t(line)}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        ))}
      </View>
    </Card>
  );

  const mapping = (
    <Card>
      <CardHeader icon="list" title={showingAndroid ? t('Parametri del link quadra://draft') : t('Campi dell’azione')} />
      {activeFields.map(([field, value], index) => (
        <View key={field} style={[styles.field, index > 0 && styles.divider]}>
          <Text style={[type.bodyStrong, { flex: 1 }]}>{t(field)}</Text>
          <Text style={[type.caption, { flex: 1.4, textAlign: 'right' }]}>{t(value)}</Text>
        </View>
      ))}
    </Card>
  );

  const cardsCard = (
    <Card>
      <CardHeader icon="balance" title={t('Carte e conti')} />
      <Text style={type.caption}>
        {showingAndroid
          ? t('Associa ogni carta di Wallet a un conto: i pagamenti inviati via link arrivano già sul conto giusto. Le associazioni si sincronizzano tra iPhone, Android e Web.')
          : t('Ogni carta di Wallet va su un conto: la spesa arriva già con il conto giusto. Le carte compaiono qui dopo il primo pagamento, o aggiungile a mano con il nome che ha in Wallet.')}
      </Text>
      {cards.map(([key, name]) => (
        <View key={key} style={styles.cardRow}>
          <IconBadge icon="contactless" tint={color.accent} size={34} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <SelectField label={name} value={links[key] ?? ''} disabled={busy}
              options={accountOptions(snapshot?.accounts.filter(account => !isInvestmentAccount(account)) ?? [], { all: t('Nessun conto collegato'), keep: links[key] })}
              onChange={value => void link(key, value)} />
          </View>
        </View>
      ))}
      <View style={styles.add}>
        <View style={{ flex: 1 }}>
          <Field label={t('Nome della carta in Wallet')} value={newCard} maxLength={60} onChangeText={setNewCard} onSubmitEditing={addCard} />
        </View>
        <Button label={t('Aggiungi carta')} icon="plus" variant="secondary" compact disabled={!cardKey(newCard) || busy || !accounts.length} onPress={addCard} />
      </View>
    </Card>
  );

  return (
    <Screen tabBar={false}>
      <PageHeader title={pageTitle} subtitle={pageSubtitle} back={back} />
      {state.status !== 'ready' ? <ArchiveStatus status={state.status} onRetry={retry} summary={false} /> : (
        <Columns ratios={[1.2, 1]}>{[
          <View key="guide" style={{ gap: space.lg }}>{guide}</View>,
          <View key="cards" style={{ gap: space.lg }}>{cardsCard}{mapping}
            <Card>
              <CardHeader icon="help" title={t('Se una spesa arriva due volte')} />
              <Text style={type.caption}>{t('Quadra la riconosce: stesso esercente, importo, carta e giorno a pochi secondi di distanza fanno una sola bozza. Due acquisti uguali a qualche minuto di distanza restano due.')}</Text>
            </Card>
          </View>,
        ]}</Columns>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: space.md },
  stepNumber: { width: 28, height: 28, borderRadius: 14, backgroundColor: withAlpha(color.accent, 0.18), alignItems: 'center', justifyContent: 'center' },
  stepNumberText: { fontFamily: font.semibold, fontSize: 14, color: color.accent },
  screen: { borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset, padding: space.sm, gap: 4 },
  screenRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, paddingHorizontal: space.sm, borderRadius: radius.chip },
  screenTarget: { backgroundColor: withAlpha(color.accent, 0.12) },
  screenText: { fontFamily: font.medium, fontSize: 13, color: color.text, flexShrink: 1 },
  field: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  cardRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.md },
  add: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
});

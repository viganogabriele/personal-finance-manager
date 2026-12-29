import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { parseMoney } from '@/domain/ledger/money';
import {
  accountSecuritiesTotalMinor, formatPriceMicros, formatQuantityMicros, isSecuritiesAccount, normalizeIsin, parseBrokerCsv,
  parsePriceMicros, parseQuantityMicros, planBrokerImport, priceMicrosInput, securityMarketValueMinor, SecurityInputError,
} from '@/domain/ledger/securities';
import type { BrokerColumn, BrokerCsvAction, BrokerIssue, DateOrder, SecurityHolding } from '@/domain/ledger/securities';
import { fetchSecurityPriceByIsin } from '@/features/investments/market-prices';
import type { MarketPriceProvider, PriceLookupFailure, PriceProviderSettings } from '@/features/investments/market-prices';
import { loadPriceProviderSettings, storePriceProviderSettings } from '@/features/investments/price-settings';
import { getLocalArchive } from '@/features/local-ledger/database';
import { pickLocalTextFile } from '@/features/local-ledger/pick-file';
import { today } from '@/features/local-ledger/presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  Amount, ArchiveStatus, Button, Card, CardHeader, Chip, Columns, ConfirmDialog, EmptyState, Field, IconBadge, Inset, PageHeader,
  Screen, Segmented, Sheet, useLayout,
} from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { dateWithYear, formatAmount, normalizeAmountInput } from '@/ui/format';
import { showToast } from '@/ui/toast';
import { color, radius, space, type as typography } from '@/ui/theme';

type Translate = ReturnType<typeof useLanguage>['t'];

class ArchiveUnavailable extends Error {}

async function openArchive() {
  const archive = await getLocalArchive();
  if (!archive) throw new ArchiveUnavailable('Archive unavailable');
  return archive;
}

/** Every failure on this screen becomes a sentence in the user's language: never a raw English error. */
function failureMessage(failure: unknown, t: Translate) {
  if (failure instanceof ArchiveUnavailable) return t('Archivio non disponibile. Ricarica la pagina e riprova.');
  if (failure instanceof SecurityInputError) {
    switch (failure.code) {
      case 'isin': return t('Codice ISIN non valido: 12 caratteri, per esempio IE00B4L5Y983.');
      case 'quantity': return t('Quantità non valida: scrivi un numero con al massimo 6 decimali.');
      case 'price': return t('Prezzo non valido: scrivi un numero con al massimo 6 decimali.');
      case 'amount': return t('Importo non valido.');
      case 'name': return t('Scrivi il nome del titolo.');
    }
  }
  const message = failure instanceof Error ? failure.message : '';
  if (/amount|decimal|minor units/i.test(message)) return t('Importo non valido.');
  if (message === 'Security currency differs from the account') return t('Il titolo deve essere nella valuta del conto.');
  if (message === 'Broker file has errors') return t('Il file ha righe da correggere: non è stato importato nulla.');
  if (message === 'Security already in account') return t('Questo ISIN è già nel conto: modifica il titolo che c’è.');
  return t('Non sono riuscito a salvare. Riprova.');
}

function columnName(column: BrokerColumn, t: Translate) {
  const names: Record<BrokerColumn, string> = {
    date: t('Data'), isin: 'ISIN', name: t('Titolo'), action: t('Operazione'), quantity: t('Quantità'), price: t('Prezzo'),
    amount: t('Importo'), currency: t('Valuta'),
  };
  return names[column];
}

function issueMessage(issue: BrokerIssue, accountCurrency: string, t: Translate) {
  const detail = issue.detail || '—';
  switch (issue.code) {
    case 'columns': return t('Intestazione non riconosciuta: mancano le colonne {0}.',
      (issue.detail ?? '').split(', ').map(column => columnName(column as BrokerColumn, t)).join(', '));
    case 'date': return t('Riga {0}: data non valida ({1}).', issue.line, detail);
    case 'dateOrder': return t('Le date possono essere giorno/mese o mese/giorno: scegli qui sotto come sono scritte.');
    case 'negativeDividend': return t('Riga {0}: dividendo con il segno meno ({1}). Controlla il file.', issue.line, detail);
    case 'amountMismatch': return t('Riga {0}: l’importo ({1}) è molto diverso da quantità per prezzo. Controlla decimali e colonne.', issue.line, detail);
    case 'amountDiffers': return t('Riga {0}: l’importo ({1}) è un po’ diverso da quantità per prezzo, forse include le commissioni. Conta la quantità.', issue.line, detail);
    case 'ignored': return t('Riga {0}: «{1}» non è un acquisto, una vendita, un dividendo o un costo: ignorata.', issue.line, detail);
    case 'isin': return t('Riga {0}: codice ISIN non valido ({1}).', issue.line, detail);
    case 'quantity': return t('Riga {0}: quantità non valida ({1}).', issue.line, detail);
    case 'price': return t('Riga {0}: prezzo non valido ({1}).', issue.line, detail);
    case 'amount': return t('Riga {0}: importo non valido ({1}).', issue.line, detail);
    case 'currency': return t('Riga {0}: valuta non riconosciuta ({1}).', issue.line, detail);
    case 'currencyMismatch': return t('Riga {0}: valuta {1} diversa da quella del conto ({2}).', issue.line, detail, accountCurrency);
    case 'oversell': return t('Riga {0}: vendi più quote di quante ne hai.', issue.line);
    case 'unknownSecurity': return t('Riga {0}: vendita di un titolo che non è nel conto ({1}).', issue.line, detail);
  }
}

function lookupMessage(result: PriceLookupFailure, currency: string, t: Translate) {
  switch (result.reason) {
    case 'needsTicker': return t('Scrivi il simbolo del titolo per Twelve Data (per esempio SWDA:XMIL) in Modifica prezzo, oppure usa EODHD.');
    case 'paidOnly': return t('Questo titolo non è nel piano gratuito della fonte. Usa l’altra fonte o il prezzo a mano.');
    case 'noKey': return t('Inserisci prima la chiave della fonte prezzi.');
    case 'notFound': return t('La fonte online non ha un prezzo per questo ISIN. Rimane l’ultimo prezzo salvato.');
    case 'currency': return t('La fonte online dà il prezzo in {0}, ma il titolo è in {1}. Rimane l’ultimo prezzo salvato.', result.quoteCurrency, currency);
    default: return t('Prezzo non disponibile dalla fonte online. Rimane l’ultimo prezzo salvato.');
  }
}

const actionLook: Record<BrokerCsvAction, { label: string; icon: 'arrowDown' | 'arrowUp' | 'money' | 'tax' | 'receipt'; tint: string }> = {
  buy: { label: 'Acquisto', icon: 'arrowDown', tint: color.blue },
  sell: { label: 'Vendita', icon: 'arrowUp', tint: color.orange },
  dividend: { label: 'Dividendo', icon: 'money', tint: color.positive },
  tax: { label: 'Ritenuta', icon: 'tax', tint: color.negative },
  fee: { label: 'Commissioni', icon: 'receipt', tint: color.negative },
};

const providerName = { twelvedata: 'Twelve Data', eodhd: 'EODHD' } as const;

/**
 * P8-04 · Securities (ISIN + quantity × price), manual and on-demand free price lookup (DP4),
 * dividends/coupons linked to securities, and broker CSV import (all or nothing, never twice the same row).
 */
export default function SecuritiesScreen() {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { state, refresh, retry } = useLocalSnapshot();
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ isin: '', name: '', quantity: '', price: '' });
  const [pricing, setPricing] = useState<SecurityHolding | null>(null);
  const [priceText, setPriceText] = useState('');
  const [deleting, setDeleting] = useState<SecurityHolding | null>(null);
  const [dividendSecurityId, setDividendSecurityId] = useState('');
  const [dividendAmount, setDividendAmount] = useState('');
  const [dividendDate, setDividendDate] = useState(today());
  const [brokerFile, setBrokerFile] = useState<{ name: string; text: string } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [providerSettings, setProviderSettings] = useState<PriceProviderSettings>({ provider: 'twelvedata', apiKey: '' });
  const [tickerText, setTickerText] = useState('');
  const [dateOrder, setDateOrder] = useState<DateOrder | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const picking = useRef(false);

  useEffect(() => {
    let alive = true;
    void loadPriceProviderSettings().then(saved => { if (alive) setProviderSettings(saved); });
    return () => { alive = false; };
  }, []);

  function changeProviderSettings(next: PriceProviderSettings) {
    setProviderSettings(next);
    void storePriceProviderSettings(next).catch(() => setError(t('Non sono riuscito a salvare la chiave su questo dispositivo.')));
  }
  const { desktop } = useLayout();

  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const allHoldings = useMemo(() => snapshot?.securities ?? [], [snapshot]);
  const investmentAccounts = (snapshot?.accounts ?? []).filter(a => !a.archived && a.kind === 'investment');
  const securitiesAccounts = investmentAccounts.filter(a => isSecuritiesAccount(a, allHoldings));
  const manualOnly = investmentAccounts.filter(a => !isSecuritiesAccount(a, allHoldings));
  const account: LedgerAccount | undefined = securitiesAccounts.find(a => a.id === selectedAccountId) ?? securitiesAccounts[0];
  const holdings = allHoldings.filter(s => !s.archived && s.accountId === account?.id);
  const dividendTarget = holdings.find(h => h.id === dividendSecurityId) ?? holdings[0];
  const currentYear = today().slice(0, 4);

  const parsed = useMemo(() => (brokerFile?.text.trim() && account ? parseBrokerCsv(brokerFile.text, account.currency, { dateOrder }) : null),
    [brokerFile, account, dateOrder]);
  const plan = useMemo(() => {
    if (!parsed || !account || !snapshot) return null;
    const imported = new Set(snapshot.brokerImports.filter(row => row.account_id === account.id).map(row => row.fingerprint));
    return planBrokerImport({ accountId: account.id, accountCurrency: account.currency, holdings: allHoldings, imported, parsed });
  }, [parsed, account, snapshot, allHoldings]);

  async function run(work: () => Promise<void>) {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
      await refresh();
      return true;
    } catch (failure) {
      setError(failureMessage(failure, t));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function addSecurity() {
    if (!account) return;
    const ok = await run(async () => {
      const archive = await openArchive();
      const priceMicros = form.price.trim() ? parsePriceMicros(form.price, language) : null;
      await archive.saveSecurity({
        id: `sec-${randomUUID()}`,
        accountId: account.id,
        isin: normalizeIsin(form.isin),
        name: form.name.trim(),
        currency: account.currency,
        quantityMicros: parseQuantityMicros(form.quantity, language),
        lastPriceMicros: priceMicros,
        lastPriceDate: priceMicros !== null ? parseAccountingDate(today()) : null,
        priceSource: priceMicros !== null ? 'manual' : null,
      });
    });
    if (ok) {
      setForm({ isin: '', name: '', quantity: '', price: '' });
      setAdding(false);
      showToast(t('Titolo salvato.'));
    }
  }

  async function saveManualPrice() {
    const holding = pricing;
    if (!holding) return;
    const ok = await run(async () => {
      const archive = await openArchive();
      const priceMicros = parsePriceMicros(priceText, language);
      if (tickerText.trim().toUpperCase() !== (holding.ticker ?? '')) await archive.updateSecurityTicker(holding.id, tickerText);
      if (priceMicros !== holding.lastPriceMicros) await archive.updateSecurityPrice(holding.id, priceMicros, parseAccountingDate(today()), 'manual');
    });
    if (ok) {
      setPricing(null);
      showToast(t('Prezzo aggiornato a mano.'));
    }
  }

  async function refreshFromProvider(holding: SecurityHolding) {
    await run(async () => {
      const archive = await openArchive();
      const fetched = await fetchSecurityPriceByIsin({
        isin: holding.isin, ticker: holding.ticker, currency: holding.currency, today: parseAccountingDate(today()),
        provider: providerSettings.provider, apiKey: providerSettings.apiKey,
      });
      if (!fetched.ok) {
        setError(lookupMessage(fetched, holding.currency, t));
        return;
      }
      await archive.updateSecurityPrice(holding.id, fetched.priceMicros, fetched.date, fetched.source, fetched.ticker);
      showToast(t('Prezzo aggiornato da {0}.', providerName[fetched.source]));
    });
  }

  async function deleteSecurity() {
    const holding = deleting;
    if (!holding) return;
    const ok = await run(async () => {
      const archive = await openArchive();
      await archive.deleteSecurity(holding.id);
    });
    setDeleting(null);
    if (ok) showToast(t('Titolo eliminato.'));
  }

  async function recordDividend() {
    const target = dividendTarget;
    if (!account || !target || !dividendAmount.trim()) return;
    const ok = await run(async () => {
      const archive = await openArchive();
      const amount = parseMoney(normalizeAmountInput(dividendAmount, language, account.currency), account.currency);
      await archive.recordDividend({
        id: `div-${randomUUID()}`, securityId: target.id, date: parseAccountingDate(dividendDate), amount,
        note: `${t('Dividendo')} ${target.name} (${target.isin})`,
      });
    });
    if (ok) {
      setDividendAmount('');
      showToast(t('Dividendo registrato e sommato agli Interessi.'));
    }
  }

  async function chooseBrokerFile() {
    if (picking.current) return;
    picking.current = true;
    setError('');
    try {
      const selected = await pickLocalTextFile();
      if (selected) {
        setBrokerFile(selected);
        setDateOrder(undefined);
        setPasting(false);
      }
    } catch {
      setError(t('Impossibile aprire il file. Riprova.'));
    } finally {
      picking.current = false;
    }
  }

  async function importBrokerRows() {
    if (!account || !parsed || !plan || plan.errors.length || plan.fresh === 0) return;
    let outcome = { applied: 0, skipped: 0 };
    const ok = await run(async () => {
      const archive = await openArchive();
      outcome = await archive.importBrokerRows(account.id, parsed, {
        dividendNote: (name, isin, taxMinor) => (taxMinor
          ? t('Dividendo {0} ({1}), netto della ritenuta di {2}', name, isin, formatAmount({ currency: account.currency, minorUnits: taxMinor }, language))
          : `${t('Dividendo')} ${name} (${isin})`),
        costNote: (kind, name) => `${t(kind === 'tax' ? 'Ritenuta' : 'Commissioni')} ${name}`,
        costCategory: kind => t(kind === 'tax' ? 'Tasse' : 'Commissioni'),
      });
    });
    if (ok) {
      setBrokerFile(null);
      setPasting(false);
      showToast(outcome.skipped
        ? t('Importate {0} righe dal CSV del broker, {1} già presenti.', outcome.applied, outcome.skipped)
        : outcome.applied === 1 ? t('Importata 1 riga dal CSV del broker.') : t('Importate {0} righe dal CSV del broker.', outcome.applied));
    }
  }

  const header = (
    <PageHeader title={t('Titoli e dividendi')}
      subtitle={t('Quantità per prezzo, sempre modificabile a mano. Dividendi e import dal broker. Valori lordi.')}
      back={() => (router.canGoBack() ? router.back() : router.replace('/investments'))}
      actions={account ? <Button label={t('Aggiungi titolo')} icon="plus" compact onPress={() => { setError(''); setAdding(true); }} /> : undefined} />
  );

  if (state.status !== 'ready') {
    return <Screen tabBar={false}>{header}<ArchiveStatus status={state.status} onRetry={retry} summary={false} /></Screen>;
  }

  const totalMinor = account ? accountSecuritiesTotalMinor(holdings, account.id, account.currency) : 0;
  const unpriced = holdings.filter(h => h.lastPriceMicros === null).length;

  const portfolio = account && (
    <Card key="portfolio">
      <CardHeader icon="chartUp" title={t('Portafoglio titoli')} />
      {securitiesAccounts.length > 1 && (
        <View style={styles.chips}>
          {securitiesAccounts.map(item => (
            <Chip key={item.id} icon="chartUp" label={item.name} selected={account.id === item.id}
              onPress={() => { setSelectedAccountId(item.id); setDividendSecurityId(''); }} />
          ))}
        </View>
      )}
      <View style={styles.summary}>
        <Text style={typography.label}>{t('Valore titoli lordo · {0}', account.name)}</Text>
        <Amount size={34} value={{ currency: account.currency, minorUnits: totalMinor }} />
        <Text style={typography.caption}>
          {holdings.length === 1 ? t('1 titolo') : t('{0} titoli', holdings.length)}
          {unpriced ? ` · ${unpriced === 1 ? t('1 senza prezzo') : t('{0} senza prezzo', unpriced)}` : ''}
        </Text>
      </View>
      {holdings.length === 0 ? (
        <EmptyState icon="chartUp" title={t('Nessun titolo in questo conto')}
          body={t('Aggiungi un titolo con ISIN, quantità e prezzo, oppure importa il CSV del broker.')}
          action={<Button label={t('Aggiungi titolo')} icon="plus" variant="secondary" fit onPress={() => setAdding(true)} />} />
      ) : (
        <View style={styles.list}>
          {holdings.map(holding => {
            const valueMinor = securityMarketValueMinor(holding.quantityMicros, holding.lastPriceMicros, holding.currency);
            const source = holding.priceSource === 'twelvedata' || holding.priceSource === 'eodhd' ? providerName[holding.priceSource]
              : holding.priceSource === 'broker' ? t('dal file del broker') : t('a mano');
            return (
              <Inset key={holding.id} style={styles.holding}>
                <View accessibilityLabel={holding.name} style={styles.holdingTop}>
                  <IconBadge icon="chartUp" tint={color.accent} />
                  <View style={styles.grow}>
                    <Text numberOfLines={3} style={typography.bodyStrong}>{holding.name}</Text>
                    <Text numberOfLines={1} style={typography.caption}>{holding.isin}</Text>
                  </View>
                  <View style={styles.right}>
                    {valueMinor !== null
                      ? <Amount value={{ currency: holding.currency, minorUnits: valueMinor }} />
                      : <Text style={typography.caption}>{t('Senza prezzo')}</Text>}
                  </View>
                </View>
                <View style={styles.priceLine}>
                  <Text style={typography.bodyStrong}>
                    {holding.lastPriceMicros !== null
                      ? t('{0} quote × {1}', formatQuantityMicros(holding.quantityMicros, language), formatPriceMicros(holding.lastPriceMicros, holding.currency, language))
                      : t('{0} quote', formatQuantityMicros(holding.quantityMicros, language))}
                  </Text>
                  <Text style={typography.caption}>
                    {holding.lastPriceMicros !== null && holding.lastPriceDate
                      ? t('Prezzo {0} del {1}', source, dateWithYear(holding.lastPriceDate, language, currentYear))
                      : t('Nessun prezzo: scrivilo a mano o aggiornalo dalla fonte online.')}
                  </Text>
                </View>
                <View style={styles.actions}>
                  <Button label={t('Modifica prezzo')} spoken={t('Modifica prezzo di {0}', holding.name)} icon="edit" variant="secondary" compact fit
                    disabled={busy} onPress={() => {
                      setError('');
                      setPricing(holding);
                      setTickerText(holding.ticker ?? '');
                      setPriceText(holding.lastPriceMicros !== null ? priceMicrosInput(holding.lastPriceMicros, holding.currency, language) : '');
                    }} />
                  {!!providerSettings.apiKey.trim() && (
                    <Button label={t('Aggiorna prezzo')} spoken={t('Aggiorna prezzo di {0}', holding.name)} icon="sync" variant="secondary" compact fit
                      disabled={busy} onPress={() => void refreshFromProvider(holding)} />
                  )}
                  <Button label={t('Elimina')} spoken={t('Elimina {0}', holding.name)} icon="trash" variant="ghost" compact fit
                    disabled={busy} onPress={() => setDeleting(holding)} />
                </View>
              </Inset>
            );
          })}
        </View>
      )}
      {manualOnly.length > 0 && (
        <Text style={typography.caption}>
          {t('{0}: con una scadenza e senza prezzo di mercato, restano con il valore scritto a mano in Investimenti.',
            manualOnly.map(a => a.name).join(', '))}
        </Text>
      )}
    </Card>
  );

  const dividendCard = account && (
    <Card key="dividend">
      <CardHeader icon="money" title={t('Registra dividendo o cedola')} />
      {holdings.length === 0 ? (
        <EmptyState icon="money" title={t('Prima serve un titolo')}
          body={t('Un dividendo o una cedola si collega a un titolo del conto e si somma agli Interessi ricevuti. Aggiungi un titolo o importa il CSV del broker.')} />
      ) : (
        <>
          <Text style={typography.caption}>{t('Si somma automaticamente agli Interessi ricevuti quest’anno.')}</Text>
          <View style={styles.chips}>
            {holdings.map(h => (
              <Chip key={h.id} label={h.name} selected={dividendTarget?.id === h.id} onPress={() => setDividendSecurityId(h.id)} />
            ))}
          </View>
          <Field label={t('Importo lordo ({0})', account.currency)} value={dividendAmount}
            onChangeText={setDividendAmount} inputMode="decimal" placeholder={language === 'it' ? '25,00' : '25.00'} />
          <View style={{ gap: space.sm }}>
            <Text style={typography.label}>{t('Data di accredito')}</Text>
            <DatePicker label={t('Data di accredito')} value={dividendDate} max={today()} onChange={setDividendDate} />
          </View>
          <Button label={t('Registra dividendo')} icon="check" fit disabled={busy || !dividendAmount.trim()}
            onPress={() => void recordDividend()} />
        </>
      )}
    </Card>
  );

  const importCard = account && (
    <Card key="import">
      <CardHeader icon="upload" title={t('Importa CSV del broker')} />
      <Text style={typography.caption}>
        {t('Colonne riconosciute: Data (o Data operazione), ISIN, Titolo, Operazione (Acquisto, Vendita, Dividendo), Quantità, Prezzo, Importo, Valuta. Vedi l’anteprima prima di importare: le righe già importate non si ripetono.')}
      </Text>
      {!brokerFile && !pasting && (
        <View style={styles.actions}>
          <Button label={t('Scegli il CSV del broker')} icon="download" fit disabled={busy} onPress={() => void chooseBrokerFile()} />
          <Button label={t('Incolla il testo')} icon="copy" variant="ghost" fit onPress={() => { setPasting(true); setBrokerFile({ name: '', text: '' }); }} />
        </View>
      )}
      {pasting && (
        <Field label={t('Contenuto CSV del broker')} value={brokerFile?.text ?? ''} multiline style={styles.paste}
          onChangeText={text => setBrokerFile({ name: '', text })}
          placeholder={t('Data operazione;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta')} />
      )}
      {parsed && plan && (
        <View style={styles.preview}>
          <Text style={typography.bodyStrong} numberOfLines={1}>{brokerFile?.name || t('Testo incollato')}</Text>
          <Text style={typography.caption}>
            {parsed.numberFormat === 'comma' ? t('Numeri letti con la virgola per i decimali (1.234,56).') : t('Numeri letti con il punto per i decimali (1,234.56).')}
          </Text>
          {parsed.dateOrderAmbiguous && (
            <View style={{ gap: space.sm }}>
              <Text style={typography.label}>{t('Come sono scritte le date?')}</Text>
              <Segmented value={parsed.dateOrder ?? 'none'}
                onChange={value => { if (value !== 'none') setDateOrder(value); }}
                options={[{ value: 'dmy', label: t('Giorno/mese') }, { value: 'mdy', label: t('Mese/giorno') }]} />
            </View>
          )}
          <View style={styles.stats}>
            <Inset style={styles.stat}>
              <Text style={typography.label}>{t('Nuove')}</Text>
              <Text style={typography.heading}>{plan.fresh}</Text>
            </Inset>
            <Inset style={styles.stat}>
              <Text style={typography.label}>{t('Già importate')}</Text>
              <Text style={typography.heading}>{plan.duplicates}</Text>
            </Inset>
            <Inset style={styles.stat}>
              <Text style={typography.label}>{t('Errori')}</Text>
              <Text style={[typography.heading, plan.errors.length > 0 && { color: color.negative }]}>{plan.errors.length}</Text>
            </Inset>
          </View>
          {plan.errors.length > 0 && (
            <View style={styles.errors}>
              {plan.errors.slice(0, 8).map((issue, index) => (
                <Text key={`${issue.line}-${index}`} style={styles.errorLine}>{issueMessage(issue, account.currency, t)}</Text>
              ))}
              {plan.errors.length > 8 && <Text style={typography.caption}>{t('…e altri {0} errori.', plan.errors.length - 8)}</Text>}
            </View>
          )}
          {plan.warnings.length > 0 && (
            <View style={styles.errors}>
              {plan.warnings.slice(0, 6).map((issue, index) => (
                <Text key={`w-${issue.line}-${index}`} style={typography.caption}>{issueMessage(issue, account.currency, t)}</Text>
              ))}
              {plan.warnings.length > 6 && <Text style={typography.caption}>{t('…e altre {0} note.', plan.warnings.length - 6)}</Text>}
            </View>
          )}
          {plan.items.filter(item => !item.duplicate).slice(0, 8).map(({ row, taxMinor, nettedInto }) => {
            const look = actionLook[row.action];
            const cost = row.action === 'tax' || row.action === 'fee';
            return (
              <View key={row.line} style={styles.previewRow}>
                <IconBadge icon={look.icon} tint={look.tint} size={32} />
                <View style={styles.grow}>
                  <Text numberOfLines={3} style={typography.bodyStrong}>{t(look.label)} · {row.name}</Text>
                  <Text numberOfLines={2} style={typography.caption}>
                    {dateWithYear(row.date, language, currentYear)}
                    {row.action === 'buy' || row.action === 'sell'
                      ? ` · ${t('{0} quote', formatQuantityMicros(row.quantityMicros, language))}${row.priceMicros !== null ? ` × ${formatPriceMicros(row.priceMicros, row.currency, language)}` : ''}`
                      : nettedInto !== undefined ? ` · ${t('sottratta dal dividendo')}`
                        : taxMinor ? ` · ${t('netto della ritenuta')}`
                          : cost ? ` · ${t('spesa del conto')}` : ''}
                  </Text>
                </View>
                <Amount value={{ currency: row.currency, minorUnits: cost ? -row.amountMinor : row.action === 'dividend' ? row.amountMinor - (taxMinor ?? 0) : row.amountMinor }}
                  tone={row.action === 'dividend' ? 'positive' : cost ? 'negative' : undefined} />
              </View>
            );
          })}
          {plan.fresh > 8 && <Text style={typography.caption}>{t('…e altre {0} righe.', plan.fresh - 8)}</Text>}
          {plan.errors.length > 0 ? (
            <Text style={typography.caption}>{t('L’import è tutto o niente: correggi le righe con errori nel file e sceglilo di nuovo.')}</Text>
          ) : plan.fresh === 0 && parsed.rows.length > 0 ? (
            <Text style={typography.caption}>{t('Tutte le righe di questo file sono già state importate.')}</Text>
          ) : null}
          <View style={styles.actions}>
            <Button label={plan.fresh === 1 ? t('Importa 1 riga') : t('Importa {0} righe', plan.fresh)} icon="check" fit
              disabled={busy || plan.errors.length > 0 || plan.fresh === 0} onPress={() => void importBrokerRows()} />
            <Button label={t('Annulla')} variant="secondary" fit onPress={() => { setBrokerFile(null); setPasting(false); }} />
          </View>
        </View>
      )}
    </Card>
  );

  const providerCard = (
    <Card key="provider">
      <CardHeader icon="key" title={t('Fonte prezzi gratuita')} />
      <Text style={typography.caption}>{t('Aggiornamento solo a richiesta, senza scraping. La chiave resta solo su questo dispositivo. Se la fonte non risponde rimane l’ultimo prezzo salvato.')}</Text>
      <Segmented value={providerSettings.provider}
        onChange={value => changeProviderSettings({ ...providerSettings, provider: value as MarketPriceProvider })}
        options={[{ value: 'twelvedata', label: 'Twelve Data' }, { value: 'eodhd', label: 'EODHD' }]} />
      <Field label={t('Chiave API personale gratuita')} value={providerSettings.apiKey}
        onChangeText={apiKey => changeProviderSettings({ ...providerSettings, apiKey })}
        autoCapitalize="none" autoComplete="off" secureTextEntry placeholder={t('Facoltativa: i prezzi a mano funzionano sempre')} />
    </Card>
  );

  return (
    <Screen tabBar={false}>
      {header}
      {!!error && (
        <View accessibilityRole="alert" style={styles.alert}>
          <Text style={styles.alertText}>{error}</Text>
        </View>
      )}
      {!account ? (
        <Card>
          <EmptyState icon="chartUp" title={t('Nessun conto titoli')}
            body={investmentAccounts.length
              ? t('Buoni e depositi con scadenza non hanno un prezzo di mercato: restano con il valore scritto a mano. Crea in Conti un conto di tipo Investimenti senza scadenza per i titoli.')
              : t('Crea prima un conto di tipo Investimenti in Conti per aggiungere titoli, prezzi e dividendi.')}
            action={<Button label={t('Vai a Conti')} icon="wallet" fit href="/accounts" />} />
        </Card>
      ) : (
        desktop ? (
          <Columns ratios={[1.15, 1]}>{[
            <View key="left" style={styles.stack}>{portfolio}{providerCard}</View>,
            <View key="right" style={styles.stack}>{dividendCard}{importCard}</View>,
          ]}</Columns>
        ) : (
          <View style={styles.stack}>{portfolio}{dividendCard}{importCard}{providerCard}</View>
        )
      )}

      <Sheet visible={adding} onClose={() => setAdding(false)} title={t('Aggiungi titolo o fondo')}>
        {!!error && <Text accessibilityRole="alert" style={styles.errorLine}>{error}</Text>}
        <Field label="ISIN" value={form.isin} onChangeText={isin => setForm({ ...form, isin })} autoCapitalize="characters" placeholder="IE00B4L5Y983" />
        <Field label={t('Nome del titolo')} value={form.name} onChangeText={name => setForm({ ...form, name })} placeholder={t('Per esempio, ETF Globale')} />
        <Field label={t('Quantità')} value={form.quantity} onChangeText={quantity => setForm({ ...form, quantity })} inputMode="decimal"
          placeholder={language === 'it' ? '12,345' : '12.345'} />
        <Field label={t('Prezzo unitario a mano (facoltativo)')} value={form.price} onChangeText={price => setForm({ ...form, price })} inputMode="decimal"
          placeholder={language === 'it' ? '82,1234' : '82.1234'} />
        <Text style={typography.caption}>{t('Quantità e prezzo accettano fino a 6 decimali. Il valore è quantità per prezzo, arrotondato al centesimo.')}</Text>
        <Button label={t('Salva titolo')} icon="plus" disabled={busy || !form.isin.trim() || !form.name.trim() || !form.quantity.trim()}
          onPress={() => void addSecurity()} />
      </Sheet>

      <Sheet visible={pricing !== null} onClose={() => setPricing(null)} title={pricing ? t('Prezzo di {0}', pricing.name) : ''}>
        {!!error && <Text accessibilityRole="alert" style={styles.errorLine}>{error}</Text>}
        {pricing && (
          <>
            <Field label={t('Prezzo unitario ({0})', pricing.currency)} value={priceText} onChangeText={setPriceText} inputMode="decimal" autoFocus
              placeholder={language === 'it' ? '82,1234' : '82.1234'} />
            <Text style={typography.caption}>{t('Fino a 6 decimali. Il prezzo vale da oggi e resta finché non lo cambi.')}</Text>
            <Field label={t('Simbolo per la fonte online (facoltativo)')} value={tickerText} onChangeText={setTickerText} autoCapitalize="characters"
              autoComplete="off" placeholder="SWDA:XMIL" />
            <Text style={typography.caption}>{t('Twelve Data vuole simbolo e mercato (SWDA:XMIL); EODHD trova il titolo dall’ISIN (SWDA.LSE). Se lo lasci vuoto, Quadra lo cerca gratis con OpenFIGI.')}</Text>
            <Button label={t('Salva prezzo')} icon="check" disabled={busy || !priceText.trim()} onPress={() => void saveManualPrice()} />
          </>
        )}
      </Sheet>

      <ConfirmDialog visible={deleting !== null} onClose={() => setDeleting(null)} onConfirm={() => void deleteSecurity()} busy={busy}
        title={deleting ? t('Eliminare {0}?', deleting.name) : ''}
        body={t('I dividendi già registrati restano tra le entrate, senza collegamento al titolo. Se importi di nuovo lo stesso file del broker, acquisti e vendite ricreano il titolo; dividendi e costi non si ripetono.')} confirmLabel={t('Elimina titolo')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  summary: { gap: space.xs },
  list: { gap: space.sm },
  holding: { gap: space.sm },
  priceLine: { gap: 2 },
  holdingTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1, minWidth: 0 },
  right: { alignItems: 'flex-end', flexShrink: 0, maxWidth: '45%' },
  preview: { gap: space.md },
  stats: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, gap: 2 },
  errors: { gap: space.xs },
  errorLine: { ...typography.caption, color: color.negative },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  paste: { minHeight: 120, textAlignVertical: 'top' },
  alert: { backgroundColor: color.dangerSurface, borderRadius: radius.inset, padding: space.md },
  alertText: { ...typography.body, color: color.negative },
});

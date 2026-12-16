import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { isInvestmentAccount } from '@/domain/ledger/investments';
import { parseMoney } from '@/domain/ledger/money';
import {
  accountSecuritiesTotalMinor, formatQuantityMicros, normalizeIsin, parseBrokerCsv, parseQuantityMicros, securityMarketValueMinor,
} from '@/domain/ledger/securities';
import type { SecurityHolding } from '@/domain/ledger/securities';
import {
  fetchSecurityPriceByIsin, readPriceProviderSettings, savePriceProviderSettings,
} from '@/features/investments/market-prices';
import type { MarketPriceProvider } from '@/features/investments/market-prices';
import { getLocalArchive } from '@/features/local-ledger/database';
import { today } from '@/features/local-ledger/presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, Field, Inset, LoadingState, PageHeader, Screen, Segmented,
} from '@/ui/components';
import { normalizeAmountInput } from '@/ui/format';
import { color, space, type as typography } from '@/ui/theme';

/**
 * P8-04 · Securities (ISIN + quantity × price), manual and on-demand free price lookup (DP4),
 * dividends/coupons linked to securities, and broker CSV import.
 */
export default function SecuritiesScreen() {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { state, refresh } = useLocalSnapshot();
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [isin, setIsin] = useState('');
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [manualPrice, setManualPrice] = useState('');
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editingPriceText, setEditingPriceText] = useState('');
  const [dividendSecurityId, setDividendSecurityId] = useState<string>('');
  const [dividendAmount, setDividendAmount] = useState('');
  const [brokerCsv, setBrokerCsv] = useState('');
  const [providerSettings, setProviderSettings] = useState(readPriceProviderSettings);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const investmentAccounts = (snapshot?.accounts ?? []).filter(a => !a.archived && isInvestmentAccount(a));
  const account = investmentAccounts.find(a => a.id === selectedAccountId) ?? investmentAccounts[0];
  const holdings = (snapshot?.securities ?? []).filter(s => !s.archived && (!account || s.accountId === account.id));
  const csvPreview = brokerCsv.trim() ? parseBrokerCsv(brokerCsv) : null;

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Non sono riuscito a salvare. Riprova.'));
    } finally {
      setBusy(false);
    }
  }

  async function addSecurity() {
    if (!account) return;
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      const normalized = normalizeIsin(isin);
      const quantityMicros = parseQuantityMicros(quantity);
      const priceMinor = manualPrice.trim()
        ? parseMoney(normalizeAmountInput(manualPrice, language), account.currency).minorUnits
        : null;
      await archive.saveSecurity({
        id: `sec-${Date.now()}`,
        accountId: account.id,
        isin: normalized,
        name: name.trim(),
        currency: account.currency,
        quantityMicros,
        lastPriceMinor: priceMinor,
        lastPriceDate: priceMinor !== null ? parseAccountingDate(today()) : null,
        priceSource: priceMinor !== null ? 'manual' : null,
      });
      setIsin('');
      setName('');
      setQuantity('');
      setManualPrice('');
      setMessage(t('Titolo salvato.'));
    });
  }

  async function saveManualPrice(holding: SecurityHolding) {
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      const priceMinor = parseMoney(normalizeAmountInput(editingPriceText, language), holding.currency).minorUnits;
      await archive.updateSecurityPrice(holding.id, priceMinor, parseAccountingDate(today()), 'manual');
      setEditingPriceId(null);
      setEditingPriceText('');
      setMessage(t('Prezzo aggiornato a mano.'));
    });
  }

  async function refreshFromProvider(holding: SecurityHolding) {
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      const fetched = await fetchSecurityPriceByIsin({
        isin: holding.isin,
        ticker: holding.ticker,
        currency: holding.currency,
        today: parseAccountingDate(today()),
        provider: providerSettings.provider,
        apiKey: providerSettings.apiKey,
      });
      if (!fetched) {
        setError(t('Prezzo non disponibile dalla fonte online. Rimane l’ultimo prezzo salvato.'));
        return;
      }
      await archive.updateSecurityPrice(holding.id, fetched.priceMinor, fetched.date, fetched.source, fetched.ticker);
      setMessage(t('Prezzo aggiornato da {0}.', fetched.source === 'twelvedata' ? 'Twelve Data' : 'EODHD'));
    });
  }

  async function recordDividend() {
    const target = holdings.find(h => h.id === dividendSecurityId) ?? holdings[0];
    if (!account || !target || !dividendAmount.trim()) return;
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      const amount = parseMoney(normalizeAmountInput(dividendAmount, language), account.currency);
      const id = `div-${Date.now()}`;
      await archive.saveMovement({
        id,
        type: 'income',
        date: parseAccountingDate(today()),
        accountId: account.id,
        amount,
        note: `${t('Dividendo')} ${target.name} (${target.isin})`,
      }, '', '');
      await archive.setMovementSecurity(id, target.id);
      setDividendAmount('');
      setMessage(t('Dividendo registrato e sommato agli Interessi.'));
    });
  }

  async function importBrokerRows() {
    if (!account || !csvPreview || csvPreview.rows.length === 0) return;
    await run(async () => {
      const archive = await getLocalArchive();
      if (!archive) throw new Error('Archive unavailable');
      const existingByIsin = new Map(holdings.map(h => [h.isin, h]));
      for (const row of csvPreview.rows) {
        let holding = existingByIsin.get(row.isin);
        if (!holding) {
          const id = `sec-${Date.now()}-${row.line}`;
          const qty = row.action === 'buy' ? row.quantityMicros : 0;
          await archive.saveSecurity({
            id, accountId: account.id, isin: row.isin, name: row.name, currency: row.currency,
            quantityMicros: qty, lastPriceMinor: row.priceMinor, lastPriceDate: row.priceMinor !== null ? row.date : null,
            priceSource: row.priceMinor !== null ? 'manual' : null,
          });
          holding = {
            id, accountId: account.id, isin: row.isin, name: row.name, ticker: null, currency: row.currency,
            quantityMicros: qty, lastPriceMinor: row.priceMinor, lastPriceDate: row.priceMinor !== null ? row.date : null,
            priceSource: row.priceMinor !== null ? 'manual' : null, archived: false,
          };
          existingByIsin.set(row.isin, holding);
        } else if (row.action === 'buy' || row.action === 'sell') {
          const delta = row.action === 'buy' ? row.quantityMicros : -row.quantityMicros;
          const nextQty = Math.max(0, holding.quantityMicros + delta);
          await archive.saveSecurity({
            ...holding,
            quantityMicros: nextQty,
            lastPriceMinor: row.priceMinor ?? holding.lastPriceMinor,
            lastPriceDate: row.priceMinor !== null ? row.date : holding.lastPriceDate,
          });
        }
        if (row.action === 'dividend' && row.amountMinor > 0) {
          const movId = `broker-div-${Date.now()}-${row.line}`;
          await archive.saveMovement({
            id: movId, type: 'income', date: row.date, accountId: account.id,
            amount: { currency: row.currency, minorUnits: row.amountMinor },
            note: `${t('Dividendo')} ${row.name} (${row.isin})`,
          }, '', '');
          await archive.setMovementSecurity(movId, holding.id);
        }
      }
      setBrokerCsv('');
      setMessage(t('Importati {0} movimenti dal CSV del broker.', csvPreview.rows.length));
    });
  }

  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Titoli e dividendi')}
        subtitle={t('ISIN, quantità per prezzo (sempre modificabile a mano), dividendi e import dal broker. Valori lordi.')}
        back={() => (router.canGoBack() ? router.back() : router.replace('/investments'))} />
      {!!message && <Text accessibilityLiveRegion="polite" style={typography.body}>{message}</Text>}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {!snapshot ? <LoadingState summary={false} rows={3} /> : investmentAccounts.length === 0 ? (
        <EmptyState icon="chartUp" title={t('Nessun conto di investimento')}
          body={t('Crea prima un conto di tipo Investimenti in Conti per aggiungere titoli, prezzi e dividendi.')}
          action={<Button label={t('Vai a Conti')} icon="wallet" href="/accounts" />} />
      ) : (
        <Columns ratios={[1.15, 1]}>{[
          <View key="left" style={styles.stack}>
            <Card>
              <CardHeader icon="chartUp" title={t('Portafoglio titoli')} />
              <View style={styles.chips}>
                {investmentAccounts.map(item => (
                  <Chip key={item.id} icon="chartUp" label={item.name} selected={account?.id === item.id}
                    onPress={() => setSelectedAccountId(item.id)} />
                ))}
              </View>
              {account && (
                <Inset style={styles.rowBetween}>
                  <Text style={typography.caption}>{t('Valore titoli lordo')}</Text>
                  <Amount size={20} value={{ currency: account.currency, minorUnits: accountSecuritiesTotalMinor(holdings, account.id, account.currency) }} />
                </Inset>
              )}
              {holdings.length === 0 ? (
                <Text style={typography.caption}>{t('Nessun titolo in questo conto. Aggiungine uno qui sotto o importa il CSV del broker.')}</Text>
              ) : holdings.map(holding => {
                const valueMinor = securityMarketValueMinor(holding.quantityMicros, holding.lastPriceMinor);
                return (
                  <Inset key={holding.id} style={styles.stack}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={typography.bodyStrong}>{holding.name}</Text>
                        <Text style={typography.caption}>{holding.isin} · {t('Quantità {0}', formatQuantityMicros(holding.quantityMicros))}</Text>
                      </View>
                      {valueMinor !== null ? <Amount value={{ currency: holding.currency, minorUnits: valueMinor }} /> : <Text style={typography.caption}>—</Text>}
                    </View>
                    <Text style={typography.caption}>
                      {holding.lastPriceMinor !== null
                        ? t('Ultimo prezzo: {0} ({1})', `${(holding.lastPriceMinor / 100).toFixed(2)} ${holding.currency}`, holding.lastPriceDate ?? '')
                        : t('Nessun prezzo inserito')}
                    </Text>
                    {editingPriceId === holding.id ? (
                      <View style={styles.stack}>
                        <Field label={t('Prezzo unitario ({0})', holding.currency)} value={editingPriceText} onChangeText={setEditingPriceText} inputMode="decimal" />
                        <View style={styles.actions}>
                          <Button label={t('Salva prezzo')} compact fit disabled={busy || !editingPriceText.trim()} onPress={() => void saveManualPrice(holding)} />
                          <Button label={t('Annulla')} variant="secondary" compact fit onPress={() => setEditingPriceId(null)} />
                        </View>
                      </View>
                    ) : (
                      <View style={styles.actions}>
                        <Button label={t('Prezzo a mano')} variant="secondary" compact fit disabled={busy}
                          onPress={() => { setEditingPriceId(holding.id); setEditingPriceText(''); }} />
                        <Button label={t('Aggiorna prezzo')} icon="sync" variant="secondary" compact fit
                          disabled={busy || !providerSettings.apiKey.trim()}
                          onPress={() => void refreshFromProvider(holding)} />
                      </View>
                    )}
                  </Inset>
                );
              })}
            </Card>
            <Card>
              <CardHeader icon="plus" title={t('Aggiungi titolo o fondo')} />
              <Field label="ISIN" value={isin} onChangeText={setIsin} autoCapitalize="characters" placeholder="IE00B4L5Y983" />
              <Field label={t('Nome del titolo')} value={name} onChangeText={setName} placeholder={t('Per esempio, ETF Globale')} />
              <Field label={t('Quantità')} value={quantity} onChangeText={setQuantity} inputMode="decimal" placeholder="10,5" />
              <Field label={t('Prezzo unitario a mano (facoltativo)')} value={manualPrice} onChangeText={setManualPrice} inputMode="decimal" placeholder="95,40" />
              <Button label={t('Salva titolo')} icon="plus" fit disabled={busy || !isin.trim() || !name.trim() || !quantity.trim()}
                onPress={() => void addSecurity()} />
            </Card>
          </View>,
          <View key="right" style={styles.stack}>
            <Card>
              <CardHeader icon="money" title={t('Registra dividendo o cedola')} />
              <Text style={typography.caption}>{t('Si somma automaticamente agli Interessi ricevuti quest’anno.')}</Text>
              {holdings.length > 0 && (
                <>
                  <View style={styles.chips}>
                    {holdings.map(h => (
                      <Chip key={h.id} label={h.name} selected={(dividendSecurityId || holdings[0]?.id) === h.id}
                        onPress={() => setDividendSecurityId(h.id)} />
                    ))}
                  </View>
                  <Field label={t('Importo lordo ({0})', account?.currency ?? 'EUR')} value={dividendAmount}
                    onChangeText={setDividendAmount} inputMode="decimal" placeholder="25,00" />
                  <Button label={t('Registra dividendo')} icon="check" fit disabled={busy || !dividendAmount.trim()}
                    onPress={() => void recordDividend()} />
                </>
              )}
            </Card>
            <Card>
              <CardHeader icon="upload" title={t('Importa CSV del broker')} />
              <Text style={typography.caption}>{t('Incolla righe con colonne Data, ISIN, Titolo, Tipo (Acquisto/Vendita/Dividendo), Quantità, Prezzo, Importo, Valuta.')}</Text>
              <Field label={t('Contenuto CSV del broker')} value={brokerCsv} onChangeText={setBrokerCsv} multiline
                placeholder="Data,ISIN,Titolo,Tipo,Quantita,Prezzo,Importo,Valuta" />
              {csvPreview && (
                <Text style={typography.caption}>
                  {t('{0} righe valide, {1} errori', csvPreview.rows.length, csvPreview.errors.length)}
                </Text>
              )}
              <Button label={t('Importa movimenti broker')} icon="upload" variant="secondary" fit
                disabled={busy || !csvPreview || csvPreview.rows.length === 0} onPress={() => void importBrokerRows()} />
            </Card>
            <Card>
              <CardHeader icon="key" title={t('Fonte prezzi gratuita')} />
              <Text style={typography.caption}>{t('Aggiornamento solo a richiesta, senza scraping. La chiave resta solo su questo dispositivo. Se la fonte non risponde rimane l’ultimo prezzo salvato.')}</Text>
              <Segmented value={providerSettings.provider}
                onChange={value => {
                  const next = { ...providerSettings, provider: value as MarketPriceProvider };
                  setProviderSettings(next);
                  savePriceProviderSettings(next);
                }}
                options={[{ value: 'twelvedata', label: 'Twelve Data' }, { value: 'eodhd', label: 'EODHD' }]} />
              <Field label={t('Chiave API personale gratuita')} value={providerSettings.apiKey}
                onChangeText={apiKey => {
                  const next = { ...providerSettings, apiKey };
                  setProviderSettings(next);
                  savePriceProviderSettings(next);
                }}
                autoCapitalize="none" autoComplete="off" secureTextEntry placeholder={t('Facoltativa: i prezzi a mano funzionano sempre')} />
            </Card>
          </View>,
        ]}</Columns>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  error: { ...typography.body, color: color.negative },
});

import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Link, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { csvHeader } from '@/features/import-one-money/column-mapping';
import type { CsvMapping } from '@/features/import-one-money/column-mapping';
import CsvMappingForm from '@/features/import-one-money/csv-mapping-form';
import { pickLocalTextFile } from '@/features/local-ledger/pick-file';
import { type OneMoneyPreview, previewOneMoneyImport } from '@/features/import-one-money/preview';
import type { ImportFile, ImportOutcome, LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { palette } from '@/features/local-ledger/presentation';

type ReadyPreview = Extract<OneMoneyPreview, { status: 'preview' }>;
type NativeImport = {
  archive: LedgerArchive;
  input: ImportFile;
  candidates: Awaited<ReturnType<LedgerArchive['prepareImport']>>['candidates'];
  recorded: number;
};
type InvalidRow = Extract<ReadyPreview['rows'][number], { status: 'invalid' }>;

const issueMessages: Record<InvalidRow['issue']['code'], string> = {
  required_value: 'Campo obbligatorio',
  invalid_movement_type: 'Tipo di movimento non riconosciuto',
  invalid_date: 'Data non valida',
  unsupported_currency: 'Valuta non supportata',
  invalid_amount: 'Importo non valido',
  malformed_csv: 'Formato CSV non valido',
  unclosed_quote: 'Virgolette non chiuse',
  wrong_column_count: 'Numero di colonne errato',
  invalid_movement: 'Controlla i conti e gli importi del trasferimento',
};

const headerMessages: Record<Extract<OneMoneyPreview, { status: 'invalid_header' }>['issue'], string> = {
  missing_header: 'Il file è vuoto o manca l’intestazione.',
  invalid_header: 'L’intestazione non corrisponde all’esportazione italiana di 1Money.',
  malformed_csv: 'L’intestazione contiene campi CSV non validi.',
  unclosed_quote: 'L’intestazione contiene virgolette non chiuse.',
};

export default function ImportScreen() {
  const { t, formatDelta, dateFormat } = useLedgerPresentation();
  const router = useRouter();
  const picking = useRef(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{ name: string; preview: ReadyPreview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nativeImport, setNativeImport] = useState<NativeImport | null>(null);
  const [pendingMapping, setPendingMapping] = useState<{ name: string; text: string; header: string[] } | null>(null);
  const [selectedLines, setSelectedLines] = useState<number[]>([]);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const [showCategories, setShowCategories] = useState(false);

  async function selectFile() {
    if (picking.current) return;
    picking.current = true;
    setBusy(true);
    try {
      const selected = await pickLocalTextFile();
      if (!selected) return;

      setPendingMapping(null);
      await openPreview(selected);
    } catch {
      setFile(null);
      setNativeImport(null);
      setOutcome(null);
      setError(t('Impossibile aprire il file o l’archivio locale. Riprova.'));
    } finally {
      picking.current = false;
      setBusy(false);
    }
  }

  async function openPreview(selected: { name: string; text: string }, mapping?: CsvMapping) {
    const archive = await getLocalArchive();
    let preview: OneMoneyPreview;
    let local: NativeImport | null = null;
    if (archive) {
      const text = selected.text.replace(/^\uFEFF/, '');
      const id = await digestStringAsync(CryptoDigestAlgorithm.SHA256, text);
      const input = { name: selected.name, id, text, mapping };
      const prepared = await archive.prepareImport(input);
      preview = prepared.preview;
      local = { archive, input, candidates: prepared.candidates, recorded: prepared.recorded };
    } else {
      preview = previewOneMoneyImport(selected.text, [], mapping);
    }
    setOutcome(null);
    setSelectedLines([]);
    setNativeImport(null);
    setShowAllAccounts(false);
    setShowCategories(false);
    if (preview.status === 'invalid_header') {
      setFile(null);
      const header = Platform.OS === 'web' && !mapping && preview.issue === 'invalid_header' ? csvHeader(selected.text) : null;
      if (header && header.length >= 6) {
        setPendingMapping({ ...selected, header });
        setError(null);
        return;
      }
      setError(t('Riga {0}. {1}', preview.line, t(headerMessages[preview.issue])));
    } else {
      setFile({ name: selected.name, preview });
      setNativeImport(local);
      setError(null);
    }
  }

  async function applyMapping(mapping: CsvMapping) {
    if (!pendingMapping || picking.current) return;
    picking.current = true;
    setBusy(true);
    try {
      await openPreview(pendingMapping, mapping);
      setPendingMapping(null);
    } catch {
      setError(t('Impossibile applicare le associazioni. Riprova.'));
    } finally {
      picking.current = false;
      setBusy(false);
    }
  }

  async function confirm() {
    if (!nativeImport || picking.current) return;
    picking.current = true;
    setBusy(true);
    setError(null);
    try {
      setOutcome(await nativeImport.archive.confirmImport(nativeImport.input, selectedLines));
    } catch {
      setError(t('Salvataggio non riuscito. L’archivio è rimasto intatto. Riprova.'));
    } finally {
      picking.current = false;
      setBusy(false);
    }
  }

  async function reviewAgain() {
    if (!nativeImport || picking.current) return;
    picking.current = true;
    setBusy(true);
    try {
      const prepared = await nativeImport.archive.prepareImport(nativeImport.input);
      if (prepared.preview.status !== 'preview') throw new Error('Missing preview');
      setFile({ name: nativeImport.input.name, preview: prepared.preview });
      setNativeImport({ ...nativeImport, candidates: prepared.candidates, recorded: prepared.recorded });
      setSelectedLines([]);
      setOutcome(null);
      setError(null);
    } catch {
      setError(t('Impossibile aggiornare l’anteprima. Riprova.'));
    } finally {
      picking.current = false;
      setBusy(false);
    }
  }

  function goBack() {
    router.dismissTo('/');
  }

  const preview = file?.preview;
  const count = preview ? preview.counts.expense + preview.counts.income + preview.counts.transfer : 0;
  const accountsToCreate = preview?.accounts.filter((account) => account.status === 'proposed').length ?? 0;
  const accounts = showAllAccounts ? preview?.accounts : preview?.accounts.slice(0, 3);
  const deltas = new Map(
    preview?.totals.status === 'ready' ? preview.totals.deltas.map(({ accountId, amount }) => [accountId, amount]) : [],
  );

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView key={outcome ? 'result' : 'preview'} contentContainerStyle={styles.content}>
        <View>
          <Pressable accessibilityRole="button" onPress={goBack} style={styles.textButton}>
            <Text style={styles.link}>{t('‹ Torna alla Home')}</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>{t('Importa storico')}</Text>
        </View>
        <View style={styles.steps}>
          {['File', t('Anteprima'), t('Esito')].map((step, index) => {
            const activeStep = outcome ? 2 : preview ? 1 : 0;
            const current = index === activeStep;
            return (
              <View key={step} style={[styles.step, index <= activeStep && styles.stepReached]}>
                <Text
                  accessibilityLabel={current ? t('{0}, passaggio corrente', step) : step}
                  style={[styles.secondary, current && styles.currentStep]}>
                  {step}
                </Text>
              </View>
            );
          })}
        </View>

        {error && <Text accessibilityRole="alert" style={styles.warning}>{error}</Text>}

        {outcome ? (
          <View style={styles.summary}>
            <Text accessibilityRole="header" style={styles.heading}>{t('Esito dell’importazione')}</Text>
            <Text accessibilityLiveRegion="polite" style={styles.count}>{outcome.written} {t('salvati')}</Text>
            <Text style={styles.body}>{outcome.skipped} {t('già registrati ·')} {outcome.invalid} {t('non validi ·')} {outcome.review} {t('da rivedere')}</Text>
            {outcome.review > 0 && (
              <Pressable accessibilityRole="button" disabled={busy} onPress={reviewAgain} style={styles.textButton}>
                <Text style={styles.link}>{t('Torna all’anteprima')}</Text>
              </Pressable>
            )}
            <Link href="/archive" style={styles.link}>{t('Apri conti, storico e importazioni')}</Link>
          </View>
        ) : file && preview ? (
          <>
            <View style={styles.summary}>
              <Text style={styles.secondary}>{file.name}</Text>
              {preview.period && (
                <Text style={styles.secondary}>
                  {dateFormat.format(new Date(preview.period.from))} – {dateFormat.format(new Date(preview.period.to))}
                </Text>
              )}
              <Text accessibilityLiveRegion="polite" style={styles.count}>
                {count} {count === 1 ? t('movimento') : t('movimenti')}
              </Text>
              <Text style={styles.body}>
                {preview.counts.expense} {t('spese ·')} {preview.counts.income} {t('entrate ·')} {preview.counts.transfer} {t('trasferimenti')}
              </Text>
            </View>

            <View>
              <Text accessibilityRole="header" style={styles.heading}>{t('Variazioni per conto')}</Text>
              <Text style={styles.secondary}>
                {accountsToCreate === 1 ? t('1 conto da creare') : t('{0} conti da creare', accountsToCreate)}
              </Text>
              {preview.totals.status === 'out_of_range' && (
                <Text style={styles.warning}>{t('Una variazione supera il limite rappresentabile.')}</Text>
              )}
              {accounts?.map((account) => {
                const delta = deltas.get(account.id);
                return (
                  <View key={account.id} style={styles.row}>
                    <Text style={styles.accountName}>{account.name} · {account.currency}</Text>
                    {delta && (
                      <Text style={[styles.amount, delta.minorUnits > 0 && styles.positive]}>
                        {formatDelta(delta)}
                      </Text>
                    )}
                  </View>
                );
              })}
              {preview.accounts.length > 3 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showAllAccounts }}
                  onPress={() => setShowAllAccounts(!showAllAccounts)}
                  style={styles.textButton}>
                  <Text style={styles.link}>
                    {showAllAccounts ? t('Mostra meno conti') : t('Mostra tutti i conti')}
                  </Text>
                </Pressable>
              )}
              {preview.accounts.length === 0 && <Text style={styles.secondary}>{t('Nessun conto nei movimenti validi.')}</Text>}
            </View>

            {preview.categories.length > 0 && (
              <View style={styles.section}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showCategories }}
                  onPress={() => setShowCategories(!showCategories)}
                  style={styles.textButton}>
                  <Text style={styles.link}>
                    {preview.categories.length === 1 ? t('1 categoria da creare') : t('{0} categorie da creare', preview.categories.length)}
                  </Text>
                </Pressable>
                {showCategories && (
                  <Text style={styles.body}>{preview.categories.map(({ name }) => name).join(' · ')}</Text>
                )}
              </View>
            )}

            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.heading}>{t('Righe da rivedere')}</Text>
              <Text style={styles.secondary}>
                {preview.counts.invalid} {t('non valide ·')} {preview.counts.review} {t('da verificare')}
              </Text>
              {preview.rows.map((row) => {
                if (row.status === 'ready') return null;
                if (row.status === 'invalid') {
                  const column = 'column' in row.issue ? ` · ${t(row.issue.column)}` : '';
                  return (
                    <Text key={row.source.line} style={styles.warning}>
                      {t('Riga')} {row.source.line}. {t(issueMessages[row.issue.code])}{column}
                    </Text>
                  );
                }
                return (
                  <Text key={row.source.line} style={styles.warning}>
                    {t('Riga')} {row.source.line}{t('. Più conti corrispondono a')}{' '}
                    {row.ambiguousAccounts.map(({ name, currency }) => `${name} (${currency})`).join(', ')}.
                  </Text>
                );
              })}
            </View>

            {nativeImport && nativeImport.candidates.length > 0 && (
              <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.heading}>{t('Possibili doppioni')}</Text>
                <Text style={styles.secondary}>
                  {t('Quadra esclude queste righe. Seleziona soltanto i movimenti distinti.')}
                </Text>
                {nativeImport.candidates.map(({ line, date, accountName, amount, matches }) => {
                  const checked = selectedLines.includes(line);
                  return (
                    <Pressable
                      key={line}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked, disabled: busy }}
                      disabled={busy}
                      onPress={() => setSelectedLines(current => checked
                        ? current.filter(value => value !== line) : [...current, line])}
                      style={styles.row}>
                      <Text style={styles.accountName}>
                        {checked ? '☑' : '☐'} {t('Riga')} {line} · {dateFormat.format(new Date(date))} · {accountName}
                      </Text>
                      <Text style={styles.amount}>{formatDelta(amount)}</Text>
                      <Text style={styles.secondary}>
                        {t('Già presenti:')} {matches.map(match => t('{0}, riga {1}', match.filename, match.line)).join(' · ')}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {nativeImport && nativeImport.recorded > 0 && (
              <Text style={styles.secondary}>{nativeImport.recorded} {t('righe di questo file sono già state elaborate.')}</Text>
            )}
            <View style={styles.notice}>
              <Text style={styles.noticeTitle}>{t('Saldo di partenza da verificare')}</Text>
              <Text style={styles.warning}>{t('Gli importi descrivono il file, incluse le righe simili o già registrate.')}</Text>
              {Platform.OS === 'web' && !nativeImport && <Text style={styles.warning}>{t('Apri Quadra su HTTPS o localhost per usare l’archivio Web.')}</Text>}
            </View>
          </>
        ) : pendingMapping ? (
          <CsvMappingForm key={JSON.stringify(pendingMapping.header)} filename={pendingMapping.name}
            header={pendingMapping.header} busy={busy} onApply={applyMapping} />
        ) : (
          <Text style={styles.body}>{t('Scegli il file CSV esportato da 1Money per esaminare i movimenti.')}</Text>
        )}

        {!outcome && nativeImport && preview?.totals.status === 'ready' && preview.rows.length > 0 && (
          <Pressable accessibilityRole="button" disabled={busy} onPress={confirm} style={styles.button}>
            <Text style={styles.buttonText}>{busy ? t('Operazione in corso…') : t('Conferma importazione')}</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={selectFile}
          style={[styles.button, busy && styles.busyButton]}>
          <Text style={styles.buttonText}>
            {busy ? t('Operazione in corso…') : file ? t('Scegli un altro CSV') : t('Scegli il CSV di 1Money')}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  content: { alignSelf: 'center', width: '100%', maxWidth: 520, padding: 20, gap: 16 },
  title: { color: palette.text, fontSize: 32, fontWeight: '700' },
  heading: { color: palette.text, fontSize: 17, fontWeight: '700' },
  section: { gap: 5 },
  body: { color: palette.text, fontSize: 15 },
  secondary: { color: palette.secondary, fontSize: 14 },
  steps: { flexDirection: 'row', gap: 6 },
  step: { flex: 1, alignItems: 'center', borderTopWidth: 3, borderColor: palette.border, paddingTop: 6 },
  stepReached: { borderColor: palette.lavender },
  currentStep: { color: palette.text, fontWeight: '700' },
  summary: { backgroundColor: palette.panel, borderRadius: 16, padding: 14, gap: 4 },
  count: { color: palette.text, fontSize: 29, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: palette.border,
    paddingVertical: 10,
  },
  accountName: { flexShrink: 1, color: palette.text, fontSize: 15 },
  amount: { color: palette.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
  positive: { color: palette.positive },
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: palette.lavender, fontSize: 15, fontWeight: '600' },
  warning: { color: palette.warning, fontSize: 14 },
  notice: { backgroundColor: palette.warningPanel, borderRadius: 12, padding: 12, gap: 4 },
  noticeTitle: { color: palette.warning, fontWeight: '700', fontSize: 15 },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    backgroundColor: palette.accent,
    borderRadius: 12,
    padding: 12,
  },
  busyButton: { opacity: 0.65 },
  buttonText: { color: palette.accentText, textAlign: 'center', fontSize: 16, fontWeight: '700' },
});

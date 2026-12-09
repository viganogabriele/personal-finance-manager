import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Money } from '@/domain/ledger/money';
import { csvHeader } from '@/features/import-one-money/column-mapping';
import type { CsvMapping } from '@/features/import-one-money/column-mapping';
import CsvMappingForm from '@/features/import-one-money/csv-mapping-form';
import { pickLocalTextFile } from '@/features/local-ledger/pick-file';
import { type OneMoneyPreview, previewOneMoneyImport } from '@/features/import-one-money/preview';
import type { ImportFile, ImportOutcome, LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { BalanceAfterImport } from '@/features/accounts/balance-after-import';
import { accountAppearance } from '@/features/insights/rows';
import { Amount, Button, Card, CardHeader, Columns, EmptyState, ListRow, PageHeader, Screen } from '@/ui/components';
import { color, font, space, type } from '@/ui/theme';

type ReadyPreview = Extract<OneMoneyPreview, { status: 'preview' }>;
type NativeImport = {
  archive: LedgerArchive;
  input: ImportFile;
  candidates: Awaited<ReturnType<LedgerArchive['prepareImport']>>['candidates'];
  recorded: number;
  reviewRows: Awaited<ReturnType<LedgerArchive['prepareImport']>>['reviewRows'];
  accountBalances: Map<string, Money>;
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
  const { t, dateFormat, formatDelta } = useLedgerPresentation();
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
      const { preview: preparedPreview, accountBalances, ...prepared } = await archive.prepareImport(input);
      preview = preparedPreview;
      local = { archive, input, ...prepared, accountBalances: new Map(accountBalances) };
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
      const header = !mapping && preview.issue === 'invalid_header' ? csvHeader(selected.text) : null;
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

  async function reviewAgain(input = nativeImport?.input) {
    if (!nativeImport || !input || picking.current) return;
    picking.current = true;
    setBusy(true);
    try {
      const { preview, accountBalances, ...prepared } = await nativeImport.archive.prepareImport(input);
      if (preview.status !== 'preview') throw new Error('Missing preview');
      setFile({ name: nativeImport.input.name, preview });
      setNativeImport({ ...nativeImport, input, ...prepared, accountBalances: new Map(accountBalances) });
      setSelectedLines(current => current.filter(line => prepared.candidates.some(candidate => candidate.line === line)));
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
    // Back to where the import was opened from (Impostazioni, Backup); the home only when there is no history.
    if (router.canGoBack()) router.back();
    else router.dismissTo('/');
  }

  const preview = file?.preview;
  const count = preview ? preview.counts.expense + preview.counts.income + preview.counts.transfer : 0;
  const reviewRows = nativeImport?.reviewRows ?? preview?.rows.filter(row => row.status !== 'ready') ?? [];
  const invalidRows = reviewRows.filter(row => row.status === 'invalid').length;
  const accountsToCreate = preview?.accounts.filter((account) => account.status === 'proposed').length ?? 0;
  const accounts = showAllAccounts ? preview?.accounts : preview?.accounts.slice(0, 3);
  const deltas = new Map(
    preview?.totals.status === 'ready' ? preview.totals.deltas.map(({ accountId, amount }) => [accountId, amount]) : [],
  );

  return (
    <Screen key={outcome ? 'result' : preview ? 'preview' : pendingMapping ? 'mapping' : 'file'} tabBar={false} maxWidth={900}>
        <PageHeader title={t('Importa da 1Money')} subtitle={t('Porta qui lo storico esportato da 1Money in formato CSV')} back={goBack} />
        <View style={styles.steps}>
          {[t('File'), t('Anteprima'), t('Esito')].map((step, index) => {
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

        {!!error && <Text accessibilityRole="alert" style={styles.warning}>{error}</Text>}

        {outcome ? (
          <>
          <Card>
            <Text accessibilityRole="header" style={styles.heading}>{t('Esito dell’importazione')}</Text>
            <Text accessibilityLiveRegion="polite" style={styles.count}>{outcome.written} {t('salvati')}</Text>
            <Text style={styles.body}>{t('{0} già registrati, {1} non validi, {2} da rivedere', outcome.skipped, outcome.invalid, outcome.review)}</Text>
            {outcome.review > 0 && (
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void reviewAgain()} style={styles.textButton}>
                <Text style={styles.link}>{t('Torna all’anteprima')}</Text>
              </Pressable>
            )}
            <Button href="/archive" variant="secondary" fit label={t('Apri conti, storico e importazioni')} />
          </Card>
            <BalanceAfterImport />
          </>
        ) : file && preview ? (
          <>
            <Card>
              <Text style={styles.secondary}>{file.name}</Text>
              {preview.period && (
                <Text style={styles.secondary}>
                  {dateFormat.format(new Date(preview.period.from))} - {dateFormat.format(new Date(preview.period.to))}
                </Text>
              )}
              <Text accessibilityLiveRegion="polite" style={styles.count}>
                {count} {count === 1 ? t('movimento') : t('movimenti')}
              </Text>
              <Text style={styles.body}>
                {t('{0} spese, {1} entrate, {2} trasferimenti', preview.counts.expense, preview.counts.income, preview.counts.transfer)}
              </Text>
            </Card>

            <Columns ratios={[1.18, 1]}>
              {[<Card key="accounts">
              <CardHeader icon="wallet" title={t('Variazioni per conto')} />
              <Text style={styles.secondary}>
                {accountsToCreate === 1 ? t('1 conto da creare') : t('{0} conti da creare', accountsToCreate)}
              </Text>
              {preview.totals.status === 'out_of_range' && (
                <Text style={styles.warning}>{t('Una variazione supera il limite rappresentabile.')}</Text>
              )}
              {accounts?.map((account) => {
                const delta = deltas.get(account.id);
                const look = accountAppearance({ name: account.name, type: 'unclassified' });
                return <ListRow key={account.id} title={account.name} icon={look.icon} tint={look.color}
                  right={delta ? <Amount value={delta} signed tone="auto" /> : <Text style={type.caption}>{account.currency}</Text>} />;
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
              </Card>,
              <View key="review" style={styles.stack}>
            {preview.categories.length > 0 && (
              <Card>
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
                  <Text style={styles.body}>{preview.categories.map(({ name }) => name).join(', ')}</Text>
                )}
              </Card>
            )}

            <Card>
              <Text accessibilityRole="header" style={styles.heading}>{t('Righe da rivedere')}</Text>
              <Text style={styles.secondary}>
                {t('{0} non valide, {1} da verificare', invalidRows, reviewRows.length - invalidRows)}
              </Text>
              {nativeImport && Object.keys(nativeImport.input.choices ?? {}).length > 0 && (
                <Button label={t('Azzera scelte dei conti')} variant="ghost" compact disabled={busy}
                  onPress={() => void reviewAgain({ ...nativeImport.input, choices: undefined })} />
              )}
              {reviewRows.map((row) => {
                if (row.status === 'invalid') {
                  const column = 'column' in row.issue ? `, ${t(row.issue.column)}` : '';
                  return (
                    <Text key={row.source.line} style={styles.warning}>
                      {t('Riga')} {row.source.line}. {t(issueMessages[row.issue.code])}{column}
                    </Text>
                  );
                }
                return (
                  <View key={row.source.line} style={styles.stack}>
                    {row.ambiguousAccounts.map(({ name, currency, column, candidates }) => (
                      <View key={column} style={styles.stack}>
                        <Text style={type.bodyStrong}>{t('Riga {0}. Scegli il conto {1} ({2}).', row.source.line, name, currency)}</Text>
                        {candidates.map((candidate, index) => {
                          const balance = nativeImport?.accountBalances.get(candidate.id);
                          const name = balance ? `${candidate.name} ${formatDelta(balance)}` : candidate.name;
                          return <Button key={candidate.id} variant="secondary" compact disabled={busy || !nativeImport}
                            label={candidate.archived ? t('Usa conto archiviato {0} ({1})', name, index + 1)
                              : t('Usa {0} ({1})', name, index + 1)}
                            onPress={() => {
                              if (!nativeImport) return;
                              const input = nativeImport.input;
                              void reviewAgain({ ...input, choices: {
                                ...input.choices, [row.source.line]: { ...input.choices?.[row.source.line], [column]: { id: candidate.id, archived: Boolean(candidate.archived) } },
                              } });
                            }} />;
                        })}
                      </View>
                    ))}
                  </View>
                );
              })}
            </Card>
            {nativeImport && nativeImport.candidates.length > 0 && (
              <Card>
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
                        {checked ? '☑' : '☐'} {t('Riga {0}, {1}, {2}', line, dateFormat.format(new Date(date)), accountName)}
                      </Text>
                      <Amount value={amount} signed />
                      <Text style={styles.secondary}>
                        {t('Già presenti:')} {matches.map(match => t('{0}, riga {1}', match.filename, match.line)).join(', ')}
                      </Text>
                    </Pressable>
                  );
                })}
              </Card>
            )}
            {nativeImport && nativeImport.recorded > 0 && (
              <Text style={styles.secondary}>{nativeImport.recorded === 1
                ? t('Una riga di questo file è già stata elaborata.')
                : `${nativeImport.recorded} ${t('righe di questo file sono già state elaborate.')}`}</Text>
            )}
            <View style={styles.notice}>
              <Text style={styles.noticeTitle}>{t('Saldo di partenza da verificare')}</Text>
              <Text style={styles.warning}>{t('Gli importi descrivono il file, incluse le righe simili o già registrate.')}</Text>
              {Platform.OS === 'web' && !nativeImport && <Text style={styles.warning}>{t('Apri Quadra su HTTPS o localhost per usare l’archivio Web.')}</Text>}
            </View>
              </View>]}
            </Columns>
          </>
        ) : pendingMapping ? (
          <CsvMappingForm key={JSON.stringify(pendingMapping.header)} filename={pendingMapping.name}
            header={pendingMapping.header} busy={busy} onApply={applyMapping} />
        ) : (
          <Card>
            <EmptyState icon="download" title={t('Scegli il file di 1Money')}
              body={t('Vedrai un’anteprima dei movimenti prima di salvarli.')}
              action={<Button disabled={busy} onPress={selectFile} icon="download" label={busy ? t('Operazione in corso…') : t('Scegli il CSV di 1Money')} />} />
          </Card>
        )}

        {!outcome && nativeImport && preview?.totals.status === 'ready' && preview.rows.length > 0 && (
          <Button disabled={busy} onPress={confirm} fit label={busy ? t('Operazione in corso…') : t('Conferma importazione')} />
        )}
        {(outcome || (file && preview) || pendingMapping) && <Button disabled={busy} onPress={selectFile} variant="secondary" fit
          label={busy ? t('Operazione in corso…') : file ? t('Scegli un altro CSV') : t('Scegli il CSV di 1Money')} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: type.bodyStrong,
  body: type.body,
  secondary: type.caption,
  stack: { gap: space.md },
  steps: { flexDirection: 'row', gap: space.sm },
  step: { flex: 1, alignItems: 'center', borderTopWidth: 3, borderColor: color.border, paddingTop: space.sm },
  stepReached: { borderColor: color.accent },
  currentStep: { ...type.caption, fontFamily: font.semibold, color: color.text },
  count: type.title,
  row: { gap: space.sm, borderBottomWidth: 1, borderColor: color.border, paddingVertical: space.sm },
  accountName: type.body,
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: type.bodyStrong,
  warning: { ...type.caption, color: color.warning },
  notice: { gap: space.sm },
  noticeTitle: type.bodyStrong,
});

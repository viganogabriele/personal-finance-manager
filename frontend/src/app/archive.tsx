import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { DatePicker } from '@/ui/date-picker';
import { color, radius, scheme, space, type } from '@/ui/theme';
import { normalizeAmountInput, shortDate } from '@/ui/format';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { getRandomBytesAsync } from 'expo-crypto';
import { ArchiveStatus, Button, Card, CardHeader, Columns, ConfirmDialog, Field, Inset, LoadingState, PageHeader, useLayout } from '@/ui/components';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useRef, useState } from 'react';
import { Platform, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { movementCategoryIds, narrowToCategory } from '@/domain/ledger/category-parts';
import type { Movement } from '@/domain/ledger/ledger';
import { ownShareMovements } from '@/domain/ledger/reimbursements';
import { currencyDecimals, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import type { BalanceCheck, LedgerArchive, UndoPreview } from '@/features/local-ledger/archive';
import { parseBackup } from '@/features/local-ledger/backup';
import { refreshReminders } from '@/features/local-ledger/calendar-reminders';
import { decryptBackup, encryptBackup, isEncryptedBackup } from '@/features/local-ledger/encrypted-backup';
import { exportLedgerCsv } from '@/features/local-ledger/export-csv';
import { getLocalArchive } from '@/features/local-ledger/database';
import { pickLocalTextFile } from '@/features/local-ledger/pick-file';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { shareArchiveFile } from '@/features/local-ledger/share-backup';

type ArchiveSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;
type BackupReview = {
  title: string; text: string; accounts: number; movements: number; imports: number; people: number; shares: number; recurrences: number;
};

const movementLabels: Record<Movement['type'], string> = {
  expense: 'Spesa',
  income: 'Entrata',
  transfer: 'Trasferimento',
  opening: 'Saldo iniziale',
  adjustment: 'Rettifica',
};

function Action({ label, onPress, disabled = false }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={styles.action}>
      <Text style={[styles.link, disabled && styles.secondary]}>{label}</Text>
    </Pressable>
  );
}

export default function ArchiveScreen() {
  const { t, formatDelta, dateFormat, decimalSeparator, language } = useLedgerPresentation();
  const { desktop } = useLayout();
  const router = useRouter();
  const report = useLocalSearchParams<{ period?: string; currency?: string; kind?: string; category?: string; entry?: string; account?: string; basis?: string; origin?: string }>();
  const [query, setQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [kind, setKind] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [period, setPeriod] = useState('');
  const [currency, setCurrency] = useState('');
  const [entryId, setEntryId] = useState('');
  const [basis, setBasis] = useState('');
  const [bulk, setBulk] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [changeTag, setChangeTag] = useState(false);
  const [bulkTag, setBulkTag] = useState('');
  const [bulkCategory, setBulkCategory] = useState<string | null>();
  const [bulkPreview, setBulkPreview] = useState<{
    selection: { id: string; revision: number }[];
    generation: number;
    changes: { tag?: string; categoryId?: string | null };
  }>();
  const operation = useRef(false);
  const [archive, setArchive] = useState<LedgerArchive | null>();
  const [data, setData] = useState<ArchiveSnapshot>();
  const [accountId, setAccountId] = useState<string>();
  const [accountName, setAccountName] = useState<{ id: string; initial: string; draft: string }>();
  const [balanceKind, setBalanceKind] = useState<BalanceCheck['kind']>();
  const [date, setDate] = useState('');
  const [amount, setAmount] = useState('');
  const [check, setCheck] = useState<BalanceCheck>();
  const [undo, setUndo] = useState<UndoPreview>();
  const [backup, setBackup] = useState<BackupReview>();
  const [encryptedFile, setEncryptedFile] = useState<{ name: string; text: string }>();
  const [exportingBackup, setExportingBackup] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordAgain, setPasswordAgain] = useState('');
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState<'restore' | 'undo'>();

  useFocusEffect(useCallback(() => {
    let active = true;
    async function read() {
      try {
        const store = await getLocalArchive();
        const snapshot = await store?.snapshot();
        if (active) {
          setArchive(store);
          setData(snapshot);
          setOpenFailed(false);
        }
      } catch {
        if (active) setOpenFailed(true);
      }
    }
    void read();
    const stop = subscribeToArchiveChanges(() => void read());
    return () => { active = false; stop(); };
    // "Riprova" bumps attempt to open the archive again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]));

  // The report filters come from the route (links from Movements and Analysis): apply them whenever they change.
  const reportKey = JSON.stringify([report.kind, report.category, report.period, report.currency, report.entry, report.basis]);
  const [appliedReport, setAppliedReport] = useState<string>();
  if (appliedReport !== reportKey) {
    setAppliedReport(reportKey);
    setKind(report.kind ?? '');
    setCategoryId(report.category ?? '');
    setPeriod(report.period ?? '');
    setCurrency(report.currency ?? '');
    setEntryId(report.entry ?? '');
    setBasis(report.basis ?? '');
    setFilterOpen(Boolean(report.kind || report.category || report.period || report.currency || report.entry || report.basis));
  }
  const [appliedAccount, setAppliedAccount] = useState<string>();
  if (appliedAccount !== report.account) {
    setAppliedAccount(report.account);
    setAccountId(report.account);
  }

  async function perform(task: (store: LedgerArchive) => Promise<void>, failure: string) {
    if (!archive || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await task(archive);
    } catch {
      setError(failure);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  function showBackup(text: string, title: string) {
    const tables = parseBackup(text);
    setBackup({
      title, text, accounts: tables.accounts.length, movements: tables.movements.length, imports: tables.import_batches.length,
      people: tables.people.length, shares: tables.reimbursement_shares.length,
      recurrences: tables.recurrences.length,
    });
  }

  function showAccount(id: string | undefined) {
    setAccountId(id);
    setAccountName(undefined);
    setBalanceKind(undefined);
    setCheck(undefined);
    setError(undefined);
    setMessage(undefined);
  }

  function openBalanceForm(kind: BalanceCheck['kind']) {
    setBalanceKind(kind);
    setDate('');
    setAmount('');
    setCheck(undefined);
    setError(undefined);
    setMessage(undefined);
  }

  const account = data?.accounts.find(entry => entry.id === accountId);
  const accounts = new Map(data?.accounts.map(entry => [entry.id, entry.name]));
  const categories = new Map(data?.categories.map(entry => [entry.id, entry.name]));
  const accountEntries = (data?.entries ?? []).filter(({ movement }) =>
    !account || (movement.type === 'transfer'
      ? movement.fromAccountId === account.id || movement.toAccountId === account.id
      : movement.accountId === account.id),
  );
  const projected = new Map(data && basis === 'personal' ? ownShareMovements(
    accountEntries.map(row => row.movement), data.reimbursements,
  ).map(movement => [movement.id, movement]) : []);
  const term = query.trim().toLocaleLowerCase('it-IT');
  const entries = accountEntries.filter(({ movement, tag }) => {
    if (basis === 'personal' && !projected.has(movement.id)) return false;
    if (entryId && movement.id !== entryId) return false;
    if (kind && movement.type !== kind) return false;
    if (period && !movement.date.startsWith(period)) return false;
    // A split movement matches each of its categories (P7-02).
    if (categoryId && (categoryId === 'none'
      ? ('categoryId' in movement && Boolean(movement.categoryId))
      : !movementCategoryIds(movement).includes(categoryId))) return false;
    const main = movement.type === 'transfer' ? movement.fromAccountId : movement.accountId;
    const other = movement.type === 'transfer' ? movement.toAccountId : undefined;
    const value = movement.type === 'transfer' ? movement.fromAmount : movement.amount;
    if (currency && value.currency !== currency && (movement.type !== 'transfer' || movement.toAmount.currency !== currency)) return false;
    const category = movementCategoryIds(movement).map(id => categories.get(id) ?? '').join(' ');
    return [movement.note, tag, category, accounts.get(main), other ? accounts.get(other) : '']
      .some(value => (value ?? '').toLocaleLowerCase('it-IT').includes(term));
  }).sort((a, b) => b.movement.date.localeCompare(a.movement.date));

  const selection = entries.filter(row => selectedIds.includes(row.movement.id));
  const selectCategory = selection.length > 0
    && selection.every(row => row.movement.type === selection[0].movement.type)
    && (selection[0].movement.type === 'expense' || selection[0].movement.type === 'income');
  // With a category filter a split movement counts only its part, as in Movimenti and Analisi (P7-02).
  const forCategory = (movement: Movement): Movement => {
    if (!categoryId || categoryId === 'none' || (movement.type !== 'expense' && movement.type !== 'income')) return movement;
    return narrowToCategory(movement, categoryId) ?? movement;
  };
  const subtotal = new Map<string, { kind: 'expense' | 'income'; currency: CurrencyCode; units: bigint }>();
  for (const { movement } of entries) {
    const visible = forCategory(projected.get(movement.id) ?? movement);
    if (visible.type !== 'expense' && visible.type !== 'income') continue;
    const { currency, minorUnits } = visible.amount;
    const key = `${visible.type}:${currency}`;
    subtotal.set(key, { kind: visible.type, currency, units: (subtotal.get(key)?.units ?? 0n) + BigInt(minorUnits) });
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      <FlatList
        key={accountId ?? 'archive'}
        data={entries}
        keyExtractor={({ movement }) => movement.id}
        contentContainerStyle={[styles.content, desktop ? { paddingHorizontal: 40, paddingTop: space.xxl } : { paddingHorizontal: space.lg }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.header}>
            <PageHeader title={account?.name ?? t('Backup ed export')}
              subtitle={!account ? t('Copia cifrata, CSV, import e riconciliazione') : undefined}
              back={() => {
                if (report.origin && router.canGoBack()) router.back();
                  else if (report.origin === 'accounts') router.replace('/accounts');
                  else if (report.origin === 'home') router.replace('/');
                  else if (account) showAccount(undefined);
                  else if (router.canGoBack()) router.back();
                  else router.replace('/');
              }} />
            {!!error && <Text accessibilityRole="alert" style={styles.warning}>{t(error)}</Text>}
            {!!message && <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text>}
            {archive === null && <Text style={styles.body}>{t('L’archivio Web richiede HTTPS o localhost e l’accesso alla memoria del browser.')}</Text>}
            {Platform.OS === 'web' && data && (
              <Text style={styles.secondary}>{t('Archivio locale del browser. Conserva un backup prima di cancellare i dati del sito.')}</Text>
            )}
            {archive === undefined && (openFailed
              ? <ArchiveStatus status="error" onRetry={() => { setOpenFailed(false); setAttempt(value => value + 1); }} />
              : <LoadingState summary={false} rows={3} />)}
            {data && (account ? (
              <>
                <View style={styles.card}>
                  <Text style={styles.secondary}>{t('Saldo registrato')}</Text>
                  <Text style={styles.heading}>{formatDelta(data.balances.get(account.id)!)}</Text>
                  {accountName?.id === account.id ? (
                    <>
                      <LedgerField label={t('Nome conto')} value={accountName.draft} editable={!busy}
                        onChangeText={draft => setAccountName({ ...accountName, draft })} />
                      <View style={controls.row}>
                        <LedgerAction label={t('Salva nome')} disabled={busy || !accountName.draft.trim()} onPress={() => void perform(async store => {
                          await store.renameAccount(account.id, accountName.initial, accountName.draft);
                          setData(await store.snapshot());
                          setAccountName(undefined);
                        }, t('Impossibile rinominare il conto. Riaprilo e riprova.'))} />
                        <LedgerAction label={t('Annulla')} disabled={busy} onPress={() => setAccountName(undefined)} />
                      </View>
                    </>
                  ) : (
                    <LedgerAction label={t('Rinomina conto')} disabled={busy} onPress={() => {
                      setAccountName({ id: account.id, initial: account.name, draft: account.name });
                    }} />
                  )}
                  {!accountEntries.some(({ movement }) => movement.type === 'opening') && (
                    <Text style={styles.warning}>{t('Non è stato registrato un saldo iniziale per questo conto.')}</Text>
                  )}
                </View>
                <View>
                  <Action label={t('Inserisci saldo iniziale')} disabled={busy} onPress={() => openBalanceForm('opening')} />
                  <Action label={t('Confronta con un saldo noto')} disabled={busy} onPress={() => openBalanceForm('adjustment')} />
                </View>
                {balanceKind && (
                  <View style={styles.card}>
                    <Text accessibilityRole="header" style={styles.heading}>{balanceKind === 'opening' ? t('Saldo iniziale') : t('Riconciliazione')}</Text>
                    <Text style={styles.secondary}>{t('Data contabile')}</Text>
                    <DatePicker label={t('Data contabile')} value={date} onChange={value => { setDate(value); setCheck(undefined); }} />
                    <Text style={styles.secondary}>{t('Saldo dichiarato in')} {account.currency}</Text>
                    <TextInput accessibilityLabel={t('Saldo dichiarato')} placeholder={currencyDecimals[account.currency] ? `0${decimalSeparator}${'0'.repeat(currencyDecimals[account.currency])}` : '0'} placeholderTextColor={color.textMuted}
                      inputMode="decimal" value={amount} onChangeText={value => { setAmount(value); setCheck(undefined); }}
                      style={styles.input} editable={!busy} />
                    <Action label={t('Calcola variazione')} disabled={busy} onPress={() => void perform(async store => {
                      const parsedDate = parseAccountingDate(date.trim());
                      const reported = parseMoney(normalizeAmountInput(amount, language, account.currency), account.currency);
                      setCheck(await store.prepareBalanceCheck(account.id, parsedDate, reported, balanceKind));
                    }, t('Controlla data e importo. Il saldo iniziale va registrato una sola volta, entro la data del primo movimento.'))} />
                    {check && (
                      <>
                        {check.kind === 'adjustment' && <Text style={styles.body}>{t('Saldo registrato alla data:')} {formatDelta(check.book)}</Text>}
                        <Text style={styles.body}>{check.kind === 'opening' ? t('Saldo iniziale') : t('Scarto da registrare')}: {formatDelta(check.difference)}</Text>
                        <Action label={check.kind === 'opening' ? t('Conferma saldo iniziale') : t('Conferma riconciliazione')} disabled={busy}
                          onPress={() => void perform(async store => {
                            await store.confirmBalanceCheck(check);
                            setCheck(undefined);
                            setBalanceKind(undefined);
                            setData(await store.snapshot());
                            setMessage(t('Saldo aggiornato.'));
                          }, t('Il saldo non è stato aggiornato. Calcola di nuovo la variazione.'))} />
                      </>
                    )}
                  </View>
                )}
              </>
            ) : (
              <>
                <Columns>{[
                  <Card key="csv">
                    <CardHeader icon="list" title={t('Esportazione CSV')} />
                    <Button variant="secondary" compact fit icon="download" label={t('Esporta registro CSV')} disabled={busy} onPress={() => void perform(async store => {
                      const snapshot = await store.snapshot();
                      await shareArchiveFile(exportLedgerCsv(snapshot.accounts, snapshot.categories, snapshot.entries), 'csv');
                    }, t('Impossibile esportare il registro.'))} />
                  </Card>,
                  <Card key="backup">
                    <CardHeader icon="insurance" title={t('Backup cifrato')} action={t('Come funziona')} href="/backup-guide" />
                    <Button compact fit variant={exportingBackup || encryptedFile || backup || undo ? 'secondary' : 'light'}
                      icon="insurance" label={t('Esporta backup cifrato')} disabled={busy} onPress={() => {
                      setEncryptedFile(undefined); setBackup(undefined);
                      setPassword(''); setPasswordAgain(''); setExportingBackup(!exportingBackup);
                    }} />
                    {exportingBackup && (
                      <>
                        <Field label={t('Password del backup')} secureTextEntry autoCapitalize="none"
                          value={password} onChangeText={setPassword} editable={!busy} />
                        <Field label={t('Ripeti password')} secureTextEntry autoCapitalize="none"
                          value={passwordAgain} onChangeText={setPasswordAgain} editable={!busy} />
                        <Text style={styles.secondary}>{t('Usa almeno 12 caratteri. La password serve per riaprire il file.')}</Text>
                        <Button fit label={Platform.OS === 'web' ? t('Cifra e scarica') : t('Cifra e condividi')}
                          disabled={busy || password !== passwordAgain || [...password].length < 12}
                          onPress={() => void perform(async store => {
                            const encrypted = await encryptBackup(await store.exportBackup(), password, await getRandomBytesAsync(28));
                            await shareArchiveFile(encrypted, 'json');
                            setPassword(''); setPasswordAgain(''); setExportingBackup(false);
                          }, t('Impossibile creare o condividere il backup cifrato.'))} />
                      </>
                    )}
                  </Card>,
                ]}</Columns>
                <Columns>{[
                  <Card key="restore">
                    <CardHeader icon="upload" title={t('Ripristino')} />
                    <Button compact fit variant="secondary" label={t('Apri backup JSON')} disabled={busy} onPress={() => void perform(async () => {
                      setBackup(undefined); setExportingBackup(false); setEncryptedFile(undefined); setPassword(''); setPasswordAgain('');
                      const input = await pickLocalTextFile();
                      if (!input) return;
                      if (isEncryptedBackup(input.text)) setEncryptedFile(input);
                      else showBackup(input.text, input.name);
                    }, t('Il backup non è leggibile o non è compatibile.'))} />
                    {encryptedFile && (
                      <>
                        <Text style={styles.body}>{encryptedFile.name}</Text>
                        <Field label={t('Password del backup')} secureTextEntry autoCapitalize="none"
                          value={password} onChangeText={setPassword} editable={!busy} />
                        <Button variant="secondary" compact fit label={t('Sblocca anteprima')} disabled={busy || !password}
                          onPress={() => void perform(async () => {
                            showBackup(await decryptBackup(encryptedFile.text, password), encryptedFile.name);
                            setPassword(''); setEncryptedFile(undefined);
                          }, t('Password errata oppure backup cifrato danneggiato.'))} />
                      </>
                    )}
                    {data.hasPreviousBackup && (
                      <Button variant="secondary" compact fit label={t('Rivedi l’archivio precedente')} disabled={busy} onPress={() => void perform(async store => {
                        setEncryptedFile(undefined); setExportingBackup(false); setPassword(''); setPasswordAgain('');
                        const previous = await store.previousBackup();
                        if (previous) showBackup(previous, t('Archivio precedente'));
                      }, t('Impossibile aprire l’archivio precedente.'))} />
                    )}
                    {backup && (
                      <Inset>
                        <Text style={styles.body}>{backup.title}</Text>
                        <Text style={styles.body}>
                          {t('Conti {0}, movimenti {1}, importazioni {2}', backup.accounts, backup.movements, backup.imports)}
                        </Text>
                        {backup.people > 0 && (
                          <Text style={styles.body}>{t('Persone {0}, quote da rimborsare {1}', backup.people, backup.shares)}</Text>
                        )}
                        {backup.recurrences > 0 && <Text style={styles.body}>{t('Scadenze programmate')} {backup.recurrences}</Text>}
                        <Text style={styles.warning}>{t('Il ripristino sostituirà l’archivio corrente e ne conserverà una copia locale.')}</Text>
                        <Button fit variant="danger" label={t('Sostituisci archivio')} disabled={busy} onPress={() => setConfirming('restore')} />
                        <ConfirmDialog visible={confirming === 'restore'} busy={busy} onClose={() => setConfirming(undefined)} icon="upload"
                          title={t('Sostituire l’archivio?')} body={t('Il ripristino sostituirà l’archivio corrente e ne conserverà una copia locale.')}
                          confirmLabel={t('Sostituisci')} onConfirm={() => { setConfirming(undefined); void perform(async store => {
                          await store.restoreBackup(backup.text);
                          setBackup(undefined);
                          setUndo(undefined);
                          setData(await store.snapshot());
                          setMessage(t('Archivio ripristinato.'));
                          void refreshReminders().catch(() => setError(t('Archivio ripristinato. Impossibile aggiornare i promemoria.')));
                        }, t('Il ripristino non è riuscito. L’archivio corrente è rimasto intatto.')); }} />
                        <Button variant="secondary" compact fit label={t('Chiudi backup')} disabled={busy} onPress={() => setBackup(undefined)} />
                      </Inset>
                    )}
                  </Card>,
                  <Card key="imports">
                    <CardHeader icon="download" title={t('Importazioni')} />
                    <Button href="/import" icon="download" variant="secondary" compact fit label={t('Importa storico da 1Money')} />
                    {data.batches.length === 0 && <Text style={styles.secondary}>{t('Nessuna importazione registrata.')}</Text>}
                    {data.batches.map(batch => (
                      <Button variant="secondary" compact fit key={batch.id} label={t('Rivedi annullamento di {0} del {1}', batch.filename, shortDate(batch.created_at.slice(0, 10), language))}
                        disabled={busy} onPress={() => void perform(async store => setUndo(await store.prepareUndo(batch.id)),
                          t('Impossibile calcolare gli effetti dell’annullamento.'))} />
                    ))}
                    {undo && (
                      <Inset>
                        <Text style={styles.body}>{t('{0} movimenti da rimuovere, {1} modificati o collegati da conservare', undo.removable, undo.protected)}</Text>
                        {undo.protectedRows.map(row => (
                          <Text key={row.line} style={styles.warning}>
                            {t('Riga')} {row.line}: {row.edited && row.linked ? t('Modificata e collegata') : row.edited ? t('Modificata') : t('Collegata')}
                          </Text>
                        ))}
                        {undo.changes.map(change => (
                          <Text key={change.account.id} style={styles.secondary}>{change.account.name} {formatDelta(change.amount)}</Text>
                        ))}
                        <Button fit variant="danger" label={t('Conferma annullamento')} disabled={busy || undo.removable === 0}
                          onPress={() => setConfirming('undo')} />
                        <ConfirmDialog visible={confirming === 'undo'} busy={busy} onClose={() => setConfirming(undefined)}
                          title={t('Annullare l’importazione?')}
                          body={t('{0} movimenti importati spariscono dai saldi. Quelli modificati o collegati restano.', undo.removable)}
                          confirmLabel={t('Rimuovi movimenti')} onConfirm={() => { setConfirming(undefined); void perform(async store => {
                            const removed = await store.undo(undo);
                            setUndo(undefined);
                            setData(await store.snapshot());
                            setMessage(t('{0} movimenti rimossi.', removed));
                          }, t('L’annullamento non è riuscito. Rivedi gli effetti prima di riprovare.')); }} />
                        <Button variant="secondary" compact fit label={t('Chiudi riepilogo')} disabled={busy} onPress={() => setUndo(undefined)} />
                      </Inset>
                    )}
                  </Card>,
                ]}</Columns>
                <Card>
                    <CardHeader icon="wallet" title={t('Conti')} />
                    {data.accounts.length === 0 && <Text style={styles.secondary}>{t('Nessun conto ancora registrato.')}</Text>}
                    {data.accounts.map(entry => (
                      <Pressable key={entry.id} accessibilityRole="button" disabled={busy} onPress={() => showAccount(entry.id)} style={styles.row}>
                        <Text style={[styles.body, styles.wrap]}>{entry.name}</Text>
                        <Text style={styles.body}>{formatDelta(data.balances.get(entry.id)!)}</Text>
                      </Pressable>
                    ))}
                </Card>
              </>
            ))}
            {data && (
              <>
                <Card>
                  <CardHeader icon="list" title={account ? t('Movimenti del conto') : t('Storico movimenti')} />
                  <Button href={{ pathname: '/movement', params: { account: account?.id, origin: 'archive' } }}
                    variant="secondary" compact fit icon="plus" label={t('Nuovo movimento')} />
                  {basis === 'personal' && <Text style={styles.secondary}>{t('Quote personali ed entrate al netto dei rimborsi abbinati')}</Text>}
                  <Field label={t('Cerca movimenti')} value={query} onChangeText={setQuery} placeholder={t('Nota, tag, conto o categoria')} />
                  <LedgerAction label={filterOpen ? t('Nascondi filtri') : t('Mostra filtri')}
                    onPress={() => setFilterOpen(!filterOpen)} />
                  {filterOpen && (
                    <View style={styles.card}>
                      <LedgerField label={t('Periodo (AAAA-MM)')} value={period} onChangeText={setPeriod} />
                      <Text style={styles.secondary}>{t('Tipo')}</Text>
                      <View style={controls.row}>
                        {Object.entries(movementLabels).map(([key, label]) =>
                          <LedgerAction key={key} label={t(label)} selected={kind === key} onPress={() => setKind(kind === key ? '' : key)} />)}
                      </View>
                      <Text style={styles.secondary}>{t('Categoria')}</Text>
                      <View style={controls.row}>
                        {data.categories.filter(item => !kind || item.type === kind).map(item =>
                          <LedgerAction key={item.id} label={item.name} selected={categoryId === item.id}
                            onPress={() => setCategoryId(categoryId === item.id ? '' : item.id)} />)}
                      </View>
                      <View style={controls.row}>
                        {[...new Set(data.accounts.map(item => item.currency))].sort().map(code => <LedgerAction key={code} label={code} selected={currency === code}
                          onPress={() => setCurrency(currency === code ? '' : code)} />)}
                        <LedgerAction label={t('Azzera filtri')} onPress={() => {
                          setPeriod(''); setKind(''); setCategoryId(''); setCurrency(''); setEntryId(''); setBasis('');
                        }} />
                      </View>
                    </View>
                  )}
                </Card>
                {Platform.OS === 'web' && (
                  <Card>
                    <CardHeader icon="edit" title={t('Modifica in blocco')} />
                    <Text style={styles.body}>{t('Movimenti visibili:')} {entries.length}</Text>
                    {[...subtotal.values()].map(({ kind, currency, units }) => (
                      <Text key={`${kind}:${currency}`} style={styles.secondary}>
                        {kind === 'expense' ? t('Spese') : t('Entrate')}: {Number.isSafeInteger(Number(units))
                          ? formatDelta({ currency, minorUnits: Number(units) }) : t('Subtotale fuori limite')}
                      </Text>
                    ))}
                    <Button variant="secondary" compact fit label={bulk ? t('Chiudi selezione') : t('Seleziona movimenti')} onPress={() => {
                        setBulk(!bulk); setSelectedIds([]); setBulkPreview(undefined); setBulkCategory(undefined); setChangeTag(false);
                    }} />
                    {bulk && (
                      <>
                        <Text style={styles.body}>{t('Selezionati:')} {selection.length}</Text>
                        <LedgerAction label={t('Seleziona tutti i visibili')} onPress={() => {
                          setSelectedIds(entries.map(({ movement }) => movement.id)); setBulkPreview(undefined);
                        }} />
                        <LedgerAction label={t('Cambia tag')} selected={changeTag} onPress={() => {
                          setChangeTag(!changeTag); setBulkPreview(undefined);
                        }} />
                        {changeTag && <LedgerField label={t('Nuovo tag')} value={bulkTag} onChangeText={value => {
                          setBulkTag(value); setBulkPreview(undefined);
                        }} />}
                        {selectCategory && (
                          <View style={controls.row}>
                            <LedgerAction label={t('Rimuovi categoria')} selected={bulkCategory === null} onPress={() => {
                              setBulkCategory(null); setBulkPreview(undefined);
                            }} />
                            {data.categories.filter(item => item.type === selection[0].movement.type).map(item => (
                              <LedgerAction key={item.id} label={item.name} selected={bulkCategory === item.id} onPress={() => {
                                setBulkCategory(item.id); setBulkPreview(undefined);
                              }} />
                            ))}
                          </View>
                        )}
                        <LedgerAction label={t('Anteprima modifiche')} disabled={busy || selection.length === 0 || (!changeTag && (!selectCategory || bulkCategory === undefined))}
                          onPress={() => setBulkPreview({
                            selection: selection.map(row => ({ id: row.movement.id, revision: row.revision })),
                            generation: data.generation,
                            changes: { tag: changeTag ? bulkTag.trim() : undefined, categoryId: selectCategory ? bulkCategory : undefined },
                          })} />
                        {bulkPreview && (
                          <>
                            <Text style={styles.body}>{t('Movimenti da aggiornare:')} {bulkPreview.selection.length}</Text>
                            {bulkPreview.changes.tag !== undefined && <Text style={styles.secondary}>Tag: {bulkPreview.changes.tag || t('Da rimuovere')}</Text>}
                            {bulkPreview.changes.categoryId !== undefined && (
                              <Text style={styles.secondary}>{t('Categoria:')} {categories.get(bulkPreview.changes.categoryId ?? '') ?? t('Da rimuovere')}</Text>
                            )}
                            {bulkPreview.changes.categoryId !== undefined && (() => {
                              // A split movement (P7-02) loses its parts: say it before applying.
                              const split = selection.filter(row => movementCategoryIds(row.movement).length > 1).length;
                              return split > 0 && <Text style={[styles.secondary, { color: color.warning }]}>
                                {t(split === 1 ? '1 movimento diviso per categoria tornerà a una sola categoria.' : '{0} movimenti divisi per categoria torneranno a una sola categoria.', String(split))}
                              </Text>;
                            })()}
                            <LedgerAction label={t('Applica modifiche')} disabled={busy || selection.length !== bulkPreview.selection.length ||
                              selection.some(row => !bulkPreview.selection.some(item => item.id === row.movement.id))}
                              onPress={() => void perform(async store => {
                                await store.updateMovementMetadata(bulkPreview.selection, bulkPreview.changes, bulkPreview.generation);
                                setData(await store.snapshot());
                                setBulkPreview(undefined);
                                setSelectedIds([]);
                                setMessage(t('Movimenti aggiornati.'));
                              }, t('Almeno un movimento è cambiato. Aggiorna l’archivio prima di riprovare.'))} />
                          </>
                        )}
                      </>
                    )}
                  </Card>
                )}
              </>
            )}
          </View>
        }
        ListEmptyComponent={data && (
          <Text style={styles.secondary}>{t(term || kind || categoryId || period || currency || entryId || basis
            ? 'Nessun movimento corrisponde ai filtri.'
            : 'Nessun movimento registrato.')}</Text>
        )}
        renderItem={({ item: { movement, tag }, index }) => {
          const description = movement.type === 'transfer'
            ? `${accounts.get(movement.fromAccountId)} → ${accounts.get(movement.toAccountId)}`
            : accounts.get(movement.accountId);
          const amount = movement.type === 'transfer'
            ? `−${formatDelta(movement.fromAmount).replace(/^\+/, '')} → ${formatDelta(movement.toAmount)}`
            : formatDelta({
                ...movement.amount,
                minorUnits: movement.type === 'expense' ? -movement.amount.minorUnits : movement.amount.minorUnits,
              });
          const projectedMovement = forCategory(projected.get(movement.id) ?? movement);
          const shown = projectedMovement !== movement && projectedMovement.type !== 'transfer'
            ? formatDelta({ ...projectedMovement.amount,
                minorUnits: projectedMovement.type === 'expense' ? -projectedMovement.amount.minorUnits : projectedMovement.amount.minorUnits })
            : amount;
          const partCount = movementCategoryIds(movement).length;
          const category = partCount > 1 ? t('{0} categorie', String(partCount))
            : 'categoryId' in movement && movement.categoryId ? categories.get(movement.categoryId) : undefined;
          const dateLabel = dateFormat.format(new Date(`${movement.date}T00:00:00Z`));
          const title = [t(movementLabels[movement.type]), category].filter(Boolean).join(', ');
          return (
            <View>
              {entries[index - 1]?.movement.date !== movement.date && (
                <Text accessibilityRole="header" style={styles.day}>{dateLabel}</Text>
              )}
              <Pressable accessibilityLabel={[title, shown, dateLabel, description, movement.note, tag].filter(Boolean).join(', ')}
                accessibilityRole={bulk ? 'checkbox' : 'button'}
                accessibilityState={bulk ? { checked: selectedIds.includes(movement.id) } : undefined}
                disabled={!bulk && (movement.type === 'opening' || movement.type === 'adjustment')}
                onPress={() => {
                  if (!bulk) {
                    router.push({ pathname: '/movement', params: { id: movement.id, origin: 'archive' } });
                    return;
                  }
                  setBulkPreview(undefined);
                  setSelectedIds(ids => ids.includes(movement.id) ? ids.filter(id => id !== movement.id) : [...ids, movement.id]);
                }}
                style={styles.entry}>
                <View style={styles.row}>
                  <Text style={[styles.body, styles.wrap]}>{bulk ? (selectedIds.includes(movement.id) ? '☑ ' : '☐ ') : ''}{title}</Text>
                  <Text style={styles.body}>{shown}</Text>
                </View>
                <Text style={styles.secondary}>{description}</Text>
                {shown !== amount && <Text style={styles.secondary}>{t('Importo registrato:')} {amount}</Text>}
                {movement.note ? <Text style={styles.body}>{movement.note}</Text> : null}
                {tag ? <Text style={styles.secondary}>{tag}</Text> : null}
              </Pressable>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { alignSelf: 'center', width: '100%', maxWidth: 1240, paddingVertical: space.md, gap: space.sm },
  header: { gap: space.lg, marginBottom: space.sm },
  heading: type.heading,
  body: type.body,
  secondary: type.caption,
  warning: { ...type.caption, color: color.negative },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { ...type.bodyStrong, color: color.accent },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6, paddingVertical: 6 },
  wrap: { flexShrink: 1 },
  card: { backgroundColor: color.surface, borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, padding: space.md, gap: 6 },
  input: { ...type.body, minHeight: 44, borderWidth: 1, borderColor: color.borderStrong, backgroundColor: color.surfaceInset, padding: space.sm,
    borderRadius: radius.button },
  day: { ...type.label, paddingTop: 6, paddingBottom: 8 },
  entry: { minHeight: 52, borderRadius: radius.row, backgroundColor: color.surface, paddingHorizontal: space.md, paddingVertical: 7, gap: 3 },
});

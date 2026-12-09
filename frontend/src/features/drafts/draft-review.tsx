import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { merchantKey } from '@/domain/ledger/merchant-rule';
import type { MerchantRule } from '@/domain/ledger/merchant-rule';
import { matchesExpense } from '@/domain/ledger/payment-draft';
import type { DraftDetails, PaymentDraft } from '@/domain/ledger/payment-draft';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { accountOptions, categoryOptions } from '@/features/pickers/options';
import { ReceiptImage } from '@/features/receipts/review';
import { Button, ChoiceRow, Field, Sheet, Confirmed } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { normalizeAmountInput, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { SelectField } from '@/ui/picker';
import { color, font, radius, space, type } from '@/ui/theme';

import { discardDraft } from './draft-actions';

type Run = (action: (store: LedgerArchive) => Promise<string | void>, failure: string) => Promise<boolean>;

/**
 * Full review of one draft, in a sheet over the queue (window on desktop): what was paid (merchant, amount, currency),
 * when and from where (date, account), how to file it (category, merchant rule, note) and, when an expense with the
 * same amount is already recorded, the option to link the draft to it instead of adding a second one.
 */
export function DraftReview({ draft, snapshot, rules, drafts, photo, busy, error, run, onClose }: {
  draft: PaymentDraft | undefined;
  snapshot: LedgerSnapshot;
  rules: MerchantRule[];
  drafts: PaymentDraft[];
  photo?: string;
  busy: boolean;
  error?: string;
  run: Run;
  onClose: () => void;
}) {
  const { t } = useLedgerPresentation();
  return (
    <Sheet visible={!!draft} onClose={onClose} title={t('Rivedi spesa')} width={560} tall>
      {draft && <ReviewForm key={draft.id} draft={draft} snapshot={snapshot} rules={rules} drafts={drafts} photo={photo}
        busy={busy} error={error} run={run} onClose={onClose} />}
    </Sheet>
  );
}

function ReviewForm({ draft, snapshot, rules, drafts, photo, busy, error, run, onClose }: {
  draft: PaymentDraft; snapshot: LedgerSnapshot; rules: MerchantRule[]; drafts: PaymentDraft[]; photo?: string;
  busy: boolean; error?: string; run: Run; onClose: () => void;
}) {
  const { t, amountInput, language } = useLedgerPresentation();
  const { details } = draft;
  const [merchant, setMerchant] = useState(details.merchant);
  const [note, setNote] = useState(details.note);
  const [category, setCategory] = useState(details.category);
  const [skipRule, setSkipRule] = useState(false);
  const [amount, setAmount] = useState(details.amount ? amountInput(details.amount) : '');
  const [date, setDate] = useState(details.date ?? '');
  const [currency, setCurrency] = useState<CurrencyCode>(details.amount?.currency ?? 'EUR');
  const [accountId, setAccountId] = useState(details.accountId ?? '');
  const [matchId, setMatchId] = useState('');

  const localRule = rules.find(rule => rule.merchant_key === merchantKey(merchant));
  const suggested = !skipRule && !category.trim() ? localRule : undefined;
  const effectiveCategory = suggested?.categoryName ?? category;
  const expenseCategories = snapshot.categories.filter(item => item.type === 'expense');
  const selectedCategory = expenseCategories.find(item => item.name === effectiveCategory.trim());
  const eligibleAccounts = snapshot.accounts.filter(account => account.currency === currency && !account.archived);

  function toDetails(): DraftDetails {
    const { cardAlias, tag } = details;
    return {
      date: date.trim() ? parseAccountingDate(date.trim()) : null,
      amount: amount.trim() ? parseMoney(normalizeAmountInput(amount, language, currency), currency) : null,
      accountId: accountId || null, merchant, note, ...(tag ? { tag } : {}), category: effectiveCategory, ...(cardAlias ? { cardAlias } : {}),
    };
  }

  let candidates: LedgerSnapshot['entries'] = [];
  try {
    const current = toDetails();
    const linked = new Set(drafts.flatMap(item => item.movementId ? [item.movementId] : []));
    candidates = snapshot.entries.filter(({ movement }) => movement.type === 'expense' && !linked.has(movement.id)
      && matchesExpense(current, movement, draft.source === 'receipt' ? 2 : 0));
  } catch {
    // While the form is incomplete, no match is offered.
  }

  const mismatch = t('Controlla importo, data, conto e categoria. La spesa da abbinare deve corrispondere alla bozza.');
  function resolve(existingMovementId?: string) {
    void run(async store => {
      await store.resolveDraft(draft.id, toDetails(), existingMovementId, suggested?.category_id);
      onClose();
      return existingMovementId ? t('Bozza abbinata alla spesa esistente.') : t('Spesa registrata.');
    }, mismatch);
  }

  const accountName = (id: string) => snapshot.accounts.find(account => account.id === id)?.name ?? '?';

  return (
    <View style={styles.form}>
      {photo && <ReceiptImage uri={photo} height={180} />}

      <Group title={t('Pagamento')}>
        <Field label={t('Esercente')} value={merchant} onChangeText={value => { setMerchant(value); setSkipRule(false); }} editable={!busy} />
        <View style={styles.row}>
          <View style={styles.grow}><Field label={t('Importo')} value={amount} inputMode="decimal" onChangeText={setAmount} editable={!busy} /></View>
          <View style={styles.grow}><CurrencyPicker value={currency} disabled={busy} onChange={code => { setCurrency(code); setAccountId(''); }} /></View>
        </View>
        <View style={{ gap: 6 }}>
          <Text style={type.label}>{t('Data contabile')}</Text>
          <DatePicker label={t('Data contabile')} value={date} onChange={setDate} />
        </View>
        {eligibleAccounts.length > 0 ? (
          <SelectField label={t('Conto di addebito')} value={accountId} placeholder={t('Scegli un conto')} disabled={busy}
            onChange={id => { setAccountId(id); setMatchId(''); }} options={accountOptions(eligibleAccounts, { balances: snapshot.balances })} />
        ) : <Button href="/accounts" variant="secondary" compact label={t('Crea prima un conto')} />}
      </Group>

      <Group title={t('Classificazione')}>
        <SelectField label={t('Categoria')} value={selectedCategory?.id} placeholder={effectiveCategory || t('Scegli una categoria')} disabled={busy}
          options={categoryOptions(expenseCategories)} onChange={id => {
            const item = expenseCategories.find(candidate => candidate.id === id);
            if (item) { setCategory(item.name); setSkipRule(true); }
          }} />
        {suggested && (
          <View style={styles.note}>
            <Icon name="repeat" size={14} tint={color.accent} />
            <Text style={[type.caption, styles.grow]}>{t('Regola locale:')} {suggested.label} → {suggested.categoryName}</Text>
            <TextLink label={t('Ignora suggerimento')} disabled={busy} onPress={() => setSkipRule(true)} />
          </View>
        )}
        {(selectedCategory && !!merchantKey(merchant) && localRule?.category_id !== selectedCategory.id) || localRule ? (
          <View style={styles.links}>
            {selectedCategory && !!merchantKey(merchant) && localRule?.category_id !== selectedCategory.id && (
              <TextLink label={t('Ricorda per questo esercente o alias')} disabled={busy} onPress={() => void run(async store => {
                await store.saveMerchantRule(merchant, selectedCategory.id);
                return t('Regola locale salvata.');
              }, t('Scegli una categoria di spesa già presente nel registro.'))} />
            )}
            {localRule && (
              <TextLink label={t('Rimuovi regola locale')} disabled={busy} onPress={() => void run(async store => {
                await store.removeMerchantRule(merchant);
                return t('Regola locale rimossa.');
              }, t('Impossibile rimuovere la regola.'))} />
            )}
          </View>
        ) : null}
        <Field label={t('Nota')} value={note} onChangeText={setNote} editable={!busy} multiline />
      </Group>

      {candidates.length > 0 && (
        <Group title={t('Spese già registrate compatibili')} hint={t('Se l’hai già registrata, abbinala invece di aggiungerne un’altra.')}>
          <View accessibilityRole="radiogroup" style={{ gap: 4 }}>
            {candidates.map(({ movement }) => movement.type === 'expense' && (
              <ChoiceRow key={movement.id} icon="receipt" selected={matchId === movement.id}
                title={movement.note || t('Spesa')} subtitle={`${shortDate(movement.date, language)}, ${accountName(movement.accountId)}`}
                onPress={() => { if (!busy) setMatchId(movement.id === matchId ? '' : movement.id); }} />
            ))}
          </View>
          <Button variant="secondary" compact label={t('Abbina alla spesa selezionata')}
            disabled={busy || !candidates.some(item => item.movement.id === matchId)} onPress={() => resolve(matchId)} />
        </Group>
      )}

      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.footer}>
        <Button label={t('Conferma spesa')} icon="check" disabled={busy || !accountId || !amount || !date} onPress={() => resolve()} />
        <View style={styles.row}>
          <View style={styles.grow}>
            <Button variant="secondary" compact label={t('Salva correzioni')} disabled={busy} onPress={() => void run(async store => {
              await store.saveDraft(draft.id, toDetails());
              return t('Bozza aggiornata.');
            }, t('Controlla la data e l’importo.'))} />
          </View>
          <View style={styles.grow}>
            <Confirmed title={t('Scartare questa bozza?')} body={t('Il pagamento non viene registrato e sparisce da qui.')} confirmLabel={t('Scarta')}
              onConfirm={() => void run(async store => {
                await discardDraft(store, draft.id);
                onClose();
                return t('Bozza scartata.');
              }, t('Impossibile scartare la bozza.'))}>
              {ask => <Button variant="danger" compact icon="trash" label={t('Scarta bozza')} disabled={busy} onPress={ask} />}
            </Confirmed>
          </View>
        </View>
      </View>
    </View>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.group}>
      <View style={{ gap: 2 }}>
        <Text accessibilityRole="header" style={styles.groupTitle}>{title}</Text>
        {!!hint && <Text style={type.caption}>{hint}</Text>}
      </View>
      {children}
    </View>
  );
}

function TextLink({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} hitSlop={8} style={styles.link}>
      <Text style={[styles.linkText, disabled && { color: color.disabledText }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.lg, paddingBottom: space.md },
  group: { gap: space.md, padding: space.lg, borderRadius: radius.inset, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  groupTitle: { fontFamily: font.semibold, fontSize: 13, letterSpacing: 0.3, textTransform: 'uppercase', color: color.textSecondary },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' },
  grow: { flex: 1, minWidth: 0 },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.row, backgroundColor: color.surfaceRaised },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg },
  link: { minHeight: 32, justifyContent: 'center' },
  linkText: { fontFamily: font.semibold, fontSize: 13.5, color: color.accent },
  footer: { gap: space.sm },
  error: { fontFamily: font.medium, fontSize: 13, color: color.negative },
});

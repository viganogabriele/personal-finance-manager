import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Movement } from '@/domain/ledger/ledger';
import { moneyFromMinorUnits } from '@/domain/ledger/money';
import type { ExpenseOutcome, Reimbursements } from '@/domain/ledger/reimbursements';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import { Amount, Button, Card, IconBadge, IconButton, PersonAvatar, SettingRow, SettingsGroup } from '@/ui/components';
import { dayLabel, formatAmount, shortDate } from '@/ui/format';
import { Pill } from '@/ui/pill';
import { color, radius, space, type } from '@/ui/theme';

import { expenseShareRows, expensesCovered } from './movement-list';
import { movementVisual } from './rows';
import type { Lookups } from './rows';

/** Detail column of the desktop Movements page: facts, actions and, for an expense, who still owes what. */
export function MovementDetail({ movement, tag, lookup, outcome, reimbursements, busy, onDelete }: {
  movement: Movement; tag: string; lookup: Lookups; outcome?: ExpenseOutcome; reimbursements: Reimbursements;
  busy: boolean; onDelete: () => void;
}) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const visual = movementVisual(movement, lookup, t);
  const balanceEntry = movement.type === 'opening' || movement.type === 'adjustment';
  const kindLabel = movement.type === 'expense' ? 'Spesa' : movement.type === 'income' ? 'Entrata' : movement.type === 'transfer' ? 'Trasferimento'
    : movement.type === 'opening' ? 'Saldo iniziale' : 'Rettifica';
  const money = (units: bigint | number, currency: Parameters<typeof moneyFromMinorUnits>[1]) =>
    formatAmount(moneyFromMinorUnits(Number(units), currency), language);
  const covers = movement.type === 'income' ? expensesCovered(movement.id, reimbursements) : 0;
  const shares = movement.type === 'expense' ? expenseShareRows(movement.id, reimbursements) : [];

  return (
    <Card>
      <View style={styles.top}>
        <Text style={[type.caption, { flex: 1 }]} numberOfLines={1}>{t(kindLabel)} · {shortDate(movement.date, language)}</Text>
        {!balanceEntry && (
          <>
            <IconButton icon="edit" label={t('Modifica movimento')} href={{ pathname: '/movement', params: { id: movement.id, origin: 'movements' } }} />
            <IconButton icon="copy" label={t('Duplica')} disabled={busy}
              onPress={() => router.push({ pathname: '/movement', params: { id: movement.id, duplicate: '1', origin: 'movements' } })} />
            <IconButton icon="trash" label={t('Elimina')} disabled={busy || confirming} onPress={() => setConfirming(true)} />
          </>
        )}
      </View>
      {confirming && (
        <View style={styles.confirm}>
          <Button label={t('Annulla')} variant="secondary" compact style={{ flex: 1 }} onPress={() => setConfirming(false)} />
          <Button label={t('Conferma eliminazione')} icon="trash" variant="danger" compact style={{ flex: 2 }} disabled={busy}
            onPress={() => { setConfirming(false); onDelete(); }} />
        </View>
      )}
      <View style={styles.hero}>
        <IconBadge icon={visual.icon} tint={visual.tint} size={56} />
        <Text accessibilityRole="header" style={[type.heading, { textAlign: 'center' }]} numberOfLines={2}>{visual.title}</Text>
        {movement.type !== 'transfer' && <Amount size={34} signed tone="auto" value={movement.type === 'expense'
          ? { ...movement.amount, minorUnits: -movement.amount.minorUnits } : movement.amount} />}
      </View>
      <SettingsGroup>
        {movement.type === 'transfer' ? (
          <>
            <SettingRow icon="transfer" title={t('Da')} value={lookup.accounts.get(movement.fromAccountId)?.name} disabled />
            <SettingRow icon="transfer" title={t('A')} value={lookup.accounts.get(movement.toAccountId)?.name} disabled last />
          </>
        ) : (
          <>
            <SettingRow icon="bank" title={t('Conto')} value={lookup.accounts.get(movement.accountId)?.name} disabled />
            {visual.category && <SettingRow icon={visual.icon} title={t('Categoria')} value={visual.category.name} disabled />}
            {tag.trim() !== '' && <SettingRow icon="tag" title={t('Tag')} value={tag} disabled />}
            <SettingRow icon="calendar" title={t('Data')} value={dayLabel(movement.date, language)} disabled last />
          </>
        )}
      </SettingsGroup>
      {balanceEntry && <Button label={t('Apri conto')} variant="secondary" href={{ pathname: '/account', params: { id: movement.accountId } }} />}
      {covers > 0 && <Text style={type.caption}>{t(covers === 1 ? 'Copre 1 spesa' : 'Copre {0} spese', covers)}</Text>}
      {movement.type === 'expense' && (
        <View style={{ gap: space.sm }}>
          {shares.length > 0 && <Text style={type.label}>{t('Rimborso')}</Text>}
          {shares.map(({ person, promised, received, remaining }) => (
            <View key={person.id} style={styles.share}>
              <PersonAvatar name={person.name} tint={personColor(person)} size={34} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={type.bodyStrong}>{person.name} · {money(promised, movement.amount.currency)}</Text>
                <Text numberOfLines={1} style={type.caption}>{remaining > 0 ? t('ancora da ricevere') : t('ricevuti')}</Text>
              </View>
              <Pill tint={remaining > 0 ? color.warning : color.positive} label={remaining > 0 ? t('In attesa') : t('Restituiti')} />
            </View>
          ))}
          {outcome && shares.length > 0 && (
            <>
              <View style={styles.bar}>
                {([[outcome.own, color.white], [outcome.returned, color.positive], [outcome.pending, color.warning]] as const)
                  .filter(([units]) => units > 0n)
                  .map(([units, tint]) => <View key={tint} style={{ flex: Number(units), backgroundColor: tint }} />)}
              </View>
              <View style={styles.legend}>
                {([[outcome.own, color.white, 'Tua'], [outcome.returned, color.positive, 'Restituiti'], [outcome.pending, color.warning, 'In attesa']] as const)
                  .filter(([units]) => units > 0n)
                  .map(([units, tint, label]) => (
                    <View key={label} style={styles.legendItem}>
                      <View style={[styles.dot, { backgroundColor: tint }]} />
                      <Text style={type.caption}>{t(label)} {money(units, movement.amount.currency)}</Text>
                    </View>
                  ))}
              </View>
            </>
          )}
          <Button label={t('Quote da rimborsare')} variant="secondary" compact icon="people"
            href={{ pathname: '/reimbursements', params: { expense: movement.id } }} />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  confirm: { flexDirection: 'row', gap: space.sm },
  hero: { alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  share: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: color.surfaceInset, borderRadius: radius.inset, padding: 10 },
  bar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});

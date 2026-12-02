import { useEffect, useState } from 'react';

import { accountAppearance } from '@/features/insights/rows';
import { getLocalArchive } from '@/features/local-ledger/database';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Amount, Card, CardHeader, ListRow } from '@/ui/components';
import { color, type } from '@/ui/theme';
import { Text } from 'react-native';

/** Accounts that still start from zero: no opening balance and no correction yet, so their balance cannot match the bank. */
export function accountsToBalance(snapshot: Pick<LedgerSnapshot, 'accounts' | 'entries'>) {
  const balanced = new Set<string>();
  for (const { movement } of snapshot.entries) {
    if (movement.type === 'opening' || movement.type === 'adjustment') balanced.add(movement.accountId);
  }
  return snapshot.accounts.filter(account => !account.archived && !balanced.has(account.id));
}

/** After a 1Money import: 1Money exports no opening balance, so every imported account is offered the Bilancio. */
export function BalanceAfterImport() {
  const { t } = useLanguage();
  const [snapshot, setSnapshot] = useState<LedgerSnapshot>();
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const next = await (await getLocalArchive())?.snapshot();
        if (active && next) setSnapshot(next);
      } catch { /* the list is only a suggestion */ }
    })();
    return () => { active = false; };
  }, []);
  const accounts = snapshot ? accountsToBalance(snapshot) : [];
  if (!snapshot || !accounts.length) return null;
  return (
    <Card>
      <CardHeader icon="balance" title={t('Fai il Bilancio dei conti')} />
      <Text style={[type.caption, { color: color.textSecondary }]}>
        {t('1Money non esporta il saldo iniziale: scrivi il saldo vero di ogni conto importato e Quadra lo allinea.')}
      </Text>
      {accounts.map(account => {
        const look = accountAppearance(account);
        return (
          <ListRow key={account.id} icon={look.icon} tint={look.color} title={account.name} subtitle={t('Bilancio')}
            href={{ pathname: '/account', params: { id: account.id, balance: '1' } }}
            right={snapshot.balances.get(account.id) && <Amount value={snapshot.balances.get(account.id)!} tone={snapshot.balances.get(account.id)!.minorUnits < 0 ? 'negative' : undefined} />} />
        );
      })}
    </Card>
  );
}

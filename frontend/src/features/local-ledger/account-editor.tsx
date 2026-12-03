import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { parseMoney, type CurrencyCode } from '@/domain/ledger/money';
import { currencyOptions } from '@/features/pickers/options';
import { Button, Card, Chip, Field, IconBadge, IconButton, PageHeader, Screen, SettingRow, Sheet } from '@/ui/components';
import { setInvestmentsEnabled } from '@/features/preferences/use-investments';
import { Picker } from '@/ui/picker';
import { DatePicker } from '@/ui/date-picker';
import { normalizeAmountInput } from '@/ui/format';
import { color, space, type } from '@/ui/theme';
import type { LedgerArchive } from './archive';
import { today } from './presentation';
import type { LedgerSnapshot } from './use-local-snapshot';
import { useLedgerPresentation } from './use-ledger-presentation';

const kinds = {
  cash: { label: 'Contanti', icon: 'money', color: color.positive },
  bank: { label: 'Conto', icon: 'bank', color: color.blue },
  card: { label: 'Carta', icon: 'balance', color: color.orange },
  savings: { label: 'Risparmi', icon: 'savings', color: color.purple },
  investment: { label: 'Investimenti', icon: 'chartUp', color: color.accent },
} as const;
export type Kind = keyof typeof kinds;

export function AccountEditor({ account, snapshot, archive, desktop, close, saved, preset }: {
  account?: LedgerAccount; preset?: { kind: Kind; name: string }; snapshot: LedgerSnapshot; archive: LedgerArchive; desktop: boolean;
  close: () => void; saved: () => Promise<void>;
}) {
  const { t, amountInput, language } = useLedgerPresentation();
  const [id] = useState(() => account?.id ?? randomUUID());
  const primary = (snapshot.preferences.primary_currency ?? 'EUR') as CurrencyCode;
  const [currency, setCurrency] = useState(account?.currency ?? primary);
  const [name, setName] = useState(account?.name ?? preset?.name ?? '');
  const [kind, setKind] = useState<Kind>(account?.kind ?? preset?.kind ?? (account?.type === 'liability' ? 'card' : 'bank'));
  const [icon, setIcon] = useState<Kind>(() => (Object.keys(kinds) as Kind[]).find(k => kinds[k].icon === account?.icon) ?? kind);
  const [iconsOpen, setIconsOpen] = useState(false);
  const [initialBalance] = useState(snapshot.balances.get(id)?.minorUnits ?? 0);
  const [balance, setBalance] = useState(amountInput({ currency, minorUnits: initialBalance }));
  const [include, setInclude] = useState(account?.includeInTotal !== 0);
  const [favorite, setFavorite] = useState(!!account?.favorite);
  const [description, setDescription] = useState(account?.description ?? '');
  const [manual, setManual] = useState((snapshot.manualRates.find(rate => rate.account_id === id)?.units_per_eur ?? '').replace('.', language === 'it' ? ',' : '.'));
  // Investment accounts: today's value (optional), maturity date and amount (optional reminder).
  const lastValuation = snapshot.valuations.filter(item => item.account_id === id).sort((a, b) => b.date.localeCompare(a.date))[0];
  const [valueToday, setValueToday] = useState(lastValuation ? amountInput({ currency, minorUnits: lastValuation.value_minor }) : '');
  const [maturesOn, setMaturesOn] = useState<string>(account?.maturesOn ?? '');
  const [maturityText, setMaturityText] = useState(account?.maturityMinor == null ? '' : amountInput({ currency, minorUnits: account.maturityMinor }));
  const [selecting, setSelecting] = useState(false);
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = t(account ? 'Modifica conto' : 'Nuovo conto');
  const recent = [...new Set(snapshot.accounts.map(a => a.currency))].filter(code => code !== primary);
  const choose = (code: CurrencyCode) => {
    setCurrency(code);
    if (/^[-+]?0*([.,]0*)?$/.test(balance)) setBalance('0');
    setManual('');
  };
  const cancel = close;
  function pressAmount(key: string) {
    const decimal = language === 'it' ? ',' : '.';
    setBalance(previous => {
      if (key === '⌫') return previous.slice(0, -1);
      if (key === decimal) return previous.includes(decimal) ? previous : (previous || '0') + decimal;
      return previous === '0' ? key : previous + key;
    });
  }
  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      await archive.saveAccountDetails({
        id, name, kind, icon: kinds[icon].icon, color: kinds[icon].color, description, favorite, include,
        balance: parseMoney(normalizeAmountInput(balance || '0',language,currency),currency),
        expectedBalance: account ? initialBalance : undefined, date: today(),
        manualRate: manual.trim() ? normalizeAmountInput(manual,language,'EUR',10) : '',
      });
      if (kind === 'investment') {
        const read = (text: string) => parseMoney(normalizeAmountInput(text, language, currency), currency);
        const initialValue = lastValuation ? amountInput({ currency, minorUnits: lastValuation.value_minor }) : '';
        if (valueToday.trim() && valueToday !== initialValue) await archive.saveValuation(id, today(), read(valueToday));
        await archive.saveAccountMaturity(id, maturesOn || null, maturityText.trim() ? read(maturityText) : null);
      }
      // The first investment account turns the Investimenti section on (it is off by default, see Impostazioni).
      if (kind === 'investment') {
        const preferences = await archive.loadPreferences();
        if (preferences.investments_enabled !== '1') await archive.savePreference('investments_enabled', '1');
        setInvestmentsEnabled(true);
      }
      await saved();
    } catch { setFailed(true); } finally { setSaving(false); }
  }
  const body = <View style={{ gap: space.md }}>
    <>
      <Card><Pressable accessibilityRole="button" accessibilityLabel={t('Icona')} style={{alignSelf:'center'}} onPress={() => setIconsOpen(!iconsOpen)}>
        <IconBadge icon={kinds[icon].icon} tint={kinds[icon].color} size={56} /></Pressable>
        {iconsOpen && <View style={{ flexDirection:'row', gap:space.sm }}>{(Object.keys(kinds) as Kind[]).map(k =>
          <IconButton key={k} icon={kinds[k].icon} label={t(kinds[k].label)} onPress={() => {setIcon(k);setIconsOpen(false);}} />)}</View>}
        <Field label={t('Nome conto')} placeholder={t('Es. Conto corrente, Contanti')} value={name} onChangeText={setName} />
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {(Object.keys(kinds) as Kind[]).map(value => <Chip key={value} label={t(kinds[value].label)} icon={kinds[value].icon}
            selected={kind === value} onPress={() => {setKind(value);setIcon(value);}} />)}
        </View>
      </Card>
      <Card><SettingRow icon="wallet" title={t('Saldo attuale')} value={balance + ' ' + currency} onPress={() => { if (!balanceOpen && /^0([.,]0*)?$/.test(balance)) setBalance('0'); setBalanceOpen(!balanceOpen); }} />
        {balanceOpen && <>
          <Field label={t('Saldo attuale')} value={balance} onChangeText={setBalance} keyboardType="decimal-pad" selectTextOnFocus />
          {['123','456','789',language === 'it' ? ',0⌫' : '.0⌫'].map(keys => <View key={keys} style={{flexDirection:'row',gap:space.sm}}>
            {[...keys].map(key => <Button key={key} label={key} compact variant="secondary" style={{flex:1}}
              onPress={() => pressAmount(key)} />)}
          </View>)}
        </>}
      </Card>
      {kind === 'investment' && (
        <Card>
          <Text style={type.caption}>{t('Il saldo è quanto hai versato. Il valore di oggi e la scadenza sono facoltativi.')}</Text>
          <Field label={t('Valore di oggi · {0}', currency)} placeholder={t('Se non lo scrivi, conta quanto hai versato')} value={valueToday} onChangeText={setValueToday} keyboardType="decimal-pad" />
          <View style={{ gap: space.sm }}>
            <Text style={type.label}>{t('Data di scadenza')}</Text>
            <DatePicker value={maturesOn} onChange={setMaturesOn} min={today()} label={t('Data di scadenza')} />
            {!!maturesOn && <Button label={t('Nessuna scadenza')} variant="ghost" compact onPress={() => setMaturesOn('')} />}
          </View>
          <Field label={t('Cifra a scadenza · {0}', currency)} placeholder={t('Facoltativa')} value={maturityText} onChangeText={setMaturityText} keyboardType="decimal-pad" />
        </Card>
      )}
      <Card><SettingRow icon="wallet" title={t('Valuta del conto')} value={currency} disabled={!!account} onPress={() => setSelecting(true)} />
        <SettingRow icon="bank" title={t('Conta nel saldo totale')} value={t(include ? 'Sì' : 'No')} onPress={() => setInclude(!include)} />
        <SettingRow icon="savings" title={t('In evidenza')} value={t(favorite ? 'Sì' : 'No')} onPress={() => setFavorite(!favorite)} />
        <Field label={t('Descrizione')} value={description} onChangeText={setDescription} />
        {currency !== 'EUR' && (!!manual || !snapshot.quotes.some(q => q.currency === currency)) && <Field label={t('Cambio manuale · 1 EUR in {0}', currency)} keyboardType="decimal-pad" value={manual} onChangeText={setManual} />}
      </Card>
      {failed && <Text accessibilityRole="alert" style={type.caption}>{t('Controlla i dati del conto e riprova.')}</Text>}
      <Button label={t(account ? 'Salva modifiche' : 'Crea conto')} disabled={saving || !name.trim()} onPress={save} />
    </>
    <Button label={t('Annulla')} variant="ghost" onPress={cancel} />
    <Picker visible={selecting} onClose={() => setSelecting(false)} title={t('Valuta del conto')} value={currency}
      onChange={code => choose(code as CurrencyCode)} searchPlaceholder={t('Cerca valuta')}
      options={currencyOptions(language, { first: [{ codes: [primary], section: t('Valuta predefinita') }, { codes: recent, section: t('Valute recenti') }],
        sections: { common: '', all: t('Tutte le valute') } })} />
  </View>;
  return desktop ? <Sheet visible onClose={cancel} title={title}><ScrollView keyboardShouldPersistTaps="handled">{body}</ScrollView></Sheet>
    : <Modal visible onRequestClose={cancel}><Screen tabBar={false}><PageHeader title={title} back={cancel} />{body}</Screen></Modal>;
}

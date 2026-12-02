import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { currencyCodes, parseMoney, type CurrencyCode } from '@/domain/ledger/money';
import { Button, Card, Field, IconBadge, IconButton, PageHeader, Screen, SearchField, Segmented, SettingRow, Sheet } from '@/ui/components';
import { normalizeAmountInput } from '@/ui/format';
import { color, space, type } from '@/ui/theme';
import type { LedgerArchive } from './archive';
import { currencyNames } from './currency-names';
import { today } from './presentation';
import type { LedgerSnapshot } from './use-local-snapshot';
import { useLedgerPresentation } from './use-ledger-presentation';

const kinds = {
  cash: { label: 'Contanti', icon: 'money', color: color.positive },
  bank: { label: 'Conto', icon: 'bank', color: color.blue },
  card: { label: 'Carta', icon: 'balance', color: color.orange },
  savings: { label: 'Risparmi', icon: 'savings', color: color.purple },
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
  const [selecting, setSelecting] = useState(false);
  const [query, setQuery] = useState('');
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = t(selecting ? 'Valuta del conto' : account ? 'Modifica conto' : 'Nuovo conto');
  const recent = [...new Set(snapshot.accounts.map(a => a.currency))].filter(code => code !== primary);
  const choose = (code: CurrencyCode) => {
    setCurrency(code);
    if (/^[-+]?0*([.,]0*)?$/.test(balance)) setBalance('0');
    setManual('');
    setSelecting(false);
    setQuery('');
  };
  const cancel = () => selecting ? setSelecting(false) : close();
  const row = (code: CurrencyCode) => {
    return <SettingRow key={code} icon="wallet" title={code} value={currencyNames[code][language]} onPress={() => choose(code)} />;

  };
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
      await saved();
    } catch { setFailed(true); } finally { setSaving(false); }
  }
  const body = <View style={{ gap: space.md }}>
    {selecting ? <>
      <SearchField accessibilityLabel={t('Cerca valuta')} placeholder={t('Cerca valuta')} value={query} onChangeText={setQuery} />
      {!query && <><Text style={type.label}>{t('Valuta predefinita')}</Text>{row(primary)}
        {!!recent.length && <Text style={type.label}>{t('Valute recenti')}</Text>}
        {recent.map(code => {
          const quote = snapshot.quotes.find(q => q.currency === code);
          return <View key={code}>{row(code)}{quote && <Text style={type.caption}>1 EUR = {quote.unitsPerEuro} {code} · {quote.date}</Text>}</View>;
        })}</>}
      <Text style={type.label}>{t('Tutte le valute')}</Text>
      <Card>{currencyCodes.filter(code => (code + ' ' + currencyNames[code][language]).toLowerCase().includes(query.trim().toLowerCase())).map(row)}</Card>
    </> : <>
      <Card><Pressable accessibilityRole="button" accessibilityLabel={t('Icona')} style={{alignSelf:'center'}} onPress={() => setIconsOpen(!iconsOpen)}>
        <IconBadge icon={kinds[icon].icon} tint={kinds[icon].color} size={56} /></Pressable>
        {iconsOpen && <View style={{ flexDirection:'row', gap:space.sm }}>{(Object.keys(kinds) as Kind[]).map(k =>
          <IconButton key={k} icon={kinds[k].icon} label={t(kinds[k].label)} onPress={() => {setIcon(k);setIconsOpen(false);}} />)}</View>}
        <Field label={t('Nome conto')} value={name} onChangeText={setName} />
        <Segmented value={kind} options={(Object.keys(kinds) as Kind[]).map(value => ({value,label:t(kinds[value].label)}))}
          onChange={value => {setKind(value);setIcon(value);}} />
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
      <Card><SettingRow icon="wallet" title={t('Valuta del conto')} value={currency} disabled={!!account} onPress={() => setSelecting(true)} />
        <SettingRow icon="bank" title={t('Conta nel saldo totale')} value={t(include ? 'Sì' : 'No')} onPress={() => setInclude(!include)} />
        <SettingRow icon="savings" title={t('In evidenza')} value={t(favorite ? 'Sì' : 'No')} onPress={() => setFavorite(!favorite)} />
        <Field label={t('Descrizione')} value={description} onChangeText={setDescription} />
        {currency !== 'EUR' && (!!manual || !snapshot.quotes.some(q => q.currency === currency)) && <Field label={t('Cambio manuale · 1 EUR in {0}', currency)} keyboardType="decimal-pad" value={manual} onChangeText={setManual} />}
      </Card>
      {failed && <Text accessibilityRole="alert" style={type.caption}>{t('Controlla i dati del conto e riprova.')}</Text>}
      <Button label={t(account ? 'Salva modifiche' : 'Crea conto')} disabled={saving || !name.trim()} onPress={save} />
    </>}
    <Button label={t(selecting ? 'Indietro' : 'Annulla')} variant="ghost" onPress={cancel} />
  </View>;
  return desktop ? <Sheet visible onClose={cancel} title={title}><ScrollView keyboardShouldPersistTaps="handled">{body}</ScrollView></Sheet>
    : <Modal visible onRequestClose={cancel}><Screen tabBar={false}><PageHeader title={title} back={cancel} />{body}</Screen></Modal>;
}

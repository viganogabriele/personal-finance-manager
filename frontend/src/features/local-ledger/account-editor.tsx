import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { calculateBalances, type LedgerAccount } from '@/domain/ledger/ledger';
import { parseMoney, type CurrencyCode } from '@/domain/ledger/money';
import { accountKind } from '@/features/accounts/totals';
import { accountAppearance } from '@/features/insights/rows';
import { currencyOptions } from '@/features/pickers/options';
import { Button, Chip, Field, IconBadge, SettingRow, Sheet } from '@/ui/components';
import { setInvestmentsEnabled } from '@/features/preferences/use-investments';
import { Picker } from '@/ui/picker';
import { DatePicker } from '@/ui/date-picker';
import { normalizeAmountInput } from '@/ui/format';
import { Icon, type IconName } from '@/ui/icon';
import { categoryPalette, color, font, radius, space, type } from '@/ui/theme';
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

/** Icons offered for an account: the five types first, then a few everyday ones (a travel card, the house fund…). */
const iconChoices: { icon: IconName; label: string }[] = [
  { icon: 'bank', label: 'Banca' }, { icon: 'money', label: 'Banconote' }, { icon: 'balance', label: 'Carta' }, { icon: 'savings', label: 'Salvadanaio' },
  { icon: 'chartUp', label: 'Grafico' }, { icon: 'wallet', label: 'Portafoglio' }, { icon: 'contactless', label: 'Contactless' },
  { icon: 'safe', label: 'Cassaforte' }, { icon: 'coins', label: 'Monete' }, { icon: 'euro', label: 'Euro' }, { icon: 'bitcoin', label: 'Cripto' },
  { icon: 'building', label: 'Palazzo' }, { icon: 'store', label: 'Negozio' }, { icon: 'salary', label: 'Lavoro' }, { icon: 'gem', label: 'Gioiello' },
  { icon: 'house', label: 'Casa' }, { icon: 'key', label: 'Chiave' }, { icon: 'car', label: 'Auto' }, { icon: 'plane', label: 'Viaggi' },
  { icon: 'globe', label: 'Mondo' }, { icon: 'umbrella', label: 'Ombrello' }, { icon: 'gift', label: 'Regali' }, { icon: 'bag', label: 'Shopping' },
  { icon: 'health', label: 'Salute' }, { icon: 'school', label: 'Scuola' }, { icon: 'child', label: 'Famiglia' }, { icon: 'pet', label: 'Animali' },
  { icon: 'phone', label: 'Telefono' }, { icon: 'people', label: 'Persone' }, { icon: 'heart', label: 'Cuore' }, { icon: 'trophy', label: 'Obiettivo' },
  { icon: 'leaf', label: 'Natura' },
];
/** Colours offered for an account: the type colours, then the category palette (no duplicates). */
const colorChoices = [...new Set([color.blue, color.positive, color.orange, color.purple, color.accent, ...categoryPalette])];

/**
 * Account editor (new or existing) in a Sheet: a bottom sheet on the phone, a centred window on desktop, so the page
 * underneath stays where it was. The order of the accounts is changed on Conti, in the edit mode (drag or move up / down).
 */
export function AccountEditor({ account, snapshot, archive, visible = true, close, saved, preset }: {
  account?: LedgerAccount; preset?: { kind: Kind; name: string }; snapshot: LedgerSnapshot; archive: LedgerArchive;
  visible?: boolean; close: () => void; saved: () => Promise<void>;
}) {
  const { t, amountInput, language } = useLedgerPresentation();
  const [id] = useState(() => account?.id ?? randomUUID());
  const [openedVersion] = useState(() => ({ currency: account?.currency, generation: snapshot.generation }));
  const primary = (snapshot.preferences.primary_currency ?? 'EUR') as CurrencyCode;
  const [currency, setCurrency] = useState(account?.currency ?? primary);
  const [name, setName] = useState(account?.name ?? preset?.name ?? '');
  const [kind, setKind] = useState<Kind>(account ? accountKind(account) : preset?.kind ?? 'bank');
  const [look, setLook] = useState<{ icon: IconName; color: string }>(() => account ? accountAppearance(account) : kinds[kind]);
  // The balance of today: movements already written for later days stay out, like in "Bilancio" (the adjustment is
  // dated today, so a future expense must not be counted twice).
  const [initialBalance] = useState(() => {
    const day = today();
    return calculateBalances(snapshot.accounts, snapshot.entries.map(entry => entry.movement).filter(movement => movement.date <= day))
      .get(id)?.minorUnits ?? 0;
  });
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
  const [error, setError] = useState('');
  const title = t(account ? 'Modifica conto' : 'Nuovo conto');
  const recent = [...new Set(snapshot.accounts.map(a => a.currency))].filter(code => code !== primary);
  const choose = (code: CurrencyCode) => {
    setCurrency(code);
    if (/^[-+]?0*([.,]0*)?$/.test(balance)) setBalance('0');
    setManual('');
    setError('');
  };
  // A new type brings its own icon and colour, unless the user already picked different ones.
  const chooseKind = (next: Kind) => {
    setLook(current => ({
      icon: current.icon === kinds[kind].icon ? kinds[next].icon : current.icon,
      color: current.color === kinds[kind].color ? kinds[next].color : current.color,
    }));
    setKind(next);
  };
  function pressAmount(key: string) {
    const decimal = language === 'it' ? ',' : '.';
    setBalance(previous => {
      if (key === '⌫') return previous.slice(0, -1);
      if (key === decimal) return previous.includes(decimal) ? previous : (previous || '0') + decimal;
      return previous === '0' ? key : previous + key;
    });
  }
  const savingRef = useRef(false);
  async function save() {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const read = (text: string) => parseMoney(normalizeAmountInput(text, language, currency), currency);
      const initialValue = lastValuation ? amountInput({ currency, minorUnits: lastValuation.value_minor }) : '';
      await archive.saveAccountDetails({
        id, name, kind, icon: look.icon, color: look.color, description, favorite, include,
        balance: read(balance || '0'),
        expectedBalance: account ? initialBalance : undefined, date: today(),
        expectedCurrency: openedVersion.currency, expectedGeneration: openedVersion.generation,
        manualRate: manual.trim() ? normalizeAmountInput(manual, language, 'EUR', 10) : '',
        investment: kind === 'investment' ? {
          value: valueToday.trim() && valueToday !== initialValue ? read(valueToday) : undefined,
          maturesOn: maturesOn || null,
          maturity: maturityText.trim() ? read(maturityText) : null,
        } : undefined,
      });
      if (kind === 'investment') setInvestmentsEnabled(true);
      await saved();
    } catch (reason) {
      setError(reason instanceof Error && reason.message === 'Different decimals'
        ? t('Il conto contiene già importi. Scegli una valuta con lo stesso numero di decimali.')
        : t('Controlla i dati del conto e riprova.'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Sheet visible={visible} onClose={close} title={title} width={520} tall>
      <View style={styles.identity}>
        <IconBadge icon={look.icon} tint={look.color} size={56} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Field label={t('Nome conto')} placeholder={t('Es. Conto corrente, Contanti')} value={name} onChangeText={setName} />
        </View>
      </View>

      <Section title={t('Tipo')}>
        <View accessibilityRole="radiogroup" style={styles.wrap}>
          {(Object.keys(kinds) as Kind[]).map(value => <Chip key={value} label={t(kinds[value].label)} icon={kinds[value].icon}
            selected={kind === value} onPress={() => chooseKind(value)} />)}
        </View>
      </Section>

      <Section title={t('Icona')}>
        <View accessibilityRole="radiogroup" style={styles.wrap}>
          {iconChoices.map(({ icon, label }) => {
            const selected = look.icon === icon;
            return (
              <Pressable key={icon} accessibilityRole="radio" accessibilityLabel={t('Icona: {0}', t(label))} accessibilityState={{ selected }}
                onPress={() => setLook(current => ({ ...current, icon }))}
                style={[styles.choice, selected && { borderColor: look.color, backgroundColor: color.surfaceRaised }]}>
                <Icon name={icon} size={20} tint={selected ? look.color : color.textSecondary} />
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section title={t('Colore')}>
        <View accessibilityRole="radiogroup" style={styles.wrap}>
          {colorChoices.map((tint, index) => {
            const selected = look.color.toLowerCase() === tint.toLowerCase();
            return (
              <Pressable key={tint} accessibilityRole="radio" accessibilityLabel={t('Colore {0}', String(index + 1))} accessibilityState={{ checked: selected }} hitSlop={4}
                onPress={() => setLook(current => ({ ...current, color: tint }))} style={[styles.swatchRing, selected && { borderColor: tint }]}>
                <View style={[styles.swatch, { backgroundColor: tint }]}>{selected && <Icon name="check" size={14} tint={color.onSelected} />}</View>
              </Pressable>
            );
          })}
        </View>
      </Section>

      <View style={styles.group}>
        <SettingRow icon="wallet" title={t('Saldo attuale')} value={balance + ' ' + currency}
          onPress={() => { if (!balanceOpen && /^0([.,]0*)?$/.test(balance)) setBalance('0'); setBalanceOpen(!balanceOpen); }} last={!balanceOpen} />
        {balanceOpen && (
          <View style={styles.keypad}>
            <Field label={t('Saldo attuale')} value={balance} onChangeText={setBalance} keyboardType="decimal-pad" selectTextOnFocus />
            {['123', '456', '789', language === 'it' ? ',0⌫' : '.0⌫'].map(keys => (
              <View key={keys} style={{ flexDirection: 'row', gap: space.sm }}>
                {[...keys].map(key => <Button key={key} label={key} compact variant="secondary" style={{ flex: 1 }} onPress={() => pressAmount(key)} />)}
              </View>
            ))}
          </View>
        )}
      </View>

      {kind === 'investment' && (
        <View style={[styles.group, styles.padded]}>
          <Text style={type.caption}>{t('Il saldo è quanto hai versato. Il valore di oggi e la scadenza sono facoltativi.')}</Text>
          <Field label={t('Valore di oggi in {0}', currency)} placeholder={t('Se non lo scrivi, conta quanto hai versato')} value={valueToday} onChangeText={setValueToday} keyboardType="decimal-pad" />
          <View style={{ gap: space.sm }}>
            <Text style={type.label}>{t('Data di scadenza')}</Text>
            <DatePicker value={maturesOn} onChange={setMaturesOn} min={today()} label={t('Data di scadenza')} />
            {!!maturesOn && <Button label={t('Nessuna scadenza')} variant="ghost" compact onPress={() => setMaturesOn('')} />}
          </View>
          <Field label={t('Cifra a scadenza in {0}', currency)} placeholder={t('Facoltativa')} value={maturityText} onChangeText={setMaturityText} keyboardType="decimal-pad" />
        </View>
      )}

      <View style={styles.group}>
        <SettingRow icon="money" title={t('Valuta del conto')} value={currency} onPress={() => setSelecting(true)} />
        <SettingRow icon="bank" title={t('Conta nel saldo totale')} value={t(include ? 'Sì' : 'No')} onPress={() => setInclude(!include)} />
        <SettingRow icon="star" title={t('In evidenza')} value={t(favorite ? 'Sì' : 'No')} onPress={() => setFavorite(!favorite)} last />
      </View>
      <Field label={t('Descrizione')} placeholder={t('Facoltativa')} value={description} onChangeText={setDescription} />
      {currency !== 'EUR' && (!!manual || !snapshot.quotes.some(q => q.currency === currency)) && (
        <Field label={t('Cambio manuale: 1 EUR in {0}', currency)} keyboardType="decimal-pad" value={manual} onChangeText={setManual} />
      )}

      {!error && !!account && currency !== account.currency && (
        <Text style={[type.caption, { color: color.warning }]}>
          {t('I movimenti di questo conto passeranno da {0} a {1}, con le stesse cifre.', account.currency, currency)}
        </Text>
      )}
      {!!error && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{error}</Text>}
      <Button label={t(account ? 'Salva modifiche' : 'Crea conto')} disabled={saving || !name.trim()} onPress={save} />
      <Button label={t('Annulla')} variant="ghost" onPress={close} />
      <Picker visible={selecting} onClose={() => setSelecting(false)} title={t('Valuta del conto')} value={currency}
        onChange={code => choose(code as CurrencyCode)} searchPlaceholder={t('Cerca valuta')}
        options={currencyOptions(language, { first: [{ codes: [primary], section: t('Valuta predefinita') }, { codes: recent, section: t('Valute recenti') }],
          sections: { common: '', all: t('Tutte le valute') } })} />
    </Sheet>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sectionTitle: { ...type.label, textTransform: 'uppercase', letterSpacing: 0.6, fontFamily: font.semibold, fontSize: 11.5 },
  choice: { width: 44, height: 44, borderRadius: radius.icon, borderWidth: 1.5, borderColor: color.border, alignItems: 'center', justifyContent: 'center' },
  swatchRing: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  group: { backgroundColor: color.surfaceRaised, borderRadius: radius.inset, overflow: 'hidden' },
  padded: { padding: space.md, gap: space.md },
  keypad: { padding: space.md, gap: space.sm },
});

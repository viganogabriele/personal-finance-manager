import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { DemoControls } from '@/features/demo/controls';
import { useProfile } from '@/features/demo/profile';
import type { PreferenceKey, ReimbursementShareChoice } from '@/domain/ledger/preferences';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { setValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { personColor } from '@/features/preferences/person-appearance';
import { changeLanguage, useLanguage } from '@/i18n/use-language';
import {
  Button, Card, ChoiceRow, Chip, Columns, EmptyState, PageHeader, PersonAvatar, Screen, Segmented, SettingRow, SettingsGroup, Sheet,
} from '@/ui/components';
import { color, space, themePreference, type } from '@/ui/theme';
import type { ThemePreference } from '@/ui/theme';
import { saveThemePreference } from '@/ui/theme-preference';

type Editing = 'account' | 'person' | 'currency' | 'day';

export default function SettingsScreen() {
  const { language, t } = useLanguage();
  const router = useRouter();
  const profile = useProfile();
  const { state, setState, retry } = useLocalSnapshot();
  const [editing, setEditing] = useState<Editing>();
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const preferences = snapshot?.preferences ?? {};
  const accounts = (snapshot?.accounts ?? []).filter(account => !account.archived);
  const people = snapshot?.reimbursements.people ?? [];
  const person = people.find(candidate => candidate.id === preferences.reimbursement_person);
  const account = accounts.find(candidate => candidate.id === preferences.default_account);
  const share = (preferences.reimbursement_share ?? 'all') as ReimbursementShareChoice;
  const expenseCategories = (snapshot?.categories ?? []).filter(category => category.type === 'expense' && !category.archived).length;
  const incomeCategories = (snapshot?.categories ?? []).filter(category => category.type === 'income' && !category.archived).length;
  const shareLabel = { all: t('tutto'), half: t('metà'), none: t('da decidere') }[share];

  async function save(key: PreferenceKey, value: string | null) {
    if (state.status !== 'ready' || running.current) return;
    running.current = true;
    setFailed(false);
    try {
      await state.archive.savePreference(key, value);
      if (key === 'primary_currency' && value) setValuationCurrency(value as Parameters<typeof setValuationCurrency>[0]);
      setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
    } catch {
      setFailed(true);
    } finally {
      running.current = false;
    }
  }

  const quick = (
    <SettingsGroup title={t('Inserimento rapido')}>
      <SettingRow icon="balance" title={t('Conto predefinito')} value={account?.name ?? t('Scelgo ogni volta')} onPress={() => setEditing('account')} />
      <SettingRow icon="people" title={t('Chi ti rimborsa di solito')}
        value={person ? `${person.name} · ${shareLabel}` : t('Nessuno')} onPress={() => setEditing('person')} />
      <SettingRow icon="money" title={t('Valuta principale')} value={preferences.primary_currency ?? 'EUR'} onPress={() => setEditing('currency')} />
      <SettingRow icon="calendar" title={t('Il mese inizia il')} value={preferences.month_start_day ?? '1'} onPress={() => setEditing('day')} last />
    </SettingsGroup>
  );
  const organize = (
    <SettingsGroup title={t('Organizza')}>
      <SettingRow icon="grid" title={t('Categorie')} value={snapshot ? `${expenseCategories} + ${incomeCategories}` : undefined} href="/categories" />
      <SettingRow icon="people" title={t('Persone')} value={snapshot ? String(people.length) : undefined} href="/people" last />
    </SettingsGroup>
  );
  const data = (
    <SettingsGroup title={t('Dati')}>
      <SettingRow icon="download" title={t('Importa da 1Money')} href="/import" />
      <SettingRow icon="upload" title={t('Backup ed export')} href="/archive" />
      <View style={{ padding: space.lg }}><DemoControls entry={profile === 'personal'} /></View>
    </SettingsGroup>
  );
  const app = (
    <SettingsGroup title={t('App')}>
      <View style={{ padding: 14, gap: 10 }}>
        <Text style={type.label}>{t('Lingua')}</Text>
        <Segmented value={language} onChange={changeLanguage}
          options={[{ value: 'it', label: 'Italiano' }, { value: 'en', label: 'English' }]} />
      </View>
      <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 10 }}>
        <Text style={type.label}>{t('Aspetto')}</Text>
        <Segmented<ThemePreference> value={themePreference} onChange={saveThemePreference}
          options={[{ value: 'auto', label: t('Automatico') }, { value: 'dark', label: t('Scuro') }, { value: 'light', label: t('Chiaro') }]} />
        <Text style={type.caption}>{t('Automatico segue il tema del telefono. Vale solo su questo dispositivo.')}</Text>
      </View>
      {profile === 'personal' && <SettingRow icon="sync" title={t('Sincronizzazione cifrata')} href="/sync" last />}
    </SettingsGroup>
  );

  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Impostazioni')} back={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      {state.status === 'error' && (
        <Card><EmptyState icon="close" title={t('Impossibile aprire l’archivio locale.')} action={<Button label={t('Riprova')} variant="secondary" onPress={retry} />} /></Card>
      )}
      {failed && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{t('Non sono riuscito a salvare. Riprova.')}</Text>}
      <Columns>
        {[<View key="a" style={{ gap: space.lg }}>{quick}{organize}</View>, <View key="b" style={{ gap: space.lg }}>{data}{app}</View>]}
      </Columns>

      <Sheet visible={editing === 'account'} onClose={() => setEditing(undefined)} title={t('Conto predefinito')}>
        <View style={{ gap: space.sm }}>
          <ChoiceRow icon="close" title={t('Scelgo ogni volta')} subtitle={t('Quadra propone l’ultimo conto usato')}
            selected={!account} onPress={() => { void save('default_account', null); setEditing(undefined); }} />
          {accounts.map(item => (
            <ChoiceRow key={item.id} icon="balance" tint={color.blue} title={item.name} subtitle={item.currency}
              selected={account?.id === item.id} onPress={() => { void save('default_account', item.id); setEditing(undefined); }} />
          ))}
        </View>
      </Sheet>

      <Sheet visible={editing === 'person'} onClose={() => setEditing(undefined)} title={t('Chi ti rimborsa di solito')}>
        {people.length === 0 ? (
          <EmptyState icon="people" title={t('Non hai ancora aggiunto nessuna persona.')}
            body={t('Aggiungi chi di solito ti rimborsa: potrai sceglierlo con un tocco mentre registri una spesa.')}
            action={<Button label={t('Aggiungi persona')} icon="plus" variant="light" onPress={() => { setEditing(undefined); router.push('/people'); }} />} />
        ) : (
          <>
            <View style={{ gap: space.sm }}>
              <ChoiceRow icon="close" title={t('Nessuno')} selected={!person} onPress={() => void save('reimbursement_person', null)} />
              {people.map(item => (
                <ChoiceRow key={item.id} title={item.name} leading={<PersonAvatar name={item.name} tint={personColor(item)} size={34} />}
                  selected={person?.id === item.id} onPress={() => void save('reimbursement_person', item.id)} />
              ))}
            </View>
            <Text style={type.label}>{t('Quanta parte della spesa')}</Text>
            <Segmented value={share} onChange={value => void save('reimbursement_share', value)}
              options={[{ value: 'all', label: t('Tutto') }, { value: 'half', label: t('Metà') }, { value: 'none', label: t('Da decidere') }]} />
            <Button label={t('Fatto')} variant="light" onPress={() => setEditing(undefined)} />
          </>
        )}
      </Sheet>

      <Sheet visible={editing === 'currency'} onClose={() => setEditing(undefined)} title={t('Valuta principale')}>
        <Text style={type.caption}>{t('Il saldo totale e i grafici sono espressi in questa valuta.')}</Text>
        <CurrencyPicker value={(preferences.primary_currency ?? 'EUR') as Parameters<typeof CurrencyPicker>[0]['value']}
          onChange={code => { void save('primary_currency', code); setEditing(undefined); }} />
      </Sheet>

      <Sheet visible={editing === 'day'} onClose={() => setEditing(undefined)} title={t('Il mese inizia il')}>
        <Text style={type.caption}>{t('Utile se lo stipendio arriva a fine mese. Puoi scegliere un giorno da 1 a 28.')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {Array.from({ length: 28 }, (_, index) => String(index + 1)).map(day => (
            <Chip key={day} label={day} selected={(preferences.month_start_day ?? '1') === day}
              onPress={() => { void save('month_start_day', day); setEditing(undefined); }} />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

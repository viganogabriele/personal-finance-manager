import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { DemoControls } from '@/features/demo/controls';
import { useProfile } from '@/features/demo/profile';
import { movementTags } from '@/features/insights/tags';
import type { PreferenceKey, ReimbursementShareChoice } from '@/domain/ledger/preferences';
import { AlertSettings } from '@/features/alerts/alert-settings';
import { SecuritySettings } from '@/features/lock/security-settings';
import { WidgetSettings } from '@/features/widgets/widget-settings';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { setInvestmentsEnabled } from '@/features/preferences/use-investments';
import { setValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { accountOptions, currencyOptions } from '@/features/pickers/options';
import { personColor } from '@/features/preferences/person-appearance';
import { changeLanguage, useLanguage } from '@/i18n/use-language';
import {
  ArchiveStatus, Button, ChoiceRow, Chip, EmptyState, PageHeader, PersonAvatar, Screen, Segmented, SettingRow, SettingsGroup, Sheet, syncTint, useLayout,
} from '@/ui/components';
import { useSyncView } from '@/features/sync/use-sync-view';
import { setHapticsEnabled, useHapticsEnabled } from '@/ui/haptics-preference';
import { Picker } from '@/ui/picker';
import { color, radius, space, themePreference, type } from '@/ui/theme';
import type { ThemePreference } from '@/ui/theme';
import { saveThemePreference } from '@/ui/theme-preference';

type Editing = 'account' | 'person' | 'currency' | 'day';

export default function SettingsScreen() {
  const { language, t } = useLanguage();
  const { desktop } = useLayout();
  const router = useRouter();
  const profile = useProfile();
  const sync = useSyncView();
  const hapticsOn = useHapticsEnabled();
  const { state, setState, retry } = useLocalSnapshot();
  const [editing, setEditing] = useState<Editing>();
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const preferences = snapshot?.preferences ?? {};
  const accounts = (snapshot?.accounts ?? []).filter(account => !account.archived);
  const people = snapshot?.reimbursements.people ?? [];
  const tagCount = new Set((snapshot?.entries ?? []).flatMap(entry => movementTags(entry.tag).map(tag => tag.key))).size;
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
      if (key === 'investments_enabled') setInvestmentsEnabled(value === '1');
      setState({ status: 'ready', archive: state.archive, snapshot: await state.archive.snapshot() });
    } catch {
      setFailed(true);
    } finally {
      running.current = false;
    }
  }

  const quick = (
    <SettingsGroup title={t('Inserimento rapido')}>
      <SettingRow icon="balance" title={t('Conto predefinito')} value={account?.name ?? t('Ogni volta')} onPress={() => setEditing('account')} />
      <SettingRow icon="people" title={t('Chi ti rimborsa di solito')}
        value={person ? `${person.name}, ${shareLabel}` : t('Nessuno')} onPress={() => setEditing('person')} />
      <SettingRow icon="money" title={t('Valuta principale')} value={preferences.primary_currency ?? 'EUR'} onPress={() => setEditing('currency')} />
      <SettingRow icon="calendar" title={t('Il mese inizia il')} value={preferences.month_start_day ?? '1'} onPress={() => setEditing('day')} last />
    </SettingsGroup>
  );
  const organize = (
    <SettingsGroup title={t('Organizza')}>
      <SettingRow icon="grid" title={t('Categorie')} value={snapshot ? t('{0} spese, {1} entrate', expenseCategories, incomeCategories) : undefined} href="/categories" />
      <SettingRow icon="people" title={t('Persone')} value={snapshot ? String(people.length) : undefined} href="/people" />
      <SettingRow icon="house" title={t('Spazi condivisi')} value={snapshot ? String(snapshot.spaces.filter(s => !s.archived && s.kind === 'shared').length) : undefined} href="/spaces" />
      <SettingRow icon="tag" title={t('Etichette')} value={snapshot ? String(tagCount) : undefined} href="/tags" />
      <SettingRow icon="chartUp" title={t('Investimenti')} value={preferences.investments_enabled === '1' ? t('Visibili') : t('Nascosti')}
        onPress={() => void save('investments_enabled', preferences.investments_enabled === '1' ? '0' : '1')} last />
    </SettingsGroup>
  );
  const data = (
    <SettingsGroup title={t('Dati')}>
      <SettingRow icon="download" title={t('Importa da 1Money')} href="/import" />
      <SettingRow icon="contactless" title={Platform.OS === 'ios' ? t('Collega Apple Pay') : Platform.OS === 'android' ? t('Pagamenti automatici e scorciatoie') : t('Pagamenti automatici')} href="/apple-pay" />
      <SettingRow icon="upload" title={t('Backup ed export')} href="/archive" />
      <SettingRow icon="help" title={t('Come proteggere i tuoi dati')} href="/backup-guide" last={profile !== 'personal' && Platform.OS !== 'web'} />
      {Platform.OS === 'web' && <SettingRow icon="phone" title={t('Scarica per Android')} href="/android-download" last={profile !== 'personal'} />}
      {profile === 'personal' && <SettingRow icon="sync" title={t('Sincronizzazione cifrata')} href="/sync" last
        value={sync ? t(sync.short) : undefined} valueTint={sync ? syncTint(sync) : undefined} />}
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
        <Text style={type.caption}>{Platform.OS === 'web'
          ? t('Automatico segue il tema del sistema. Vale solo su questo dispositivo.')
          : t('Automatico segue il tema del telefono. Vale solo su questo dispositivo.')}</Text>
      </View>
      {Platform.OS !== 'web' && (
        <SettingRow icon="phone" title={t('Feedback aptico')} value={hapticsOn ? t('Attivo') : t('Disattivato')}
          valueTint={hapticsOn ? color.positive : undefined} onPress={() => setHapticsEnabled(!hapticsOn)} last />
      )}
    </SettingsGroup>
  );
  // The demo profile is a temporary tool: its own card at the bottom, apart from the real settings.
  const demo = (
    <View style={styles.demo}>
      <View style={styles.demoCopy}>
        <Text style={type.bodyStrong}>{t('Profilo demo')}</Text>
        <Text style={type.caption}>{profile === 'demo'
          ? t('Stai guardando dati inventati. I tuoi dati restano separati e non vengono toccati.')
          : t('Prova Quadra con tre anni di dati inventati, senza toccare i tuoi.')}</Text>
      </View>
      <DemoControls entry={profile === 'personal'} bare />
    </View>
  );

  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Impostazioni')} back={desktop ? undefined : () => (router.canGoBack() ? router.back() : router.replace('/'))} />
      {state.status === 'error' && (
        <ArchiveStatus status="error" onRetry={retry} />
      )}
      {failed && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{t('Non sono riuscito a salvare. Riprova.')}</Text>}
      {desktop ? (
        // Two columns: what you set while using the app on the left, the app itself and its data on the right.
        <View style={styles.pair}>
          <View style={[styles.cell, styles.column]}>{quick}{organize}<SecuritySettings /><WidgetSettings /></View>
          <View style={[styles.cell, styles.column]}>{app}{data}<AlertSettings /></View>
        </View>
      ) : <View style={{ gap: space.lg }}>{quick}{organize}{data}<SecuritySettings /><WidgetSettings /><AlertSettings />{app}</View>}
      {demo}

      <Picker visible={editing === 'account'} onClose={() => setEditing(undefined)} title={t('Conto predefinito')} value={account?.id ?? ''}
        onChange={id => void save('default_account', id || null)}
        options={[{ value: '', label: t('Scelgo ogni volta'), subtitle: t('Quadra propone l’ultimo conto usato'), icon: 'close' },
          ...accountOptions(accounts, { balances: snapshot?.balances })]} />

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

      <Picker visible={editing === 'currency'} onClose={() => setEditing(undefined)} title={t('Valuta principale')}
        value={preferences.primary_currency ?? 'EUR'} onChange={code => void save('primary_currency', code)} searchPlaceholder={t('Cerca valuta')}
        options={currencyOptions(language, { sections: { common: t('Più usate'), all: t('Tutte') } })} />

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

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xl },
  column: { gap: space.xl },
  cell: { flex: 1, minWidth: 0 },
  demo: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.lg, padding: space.lg, marginTop: space.lg, borderRadius: radius.card,
    borderWidth: 1, borderStyle: 'dashed', borderColor: color.borderStrong },
  demoCopy: { flex: 1, minWidth: 240, gap: 2 },
});

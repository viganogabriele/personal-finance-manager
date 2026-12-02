import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { useLanguage } from '@/i18n/use-language';
import { Button } from '@/ui/components';
import { color, space, type } from '@/ui/theme';
import { enterDemo, loadDemo } from './load';
import { setProfile, useProfile } from './profile';

export function DemoControls({ entry = false }: { entry?: boolean }) {
  const { t } = useLanguage();
  const router = useRouter();
  const profile = useProfile();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function start() {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      if (entry) await enterDemo();
      else await loadDemo();
      router.replace('/');
    } catch (reason) {
      console.error('Demo loading failed', reason);
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  if (entry && profile === 'demo') return null;
  return <View style={{ gap: space.sm }}>
    {!entry && <Text style={type.body}>{t('Profilo demo')}</Text>}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      <Button label={t(entry ? 'Prova con dati demo' : 'Ricomincia')} variant={entry ? 'secondary' : 'light'} compact disabled={busy} onPress={start} />
      {!entry && <Button label={t('Esci dalla demo')} variant="secondary" compact disabled={busy} onPress={() => { setProfile('personal'); router.replace('/'); }} />}
    </View>
    {busy && <Text style={{ color: color.textSecondary }}>{t('Preparazione della demo…')}</Text>}
    {error && <Text style={{ color: color.negative }}>{t('Impossibile preparare la demo. Riprova.')}</Text>}
  </View>;
}

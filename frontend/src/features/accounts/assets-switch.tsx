import { useRouter } from 'expo-router';

import { useInvestmentsEnabled } from '@/features/preferences/use-investments';
import { useLanguage } from '@/i18n/use-language';
import { Segmented } from '@/ui/components';

/** "Liquidità · Investimenti" on top of Conti and of the Investimenti placeholder; hidden unless turned on in Impostazioni (V2-10). */
export function AssetsSwitch({ value }: { value: 'liquidity' | 'investments' }) {
  const { t } = useLanguage();
  const router = useRouter();
  const enabled = useInvestmentsEnabled();
  if (!enabled) return null;
  return (
    <Segmented value={value} onChange={next => { if (next !== value) router.replace(next === 'investments' ? '/investments' : '/accounts'); }}
      options={[{ value: 'liquidity', label: t('Liquidità') }, { value: 'investments', label: t('Investimenti') }]} />
  );
}

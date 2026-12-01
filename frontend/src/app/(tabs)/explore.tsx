import { Link } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { controls, LedgerAction } from '@/features/local-ledger/ledger-controls';
import { changeLanguage, useLanguage } from '@/i18n/use-language';

export default function SettingsScreen() {
  const { language, t } = useLanguage();
  return (
    <SafeAreaView style={controls.screen}>
      <ScrollView contentContainerStyle={[controls.content, { paddingBottom: 96 }]}>
        <Text accessibilityRole="header" style={controls.title}>{t('Impostazioni')}</Text>
        <View style={controls.card}>
          <Text accessibilityRole="header" style={controls.heading}>{t('Lingua')}</Text>
          <View style={controls.row}>
            <LedgerAction label="Italiano" selected={language === 'it'} onPress={() => changeLanguage('it')} />
            <LedgerAction label="English" selected={language === 'en'} onPress={() => changeLanguage('en')} />
          </View>
        </View>
        <View style={controls.card}>
          <Text accessibilityRole="header" style={controls.heading}>{t('Archivio')}</Text>
          <Link href="/archive" style={controls.link}>{t('Conti e storico')}</Link>
          <Link href="/import" style={controls.link}>{t('Importa storico da 1Money')}</Link>
          <Link href="/sync" style={controls.link}>{t('Sincronizzazione cifrata')}</Link>
          <Link href="/demo" style={controls.link}>{t('Prova la demo')}</Link>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

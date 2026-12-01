import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { controls, LedgerAction } from '@/features/local-ledger/ledger-controls';
import { changeLanguage, useLanguage } from '@/i18n/use-language';

export default function SettingsScreen() {
  const { language, t } = useLanguage();
  return (
    <SafeAreaView style={controls.screen} edges={['top', 'left', 'right']}>
      <StatusBar style="light" />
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
          <Text accessibilityRole="header" style={controls.heading}>{t('Strumenti')}</Text>
          <Link href="/plan" style={controls.link}>{t('Analisi e budget')}</Link>
          <Link href="/subscriptions" style={controls.link}>{t('Abbonamenti')}</Link>
          <Link href="/forecast" style={controls.link}>{t('Calendario e previsione')}</Link>
          <Link href="/reimbursements" style={controls.link}>{t('Da ricevere')}</Link>
          <Link href="/debts" style={controls.link}>{t('Da pagare')}</Link>
          <Link href={{ pathname: '/debts', params: { direction: 'receivable' } }} style={controls.link}>{t('Prestiti concessi')}</Link>
          <Link href="/drafts" style={controls.link}>{t('Da rivedere')}</Link>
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

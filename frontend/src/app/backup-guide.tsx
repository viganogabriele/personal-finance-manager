import { useRouter } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { Button, Card, CardHeader, Columns, IconBadge, PageHeader, Screen } from '@/ui/components';
import type { IconName } from '@/ui/icon';
import { color, font, radius, space, type } from '@/ui/theme';

/**
 * "Come proteggere i tuoi dati" (P6-02): where the data lives, how to make and restore an encrypted backup, why sync
 * is not a backup, and what stays private. Plain words for someone who is not technical (the family release).
 */
export default function BackupGuideScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const web = Platform.OS === 'web';
  const android = Platform.OS === 'android';

  const where = (
    <Card key="where">
      <CardHeader icon="safe" title={t('Dove sono i tuoi dati')} />
      <Text style={type.body}>
        {web ? t('Quadra salva tutto in questo browser, su questo computer. Non c’è un account e nessuno, nemmeno chi ha fatto l’app, può leggere i tuoi movimenti.')
          : t('Quadra salva tutto su questo telefono. Non c’è un account e nessuno, nemmeno chi ha fatto l’app, può leggere i tuoi movimenti.')}
      </Text>
      <Note icon="help" tint={color.warning}
        text={web ? t('Se cancelli i dati del browser o cambi computer, l’archivio sparisce. Solo un backup lo riporta indietro.')
          : android ? t('Su Android il backup di sistema non copia il database di Quadra. Se elimini l’app o cambi telefono, solo un backup cifrato o la sincronizzazione riporta indietro l’archivio.')
          : t('Se elimini l’app o perdi il telefono, l’archivio sparisce. Solo un backup lo riporta indietro.')} />
    </Card>
  );

  const backup = (
    <Card key="backup">
      <CardHeader icon="insurance" title={t('Fai un backup cifrato')} />
      <Steps items={[
        t('Apri Impostazioni, poi Backup ed export.'),
        t('Tocca Esporta backup cifrato e scegli una password di almeno 12 caratteri.'),
        web ? t('Salva il file scaricato fuori da questo computer: una chiavetta, un disco o il tuo spazio cloud.')
          : android ? t('Salva il file fuori dal telefono: Google Drive, il computer o un’email a te stesso.')
          : t('Salva il file fuori dal telefono: iCloud Drive, il computer o un’email a te stesso.'),
        t('Scrivi la password in un posto sicuro. Senza password il file non si apre.'),
      ]} />
      <Button icon="insurance" fit label={t('Fai ora un backup')} href="/archive" />
    </Card>
  );

  const when = (
    <Card key="when">
      <CardHeader icon="calendar" title={t('Quando farlo')} />
      <Steps bullet items={[
        t('Una volta al mese, per esempio quando controlli i saldi.'),
        t('Prima di cambiare telefono o computer.'),
        t('Prima di un’importazione grande o di un ripristino.'),
      ]} />
    </Card>
  );

  const restore = (
    <Card key="restore">
      <CardHeader icon="upload" title={t('Riportare i dati su un dispositivo nuovo')} />
      <Steps items={[
        t('Apri Quadra sul nuovo dispositivo e vai in Impostazioni, poi Backup ed export.'),
        t('Tocca Apri backup JSON e scegli il file del backup.'),
        t('Scrivi la password: vedrai quanti conti e movimenti contiene.'),
        t('Tocca Sostituisci archivio. Quadra conserva una copia di quello che c’era prima.'),
      ]} />
    </Card>
  );

  const sync = (
    <Card key="sync">
      <CardHeader icon="sync" title={t('Sincronizzazione e backup')} />
      <Text style={type.body}>
        {t('La sincronizzazione tiene uguali telefono e computer. Non è un backup: se cancelli un movimento su un dispositivo, sparisce anche dagli altri.')}
      </Text>
      <Note icon="check" tint={color.positive} text={t('Usa la sincronizzazione per comodità e il backup per sicurezza: servono entrambi.')} />
    </Card>
  );

  const privacy = (
    <Card key="privacy">
      <CardHeader icon="key" title={t('Privacy')} />
      <Steps bullet items={[
        t('La password del backup non viene salvata da nessuna parte: se la perdi, nessuno può aprire il file.'),
        t('Il server di sincronizzazione riceve solo dati cifrati con la tua chiave di recupero.'),
        t('L’export CSV non è cifrato: trattalo come un estratto conto.'),
      ]} />
    </Card>
  );

  return (
    <Screen tabBar={false}>
      <PageHeader title={t('Come proteggere i tuoi dati')} subtitle={t('Backup, ripristino e privacy in cinque minuti')}
        back={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />
      <Columns>{[
        <View key="left" style={styles.stack}>{where}{backup}{when}</View>,
        <View key="right" style={styles.stack}>{restore}{sync}{privacy}</View>,
      ]}</Columns>
    </Screen>
  );
}

/** Numbered steps (or bullets) in a calm list: one action per line. */
function Steps({ items, bullet }: { items: string[]; bullet?: boolean }) {
  return (
    <View style={styles.steps}>
      {items.map((item, index) => (
        <View key={index} style={styles.step}>
          <View style={[styles.marker, bullet && styles.bullet]}>
            {!bullet && <Text style={styles.markerText}>{index + 1}</Text>}
          </View>
          <Text style={[type.body, styles.stepText]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

function Note({ icon, tint, text }: { icon: IconName; tint: string; text: string }) {
  return (
    <View style={styles.note}>
      <IconBadge icon={icon} tint={tint} size={30} />
      <Text style={[type.caption, styles.stepText]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  steps: { gap: space.md },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  stepText: { flex: 1, minWidth: 0 },
  marker: { width: 24, height: 24, borderRadius: 12, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center', marginTop: -1 },
  bullet: { width: 8, height: 8, borderRadius: 4, marginTop: 7, marginHorizontal: 8, backgroundColor: color.accent },
  markerText: { fontFamily: font.semibold, fontSize: 12.5, color: color.text },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
});

import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { Button, IconBadge, Skeleton, useLayout } from '@/ui/components';
import { color, radius, space, type as typography } from '@/ui/theme';

import type { ReceiptCaptureProps } from './capture.types';
import { loadReceiptFile } from './decode.web';

export function ReceiptCapture({ onPhoto }: ReceiptCaptureProps) {
  const { desktop } = useLayout();
  const { t } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(false);
  const operation = useRef(false);

  async function load(file?: File) {
    if (!file || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(false);
    try {
      onPhoto(await loadReceiptFile(file));
    } catch {
      setError(true);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const file = event.clipboardData?.files[0];
      if (file) void load(file);
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
    // The capture stage owns this listener until another stage takes over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); void load(event.dataTransfer.files[0]); }}
    >
      <input ref={input} hidden type="file" accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf" onChange={event => {
        void load(event.currentTarget.files?.[0]);
        event.currentTarget.value = '';
      }} />
      <View style={[styles.dropZone, dragging && { borderColor: color.accent }]}>
        <IconBadge icon="receipt" tint={color.accent} size={64} />
        <View style={{ gap: space.sm }}>
          <Text style={styles.title}>{desktop ? t('Trascina qui la foto di uno scontrino') : t('Scegli una foto o un PDF')}</Text>
          <Text style={styles.caption}>{t('JPG, PNG, HEIC, WebP o la prima pagina di un PDF, fino a 25 MB')}</Text>
        </View>
        {busy ? <Skeleton width={160} height={44} round={radius.button} /> : (
          <Button label={t('Scegli file')} variant="light" icon="upload" onPress={() => input.current?.click()} />
        )}
        <Text style={styles.caption}>{t('La foto resta su questo dispositivo.')}</Text>
        {error && <Text accessibilityRole="alert" style={styles.warning}>{t('Impossibile aprire il file. Scegli una foto o un PDF leggibile.')}</Text>}
      </View>
    </div>
  );
}

const styles = StyleSheet.create({
  dropZone: {
    minHeight: 360, borderWidth: 2, borderStyle: 'dashed', borderColor: color.borderStrong, borderRadius: radius.card,
    backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.lg,
  },
  title: { ...typography.heading, textAlign: 'center' },
  caption: { ...typography.caption, textAlign: 'center' },
  warning: { ...typography.caption, color: color.warning, textAlign: 'center' },
});

import type { ReceiptPhoto } from './photo';

const maxSide = 2200;

export async function loadReceiptFile(file: File): Promise<ReceiptPhoto> {
  if (file.size === 0 || file.size > 25 * 1024 * 1024) throw new Error('Unsupported file size');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas unavailable');

  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
    GlobalWorkerOptions.workerSrc = '/receipt-assets/pdf.worker.mjs';
    const loading = getDocument({ data: await file.arrayBuffer(), useWasm: false, isEvalSupported: false });
    try {
      const pdf = await loading.promise;
      const page = await pdf.getPage(1);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: maxSide / Math.max(natural.width, natural.height) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
    } finally {
      await loading.destroy();
    }
  } else {
    let source: Blob = file;
    if (/\.hei[cf]$/i.test(file.name) || /^image\/hei[cf]/i.test(file.type)) {
      const { heicTo } = await import('heic-to/csp');
      source = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
    } else if (!/^image\/(?:png|jpeg|webp)$/i.test(file.type) && !/\.(?:png|jpe?g|webp)$/i.test(file.name)) {
      throw new Error('Unsupported image type');
    }
    const image = await createImageBitmap(source);
    try {
      const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    } finally {
      image.close();
    }
  }
  return { uri: canvas.toDataURL('image/jpeg', 0.92) };
}

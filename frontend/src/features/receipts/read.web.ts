import { parseReceipt } from './parser';
import type { ParsedReceipt } from './parser';
import type { ReceiptPhoto } from './photo';

export const isReceiptReadingAvailable = true;

export async function readReceipt(photo: ReceiptPhoto, signal: AbortSignal): Promise<ParsedReceipt> {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  signal.throwIfAborted();
  const assets = new URL('/receipt-assets/', window.location.href);
  let rejectWorker: (error: unknown) => void = () => {};
  const failure = new Promise<never>((_, reject) => { rejectWorker = reject; });
  const timeout = setTimeout(() => rejectWorker(new Error('Receipt reading timed out')), 60_000);
  const abort = () => rejectWorker(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const starting = createWorker('ita', OEM.LSTM_ONLY, {
    workerPath: new URL('worker.min.js', assets).href,
    corePath: new URL('tesseract-core-lstm.wasm.js', assets).href,
    langPath: assets.href,
    workerBlobURL: false,
    errorHandler: rejectWorker,
  });
  try {
    const worker = await Promise.race([starting, failure]);
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK }), failure]);
    const { data } = await Promise.race([worker.recognize(photo.uri), failure]);
    return parseReceipt(data.text, data.confidence);
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
    void starting.then(worker => worker.terminate()).catch(() => {});
  }
}

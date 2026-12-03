import type { ParsedReceipt } from './parser';
import type { ReceiptPhoto } from './photo';

export async function readReceipt(_photo: ReceiptPhoto, _signal: AbortSignal): Promise<ParsedReceipt | undefined> {
  return undefined;
}

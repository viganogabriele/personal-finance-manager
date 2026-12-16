import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type { ParsedReceipt } from './parser';
import type { ReceiptPhoto } from './photo';
import { readVisionReceipt, type ReceiptVision } from './vision';

const vision = Platform.OS === 'ios' || Platform.OS === 'android'
  ? requireOptionalNativeModule<ReceiptVision>('QuadraReceiptVision')
  : null;

export const isReceiptReadingAvailable = vision !== null;

export function readReceipt(photo: ReceiptPhoto, signal: AbortSignal): Promise<ParsedReceipt | undefined> {
  return readVisionReceipt(vision, photo.uri, signal);
}

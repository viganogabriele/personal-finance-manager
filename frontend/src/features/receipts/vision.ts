import { parseReceipt } from './parser.ts';

type VisionTextBlock = {
  text: string;
  confidence: number;
  left: number;
  centerY: number;
  height: number;
};

export type ReceiptVision = {
  recognizeText(uri: string): Promise<VisionTextBlock[]>;
};

export async function readVisionReceipt(vision: ReceiptVision | null, uri: string, signal: AbortSignal) {
  if (!vision || signal.aborted) return;
  const blocks = await vision.recognizeText(uri);
  if (signal.aborted) return;

  const ordered = blocks.filter(block => block.text.trim()).sort((a, b) => b.centerY - a.centerY);
  if (!ordered.length) throw new Error('Vision found no receipt text');

  // Vision uses a bottom-left origin and may detect prices separately from their labels.
  const rows: VisionTextBlock[][] = [];
  for (const block of ordered) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && first.centerY - block.centerY <= Math.min(first.height, block.height) / 2) {
      row.push(block);
    } else {
      rows.push([block]);
    }
  }
  const text = rows.map(row => row.sort((a, b) => a.left - b.left).map(block => block.text.trim()).join(' ')).join('\n');
  // A weak block can contain the date or total, even if the remaining text is clear.
  const confidence = ordered.reduce((lowest, block) => Math.min(lowest, block.confidence), 1);
  return parseReceipt(text, confidence * 100);
}

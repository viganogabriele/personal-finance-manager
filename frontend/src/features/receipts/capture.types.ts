import type { ReceiptPhoto } from './photo';

export type ReceiptCaptureProps = {
  onPhoto: (photo: ReceiptPhoto) => void;
  onClose: () => void;
};

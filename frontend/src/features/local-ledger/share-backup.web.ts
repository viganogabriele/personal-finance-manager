export function cleanupExpiredExports(_maxAgeMs?: number) {}

export async function shareArchiveFile(text: string, extension: 'json' | 'csv') {
  const file = new Blob([text], { type: extension === 'json' ? 'application/json' : 'text/csv;charset=utf-8' });
  const uri = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = uri;
  link.download = `quadra-${new Date().toISOString().slice(0, 10)}.${extension}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(uri), 30_000);
}

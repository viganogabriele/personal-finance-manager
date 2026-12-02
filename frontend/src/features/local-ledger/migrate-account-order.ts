import type { LedgerArchive } from './archive';
import { clearAccountOrder, loadAccountOrder } from './account-order-storage';

export async function migrateAccountOrder(archive: LedgerArchive) {
  const raw = await loadAccountOrder();
  if (!raw) return;
  let ids: unknown;
  try { ids = JSON.parse(raw); } catch { return; }
  if (!Array.isArray(ids)) return;
  await archive.saveAccountOrder([...new Set(ids.filter((id): id is string => typeof id === 'string'))], true);
  await clearAccountOrder();
}

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

import type { Movement } from '../../domain/ledger/ledger.ts';
import type { BackupRow, BackupTables } from '../local-ledger/backup.ts';

/**
 * P8-01 · A private account never shares its id with an account of a shared space.
 *
 * When an account leaves a space, every member's copy becomes a separate private account with a NEW id, deterministic
 * for that member (the same on all of that member's devices), and so do its movements and holdings. When a local
 * account outside the space collides with an account in the space copy (e.g. a backup restored from before the account
 * joined), the local copy is forked to a new id before the shared one arrives. Re-sharing a frozen copy therefore
 * shares different ids: nobody's private data can be pulled back in, overwritten or resurrected by the space.
 *
 * A transfer between a leaving account and an account staying in the space:
 * - on the device that moves the account out locally (`keepCrossTransfers: true`), stays a transfer with the same id
 *   (now between the member's private copy and the shared account, which the space projects as `privateTransfer`);
 * - on every other device (and on a fork), keeps the detached account's side as a plain income or expense with a new
 *   id, while the space supplies the projection on the staying account.
 */

const encoder = new TextEncoder();
const derive = (kind: string, id: string, scope: string) =>
  `${kind}-${bytesToHex(sha256(encoder.encode(`quadra-space-${kind}:${id}:${scope}`))).slice(0, 24)}`;

export type DetachMode = 'detach' | 'fork';

export function detachedAccountId(accountId: string, spaceId: string, memberId: string, mode: DetachMode = 'detach') {
  return derive(mode === 'fork' ? 'fork' : 'left', accountId, `${spaceId}:${memberId}`);
}

const touches = (row: BackupRow, ids: ReadonlySet<string>) =>
  ids.has(String(row.account_id)) || (row.other_account_id !== null && ids.has(String(row.other_account_id)));

function uniqueId(base: string, used: Set<string>) {
  let candidate = base;
  for (let index = 2; used.has(candidate); index++) candidate = `${base}:${index}`;
  used.add(candidate);
  return candidate;
}

/**
 * Remaps `accountIds` to new ids in one pass over every table that references accounts, movements or securities.
 * `sharedIds` are the accounts that stay in the space. Returns the updated tables and the id maps.
 */
export function detachAccounts(source: BackupTables, accountIds: readonly string[], options: {
  spaceId: string; memberId: string; sharedIds: ReadonlySet<string>; mode: DetachMode; keepCrossTransfers?: boolean;
}) {
  const tables: BackupTables = JSON.parse(JSON.stringify(source)) as BackupTables;
  const scope = `${options.spaceId}:${options.memberId}:${options.mode}`;
  const usedAccounts = new Set(tables.accounts.map(row => String(row.id)));
  const accounts = new Map<string, string>();
  for (const id of accountIds) {
    if (!usedAccounts.has(id) || accounts.has(id)) continue;
    accounts.set(id, uniqueId(detachedAccountId(id, options.spaceId, options.memberId, options.mode), usedAccounts));
  }
  if (accounts.size === 0) return { tables, accounts, movements: new Map<string, string>() };

  const ids = new Set(accounts.keys());
  const account = (id: BackupRow[string]): BackupRow[string] => (typeof id === 'string' && accounts.get(id)) || id;
  const usedSecurities = new Set(tables.securities.map(row => String(row.id)));
  const securities = new Map<string, string>();
  for (const row of tables.securities) {
    if (ids.has(String(row.account_id))) {
      securities.set(String(row.id), uniqueId(derive('sec', String(row.id), scope), usedSecurities));
    }
  }

  const usedMovements = new Set(tables.movements.map(row => String(row.id)));
  const movements = new Map<string, string>();
  const movementTypes = new Map<string, Movement>();

  tables.movements = tables.movements.map(row => {
    const id = String(row.id);
    const payload = JSON.parse(String(row.payload)) as Movement & { privateTransfer?: unknown };
    if (!touches(row, ids)) {
      movementTypes.set(id, payload);
      return row;
    }
    const security = row.security_id !== null && securities.has(String(row.security_id))
      ? securities.get(String(row.security_id))! : row.security_id;
    if (payload.type === 'transfer') {
      const fromLeaving = ids.has(payload.fromAccountId);
      const toLeaving = ids.has(payload.toAccountId);
      const other = fromLeaving ? payload.toAccountId : payload.fromAccountId;
      if (!(fromLeaving && toLeaving) && options.sharedIds.has(other)) {
        if (options.keepCrossTransfers && options.mode === 'detach') {
          // Local departure: keep this transfer between the detached private account and the staying shared account.
          const moved: Movement = {
            ...payload,
            fromAccountId: String(account(payload.fromAccountId)),
            toAccountId: String(account(payload.toAccountId)),
          };
          movementTypes.set(id, moved);
          return {
            ...row,
            account_id: moved.fromAccountId,
            other_account_id: moved.toAccountId,
            created_by: options.memberId !== 'local' ? options.memberId : row.created_by,
            payload: JSON.stringify(moved),
            security_id: security,
          };
        }
        // Remote departure or fork: keep the detached account's side as a plain movement; the space supplies the other side.
        const newId = accounts.get(id) ?? uniqueId(derive('mov', id, scope), usedMovements);
        movements.set(id, newId);
        const side: Movement = fromLeaving
          ? { id: newId, date: payload.date, type: 'expense', accountId: String(account(payload.fromAccountId)), amount: payload.fromAmount,
              ...(payload.note ? { note: payload.note } : {}) }
          : { id: newId, date: payload.date, type: 'income', accountId: String(account(payload.toAccountId)), amount: payload.toAmount,
              ...(payload.note ? { note: payload.note } : {}) };
        movementTypes.set(newId, side);
        return {
          ...row, id: newId, account_id: side.accountId, other_account_id: null, category_id: null,
          payload: JSON.stringify(side), security_id: null,
        };
      }
      const newId = accounts.get(id) ?? uniqueId(derive('mov', id, scope), usedMovements);
      movements.set(id, newId);
      const moved: Movement = {
        ...payload, id: newId,
        fromAccountId: String(account(payload.fromAccountId)),
        toAccountId: String(account(payload.toAccountId)),
      };
      movementTypes.set(newId, moved);
      return { ...row, id: newId, account_id: moved.fromAccountId, other_account_id: moved.toAccountId, payload: JSON.stringify(moved), security_id: security };
    }
    // An opening movement of a personal loan shares its account id: it follows the account.
    const newId = accounts.get(id) ?? uniqueId(derive('mov', id, scope), usedMovements);
    movements.set(id, newId);
    const { privateTransfer: _projected, ...clean } = payload;
    const movedAccountId = String(account(payload.accountId));
    const moved = { ...clean, id: newId, accountId: movedAccountId } as Movement;
    movementTypes.set(newId, moved);
    return { ...row, id: newId, account_id: movedAccountId, payload: JSON.stringify(moved), security_id: security };
  });

  const movement = (id: BackupRow[string]): BackupRow[string] => (typeof id === 'string' && movements.get(id)) || id;
  tables.accounts = tables.accounts.map(row => ids.has(String(row.id))
    ? { ...row, id: account(row.id), space_id: options.mode === 'detach' ? null : row.space_id } : row);
  tables.securities = tables.securities.map(row => securities.has(String(row.id))
    ? { ...row, id: securities.get(String(row.id))!, account_id: account(row.account_id) } : row);
  for (const name of ['reconciliations', 'savings_goals', 'personal_loans', 'recurrences', 'reference_rates', 'account_valuations', 'forecast_scenarios'] as const) {
    tables[name] = tables[name].map(row => ids.has(String(row.account_id)) ? { ...row, account_id: account(row.account_id) } : row);
  }
  tables.broker_imports = tables.broker_imports.map(row => ({
    ...row,
    account_id: account(row.account_id),
    movement_id: movement(row.movement_id),
    security_id: row.security_id !== null && securities.has(String(row.security_id)) ? securities.get(String(row.security_id))! : row.security_id,
  }));
  tables.movement_links = tables.movement_links.map(row => ({ ...row, movement_id: movement(row.movement_id) }));
  tables.import_rows = tables.import_rows.map(row => ({ ...row, movement_id: movement(row.movement_id) }));
  tables.reconciliations = tables.reconciliations.map(row => ({ ...row, movement_id: movement(row.movement_id) }));

  const goalAccounts = new Map(tables.savings_goals.map(row => [String(row.id), String(row.account_id)]));
  tables.savings_allocations = tables.savings_allocations
    .map((row): BackupRow => ({ ...row, movement_id: movement(row.movement_id) }))
    .filter(row => {
      const m = movementTypes.get(String(row.movement_id));
      return m?.type === 'transfer' && m.toAccountId === goalAccounts.get(String(row.goal_id));
    });

  // Personal loans require their opening movement (same id as account_id) to remain an opening or transfer.
  tables.personal_loans = tables.personal_loans.filter(row => {
    const m = movementTypes.get(String(row.account_id));
    return m?.type === 'opening' || m?.type === 'transfer';
  });

  tables.occurrence_exceptions = tables.occurrence_exceptions.map(row => ({ ...row, movement_id: movement(row.movement_id) }));
  tables.payment_drafts = tables.payment_drafts.map(row => {
    const remapDetails = (text: BackupRow[string]) => {
      if (typeof text !== 'string') return text;
      const details = JSON.parse(text) as { accountId?: string | null };
      return details.accountId && accounts.has(details.accountId) ? JSON.stringify({ ...details, accountId: accounts.get(details.accountId) }) : text;
    };
    const nextMovementId = movement(row.movement_id);
    const validExpense = nextMovementId === null || movementTypes.get(String(nextMovementId))?.type === 'expense';
    return {
      ...row,
      status: validExpense ? row.status : 'discarded',
      movement_id: validExpense ? nextMovementId : null,
      original: remapDetails(row.original),
      details: remapDetails(row.details),
    };
  });

  const shares = new Map<string, string>();
  tables.reimbursement_shares = tables.reimbursement_shares.map(row => {
    if (!movements.has(String(row.expense_id))) return row;
    const expense = movements.get(String(row.expense_id))!;
    const id = JSON.stringify([expense, row.person_id]);
    shares.set(String(row.id), id);
    return { ...row, id, expense_id: expense };
  });
  tables.reimbursement_receipts = tables.reimbursement_receipts.map(row => ({
    ...row,
    payment_id: movement(row.payment_id),
    share_id: shares.get(String(row.share_id)) ?? row.share_id,
  }));

  tables.preferences = tables.preferences.map(row => {
    if (row.key === 'default_account' && typeof row.value === 'string' && accounts.has(row.value)) {
      return { ...row, value: accounts.get(row.value)! };
    }
    if (row.key === 'wallet_cards' && typeof row.value === 'string') {
      const cards = JSON.parse(row.value) as Record<string, string>;
      return { ...row, value: JSON.stringify(Object.fromEntries(Object.entries(cards).map(([card, id]) => [card, accounts.get(id) ?? id]))) };
    }
    return row;
  });

  return { tables, accounts, movements };
}

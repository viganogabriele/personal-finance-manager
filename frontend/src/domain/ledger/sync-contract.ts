import { assertCategoryParts, movementCategoryIds } from './category-parts.ts';
import { parseAccountingDate } from './accounting-date.ts';
import { calculateBalances } from './ledger.ts';
import type { LedgerAccount, Movement } from './ledger.ts';
import { validateDraft } from './payment-draft.ts';
import type { DraftCapture } from './payment-draft.ts';
import { parseCurrencyCode } from './money.ts';

function sameJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

export type Category = { id: string; name: string; type: 'expense' | 'income' };
export type VersionedMovement = { id: string; revision: number; movement: Movement | null };
export type SyncDraft = DraftCapture & { id: string; movementId: string | null };
export type ArchiveState = {
  accounts: LedgerAccount[];
  categories: Category[];
  movements: VersionedMovement[];
  drafts: SyncDraft[];
};
export type Command =
  | { kind: 'put-movement'; expected: number; movement: Movement }
  | { kind: 'delete-movement'; expected: number; movementId: string }
  | { kind: 'capture-draft'; draft: Omit<SyncDraft, 'movementId'> }
  | { kind: 'confirm-draft'; draftId: string; movement: Movement }
  | { kind: 'put-account'; archiveRevision: number; account: LedgerAccount }
  | { kind: 'put-category'; archiveRevision: number; category: Category };

export class SyncError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 429;
  readonly code: string;
  constructor(status: 400 | 401 | 403 | 404 | 409 | 429, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function validId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 160;
}
function conflict(code: string): never { throw new SyncError(409, code); }
function invalid(code: string): never { throw new SyncError(400, code); }

export function validateState(state: ArchiveState) {
  const accountIds = new Set<string>();
  for (const account of state.accounts) {
    if (!validId(account.id) || !validId(account.name) || accountIds.has(account.id) ||
      !['asset', 'liability', 'unclassified'].includes(account.type) || typeof account.archived !== 'boolean') invalid('invalid_account');
    parseCurrencyCode(account.currency);
    if (account.openedOn !== undefined) parseAccountingDate(account.openedOn);
    accountIds.add(account.id);
  }

  const categoryIds = new Map<string, Category>();
  for (const category of state.categories) {
    if (!validId(category.id) || !validId(category.name) || categoryIds.has(category.id) ||
      !['expense', 'income'].includes(category.type)) invalid('invalid_category');
    categoryIds.set(category.id, category);
  }

  const movementIds = new Set<string>();
  const active: Movement[] = [];
  for (const row of state.movements) {
    if (!validId(row.id) || !Number.isSafeInteger(row.revision) || row.revision < 1 || movementIds.has(row.id)) invalid('invalid_movement');
    movementIds.add(row.id);
    const movement = row.movement;
    if (movement === null) continue;
    if (movement.id !== row.id || (movement.note !== undefined && typeof movement.note !== 'string')) invalid('invalid_movement');
    if ('categoryId' in movement && categoryIds.get(movement.categoryId!)?.type !== movement.type) invalid('invalid_category');
    try {
      assertCategoryParts(movement);
    } catch {
      invalid('invalid_category');
    }
    if (movementCategoryIds(movement).some(id => categoryIds.get(id)?.type !== movement.type)) invalid('invalid_category');
    active.push(movement);
  }

  const draftIds = new Set<string>();
  const sources = new Set<string>();
  const linked = new Set<string>();
  for (const draft of state.drafts) {
    const source = JSON.stringify([draft.source, draft.externalId]);
    if (!validId(draft.id) || !validId(draft.externalId) || draftIds.has(draft.id) || sources.has(source) ||
      (draft.source !== 'wallet' && draft.source !== 'manual' && draft.source !== 'receipt')) invalid('invalid_draft');
    if (draft.movementId !== null) {
      if (linked.has(draft.movementId) || active.find(item => item.id === draft.movementId)?.type !== 'expense') invalid('invalid_confirmation');
      linked.add(draft.movementId);
    }
    const { details } = draft;
    if ([details.merchant, details.category, details.note].some(value => typeof value !== 'string') ||
      (details.accountId !== null && !accountIds.has(details.accountId))) invalid('invalid_draft');
    validateDraft(details);
    draftIds.add(draft.id);
    sources.add(source);
  }
  calculateBalances(state.accounts, active);
}

export function execute(state: ArchiveState, revision: number, command: Command) {
  const next = JSON.parse(JSON.stringify(state)) as ArchiveState;
  switch (command.kind) {
    case 'put-account': {
      if (command.archiveRevision !== revision) conflict('archive_changed');
      const index = next.accounts.findIndex(item => item.id === command.account.id);
      if (index < 0) next.accounts.push(command.account);
      else {
        if (next.accounts[index]!.currency !== command.account.currency) conflict('currency_changed');
        next.accounts[index] = command.account;
      }
      break;
    }
    case 'put-category': {
      if (command.archiveRevision !== revision) conflict('archive_changed');
      const index = next.categories.findIndex(item => item.id === command.category.id);
      if (index < 0) next.categories.push(command.category);
      else next.categories[index] = command.category;
      break;
    }
    case 'put-movement':
    case 'delete-movement': {
      const id = command.kind === 'put-movement' ? command.movement.id : command.movementId;
      if (!validId(id)) invalid('invalid_movement');
      const index = next.movements.findIndex(item => item.id === id);
      const current = next.movements[index];
      if ((current?.revision ?? 0) !== command.expected || current?.movement === null) conflict('movement_changed');
      if (current?.movement?.type === 'opening' || current?.movement?.type === 'adjustment') conflict('protected_movement');
      if (command.kind === 'delete-movement' && (!current || next.drafts.some(draft => draft.movementId === id))) {
        conflict('protected_movement');
      }
      const movement = command.kind === 'put-movement' ? command.movement : null;
      if (next.drafts.some(draft => draft.movementId === id) && movement?.type !== 'expense') conflict('protected_movement');
      const row = { id, revision: (current?.revision ?? 0) + 1, movement };
      if (index < 0) next.movements.push(row);
      else next.movements[index] = row;
      break;
    }
    case 'capture-draft': {
      const proposed = command.draft;
      const previous = next.drafts.find(item => item.id === proposed.id ||
        (item.source === proposed.source && item.externalId === proposed.externalId));
      if (previous) {
        const { movementId, ...capture } = previous;
        if (!sameJson(capture, proposed)) conflict('draft_capture_differs');
        return { state, changed: false, movementId };
      }
      next.drafts.push({ ...proposed, movementId: null });
      break;
    }
    case 'confirm-draft': {
      const { draftId, movement } = command;
      if (!validId(draftId) || movement.type !== 'expense') invalid('invalid_confirmation');
      const existing = next.drafts.find(item => item.id === draftId);
      if (!existing) conflict('draft_missing');
      if (existing.movementId) {
        const previous = next.movements.find(item => item.id === existing.movementId)?.movement;
        if (!sameJson(previous, { ...movement, id: existing.movementId })) conflict('draft_already_confirmed');
        return { state, changed: false, movementId: existing.movementId };
      }
      if (next.movements.some(item => item.id === movement.id)) conflict('movement_changed');
      next.movements.push({ id: movement.id, revision: 1, movement });
      existing.movementId = movement.id;
      validateState(next);
      return { state: next, changed: true, movementId: movement.id };
    }
    default:
      invalid('unknown_command');
  }
  validateState(next);
  return { state: next, changed: true, movementId: null };
}

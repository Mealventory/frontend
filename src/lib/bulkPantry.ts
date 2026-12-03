import type { FoodItem, StorageZone } from '../types';
import type { NewItem } from './inventoryApi';

export type DiscardReason =
  | 'expired'
  | 'spoiled'
  | 'bought_too_much'
  | 'didnt_like'
  | 'other';

export type BulkOperation =
  | { type: 'move'; targetZone: StorageZone }
  | { type: 'status'; action: 'consume' | 'discard'; reason?: DiscardReason }
  | { type: 'expiry'; expiryDate: string; undatedPolicy: 'skip' | 'apply' };

export interface BulkPreviewItem {
  id: string;
  name: string;
  currentZone: StorageZone;
  currentExpiryDate: string | null;
  actionSummary: string;
}

export interface BulkSkippedItem {
  id: string;
  name: string;
  reason: string;
}

export interface BulkPreview {
  applicable: BulkPreviewItem[];
  skipped: BulkSkippedItem[];
  missingIds: string[];
  requiresConfirmation: boolean;
  validationError: string | null;
}

export interface BulkUndoEntry {
  id: string;
  name: string;
  type: 'move' | 'expiry';
  previousZone: StorageZone;
  previousExpiryDate: string | null;
}

export interface BulkIssueItem {
  id: string;
  name: string;
  message: string;
}

export interface BulkExecutionResult {
  status: 'success' | 'partial' | 'failed';
  completed: string[];
  skipped: BulkSkippedItem[];
  conflicted: BulkIssueItem[];
  failed: BulkIssueItem[];
  undoEntries: BulkUndoEntry[];
}

export const BULK_ZONE_OPTIONS: { id: StorageZone; label: string }[] = [
  { id: 'fridge', label: 'Fridge' },
  { id: 'freezer', label: 'Freezer' },
  { id: 'pantry', label: 'Pantry' },
  { id: 'spicerack', label: 'Spice Rack' },
];

export const DISCARD_REASON_OPTIONS: { id: DiscardReason; label: string }[] = [
  { id: 'expired', label: 'Expired' },
  { id: 'spoiled', label: 'Spoiled' },
  { id: 'bought_too_much', label: 'Too much' },
  { id: 'didnt_like', label: "Didn't like" },
  { id: 'other', label: 'Other' },
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function toggleItemSelection(selectedIds: string[], id: string): string[] {
  return selectedIds.includes(id)
    ? selectedIds.filter((item) => item !== id)
    : [...selectedIds, id];
}

export function selectVisibleItems(
  selectedIds: string[],
  visibleItems: ReadonlyArray<{ id: string }>
): string[] {
  const next = new Set(selectedIds);
  for (const item of visibleItems) {
    next.add(item.id);
  }
  return Array.from(next);
}

export function clearVisibleSelection(
  selectedIds: string[],
  visibleItems: ReadonlyArray<{ id: string }>
): string[] {
  const visible = new Set(visibleItems.map((item) => item.id));
  return selectedIds.filter((id) => !visible.has(id));
}

export function buildBulkPreview(
  householdItems: ReadonlyArray<FoodItem>,
  selectedIds: ReadonlyArray<string>,
  operation: BulkOperation
): BulkPreview {
  const byId = new Map(householdItems.map((item) => [item.id, item]));
  const uniqueIds = Array.from(new Set(selectedIds));
  const applicable: BulkPreviewItem[] = [];
  const skipped: BulkSkippedItem[] = [];
  const missingIds: string[] = [];

  let validationError: string | null = null;
  if (operation.type === 'expiry' && !isValidIsoDate(operation.expiryDate.trim())) {
    validationError = 'Enter a valid expiry date in YYYY-MM-DD format.';
  }

  for (const id of uniqueIds) {
    const item = byId.get(id);
    if (!item) {
      missingIds.push(id);
      continue;
    }

    const currentZone: StorageZone = item.storageZone || 'pantry';
    const currentExpiryDate = item.expiryDate ?? null;

    if (operation.type === 'move') {
      if (currentZone === operation.targetZone) {
        skipped.push({ id: item.id, name: item.name, reason: `Already in ${operation.targetZone}` });
        continue;
      }
      applicable.push({
        id: item.id,
        name: item.name,
        currentZone,
        currentExpiryDate,
        actionSummary: `Move ${currentZone} -> ${operation.targetZone}`,
      });
    } else if (operation.type === 'expiry') {
      const nextDate = operation.expiryDate.trim();
      if (!currentExpiryDate && operation.undatedPolicy === 'skip') {
        skipped.push({ id: item.id, name: item.name, reason: 'No existing expiry date (skipped)' });
        continue;
      }
      if (currentExpiryDate === nextDate) {
        skipped.push({ id: item.id, name: item.name, reason: `Already expires ${nextDate}` });
        continue;
      }
      applicable.push({
        id: item.id,
        name: item.name,
        currentZone,
        currentExpiryDate,
        actionSummary: `Expiry ${currentExpiryDate || 'Not set'} -> ${nextDate}`,
      });
    } else {
      applicable.push({
        id: item.id,
        name: item.name,
        currentZone,
        currentExpiryDate,
        actionSummary: operation.action === 'consume' ? 'Mark consumed' : 'Mark discarded',
      });
    }
  }

  return {
    applicable,
    skipped,
    missingIds,
    requiresConfirmation: operation.type === 'status' && operation.action === 'discard',
    validationError,
  };
}

export async function executeBulkPantryOperation(params: {
  activeHouseholdId: string | null | undefined;
  requestHouseholdId: string | null | undefined;
  householdItems: ReadonlyArray<FoodItem>;
  selectedIds: ReadonlyArray<string>;
  operation: BulkOperation;
  confirmed?: boolean;
  lockRef: { current: boolean };
  updateItem: (id: string, patch: Partial<NewItem>, expectedVersion?: number) => Promise<void>;
  transitionItem: (
    id: string,
    action: 'consume' | 'discard',
    reason?: DiscardReason
  ) => Promise<void>;
}): Promise<BulkExecutionResult> {
  const {
    activeHouseholdId,
    requestHouseholdId,
    householdItems,
    selectedIds,
    operation,
    confirmed = false,
    lockRef,
    updateItem,
    transitionItem,
  } = params;

  if (lockRef.current) {
    throw new Error('A bulk operation is already in progress.');
  }

  if (!activeHouseholdId || activeHouseholdId !== requestHouseholdId) {
    throw new Error('Household changed. Please review your selection again.');
  }

  if (operation.type === 'status' && operation.action === 'discard' && !confirmed) {
    throw new Error('Please confirm before discarding selected items.');
  }

  const preview = buildBulkPreview(householdItems, selectedIds, operation);
  if (preview.validationError) {
    throw new Error(preview.validationError);
  }

  lockRef.current = true;
  try {
    const byId = new Map(householdItems.map((item) => [item.id, item]));
    const completed: string[] = [];
    const conflicted: BulkIssueItem[] = [];
    const failed: BulkIssueItem[] = preview.missingIds.map((id) => ({
      id,
      name: id,
      message: 'Item not found in active household.',
    }));
    const undoEntries: BulkUndoEntry[] = [];

    for (const entry of preview.applicable) {
      const item = byId.get(entry.id);
      if (!item) {
        failed.push({ id: entry.id, name: entry.name, message: 'Item not found in active household.' });
        continue;
      }

      try {
        if (operation.type === 'move') {
          await updateItem(item.id, { storage_zone: operation.targetZone }, item.version);
          undoEntries.push({
            id: item.id,
            name: item.name,
            type: 'move',
            previousZone: item.storageZone || 'pantry',
            previousExpiryDate: item.expiryDate ?? null,
          });
        } else if (operation.type === 'expiry') {
          await updateItem(item.id, { expiry_date: operation.expiryDate.trim() }, item.version);
          undoEntries.push({
            id: item.id,
            name: item.name,
            type: 'expiry',
            previousZone: item.storageZone || 'pantry',
            previousExpiryDate: item.expiryDate ?? null,
          });
        } else {
          await transitionItem(
            item.id,
            operation.action,
            operation.action === 'discard' ? operation.reason ?? 'other' : undefined
          );
        }
        completed.push(item.id);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not update item.';
        const isConflict =
          (error instanceof Error && error.name === 'InventoryConflictError') ||
          /changed this item|conflict/i.test(message);
        if (isConflict) {
          conflicted.push({ id: item.id, name: item.name, message });
        } else {
          failed.push({ id: item.id, name: item.name, message });
        }
      }
    }

    const hasErrors = conflicted.length > 0 || failed.length > 0;
    const status: BulkExecutionResult['status'] = !hasErrors
      ? 'success'
      : completed.length > 0
      ? 'partial'
      : 'failed';

    return {
      status,
      completed,
      skipped: preview.skipped,
      conflicted,
      failed,
      undoEntries,
    };
  } finally {
    lockRef.current = false;
  }
}

export async function undoBulkPantryOperation(params: {
  activeHouseholdId: string | null | undefined;
  originalHouseholdId: string | null | undefined;
  currentInventory: ReadonlyArray<FoodItem>;
  undoEntries: ReadonlyArray<BulkUndoEntry>;
  updateItem: (id: string, patch: Partial<NewItem>, expectedVersion?: number) => Promise<void>;
}): Promise<{ restored: string[]; failed: BulkIssueItem[] }> {
  const { activeHouseholdId, originalHouseholdId, currentInventory, undoEntries, updateItem } = params;
  if (!activeHouseholdId || activeHouseholdId !== originalHouseholdId) {
    throw new Error('Cannot undo changes from a different household.');
  }

  const byId = new Map(currentInventory.map((item) => [item.id, item]));
  const restored: string[] = [];
  const failed: BulkIssueItem[] = [];

  for (const entry of undoEntries) {
    const latest = byId.get(entry.id);
    if (!latest) {
      failed.push({ id: entry.id, name: entry.name, message: 'Item is no longer in this household.' });
      continue;
    }
    try {
      if (entry.type === 'move') {
        await updateItem(entry.id, { storage_zone: entry.previousZone }, latest.version);
      } else {
        await updateItem(entry.id, { expiry_date: entry.previousExpiryDate }, latest.version);
      }
      restored.push(entry.id);
    } catch (error) {
      failed.push({
        id: entry.id,
        name: entry.name,
        message: error instanceof Error ? error.message : 'Could not undo item change.',
      });
    }
  }

  return { restored, failed };
}

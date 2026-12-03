const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');

function compile(path, mocks = {}) {
  const mod = new Module(path);
  mod.require = (name) => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected require: ${name}`);
  };
  mod._compile(
    ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    path
  );
  return mod.exports;
}

const bulk = compile('src/lib/bulkPantry.ts');

const sampleItems = [
  { id: '1', version: 2, name: 'Milk', category: 'Dairy', expDate: 'Oct 10', daysLeft: 5, quantity: '1 gallon', emoji: '🥛', storageZone: 'fridge', expiryDate: '2026-10-10' },
  { id: '2', version: 3, name: 'Bread', category: 'Bakery', expDate: 'Not set', daysLeft: 36500, quantity: '1 loaf', emoji: '🍞', storageZone: 'pantry', expiryDate: null },
  { id: '3', version: 1, name: 'Ice Cream', category: 'Dairy', expDate: 'Nov 1', daysLeft: 25, quantity: '1 pint', emoji: '🍨', storageZone: 'freezer', expiryDate: '2026-11-01' },
];

test('selection helpers scope Select All to visible items and preserve selections across filters', () => {
  let selected = bulk.toggleItemSelection([], '1');
  selected = bulk.selectVisibleItems(selected, [{ id: '3' }]);
  assert.deepEqual(selected, ['1', '3']);

  selected = bulk.clearVisibleSelection(selected, [{ id: '1' }]);
  assert.deepEqual(selected, ['3']);
});

test('undated items are skipped unless explicitly opted in, and discard requires confirmation', async () => {
  const skippedPreview = bulk.buildBulkPreview(sampleItems, ['1', '2'], {
    type: 'expiry',
    expiryDate: '2026-10-20',
    undatedPolicy: 'skip',
  });
  assert.deepEqual(skippedPreview.applicable.map((i) => i.id), ['1']);
  assert.deepEqual(skippedPreview.skipped.map((i) => i.id), ['2']);

  const applyPreview = bulk.buildBulkPreview(sampleItems, ['1', '2'], {
    type: 'expiry',
    expiryDate: '2026-10-20',
    undatedPolicy: 'apply',
  });
  assert.deepEqual(applyPreview.applicable.map((i) => i.id), ['1', '2']);

  await assert.rejects(
    () =>
      bulk.executeBulkPantryOperation({
        activeHouseholdId: 'home-1',
        requestHouseholdId: 'home-1',
        householdItems: sampleItems,
        selectedIds: ['1'],
        operation: { type: 'status', action: 'discard', reason: 'expired' },
        confirmed: false,
        lockRef: { current: false },
        updateItem: async () => {},
        transitionItem: async () => {},
      }),
    /confirm before discarding/i
  );
});

test('cross-household IDs are rejected and partial/conflicted batches never claim full success', async () => {
  const mutated = [];
  const result = await bulk.executeBulkPantryOperation({
    activeHouseholdId: 'home-1',
    requestHouseholdId: 'home-1',
    householdItems: sampleItems,
    selectedIds: ['1', '3', 'foreign-999'],
    operation: { type: 'move', targetZone: 'pantry' },
    lockRef: { current: false },
    updateItem: async (id, patch, version) => {
      if (id === '3') {
        const err = new Error('Another household member changed this item.');
        err.name = 'InventoryConflictError';
        throw err;
      }
      mutated.push({ id, patch, version });
    },
    transitionItem: async () => {},
  });

  assert.equal(result.status, 'partial');
  assert.deepEqual(result.completed, ['1']);
  assert.deepEqual(result.conflicted.map((c) => c.id), ['3']);
  assert.deepEqual(result.failed.map((f) => f.id), ['foreign-999']);
  assert.deepEqual(mutated, [{ id: '1', patch: { storage_zone: 'pantry' }, version: 2 }]);

  const undone = [];
  await bulk.undoBulkPantryOperation({
    activeHouseholdId: 'home-1',
    originalHouseholdId: 'home-1',
    currentInventory: [{ ...sampleItems[0], storageZone: 'pantry', version: 3 }],
    undoEntries: result.undoEntries,
    updateItem: async (id, patch, version) => undone.push({ id, patch, version }),
  });
  assert.deepEqual(undone, [{ id: '1', patch: { storage_zone: 'fridge' }, version: 3 }]);
});

test('double submission guard and household switch guard reject unsafe mutations', async () => {
  await assert.rejects(
    () =>
      bulk.executeBulkPantryOperation({
        activeHouseholdId: 'home-2',
        requestHouseholdId: 'home-1',
        householdItems: sampleItems,
        selectedIds: ['1'],
        operation: { type: 'move', targetZone: 'freezer' },
        lockRef: { current: false },
        updateItem: async () => {},
        transitionItem: async () => {},
      }),
    /Household changed/i
  );

  await assert.rejects(
    () =>
      bulk.executeBulkPantryOperation({
        activeHouseholdId: 'home-1',
        requestHouseholdId: 'home-1',
        householdItems: sampleItems,
        selectedIds: ['1'],
        operation: { type: 'move', targetZone: 'freezer' },
        lockRef: { current: true },
        updateItem: async () => {},
        transitionItem: async () => {},
      }),
    /already in progress/i
  );
});

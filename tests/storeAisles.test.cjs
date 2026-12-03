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

const aisles = compile('src/lib/storeAisles.ts');

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

const shoppingItems = [
  { id: 's1', household_id: 'home-1', name: 'Apples', quantity: 3, unit: 'units', checked: false, created_at: '' },
  { id: 's2', household_id: 'home-1', name: 'Whole Milk', quantity: 1, unit: 'gallon', checked: true, created_at: '' },
  { id: 's3', household_id: 'home-1', name: 'Mystery Spice', quantity: 2, unit: 'oz', checked: false, created_at: '' },
];

test('selecting a saved store creates starter aisles and keeps unknown products in Unsorted', () => {
  let state = aisles.emptyHouseholdAisleState('home-1');
  state = aisles.selectActiveStore(state, 'store-a', 'FreshCo');
  const layout = state.layouts['store-a'];

  assert.deepEqual(
    layout.aisles.map((a) => a.name),
    ['Produce', 'Bakery', 'Dairy', 'Frozen', 'Pantry', 'Checkout']
  );

  const produceId = layout.aisles[0].id;
  state = aisles.assignProductToStoreAisle(state, 'store-a', 'Apples', produceId);

  const grouped = aisles.groupShoppingByAisle(shoppingItems, state.layouts['store-a']);
  assert.equal(grouped[0].name, 'Produce');
  assert.deepEqual(grouped[0].toBuyItems.map((i) => i.id), ['s1']);

  const unsorted = grouped.at(-1);
  assert.equal(unsorted.name, 'Unsorted');
  assert.equal(unsorted.isUnsorted, true);
  assert.deepEqual(unsorted.toBuyItems.map((i) => i.id), ['s3']);
  assert.equal(unsorted.purchasedCount, 1);
});

test('aisle rename, reorder, delete, and store/household isolation work without losing purchased state or quantities', () => {
  const itemsSnapshot = JSON.stringify(shoppingItems);
  let home1 = aisles.emptyHouseholdAisleState('home-1');
  home1 = aisles.selectActiveStore(home1, 'store-a', 'FreshCo');
  home1 = aisles.addStoreAisle(home1, 'store-a', 'Bulk');
  const dairy = home1.layouts['store-a'].aisles.find((a) => a.name === 'Dairy');
  home1 = aisles.renameStoreAisle(home1, 'store-a', dairy.id, 'Dairy & Eggs');
  home1 = aisles.reorderStoreAisle(home1, 'store-a', 2, -1); // Move Dairy & Eggs ahead of Bakery

  assert.deepEqual(
    home1.layouts['store-a'].aisles.slice(0, 3).map((a) => a.name),
    ['Produce', 'Dairy & Eggs', 'Bakery']
  );

  // Assign Mystery Spice to Bulk, then delete Bulk -> returns to Unsorted
  const bulk = home1.layouts['store-a'].aisles.find((a) => a.name === 'Bulk');
  home1 = aisles.assignProductToStoreAisle(home1, 'store-a', 'Mystery Spice', bulk.id);
  home1 = aisles.removeStoreAisle(home1, 'store-a', bulk.id);
  assert.equal(home1.layouts['store-a'].productAisleMap['mystery spice'], undefined);

  // Switching to store-b does not alter store-a or shopping items
  home1 = aisles.selectActiveStore(home1, 'store-b', 'Costco');
  assert.deepEqual(
    home1.layouts['store-b'].aisles.map((a) => a.name),
    ['Produce', 'Bakery', 'Dairy', 'Frozen', 'Pantry', 'Checkout']
  );
  assert.equal(JSON.stringify(shoppingItems), itemsSnapshot);

  // Household isolation
  const storage = memoryStorage();
  aisles.saveHouseholdAisleState(home1, storage);
  const home2 = aisles.loadHouseholdAisleState('home-2', storage);
  assert.deepEqual(home2.layouts, {});
  assert.equal(home2.activeStoreId, null);
});

test('offline layout persists and reconciles safely when online stores arrive', () => {
  const storage = memoryStorage();
  let state = aisles.emptyHouseholdAisleState('home-1');
  state = aisles.selectActiveStore(state, 'store-a', 'FreshCo');
  const produceId = state.layouts['store-a'].aisles[0].id;
  state = aisles.assignProductToStoreAisle(state, 'store-a', 'Apples', produceId);
  aisles.saveHouseholdAisleState(state, storage);

  const reloaded = aisles.loadHouseholdAisleState('home-1', storage);
  assert.equal(reloaded.activeStoreId, 'store-a');
  assert.equal(reloaded.layouts['store-a'].productAisleMap['apples'], produceId);

  const reconciled = aisles.reconcileAisleStateWithStores(reloaded, [
    { id: 'store-a', name: 'FreshCo Market' },
    { id: 'store-b', name: 'Aldi' },
  ]);
  assert.equal(reconciled.layouts['store-a'].storeName, 'FreshCo Market');
  assert.equal(reconciled.layouts['store-a'].productAisleMap['apples'], produceId);
  assert.ok(reconciled.layouts['store-b']);

  const deletedActive = aisles.reconcileAisleStateWithStores(reconciled, [
    { id: 'store-b', name: 'Aldi' },
  ]);
  assert.equal(deletedActive.activeStoreId, null);
});

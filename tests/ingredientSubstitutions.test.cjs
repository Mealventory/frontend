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

const subs = compile('src/lib/ingredientSubstitutions.ts');

const pantry = [
  { id: 'i1', name: 'Greek Yogurt', category: 'Dairy', expDate: 'Oct 20', daysLeft: 10, quantity: '2 cups', emoji: '🫙', storageZone: 'fridge', expiryDate: '2026-10-20' },
  { id: 'i2', name: 'Whole Milk', category: 'Dairy', expDate: 'Oct 15', daysLeft: 5, quantity: '1 gallon', emoji: '🥛', storageZone: 'fridge', expiryDate: '2026-10-15' },
  { id: 'i3', name: 'Water', category: 'Beverage', expDate: 'Not set', daysLeft: 36500, quantity: '1 liter', emoji: '💧', storageZone: 'pantry', expiryDate: null },
  { id: 'i4', name: 'Maple Syrup', category: 'Pantry', expDate: 'Oct 1', daysLeft: -2, quantity: '1 cup', emoji: '🍁', storageZone: 'pantry', expiryDate: '2026-10-01' },
  { id: 'i5', name: 'Olive Oil', category: 'Pantry', expDate: 'Dec 1', daysLeft: 40, quantity: '1 lb', emoji: '🫒', storageZone: 'pantry', expiryDate: '2026-12-01' },
  { id: 'i6', name: 'Apple Cider Vinegar', category: 'Pantry', expDate: 'Dec 1', daysLeft: 40, quantity: '0 cups', emoji: '🍎', storageZone: 'pantry', expiryDate: '2026-12-01' },
];

test('documented substitute surfaces in-stock pantry option while unknown ingredient reports none', () => {
  const snapshot = JSON.stringify(pantry);
  const groups = subs.getSubstitutionsForRecipe({
    householdId: 'home-1',
    requestHouseholdId: 'home-1',
    missingIngredients: ['Buttermilk', 'Saffron'],
    inventory: pantry,
    today: '2026-10-10',
  });

  const buttermilk = groups.find((g) => g.ingredient === 'Buttermilk');
  assert.equal(buttermilk.hasDocumentedOptions, true);
  assert.equal(buttermilk.candidates[0].pantryItemName, 'Greek Yogurt');
  assert.equal(buttermilk.candidates[0].tier, 'equivalent');
  assert.equal(buttermilk.candidates[0].available, true);
  assert.equal(buttermilk.candidates[0].storageZone, 'fridge');
  assert.ok(buttermilk.candidates[0].sourceNote);

  const saffron = groups.find((g) => g.ingredient === 'Saffron');
  assert.equal(saffron.hasDocumentedOptions, false);
  assert.deepEqual(saffron.candidates, []);

  // No silent inventory deduction
  assert.equal(JSON.stringify(pantry), snapshot);
});

test('expired, insufficient stock, incompatible units, and not-recommended options are unavailable', () => {
  const groups = subs.getSubstitutionsForRecipe({
    householdId: 'home-1',
    requestHouseholdId: 'home-1',
    missingIngredients: ['Honey', 'Butter', 'Lemon Juice', 'Heavy Cream'],
    inventory: pantry,
    today: '2026-10-10',
  });

  const honey = groups.find((g) => g.ingredient === 'Honey');
  assert.equal(honey.candidates[0].available, false);
  assert.equal(honey.candidates[0].unavailableReason, 'expired');

  const butter = groups.find((g) => g.ingredient === 'Butter');
  assert.equal(butter.candidates[0].available, false);
  assert.equal(butter.candidates[0].unavailableReason, 'incompatible_unit');

  const lemon = groups.find((g) => g.ingredient === 'Lemon Juice');
  assert.equal(lemon.candidates[0].available, false);
  assert.equal(lemon.candidates[0].unavailableReason, 'insufficient_stock');

  const cream = groups.find((g) => g.ingredient === 'Heavy Cream');
  const waterCandidate = cream.candidates.find((c) => c.pantryItemName === 'Water');
  assert.equal(waterCandidate.tier, 'not_recommended');
  assert.equal(waterCandidate.available, false);
  assert.equal(waterCandidate.unavailableReason, 'not_recommended');
});

test('confirmation updates recipe missing list and shopping impact, and revert restores original state', () => {
  const groups = subs.getSubstitutionsForRecipe({
    householdId: 'home-1',
    requestHouseholdId: 'home-1',
    missingIngredients: ['Buttermilk'],
    inventory: pantry,
    today: '2026-10-10',
  });
  const candidate = groups[0].candidates[0];
  const uses = ['Flour', 'Buttermilk'];
  const haveSet = new Set(['flour']);

  let confirmed = {};
  let summary = subs.computeRecipeWithSubstitutions(uses, haveSet, confirmed);
  assert.deepEqual(summary.missingIngredients, ['Buttermilk']);
  assert.equal(summary.match, 50);

  confirmed = subs.confirmSubstitution(confirmed, candidate);
  summary = subs.computeRecipeWithSubstitutions(uses, haveSet, confirmed);
  assert.deepEqual(summary.missingIngredients, []);
  assert.equal(summary.match, 100);
  assert.equal(summary.substitutedCount, 1);

  confirmed = subs.revertSubstitution(confirmed, 'Buttermilk');
  summary = subs.computeRecipeWithSubstitutions(uses, haveSet, confirmed);
  assert.deepEqual(summary.missingIngredients, ['Buttermilk']);
  assert.equal(summary.match, 50);
});

test('household isolation blocks mismatched household queries', () => {
  const blocked = subs.getSubstitutionsForRecipe({
    householdId: 'home-1',
    requestHouseholdId: 'home-2',
    missingIngredients: ['Buttermilk'],
    inventory: pantry,
    today: '2026-10-10',
  });
  assert.deepEqual(blocked, []);
});

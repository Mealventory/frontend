const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const Module = require("node:module");

function compileSavedRecipes(platform = "web") {
  const storage = new Map();
  const secureValues = new Map();
  const secureStore = {
    getItemAsync: async (key) => secureValues.get(key) ?? null,
    setItemAsync: async (key, value) => {
      if (Buffer.byteLength(value, "utf8") > 2048) throw new Error("SecureStore value exceeds 2048 bytes");
      secureValues.set(key, value);
    },
    deleteItemAsync: async (key) => secureValues.delete(key),
  };
  globalThis.localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };

  const chunkedStorage = new Module("chunkedStorage");
  chunkedStorage.require = (name) => {
    if (name === "react-native") return { Platform: { OS: platform } };
    if (name === "expo-secure-store") return secureStore;
    throw new Error(`Unexpected storage import: ${name}`);
  };
  chunkedStorage._compile(
    ts.transpileModule(fs.readFileSync("src/lib/chunkedStorage.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText,
    "chunkedStorage.cjs"
  );

  const source = fs.readFileSync("src/lib/savedRecipes.ts", "utf8");
  const mod = new Module("savedRecipes");
  mod.require = (name) => {
    if (name === "./chunkedStorage") return chunkedStorage.exports;
    if (name === "react-native") return { Platform: { OS: platform } };
    if (name === "expo-secure-store") return secureStore;
    return require(name);
  };
  mod._compile(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    "savedRecipes.cjs"
  );
  return { api: mod.exports, storage, secureValues };
}

const recipe = {
  id: "generated-1",
  name: "Carrot Soup",
  time: "30 min",
  difficulty: "Easy",
  match: 80,
  uses: ["Carrot", "Salt"],
  emoji: "🍲",
  tag: "Your pantry",
  description: "Use carrots soon",
  steps: ["Cook carrots", "Blend"],
  priorityIngredients: ["Carrot"],
  missingIngredients: ["Salt"],
};

test("recipe save key is stable across generated ids and ingredient ordering", () => {
  const { api } = compileSavedRecipes();
  const sameRecipe = {
    ...recipe,
    id: "generated-999",
    uses: ["Salt", "Carrot"],
  };
  assert.equal(api.recipeSaveKey(recipe), api.recipeSaveKey(sameRecipe));
});

test("saved recipe snapshots persist, update, and remove within user-household scope", async () => {
  const { api } = compileSavedRecipes();

  await api.saveRecipe("user-1", "home-1", recipe);
  let saved = await api.loadSavedRecipes("user-1", "home-1");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, "Carrot Soup");

  const refreshedSnapshot = {
    ...recipe,
    id: "generated-2",
    description: "Updated recipe snapshot",
  };
  await api.saveRecipe("user-1", "home-1", refreshedSnapshot);
  saved = await api.loadSavedRecipes("user-1", "home-1");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, "generated-2");
  assert.equal(saved[0].description, "Updated recipe snapshot");

  assert.deepEqual(await api.loadSavedRecipes("user-1", "home-2"), []);

  await api.removeSavedRecipe("user-1", "home-1", recipe);
  assert.deepEqual(await api.loadSavedRecipes("user-1", "home-1"), []);
});

test("large saved recipes round-trip through SecureStore chunks", async () => {
  const { api, secureValues } = compileSavedRecipes("android");
  const detailedRecipe = {
    ...recipe,
    description: "🥕".repeat(900),
    steps: ["Prepare ingredients ".repeat(400), "Cook and serve"],
  };

  await api.saveRecipe("user-1", "home-1", detailedRecipe);
  assert.deepEqual(await api.loadSavedRecipes("user-1", "home-1"), [detailedRecipe]);
  const chunkKeys = [...secureValues.keys()].filter((key) => key.includes("mealventory.savedRecipes") && key.match(/\.\d+$/));
  assert.ok(chunkKeys.length > 1);

  await api.saveRecipe("user-1", "home-1", recipe);
  assert.deepEqual(await api.loadSavedRecipes("user-1", "home-1"), [recipe]);
  assert.ok(chunkKeys.every((key) => !secureValues.has(key)));

  await api.removeSavedRecipe("user-1", "home-1", recipe);
  assert.equal([...secureValues.keys()].some((key) => key.match(/\.\d+$/)), false);
});

test("legacy unchunked SecureStore recipe values remain readable", async () => {
  const { api, secureValues } = compileSavedRecipes("android");
  const key = api.recipeSaveKey(recipe);
  const prefix = "mealventory.savedRecipes.user-1.home-1";
  secureValues.set(`${prefix}.index`, JSON.stringify([key]));
  secureValues.set(`${prefix}.${key}`, JSON.stringify(recipe));

  assert.deepEqual(await api.loadSavedRecipes("user-1", "home-1"), [recipe]);
});

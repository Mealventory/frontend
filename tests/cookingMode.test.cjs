const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const Module = require("node:module");

function compile(path, mocks = {}) {
  const mod = new Module(path);
  mod.require = (name) => {
    if (name in mocks) return mocks[name];
    throw Error(name);
  };
  mod._compile(
    ts.transpileModule(fs.readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    path,
  );
  return mod.exports;
}

function reactHarness() {
  let cursor = 0;
  const slots = [];
  let effects = [];
  return {
    react: {
      useState(value) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = typeof value === "function" ? value() : value;
        return [slots[index], (next) => {
          slots[index] = typeof next === "function" ? next(slots[index]) : next;
        }];
      },
      useMemo(fn) {
        cursor++;
        return fn();
      },
      useEffect(fn, deps) {
        const index = cursor++;
        const previous = slots[index];
        const changed = !previous || !deps || !previous.deps ||
          deps.some((value, i) => value !== previous.deps[i]);
        if (!changed) return;
        previous?.cleanup?.();
        const entry = { deps };
        slots[index] = entry;
        effects.push(() => { entry.cleanup = fn(); });
      },
    },
    reset() { cursor = 0; },
    async flush() {
      const pending = effects;
      effects = [];
      pending.forEach((run) => run());
      // Flush async SecureStore reads and write chains in microtasks.
      await new Promise((resolve) => setImmediate(resolve));
    },
    cleanup() {
      slots.forEach((entry) => {
        if (entry && typeof entry.cleanup === "function") entry.cleanup();
      });
    },
  };
}

function walk(node) {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!node || typeof node !== "object") return [];
  return [node, ...walk(node.props?.children)];
}

const backing = new Map();
const adapter = {
  async getItem(key) { return backing.get(key) ?? null; },
  async setItem(key, val) { backing.set(key, val); },
  async removeItem(key) { backing.delete(key); },
};
const cooking = compile("src/lib/cookingSession.ts", {
  "./authStorage": { authStorageAdapter: adapter },
});

const recipe = {
  id: "cook-one",
  name: "Test Pasta",
  time: "20 min",
  difficulty: "Easy",
  match: 100,
  uses: ["Pasta"],
  emoji: "🍝",
  tag: "Dinner",
  description: "Test recipe",
  steps: ["Simmer sauce for 2 minutes", "Add pasta", "Serve immediately"],
};

const scope = { userId: "user-A", householdId: "home-A", recipeId: recipe.id };

function modeHarness(identity = scope) {
  const hooks = reactHarness();
  const mocks = {
    react: hooks.react,
    "react/jsx-runtime": {
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
    },
    "react-native": {
      Text: "Text",
      TouchableOpacity: "TouchableOpacity",
      View: "View",
      ActivityIndicator: "ActivityIndicator",
      AppState: { addEventListener: () => ({ remove() {} }) },
    },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "expo-keep-awake": { useKeepAwake: () => {} },
    "@/src/components/atoms/Icon": { Icon: "Icon" },
    "@/src/lib/cookingSession": cooking,
  };
  const View = compile("src/components/domain/CookingModeView.tsx", mocks).CookingModeView;
  let finished = 0;
  let backed = 0;

  async function render() {
    hooks.reset();
    walk(View({ recipe, scope: identity, onBack: () => backed++, onFinish: () => finished++ }));
    await hooks.flush();
    hooks.reset();
    const tree = walk(View({ recipe, scope: identity, onBack: () => backed++, onFinish: () => finished++ }));
    await hooks.flush();
    return tree;
  }
  return {
    render, cleanup: hooks.cleanup,
    get finished() { return finished; },
    get backed() { return backed; },
  };
}

test("recipe detail exposes Start Cooking when a launch handler is provided", () => {
  const hooks = reactHarness();
  let starts = 0;
  const Detail = compile("src/components/domain/RecipeDetailView.tsx", {
    react: hooks.react,
    "react/jsx-runtime": {
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
    },
    "react-native": {
      View: "View",
      Text: "Text",
      ScrollView: "ScrollView",
      TouchableOpacity: "TouchableOpacity",
      ActivityIndicator: "ActivityIndicator",
    },
    "@/src/types": {},
    "@/src/lib/layout": { APP_GUTTER: 16, APP_PAGE_TOP: 20 },
    "../atoms/Icon": { Icon: "Icon" },
  }).RecipeDetailView;
  hooks.reset();
  const nodes = walk(Detail({
    recipe,
    inventoryItemNames: new Set(["pasta"]),
    onBack: () => {},
    onStartCooking: () => starts++,
  }));
  const start = nodes.find((node) => node.props?.accessibilityLabel === "Start cooking Test Pasta");
  assert.ok(start);
  start.props.onPress();
  assert.equal(starts, 1);
});

test("cooking mode restores current step across a simulated process restart", async () => {
  await cooking.clearCookingSession(scope);
  const first = modeHarness();
  let nodes = await first.render();
  nodes.find((n) => n.props?.accessibilityLabel === "Next cooking step").props.onPress();
  await new Promise((r) => setImmediate(r));
  nodes = await first.render();
  assert.ok(nodes.find((n) => n.type === "Text" && n.props?.children === "Step 2"));
  first.cleanup();

  const restarted = modeHarness();
  nodes = await restarted.render();
  assert.ok(nodes.find((n) => n.type === "Text" && n.props?.children === "Step 2"));
  restarted.cleanup();
  await cooking.clearCookingSession(scope);
});

test("timed steps start and cancel a persisted timer", async () => {
  await cooking.clearCookingSession(scope);
  const h = modeHarness();
  let nodes = await h.render();
  const start = nodes.find((n) => n.props?.accessibilityLabel === "Start 2:00 cooking timer");
  assert.ok(start);
  start.props.onPress();
  await new Promise((r) => setImmediate(r));

  nodes = await h.render();
  const cancel = nodes.find((n) => n.props?.accessibilityLabel === "Cancel cooking timer");
  assert.ok(cancel);
  cancel.props.onPress();
  await new Promise((r) => setImmediate(r));

  nodes = await h.render();
  assert.ok(nodes.find((n) => n.props?.accessibilityLabel === "Start 2:00 cooking timer"));
  h.cleanup();
  await cooking.clearCookingSession(scope);
});

test("finish meal opens review without discarding progress before completion", async () => {
  await cooking.clearCookingSession(scope);
  await cooking.saveCookingStep(scope, 2, recipe.steps);
  const h = modeHarness();
  const nodes = await h.render();
  const finish = nodes.find((n) => n.props?.accessibilityLabel === "Finish meal");
  assert.ok(finish);
  finish.props.onPress();
  assert.equal(h.finished, 1);
  assert.equal((await cooking.readCookingSession(scope, recipe.steps)).stepIndex, 2);
  h.cleanup();
  await cooking.clearCookingSession(scope);
});

test("cooking route scopes storage to authenticated user, household and recipe", () => {
  const route = fs.readFileSync("app/(app)/recipes/[id]/cook.tsx", "utf8");
  assert.match(route, /scope=\{\{ userId: session\.user\.id, householdId: household\.id, recipeId: recipe\.id \}\}/);
  const review = fs.readFileSync("src/components/domain/RecipeCompletionReview.tsx", "utf8");
  assert.match(review, /clearCookingSession\(\{ userId, householdId, recipeId: recipe\.id \}\)/);
  const auth = fs.readFileSync("src/context/AuthContext.tsx", "utf8");
  assert.match(auth, /clearUserCookingSessions\(previousUserId\)/);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.test';

function load(file, mocks = {}) {
  const mod = new Module(file, module);
  mod.paths = module.paths;
  const original = mod.require.bind(mod);
  mod.require = name => (name in mocks ? mocks[name] : original(name));
  mod._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
    file,
  );
  return mod.exports;
}

const goodTip = {
  id: 'mushrooms-fridge-paper-bag',
  advice_type: 'storage_quality',
  storage_zone: 'fridge',
  tip: 'Store mushrooms in a paper bag in the refrigerator.',
  caveat: null,
  source_name: 'Health Canada',
  source_url: 'https://www.canada.ca/en/health-canada/',
  last_reviewed: '2026-12-02',
};
const goodResponse = {
  catalogue_version: '1.0.0',
  matched_food: 'Mushrooms',
  tips: [goodTip],
};

test('storage tips request is authenticated, household-scoped and validates source URLs', async () => {
  const api = load('src/lib/storageTipsApi.ts');
  let request;
  const response = await api.fetchStorageTips(
    'access-token',
    'household-id',
    'mushrooms & herbs',
    new AbortController().signal,
    async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => goodResponse };
    },
  );
  assert.equal(request.url, 'https://api.example.test/api/v1/items/storage-tips?name=mushrooms%20%26%20herbs');
  assert.equal(request.options.headers.Authorization, 'Bearer access-token');
  assert.equal(request.options.headers['X-Household-ID'], 'household-id');
  assert.equal(response.tips[0].source_url, goodTip.source_url);
});

test('storage tips reject insecure source links and responses with too many cards', async () => {
  const api = load('src/lib/storageTipsApi.ts');
  const fetchPayload = payload => async () => ({ ok: true, json: async () => payload });
  await assert.rejects(
    api.fetchStorageTips('token', 'home', 'mushrooms', new AbortController().signal,
      fetchPayload({ ...goodResponse, tips: [{ ...goodTip, source_url: 'javascript:alert(1)' }] })),
    /Invalid storage tips response/,
  );
  await assert.rejects(
    api.fetchStorageTips('token', 'home', 'mushrooms', new AbortController().signal,
      fetchPayload({ ...goodResponse, tips: [goodTip, goodTip, goodTip] })),
    /Invalid storage tips response/,
  );
});

test('storage coaching card shows cited advice and lets the user dismiss it', async () => {
  const slots = [];
  const effects = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], value => {
        slots[index] = typeof value === 'function' ? value(slots[index]) : value;
      }];
    },
    useEffect(effect, deps) {
      const index = cursor++;
      const key = JSON.stringify(deps);
      if (slots[index]?.key !== key) {
        effects.push(() => {
          slots[index]?.cleanup?.();
          slots[index] = { key, cleanup: effect() };
        });
      }
    },
  };
  const rn = { Linking: { openURL: async () => {} }, Pressable: 'Pressable', Text: 'Text', View: 'View' };
  const mod = load('src/components/domain/StorageTipsCard.tsx', {
    react,
    'react/jsx-runtime': {
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
    },
    'react-native': rn,
    '@/src/context/AuthContext': {
      useAuth: () => ({ session: { access_token: 'token' }, household: { id: 'home' } }),
    },
    '@/src/lib/storageTipsApi': {
      fetchStorageTips: async () => ({
        ...goodResponse,
        tips: [
          goodTip,
          { ...goodTip, id: 'mushrooms-fridge-use-soon', tip: 'Use fresh mushrooms promptly.' },
        ],
      }),
    },
  });
  function walk(node) {
    if (Array.isArray(node)) return node.flatMap(walk);
    if (!node || typeof node !== 'object') return [];
    return [node, ...walk(node.props?.children)];
  }
  function render() {
    cursor = 0;
    const tree = mod.StorageTipsCard({ name: 'Mushrooms' });
    while (effects.length) effects.shift()();
    return walk(tree);
  }

  render();
  await Promise.resolve();
  let nodes = render();
  assert.ok(nodes.some(node => node.props?.children === 'Storage tips'));
  assert.ok(nodes.some(node => node.props?.children === 'Helpful quality guidance, not a food-safety guarantee.'));
  assert.equal(nodes.filter(node => node.type === 'Pressable' && node.props.accessibilityLabel?.startsWith('Dismiss')).length, 2);
  nodes.find(node => node.type === 'Pressable' && node.props.accessibilityLabel === 'Dismiss Fridge storage tip')
    .props.onPress();
  nodes = render();
  assert.equal(nodes.filter(node => node.type === 'Pressable' && node.props.accessibilityLabel?.startsWith('Dismiss')).length, 1);
  assert.ok(nodes.some(node => node.props?.children === 'Use fresh mushrooms promptly.'));
});

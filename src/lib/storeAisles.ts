import type { ShoppingItem } from './shoppingApi';

export const DEFAULT_AISLES = [
  'Produce',
  'Bakery',
  'Dairy',
  'Frozen',
  'Pantry',
  'Checkout',
] as const;

export const UNSORTED_AISLE_ID = 'unsorted';
export const UNSORTED_AISLE_NAME = 'Unsorted';

export interface StoreAisle {
  id: string;
  name: string;
}

export interface StoreAisleLayout {
  storeId: string;
  storeName?: string;
  aisles: StoreAisle[];
  productAisleMap: Record<string, string>;
  collapsedAisleIds: string[];
  updatedAt: string;
}

export interface HouseholdAisleState {
  householdId: string;
  activeStoreId: string | null;
  layouts: Record<string, StoreAisleLayout>;
}

export interface StringStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface AisleGroup {
  id: string;
  name: string;
  isUnsorted: boolean;
  items: ShoppingItem[];
  toBuyItems: ShoppingItem[];
  purchasedCount: number;
  totalCount: number;
  collapsed: boolean;
}

function storageKey(householdId: string): string {
  return `mealventory:store-aisles:v1:${householdId}`;
}

export function normalizeProductKey(name: string): string {
  return name.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function slugifyAisleId(name: string, index: number): string {
  const base = name
    .trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return base ? `${base}-${index}` : `aisle-${index}`;
}

export function createStarterAisles(): StoreAisle[] {
  return DEFAULT_AISLES.map((name, index) => ({
    id: slugifyAisleId(name, index + 1),
    name,
  }));
}

export function createDefaultStoreLayout(
  storeId: string,
  storeName?: string
): StoreAisleLayout {
  return {
    storeId,
    storeName,
    aisles: createStarterAisles(),
    productAisleMap: {},
    collapsedAisleIds: [],
    updatedAt: new Date().toISOString(),
  };
}

export function emptyHouseholdAisleState(householdId: string): HouseholdAisleState {
  return {
    householdId,
    activeStoreId: null,
    layouts: {},
  };
}

export function loadHouseholdAisleState(
  householdId: string,
  storage: StringStorageLike
): HouseholdAisleState {
  if (!householdId) return emptyHouseholdAisleState('');
  try {
    const raw = storage.getItem(storageKey(householdId));
    if (!raw) return emptyHouseholdAisleState(householdId);
    const parsed = JSON.parse(raw) as Partial<HouseholdAisleState>;
    if (!parsed || parsed.householdId !== householdId || typeof parsed.layouts !== 'object') {
      return emptyHouseholdAisleState(householdId);
    }
    return {
      householdId,
      activeStoreId: typeof parsed.activeStoreId === 'string' ? parsed.activeStoreId : null,
      layouts: parsed.layouts || {},
    };
  } catch {
    return emptyHouseholdAisleState(householdId);
  }
}

export function saveHouseholdAisleState(
  state: HouseholdAisleState,
  storage: StringStorageLike
): void {
  if (!state.householdId) return;
  try {
    storage.setItem(storageKey(state.householdId), JSON.stringify(state));
  } catch {
    // Keep in-memory state functional if storage quota/access fails.
  }
}

export function ensureStoreLayout(
  state: HouseholdAisleState,
  storeId: string,
  storeName?: string
): HouseholdAisleState {
  const existing = state.layouts[storeId];
  if (existing) {
    if (storeName && existing.storeName !== storeName) {
      return {
        ...state,
        layouts: {
          ...state.layouts,
          [storeId]: { ...existing, storeName },
        },
      };
    }
    return state;
  }
  return {
    ...state,
    layouts: {
      ...state.layouts,
      [storeId]: createDefaultStoreLayout(storeId, storeName),
    },
  };
}

export function selectActiveStore(
  state: HouseholdAisleState,
  storeId: string | null,
  storeName?: string
): HouseholdAisleState {
  if (!storeId) {
    return { ...state, activeStoreId: null };
  }
  const ensured = ensureStoreLayout(state, storeId, storeName);
  return {
    ...ensured,
    activeStoreId: storeId,
  };
}

function updateLayout(
  state: HouseholdAisleState,
  storeId: string,
  updater: (layout: StoreAisleLayout) => StoreAisleLayout
): HouseholdAisleState {
  const ensured = ensureStoreLayout(state, storeId);
  const current = ensured.layouts[storeId];
  return {
    ...ensured,
    layouts: {
      ...ensured.layouts,
      [storeId]: {
        ...updater(current),
        updatedAt: new Date().toISOString(),
      },
    },
  };
}

export function addStoreAisle(
  state: HouseholdAisleState,
  storeId: string,
  name: string
): HouseholdAisleState {
  const trimmed = name.trim();
  if (!trimmed) return state;
  return updateLayout(state, storeId, (layout) => {
    const duplicate = layout.aisles.some(
      (a) => a.name.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase()
    );
    if (duplicate) return layout;
    const nextAisle: StoreAisle = {
      id: `aisle-${Date.now()}-${layout.aisles.length + 1}`,
      name: trimmed,
    };
    return {
      ...layout,
      aisles: [...layout.aisles, nextAisle],
    };
  });
}

export function renameStoreAisle(
  state: HouseholdAisleState,
  storeId: string,
  aisleId: string,
  newName: string
): HouseholdAisleState {
  const trimmed = newName.trim();
  if (!trimmed) return state;
  return updateLayout(state, storeId, (layout) => ({
    ...layout,
    aisles: layout.aisles.map((aisle) =>
      aisle.id === aisleId ? { ...aisle, name: trimmed } : aisle
    ),
  }));
}

export function reorderStoreAisle(
  state: HouseholdAisleState,
  storeId: string,
  index: number,
  direction: -1 | 1
): HouseholdAisleState {
  return updateLayout(state, storeId, (layout) => {
    const target = index + direction;
    if (index < 0 || index >= layout.aisles.length || target < 0 || target >= layout.aisles.length) {
      return layout;
    }
    const next = [...layout.aisles];
    [next[index], next[target]] = [next[target], next[index]];
    return {
      ...layout,
      aisles: next,
    };
  });
}

export function removeStoreAisle(
  state: HouseholdAisleState,
  storeId: string,
  aisleId: string
): HouseholdAisleState {
  return updateLayout(state, storeId, (layout) => {
    const nextMap: Record<string, string> = {};
    for (const [productKey, mappedId] of Object.entries(layout.productAisleMap)) {
      if (mappedId !== aisleId) {
        nextMap[productKey] = mappedId;
      }
    }
    return {
      ...layout,
      aisles: layout.aisles.filter((aisle) => aisle.id !== aisleId),
      productAisleMap: nextMap,
      collapsedAisleIds: layout.collapsedAisleIds.filter((id) => id !== aisleId),
    };
  });
}

export function toggleAisleCollapsed(
  state: HouseholdAisleState,
  storeId: string,
  aisleId: string
): HouseholdAisleState {
  return updateLayout(state, storeId, (layout) => {
    const exists = layout.collapsedAisleIds.includes(aisleId);
    return {
      ...layout,
      collapsedAisleIds: exists
        ? layout.collapsedAisleIds.filter((id) => id !== aisleId)
        : [...layout.collapsedAisleIds, aisleId],
    };
  });
}

export function assignProductToStoreAisle(
  state: HouseholdAisleState,
  storeId: string,
  productName: string,
  aisleId: string | null
): HouseholdAisleState {
  const key = normalizeProductKey(productName);
  if (!key) return state;
  return updateLayout(state, storeId, (layout) => {
    const nextMap = { ...layout.productAisleMap };
    if (!aisleId || aisleId === UNSORTED_AISLE_ID) {
      delete nextMap[key];
    } else if (layout.aisles.some((aisle) => aisle.id === aisleId)) {
      nextMap[key] = aisleId;
    }
    return {
      ...layout,
      productAisleMap: nextMap,
    };
  });
}

export function reconcileAisleStateWithStores(
  state: HouseholdAisleState,
  onlineStores: ReadonlyArray<{ id: string; name: string }>
): HouseholdAisleState {
  let nextState = state;
  const onlineIds = new Set(onlineStores.map((s) => s.id));
  for (const store of onlineStores) {
    nextState = ensureStoreLayout(nextState, store.id, store.name);
  }
  if (nextState.activeStoreId && !onlineIds.has(nextState.activeStoreId)) {
    nextState = { ...nextState, activeStoreId: null };
  }
  return nextState;
}

export function groupShoppingByAisle(
  items: ReadonlyArray<ShoppingItem>,
  layout: StoreAisleLayout
): AisleGroup[] {
  const validAisleIds = new Set(layout.aisles.map((a) => a.id));
  const collapsedSet = new Set(layout.collapsedAisleIds);
  const buckets = new Map<string, ShoppingItem[]>();

  for (const aisle of layout.aisles) {
    buckets.set(aisle.id, []);
  }
  buckets.set(UNSORTED_AISLE_ID, []);

  for (const item of items) {
    const mapped = layout.productAisleMap[normalizeProductKey(item.name)];
    const targetId = mapped && validAisleIds.has(mapped) ? mapped : UNSORTED_AISLE_ID;
    buckets.get(targetId)!.push(item);
  }

  const groups: AisleGroup[] = layout.aisles.map((aisle) => {
    const groupItems = buckets.get(aisle.id) || [];
    const toBuyItems = groupItems.filter((item) => !item.checked);
    return {
      id: aisle.id,
      name: aisle.name,
      isUnsorted: false,
      items: groupItems,
      toBuyItems,
      purchasedCount: groupItems.length - toBuyItems.length,
      totalCount: groupItems.length,
      collapsed: collapsedSet.has(aisle.id),
    };
  });

  const unsortedItems = buckets.get(UNSORTED_AISLE_ID) || [];
  const unsortedToBuy = unsortedItems.filter((item) => !item.checked);
  groups.push({
    id: UNSORTED_AISLE_ID,
    name: UNSORTED_AISLE_NAME,
    isUnsorted: true,
    items: unsortedItems,
    toBuyItems: unsortedToBuy,
    purchasedCount: unsortedItems.length - unsortedToBuy.length,
    totalCount: unsortedItems.length,
    collapsed: collapsedSet.has(UNSORTED_AISLE_ID),
  });

  return groups;
}

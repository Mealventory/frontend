export type StorageTipZone = 'pantry' | 'fridge' | 'freezer';

export type StorageTip = {
  id: string;
  advice_type: 'storage_quality';
  storage_zone: StorageTipZone;
  tip: string;
  caveat: string | null;
  source_name: string;
  source_url: string;
  last_reviewed: string;
};

export type StorageTipsResponse = {
  catalogue_version: string;
  matched_food: string | null;
  tips: StorageTip[];
};

const backendUrl = (process.env.EXPO_PUBLIC_BACKEND_URL || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/$/, '');
const zones = new Set<StorageTipZone>(['pantry', 'fridge', 'freezer']);

function parseStorageTips(value: unknown): StorageTipsResponse {
  if (!value || typeof value !== 'object') throw new Error('Invalid storage tips response');
  const response = value as Partial<StorageTipsResponse>;
  if (typeof response.catalogue_version !== 'string' || !Array.isArray(response.tips) || response.tips.length > 2) {
    throw new Error('Invalid storage tips response');
  }
  const tips = response.tips.map((tip) => {
    if (!tip || typeof tip !== 'object' || typeof tip.id !== 'string' ||
        tip.advice_type !== 'storage_quality' ||
        !zones.has(tip.storage_zone) || typeof tip.tip !== 'string' ||
        typeof tip.source_name !== 'string' || typeof tip.source_url !== 'string' ||
        typeof tip.last_reviewed !== 'string' ||
        (tip.caveat !== null && typeof tip.caveat !== 'string')) {
      throw new Error('Invalid storage tips response');
    }
    let source: URL;
    try {
      source = new URL(tip.source_url);
    } catch {
      throw new Error('Invalid storage tips response');
    }
    if (source.protocol !== 'https:' || !source.hostname) throw new Error('Invalid storage tips response');
    return { ...tip, source_url: source.toString() };
  });
  return {
    catalogue_version: response.catalogue_version,
    matched_food: typeof response.matched_food === 'string' ? response.matched_food : null,
    tips,
  };
}

export async function fetchStorageTips(
  token: string,
  householdId: string,
  name: string,
  signal: AbortSignal,
  fetchFn: typeof fetch = fetch,
): Promise<StorageTipsResponse> {
  if (!backendUrl) throw new Error('The backend connection is not configured.');
  const response = await fetchFn(
    backendUrl + '/api/v1/items/storage-tips?name=' + encodeURIComponent(name),
    {
      headers: {
        Authorization: 'Bearer ' + token,
        'X-Household-ID': householdId,
      },
      signal,
    },
  );
  if (!response.ok) throw new Error('Storage tips are temporarily unavailable.');
  return parseStorageTips(await response.json());
}

import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const CHUNK_SIZE = 400;
const DIRECT_WRITE_LIMIT = 1800;
const MANIFEST_MARKER = "__mealventoryChunkedStorage";

type ChunkManifest = {
  [MANIFEST_MARKER]: 1;
  version: string;
  count: number;
};

function utf8Length(value: string): number {
  let length = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    length += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
  }
  return length;
}

function parseManifest(raw: string | null): ChunkManifest | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed?.[MANIFEST_MARKER] === 1 &&
      typeof parsed.version === "string" &&
      Number.isInteger(parsed.count) &&
      parsed.count > 0
    ) {
      return parsed as ChunkManifest;
    }
  } catch {
    // Existing unchunked values are returned as-is.
  }
  return null;
}

async function removeChunks(key: string, manifest: ChunkManifest | null): Promise<void> {
  if (!manifest) return;
  for (let index = 0; index < manifest.count; index += 1) {
    await SecureStore.deleteItemAsync(`${key}.${manifest.version}.${index}`).catch(() => {});
  }
}

export async function readChunkedValue(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    return (globalThis as any)?.localStorage?.getItem?.(key) ?? null;
  }

  const raw = await SecureStore.getItemAsync(key);
  const manifest = parseManifest(raw);
  if (!manifest) return raw;

  const chunks: string[] = [];
  for (let index = 0; index < manifest.count; index += 1) {
    const chunk = await SecureStore.getItemAsync(`${key}.${manifest.version}.${index}`);
    if (chunk === null) throw new Error("Saved recipe or meal data could not be read. Please retry.");
    chunks.push(chunk);
  }
  return chunks.join("");
}

export async function writeChunkedValue(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    (globalThis as any)?.localStorage?.setItem?.(key, value);
    return;
  }

  const previous = parseManifest(await SecureStore.getItemAsync(key));
  if (utf8Length(value) <= DIRECT_WRITE_LIMIT) {
    await SecureStore.setItemAsync(key, value);
    await removeChunks(key, previous);
    return;
  }

  const version = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const characters = Array.from(value);
  const count = Math.ceil(characters.length / CHUNK_SIZE);
  for (let index = 0; index < count; index += 1) {
    const chunk = characters.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE).join("");
    await SecureStore.setItemAsync(`${key}.${version}.${index}`, chunk);
  }
  const manifest: ChunkManifest = { [MANIFEST_MARKER]: 1, version, count };
  await SecureStore.setItemAsync(key, JSON.stringify(manifest));
  await removeChunks(key, previous);
}

export async function deleteChunkedValue(key: string): Promise<void> {
  if (Platform.OS === "web") {
    (globalThis as any)?.localStorage?.removeItem?.(key);
    return;
  }

  const previous = parseManifest(await SecureStore.getItemAsync(key));
  await SecureStore.deleteItemAsync(key);
  await removeChunks(key, previous);
}

import { authStorageAdapter, type AuthStorageAdapter } from "./authStorage";

/** A cooking session belongs to one signed-in user, one kitchen and one recipe. */
export interface CookingSessionScope {
  userId: string;
  householdId: string;
  recipeId: string;
}

export interface CookingTimerState {
  stepIndex: number;
  durationSeconds: number;
  endsAt: number;
}

export interface CookingSessionState {
  stepIndex: number;
  timer: CookingTimerState | null;
}

interface StoredCookingSession extends CookingSessionState {
  version: 1;
  recipeFingerprint: string;
}

const SESSION_PREFIX = "mealventory.cooking.v1.";
const USER_INDEX_PREFIX = "mealventory.cooking.index.v1.";

const emptySession = (): CookingSessionState => ({ stepIndex: 0, timer: null });

function scopeKey(scope: CookingSessionScope): string {
  if (!scope.userId || !scope.householdId || !scope.recipeId) {
    throw new Error("A user, household and recipe are required for cooking progress.");
  }
  // Each component is escaped individually to avoid scope collisions.
  return SESSION_PREFIX +
    [scope.userId, scope.householdId, scope.recipeId]
      .map((part) => encodeURIComponent(part).replace(/\\./g, "%2E"))
      .join(".");
}

function indexKey(userId: string): string {
  if (!userId) throw new Error("A user is required to clear cooking progress.");
  return USER_INDEX_PREFIX + encodeURIComponent(userId).replace(/\\./g, "%2E");
}

function fingerprint(steps: readonly string[]) {
  // Exact instructions are the canonical recipe revision: edits invalidate
  // previously saved step positions and timers instead of misplacing a timer.
  return JSON.stringify(steps);
}

function clampStep(value: number, stepCount: number) {
  if (stepCount <= 0 || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(Math.floor(value), stepCount - 1));
}

function parseSession(raw: string, steps: readonly string[]): CookingSessionState | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const record = value as Partial<StoredCookingSession>;
    if (record.version !== 1 || record.recipeFingerprint !== fingerprint(steps)) return null;
    if (!Number.isInteger(record.stepIndex) || (record.stepIndex ?? -1) < 0) return null;
    const stepIndex = clampStep(record.stepIndex!, steps.length);
    const timer = record.timer;
    if (timer !== null && (
      !timer || typeof timer !== "object" ||
      !Number.isInteger(timer.stepIndex) || timer.stepIndex < 0 ||
      timer.stepIndex >= steps.length ||
      !Number.isInteger(timer.durationSeconds) ||
      timer.durationSeconds < 1 || timer.durationSeconds > 12 * 60 * 60 ||
      !Number.isSafeInteger(timer.endsAt) || timer.endsAt < 0
    )) return null;
    return { stepIndex, timer: timer ?? null };
  } catch {
    return null;
  }
}

function parseIndex(raw: string | null): string[] {
  try {
    const value: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
      return [];
    }
    return value;
  } catch {
    return [];
  }
}

/**
 * Injectable store keeps restart, switching and corruption tests independent
 * from device APIs. Reads and writes are serialized for each user so that
 * sign-out cannot race an in-flight timer or step save.
 */
export function createCookingSessionStore(storage: AuthStorageAdapter) {
  const queues = new Map<string, Promise<unknown>>();

  function withinUser<T>(userId: string, action: () => Promise<T>): Promise<T> {
    const previous = queues.get(userId) ?? Promise.resolve();
    const operation = previous.catch(() => undefined).then(action);
    queues.set(userId, operation);
    void operation.finally(() => {
      if (queues.get(userId) === operation) queues.delete(userId);
    }).catch(() => {});
    return operation;
  }

  async function readRaw(key: string, steps: readonly string[]): Promise<CookingSessionState> {
    const raw = await storage.getItem(key);
    if (!raw) return emptySession();
    const parsed = parseSession(raw, steps);
    if (parsed) return parsed;
    // Corrupt, stale-version or edited-recipe records are not restored.
    await storage.removeItem(key);
    return emptySession();
  }

  async function remember(userId: string, key: string) {
    const name = indexKey(userId);
    const keys = parseIndex(await storage.getItem(name));
    if (!keys.includes(key)) {
      keys.push(key);
      await storage.setItem(name, JSON.stringify(keys));
    }
  }

  async function persist(
    scope: CookingSessionScope,
    steps: readonly string[],
    state: CookingSessionState,
  ) {
    const key = scopeKey(scope);
    const record: StoredCookingSession = {
      version: 1,
      recipeFingerprint: fingerprint(steps),
      stepIndex: state.stepIndex,
      timer: state.timer,
    };
    await storage.setItem(key, JSON.stringify(record));
    await remember(scope.userId, key);
  }

  return {
    read(scope: CookingSessionScope, steps: readonly string[]): Promise<CookingSessionState> {
      const key = scopeKey(scope);
      return withinUser(scope.userId, () => readRaw(key, steps));
    },

    saveStep(scope: CookingSessionScope, stepIndex: number, steps: readonly string[]) {
      return withinUser(scope.userId, async (): Promise<CookingSessionState> => {
        const current = await readRaw(scopeKey(scope), steps);
        const next = { ...current, stepIndex: clampStep(stepIndex, steps.length) };
        await persist(scope, steps, next);
        return next;
      });
    },

    startTimer(
      scope: CookingSessionScope,
      stepIndex: number,
      durationSeconds: number,
      steps: readonly string[],
      now = Date.now(),
    ): Promise<CookingTimerState> {
      return withinUser(scope.userId, async () => {
        const current = await readRaw(scopeKey(scope), steps);
        const seconds = Math.min(12 * 60 * 60, Math.max(1, Math.round(durationSeconds)));
        if (!Number.isFinite(seconds) || !Number.isSafeInteger(now) || now < 0) {
          throw new Error("Invalid cooking timer.");
        }
        const timer: CookingTimerState = {
          stepIndex: clampStep(stepIndex, steps.length),
          durationSeconds: seconds,
          endsAt: now + seconds * 1000,
        };
        await persist(scope, steps, { ...current, timer });
        return timer;
      });
    },

    cancelTimer(scope: CookingSessionScope, steps: readonly string[]): Promise<void> {
      return withinUser(scope.userId, async () => {
        const current = await readRaw(scopeKey(scope), steps);
        await persist(scope, steps, { ...current, timer: null });
      });
    },

    clear(scope: CookingSessionScope): Promise<void> {
      return withinUser(scope.userId, async () => {
        const key = scopeKey(scope);
        await storage.removeItem(key);
        const name = indexKey(scope.userId);
        const remaining = parseIndex(await storage.getItem(name)).filter((item) => item !== key);
        if (remaining.length) await storage.setItem(name, JSON.stringify(remaining));
        else await storage.removeItem(name);
      });
    },

    /** Called on sign-out; other users' sessions and kitchens are untouched. */
    clearUser(userId: string): Promise<void> {
      return withinUser(userId, async () => {
        const name = indexKey(userId);
        const keys = parseIndex(await storage.getItem(name));
        // Never let a corrupted index name remove arbitrary storage keys.
        const prefix = SESSION_PREFIX + encodeURIComponent(userId).replace(/\\./g, "%2E") + ".";
        for (const key of keys) {
          if (key.startsWith(prefix)) await storage.removeItem(key);
        }
        await storage.removeItem(name);
      });
    },
  };
}

const cookingSessions = createCookingSessionStore(authStorageAdapter);
export const readCookingSession = cookingSessions.read;
export const saveCookingStep = cookingSessions.saveStep;
export const startCookingTimer = cookingSessions.startTimer;
export const cancelCookingTimer = cookingSessions.cancelTimer;
export const clearCookingSession = cookingSessions.clear;
export const clearUserCookingSessions = cookingSessions.clearUser;

export function remainingTimerSeconds(timer: CookingTimerState, now = Date.now()) {
  return Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
}

export function suggestedTimerSeconds(step: string): number | null {
  const match = step.match(/(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)/i);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2].toLowerCase();
  const multiplier = unit.startsWith("hour") || unit.startsWith("hr")
    ? 3600
    : unit.startsWith("second") || unit.startsWith("sec")
      ? 1
      : 60;
  return Math.min(12 * 60 * 60, Math.max(1, Math.round(amount * multiplier)));
}

export function formatCookingTimer(totalSeconds: number) {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

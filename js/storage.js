/**
 * Offline-first Persistent Storage Engine for iOS & Web PWA
 * IndexedDB ('CalorieTrackerDB' v1) + localStorage failover mirror ('calorietrack_mirror_v1')
 * + navigator.storage.persist() + full JSON backup/restore + UTF-8 BOM CSV + Canvas image compression.
 */

import { formatDateLocal } from './calculator.js';

const DB_NAME = 'CalorieTrackerDB';
const DB_VERSION = 1;
const MIRROR_KEY = 'calorietrack_mirror_v1';
const PENDING_FALLBACK_KEY = 'calorietrack_pending_v1';

const STORES = Object.freeze({
  profile: 'profile',
  meals: 'meals',
  weights: 'weights',
  customFoods: 'customFoods',
  dailyTargets: 'dailyTargets',
  pendingPhotos: 'pendingPhotos',
});

let db = null;
let backend = 'indexeddb';
let persisted = false;
let initialized = false;
let initPromise = null;

// In-memory state used when running in localStorage backend or when localStorage itself is unavailable
let memoryStore = createEmptyMemoryStore();

function createEmptyMemoryStore() {
  return {
    profile: null,
    meals: [],
    weights: [],
    customFoods: [],
    dailyTargets: {},
    pendingPhotos: [],
  };
}

function createDefaultProfile() {
  return {
    id: 'default',
    gender: 'male',
    age: 28,
    heightCm: 172,
    currentWeightKg: 70.0,
    goalWeightKg: 65.0,
    activityLevel: 'moderate',
    goalMode: 'lose',
    weeklyRateKg: 0.5,
    dailyCalorieTarget: 1950,
    autoAdjustCalories: true,
    manualTargetOverride: null,
    macroSplit: { proteinPct: 30, carbsPct: 40, fatPct: 30 },
    unit: 'kg',
    theme: 'auto',
    aiConfig: {
      provider: 'gemini',
      apiKey: '',
      model: 'gemini-2.5-flash',
      baseUrl: '',
    },
    onboardingDone: false,
    lastBackupAt: null,
    updatedAt: new Date().toISOString(),
  };
}

function mergeProfileWithDefaults(raw = {}) {
  const defaults = createDefaultProfile();
  return {
    ...defaults,
    ...(raw && typeof raw === 'object' ? raw : {}),
    id: 'default',
    macroSplit: {
      ...defaults.macroSplit,
      ...(raw?.macroSplit && typeof raw.macroSplit === 'object' ? raw.macroSplit : {}),
    },
    aiConfig: {
      ...defaults.aiConfig,
      ...(raw?.aiConfig && typeof raw.aiConfig === 'object' ? raw.aiConfig : {}),
    },
  };
}

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return `${prefix}_${crypto.randomUUID()}`;
    } catch (_) {
      // Fallback for non-secure contexts
    }
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

function cloneSafe(obj) {
  if (obj === null || obj === undefined) return obj;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(obj);
    } catch (_) {
      // Fallback below
    }
  }
  return JSON.parse(JSON.stringify(obj));
}

function readLocalStorageRaw(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function writeLocalStorageRaw(key, value) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (_) {
    return false;
  }
}

function removeLocalStorageKey(key) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch (_) {
    // Ignore storage removal errors
  }
}

function openIndexedDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let settled = false;
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('IndexedDB open timeout'));
      }
    }, 4000);

    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains(STORES.profile)) {
        database.createObjectStore(STORES.profile, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORES.meals)) {
        const mealStore = database.createObjectStore(STORES.meals, { keyPath: 'id' });
        mealStore.createIndex('date', 'date', { unique: false });
      } else {
        const mealStore = event.target.transaction.objectStore(STORES.meals);
        if (!mealStore.indexNames.contains('date')) {
          mealStore.createIndex('date', 'date', { unique: false });
        }
      }
      if (!database.objectStoreNames.contains(STORES.weights)) {
        const weightStore = database.createObjectStore(STORES.weights, { keyPath: 'id' });
        weightStore.createIndex('date', 'date', { unique: false });
      } else {
        const weightStore = event.target.transaction.objectStore(STORES.weights);
        if (!weightStore.indexNames.contains('date')) {
          weightStore.createIndex('date', 'date', { unique: false });
        }
      }
      if (!database.objectStoreNames.contains(STORES.customFoods)) {
        database.createObjectStore(STORES.customFoods, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORES.dailyTargets)) {
        database.createObjectStore(STORES.dailyTargets, { keyPath: 'date' });
      }
      if (!database.objectStoreNames.contains(STORES.pendingPhotos)) {
        database.createObjectStore(STORES.pendingPhotos, { keyPath: 'id' });
      }
    };

    request.onsuccess = (event) => {
      if (settled) {
        try {
          event.target.result.close();
        } catch (_) {}
        return;
      }
      settled = true;
      clearTimeout(timer);
      const database = event.target.result;
      database.onversionchange = () => {
        try {
          database.close();
        } catch (_) {}
        if (db === database) {
          db = null;
        }
      };
      resolve(database);
    };

    request.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(request.error || new Error('IndexedDB open failed'));
      }
    };

    request.onblocked = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('IndexedDB open blocked'));
      }
    };
  });
}

function idbRun(storeName, mode, executor) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error('IndexedDB handle is not open'));
      return;
    }
    let tx;
    try {
      tx = db.transaction(storeName, mode);
    } catch (err) {
      reject(err);
      return;
    }
    const store = tx.objectStore(storeName);
    let request;
    try {
      request = executor(store, tx);
    } catch (err) {
      reject(err);
      return;
    }
    let result;
    let hasRequest = request && typeof request === 'object' && 'onsuccess' in request;
    if (hasRequest) {
      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => {
        reject(request.error || new Error(`IDB request error on ${storeName}`));
      };
    }
    tx.oncomplete = () => resolve(hasRequest ? result : undefined);
    tx.onerror = () => reject(tx.error || new Error(`IDB transaction error on ${storeName}`));
    tx.onabort = () => reject(tx.error || new Error(`IDB transaction aborted on ${storeName}`));
  });
}

async function idbGetAll(storeName) {
  return (await idbRun(storeName, 'readonly', (store) => store.getAll())) || [];
}

async function idbGet(storeName, key) {
  return await idbRun(storeName, 'readonly', (store) => store.get(key));
}

async function idbPut(storeName, record) {
  await idbRun(storeName, 'readwrite', (store) => store.put(record));
  return record;
}

async function idbDelete(storeName, key) {
  await idbRun(storeName, 'readwrite', (store) => store.delete(key));
}

async function idbClear(storeName) {
  await idbRun(storeName, 'readwrite', (store) => store.clear());
}

async function idbGetAllByIndex(storeName, indexName, query) {
  return (
    (await idbRun(storeName, 'readonly', (store) => store.index(indexName).getAll(query))) || []
  );
}

async function idbGetAllInRange(storeName, range) {
  return (await idbRun(storeName, 'readonly', (store) => store.getAll(range))) || [];
}

function stripMealPhoto(meal) {
  if (!meal || typeof meal !== 'object') return meal;
  const copy = { ...meal };
  delete copy.photoDataUrl;
  return copy;
}

function hydrateMemoryFromMirror(mirror) {
  const store = createEmptyMemoryStore();
  if (mirror && typeof mirror === 'object') {
    store.profile = mirror.profile ? mergeProfileWithDefaults(mirror.profile) : createDefaultProfile();
    store.meals = Array.isArray(mirror.meals) ? cloneSafe(mirror.meals) : [];
    store.weights = Array.isArray(mirror.weights) ? cloneSafe(mirror.weights) : [];
    store.customFoods = Array.isArray(mirror.customFoods) ? cloneSafe(mirror.customFoods) : [];
    if (Array.isArray(mirror.dailyTargets)) {
      for (const dt of mirror.dailyTargets) {
        if (dt && dt.date) store.dailyTargets[dt.date] = cloneSafe(dt);
      }
    } else if (mirror.dailyTargets && typeof mirror.dailyTargets === 'object') {
      store.dailyTargets = cloneSafe(mirror.dailyTargets);
    }
  } else {
    store.profile = createDefaultProfile();
  }
  const savedPending = readLocalStorageRaw(PENDING_FALLBACK_KEY);
  if (Array.isArray(savedPending)) {
    store.pendingPhotos = savedPending;
  }
  return store;
}

function hasValidMirrorData(mirror) {
  if (!mirror || typeof mirror !== 'object') return false;
  if (mirror.profile && typeof mirror.profile === 'object') return true;
  if (Array.isArray(mirror.meals) && mirror.meals.length > 0) return true;
  if (Array.isArray(mirror.weights) && mirror.weights.length > 0) return true;
  if (Array.isArray(mirror.customFoods) && mirror.customFoods.length > 0) return true;
  if (Array.isArray(mirror.dailyTargets) && mirror.dailyTargets.length > 0) return true;
  if (mirror.dailyTargets && typeof mirror.dailyTargets === 'object' && Object.keys(mirror.dailyTargets).length > 0) {
    return true;
  }
  return false;
}

async function syncMirror() {
  try {
    let profile;
    let meals;
    let weights;
    let customFoods;
    let dailyTargets;

    if (backend === 'indexeddb' && db) {
      const [p, m, w, cf, dt] = await Promise.all([
        idbGet(STORES.profile, 'default'),
        idbGetAll(STORES.meals),
        idbGetAll(STORES.weights),
        idbGetAll(STORES.customFoods),
        idbGetAll(STORES.dailyTargets),
      ]);
      profile = p ? mergeProfileWithDefaults(p) : createDefaultProfile();
      meals = m.map(stripMealPhoto);
      weights = w;
      customFoods = cf;
      dailyTargets = dt;
    } else {
      profile = memoryStore.profile ? mergeProfileWithDefaults(memoryStore.profile) : createDefaultProfile();
      meals = memoryStore.meals.map(stripMealPhoto);
      weights = memoryStore.weights;
      customFoods = memoryStore.customFoods;
      dailyTargets = Object.values(memoryStore.dailyTargets);
    }

    const payload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      profile,
      meals,
      weights,
      customFoods,
      dailyTargets,
    };

    const ok = writeLocalStorageRaw(MIRROR_KEY, payload);
    if (!ok && meals.length > 300) {
      // Quota safeguard: retain the most recent 300 meals in the lightweight localStorage mirror
      const sortedMeals = meals.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      writeLocalStorageRaw(MIRROR_KEY, { ...payload, meals: sortedMeals.slice(0, 300) });
    }
  } catch (_) {
    // Mirror sync is best-effort; never fail primary persistence
  }
}

function syncPendingFallback() {
  if (backend !== 'indexeddb') {
    writeLocalStorageRaw(PENDING_FALLBACK_KEY, memoryStore.pendingPhotos);
  }
}

async function restoreMirrorIntoIDB(mirror) {
  const profile = mirror.profile ? mergeProfileWithDefaults(mirror.profile) : createDefaultProfile();
  const meals = Array.isArray(mirror.meals) ? mirror.meals : [];
  const weights = Array.isArray(mirror.weights) ? mirror.weights : [];
  const customFoods = Array.isArray(mirror.customFoods) ? mirror.customFoods : [];
  const dailyTargets = Array.isArray(mirror.dailyTargets)
    ? mirror.dailyTargets
    : mirror.dailyTargets && typeof mirror.dailyTargets === 'object'
      ? Object.values(mirror.dailyTargets)
      : [];

  await new Promise((resolve, reject) => {
    const storeNames = [
      STORES.profile,
      STORES.meals,
      STORES.weights,
      STORES.customFoods,
      STORES.dailyTargets,
    ];
    const tx = db.transaction(storeNames, 'readwrite');
    tx.objectStore(STORES.profile).put(profile);

    const mealStore = tx.objectStore(STORES.meals);
    for (const m of meals) {
      if (m && m.id) mealStore.put(m);
    }
    const weightStore = tx.objectStore(STORES.weights);
    for (const w of weights) {
      if (w && w.id) weightStore.put(w);
    }
    const foodStore = tx.objectStore(STORES.customFoods);
    for (const cf of customFoods) {
      if (cf && cf.id) foodStore.put(cf);
    }
    const targetStore = tx.objectStore(STORES.dailyTargets);
    for (const dt of dailyTargets) {
      if (dt && dt.date) targetStore.put(dt);
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Mirror restore failed'));
    tx.onabort = () => reject(tx.error || new Error('Mirror restore aborted'));
  });
}

async function requestPersistentStorageBestEffort() {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return false;
  }
  const withTimeout = (promise, ms = 1500) =>
    Promise.race([
      promise,
      new Promise((resolve) => setTimeout(() => resolve(false), ms)),
    ]);

  try {
    if (typeof navigator.storage.persisted === 'function') {
      const already = await withTimeout(navigator.storage.persisted());
      if (already) return true;
    }
    if (typeof navigator.storage.persist === 'function') {
      return Boolean(await withTimeout(navigator.storage.persist()));
    }
  } catch (_) {
    return false;
  }
  return false;
}

async function ensureInit() {
  if (initialized) {
    if (backend === 'indexeddb' && !db) {
      await initStorage();
    }
    return;
  }
  if (!initPromise) {
    initPromise = initStorage().finally(() => {
      initPromise = null;
    });
  }
  await initPromise;
}

/**
 * Initializes IndexedDB (or localStorage failover), requests persistent storage,
 * and automatically recovers from the localStorage mirror if IndexedDB was cleared by iOS.
 * @returns {Promise<{ persistent: boolean, backend: 'indexeddb'|'localstorage', recoveredFromMirror: boolean }>}
 */
export async function initStorage() {
  // Close any previous connection cleanly when explicitly re-initializing (e.g., recovery tests)
  if (db) {
    try {
      db.close();
    } catch (_) {}
    db = null;
  }

  persisted = await requestPersistentStorageBestEffort();
  let recoveredFromMirror = false;
  const mirror = readLocalStorageRaw(MIRROR_KEY);

  try {
    db = await openIndexedDB();
    backend = 'indexeddb';

    const [existingProfile, existingMeals, existingWeights, existingFoods, existingTargets] = await Promise.all([
      idbGet(STORES.profile, 'default'),
      idbGetAll(STORES.meals),
      idbGetAll(STORES.weights),
      idbGetAll(STORES.customFoods),
      idbGetAll(STORES.dailyTargets),
    ]);

    const idbIsEmpty =
      !existingProfile &&
      existingMeals.length === 0 &&
      existingWeights.length === 0 &&
      existingFoods.length === 0 &&
      existingTargets.length === 0;

    if (idbIsEmpty && hasValidMirrorData(mirror)) {
      await restoreMirrorIntoIDB(mirror);
      recoveredFromMirror = true;
    } else if (!existingProfile) {
      await idbPut(STORES.profile, createDefaultProfile());
    }
  } catch (_) {
    db = null;
    backend = 'localstorage';
    recoveredFromMirror = hasValidMirrorData(mirror);
    memoryStore = hydrateMemoryFromMirror(mirror);
  }

  initialized = true;
  return { persistent: persisted, backend, recoveredFromMirror };
}

/**
 * Retrieves the user's profile merged with defaults.
 */
export async function getProfile() {
  await ensureInit();
  if (backend === 'indexeddb' && db) {
    const stored = await idbGet(STORES.profile, 'default');
    return mergeProfileWithDefaults(stored || {});
  }
  return mergeProfileWithDefaults(memoryStore.profile || {});
}

/**
 * Saves a partial patch or full profile object.
 */
export async function saveProfile(patchOrFull = {}) {
  await ensureInit();
  const current = await getProfile();
  const next = mergeProfileWithDefaults({
    ...current,
    ...(patchOrFull && typeof patchOrFull === 'object' ? patchOrFull : {}),
    macroSplit: {
      ...current.macroSplit,
      ...(patchOrFull?.macroSplit && typeof patchOrFull.macroSplit === 'object' ? patchOrFull.macroSplit : {}),
    },
    aiConfig: {
      ...current.aiConfig,
      ...(patchOrFull?.aiConfig && typeof patchOrFull.aiConfig === 'object' ? patchOrFull.aiConfig : {}),
    },
    id: 'default',
    updatedAt: new Date().toISOString(),
  });

  if (backend === 'indexeddb' && db) {
    await idbPut(STORES.profile, next);
  } else {
    memoryStore.profile = cloneSafe(next);
  }
  await syncMirror();
  return cloneSafe(next);
}

function sortMealsAscending(meals) {
  return meals.slice().sort((a, b) => {
    if (a.date !== b.date) return (a.date || '').localeCompare(b.date || '');
    return (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0);
  });
}

function normalizeMealEntry(mealData, existing = null) {
  const base = existing || {};
  const mealTypeRaw = mealData.mealType ?? base.mealType ?? 'snack';
  const mealType = ['breakfast', 'lunch', 'dinner', 'snack'].includes(mealTypeRaw) ? mealTypeRaw : 'snack';
  const gramsVal =
    mealData.grams !== undefined
      ? mealData.grams === null || mealData.grams === ''
        ? null
        : Math.max(0, round1(Number(mealData.grams) || 0))
      : base.grams ?? null;

  return {
    id: base.id || mealData.id || generateId('meal'),
    date: formatDateLocal(mealData.date ?? base.date ?? new Date()),
    timestamp: Number.isFinite(Number(mealData.timestamp))
      ? Number(mealData.timestamp)
      : Number(base.timestamp) || Date.now(),
    mealType,
    name: String(mealData.name ?? base.name ?? '未命名食物').trim() || '未命名食物',
    calories: Math.max(0, Math.round(Number(mealData.calories ?? base.calories) || 0)),
    protein: Math.max(0, round1(Number(mealData.protein ?? base.protein) || 0)),
    carbs: Math.max(0, round1(Number(mealData.carbs ?? base.carbs) || 0)),
    fat: Math.max(0, round1(Number(mealData.fat ?? base.fat) || 0)),
    grams: gramsVal,
    servingLabel: String(mealData.servingLabel ?? base.servingLabel ?? ''),
    photoDataUrl: mealData.photoDataUrl !== undefined ? mealData.photoDataUrl : (base.photoDataUrl ?? null),
    source: String(mealData.source ?? base.source ?? 'manual'),
    notes: String(mealData.notes ?? base.notes ?? ''),
  };
}

export async function getMealsByDate(dateStr) {
  await ensureInit();
  const key = formatDateLocal(dateStr);
  if (backend === 'indexeddb' && db) {
    const list = await idbGetAllByIndex(STORES.meals, 'date', key);
    return sortMealsAscending(list);
  }
  return sortMealsAscending(memoryStore.meals.filter((m) => m.date === key).map(cloneSafe));
}

export async function getMealsInRange(startDateStr, endDateStr) {
  await ensureInit();
  const start = formatDateLocal(startDateStr);
  const end = formatDateLocal(endDateStr);
  const low = start <= end ? start : end;
  const high = start <= end ? end : start;

  if (backend === 'indexeddb' && db) {
    const range = IDBKeyRange.bound(low, high);
    const list = await idbGetAllByIndex(STORES.meals, 'date', range);
    return sortMealsAscending(list);
  }
  return sortMealsAscending(
    memoryStore.meals.filter((m) => m.date >= low && m.date <= high).map(cloneSafe)
  );
}

export async function getAllMeals() {
  await ensureInit();
  if (backend === 'indexeddb' && db) {
    const list = await idbGetAll(STORES.meals);
    return sortMealsAscending(list);
  }
  return sortMealsAscending(memoryStore.meals.map(cloneSafe));
}

export async function addMeal(mealData = {}) {
  await ensureInit();
  const entry = normalizeMealEntry(mealData);
  if (backend === 'indexeddb' && db) {
    await idbPut(STORES.meals, entry);
  } else {
    const idx = memoryStore.meals.findIndex((m) => m.id === entry.id);
    if (idx >= 0) memoryStore.meals[idx] = cloneSafe(entry);
    else memoryStore.meals.push(cloneSafe(entry));
  }
  await syncMirror();
  return cloneSafe(entry);
}

export async function updateMeal(id, patch = {}) {
  await ensureInit();
  if (!id) throw new Error('updateMeal requires an id');

  let existing = null;
  if (backend === 'indexeddb' && db) {
    existing = await idbGet(STORES.meals, id);
  } else {
    existing = memoryStore.meals.find((m) => m.id === id) || null;
  }
  if (!existing) {
    throw new Error(`未找到饮食记录: ${id}`);
  }

  const updated = normalizeMealEntry(patch, existing);
  if (backend === 'indexeddb' && db) {
    await idbPut(STORES.meals, updated);
  } else {
    const idx = memoryStore.meals.findIndex((m) => m.id === id);
    if (idx >= 0) memoryStore.meals[idx] = cloneSafe(updated);
  }
  await syncMirror();
  return cloneSafe(updated);
}

export async function deleteMeal(id) {
  await ensureInit();
  if (!id) return;
  if (backend === 'indexeddb' && db) {
    await idbDelete(STORES.meals, id);
  } else {
    memoryStore.meals = memoryStore.meals.filter((m) => m.id !== id);
  }
  await syncMirror();
}

function sortWeightsAscending(weights) {
  return weights.slice().sort((a, b) => {
    if (a.date !== b.date) return (a.date || '').localeCompare(b.date || '');
    return (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0);
  });
}

export async function getWeights() {
  await ensureInit();
  if (backend === 'indexeddb' && db) {
    const list = await idbGetAll(STORES.weights);
    return sortWeightsAscending(list);
  }
  return sortWeightsAscending(memoryStore.weights.map(cloneSafe));
}

export async function addOrUpdateWeight(entry = {}) {
  await ensureInit();
  const weightVal = Number(entry.weightKg);
  if (!Number.isFinite(weightVal) || weightVal <= 0) {
    throw new Error('请输入有效的体重数值');
  }
  const date = formatDateLocal(entry.date || new Date());

  let existing = null;
  if (backend === 'indexeddb' && db) {
    if (entry.id) {
      existing = await idbGet(STORES.weights, entry.id);
    }
    if (!existing) {
      const sameDayList = await idbGetAllByIndex(STORES.weights, 'date', date);
      if (sameDayList.length > 0) {
        existing = sameDayList[0];
      }
    }
  } else {
    if (entry.id) {
      existing = memoryStore.weights.find((w) => w.id === entry.id) || null;
    }
    if (!existing) {
      existing = memoryStore.weights.find((w) => w.date === date) || null;
    }
  }

  const record = {
    id: existing ? existing.id : entry.id || generateId('wt'),
    date,
    timestamp: Number.isFinite(Number(entry.timestamp)) ? Number(entry.timestamp) : Date.now(),
    weightKg: round2(weightVal),
    note: entry.note !== undefined ? String(entry.note) : (existing?.note ?? ''),
    targetAtLog:
      entry.targetAtLog !== undefined
        ? entry.targetAtLog === null
          ? null
          : Math.round(Number(entry.targetAtLog))
        : (existing?.targetAtLog ?? null),
  };

  if (backend === 'indexeddb' && db) {
    await idbPut(STORES.weights, record);
  } else {
    const idx = memoryStore.weights.findIndex((w) => w.id === record.id);
    if (idx >= 0) memoryStore.weights[idx] = cloneSafe(record);
    else memoryStore.weights.push(cloneSafe(record));
  }
  await syncMirror();
  return cloneSafe(record);
}

export async function deleteWeight(id) {
  await ensureInit();
  if (!id) return;
  if (backend === 'indexeddb' && db) {
    await idbDelete(STORES.weights, id);
  } else {
    memoryStore.weights = memoryStore.weights.filter((w) => w.id !== id);
  }
  await syncMirror();
}

export async function getCustomFoods() {
  await ensureInit();
  let list;
  if (backend === 'indexeddb' && db) {
    list = await idbGetAll(STORES.customFoods);
  } else {
    list = memoryStore.customFoods.map(cloneSafe);
  }
  return list.sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
}

export async function saveCustomFood(food = {}) {
  await ensureInit();
  const name = String(food.name || '').trim();
  if (!name) {
    throw new Error('自定义食物名称不能为空');
  }
  const nowIso = new Date().toISOString();
  const record = {
    id: food.id || generateId('cfood'),
    name,
    aliases: Array.isArray(food.aliases) ? food.aliases.map((a) => String(a).trim()).filter(Boolean) : [],
    category: food.category || 'custom',
    caloriesPer100g: Math.max(0, Math.round(Number(food.caloriesPer100g) || 0)),
    proteinPer100g: Math.max(0, round1(Number(food.proteinPer100g) || 0)),
    carbsPer100g: Math.max(0, round1(Number(food.carbsPer100g) || 0)),
    fatPer100g: Math.max(0, round1(Number(food.fatPer100g) || 0)),
    defaultGrams: Math.max(1, Math.round(Number(food.defaultGrams) || 100)),
    servingLabel: String(food.servingLabel || '1份'),
    isFavorite: Boolean(food.isFavorite),
    isCustom: true,
    createdAt: food.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (backend === 'indexeddb' && db) {
    await idbPut(STORES.customFoods, record);
  } else {
    const idx = memoryStore.customFoods.findIndex((f) => f.id === record.id);
    if (idx >= 0) memoryStore.customFoods[idx] = cloneSafe(record);
    else memoryStore.customFoods.push(cloneSafe(record));
  }
  await syncMirror();
  return cloneSafe(record);
}

export async function deleteCustomFood(id) {
  await ensureInit();
  if (!id) return;
  if (backend === 'indexeddb' && db) {
    await idbDelete(STORES.customFoods, id);
  } else {
    memoryStore.customFoods = memoryStore.customFoods.filter((f) => f.id !== id);
  }
  await syncMirror();
}

export async function getDailyTarget(dateStr) {
  await ensureInit();
  const key = formatDateLocal(dateStr);
  if (backend === 'indexeddb' && db) {
    const res = await idbGet(STORES.dailyTargets, key);
    return res || null;
  }
  return memoryStore.dailyTargets[key] ? cloneSafe(memoryStore.dailyTargets[key]) : null;
}

export async function setDailyTarget(dateStr, targetObj) {
  await ensureInit();
  const key = formatDateLocal(dateStr);
  const nowIso = new Date().toISOString();
  const record =
    typeof targetObj === 'number'
      ? { date: key, targetCalories: Math.max(0, Math.round(targetObj)), updatedAt: nowIso }
      : {
          ...(targetObj && typeof targetObj === 'object' ? targetObj : {}),
          date: key,
          targetCalories: Math.max(
            0,
            Math.round(Number(targetObj?.targetCalories ?? targetObj?.target ?? targetObj?.dailyCalorieTarget) || 0)
          ),
          updatedAt: nowIso,
        };

  if (backend === 'indexeddb' && db) {
    await idbPut(STORES.dailyTargets, record);
  } else {
    memoryStore.dailyTargets[key] = cloneSafe(record);
  }
  await syncMirror();
  return cloneSafe(record);
}

export async function getDailyTargetsInRange(startDateStr, endDateStr) {
  await ensureInit();
  const start = formatDateLocal(startDateStr);
  const end = formatDateLocal(endDateStr);
  const low = start <= end ? start : end;
  const high = start <= end ? end : start;

  const map = {};
  if (backend === 'indexeddb' && db) {
    const range = IDBKeyRange.bound(low, high);
    const list = await idbGetAllInRange(STORES.dailyTargets, range);
    for (const item of list) {
      if (item && item.date) map[item.date] = item;
    }
  } else {
    for (const [date, item] of Object.entries(memoryStore.dailyTargets)) {
      if (date >= low && date <= high) {
        map[date] = cloneSafe(item);
      }
    }
  }
  return map;
}

export async function getPendingPhotos() {
  await ensureInit();
  let list;
  if (backend === 'indexeddb' && db) {
    list = await idbGetAll(STORES.pendingPhotos);
  } else {
    list = memoryStore.pendingPhotos.map(cloneSafe);
  }
  return list.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
}

export async function addPendingPhoto(item = {}) {
  await ensureInit();
  const now = Date.now();
  const record = {
    ...item,
    id: item.id || generateId('photo'),
    date: formatDateLocal(item.date || new Date()),
    mealType: item.mealType || 'lunch',
    status: item.status || 'pending',
    dataUrl: item.dataUrl || '',
    base64: item.base64 || '',
    mimeType: item.mimeType || 'image/jpeg',
    note: item.note || '',
    createdAt: item.createdAt || new Date(now).toISOString(),
    timestamp: Number(item.timestamp) || now,
  };

  if (backend === 'indexeddb' && db) {
    await idbPut(STORES.pendingPhotos, record);
  } else {
    memoryStore.pendingPhotos.push(cloneSafe(record));
    syncPendingFallback();
  }
  return cloneSafe(record);
}

export async function updatePendingPhoto(id, patch = {}) {
  await ensureInit();
  if (!id) throw new Error('updatePendingPhoto requires an id');

  let existing = null;
  if (backend === 'indexeddb' && db) {
    existing = await idbGet(STORES.pendingPhotos, id);
  } else {
    existing = memoryStore.pendingPhotos.find((p) => p.id === id) || null;
  }
  if (!existing) {
    throw new Error(`未找到待分析照片: ${id}`);
  }

  const updated = {
    ...existing,
    ...(patch && typeof patch === 'object' ? patch : {}),
    id,
    updatedAt: new Date().toISOString(),
  };

  if (backend === 'indexeddb' && db) {
    await idbPut(STORES.pendingPhotos, updated);
  } else {
    const idx = memoryStore.pendingPhotos.findIndex((p) => p.id === id);
    if (idx >= 0) memoryStore.pendingPhotos[idx] = cloneSafe(updated);
    syncPendingFallback();
  }
  return cloneSafe(updated);
}

export async function deletePendingPhoto(id) {
  await ensureInit();
  if (!id) return;
  if (backend === 'indexeddb' && db) {
    await idbDelete(STORES.pendingPhotos, id);
  } else {
    memoryStore.pendingPhotos = memoryStore.pendingPhotos.filter((p) => p.id !== id);
    syncPendingFallback();
  }
}

export async function getStorageStats() {
  await ensureInit();

  const [meals, weights, customFoods, pendingPhotos] = await Promise.all([
    getAllMeals(),
    getWeights(),
    getCustomFoods(),
    getPendingPhotos(),
  ]);

  let usageBytes = 0;
  let quotaBytes = 0;
  let currentPersisted = persisted;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usageBytes = Number(est?.usage) || 0;
        quotaBytes = Number(est?.quota) || 0;
      }
    } catch (_) {
      // Fallback estimation below
    }
    try {
      if (typeof navigator.storage.persisted === 'function') {
        currentPersisted = Boolean(await navigator.storage.persisted());
        persisted = currentPersisted;
      }
    } catch (_) {}
  }

  if (usageBytes === 0) {
    try {
      const approxJson = JSON.stringify({ meals, weights, customFoods, pendingPhotos });
      usageBytes = new Blob([approxJson]).size;
    } catch (_) {
      usageBytes = 0;
    }
  }

  return {
    usageBytes,
    quotaBytes,
    persisted: currentPersisted,
    backend,
    counts: {
      meals: meals.length,
      weights: weights.length,
      customFoods: customFoods.length,
      pendingPhotos: pendingPhotos.length,
    },
  };
}

export async function exportAllData() {
  await ensureInit();

  const [profile, meals, weights, customFoods, pendingPhotos] = await Promise.all([
    getProfile(),
    getAllMeals(),
    getWeights(),
    getCustomFoods(),
    getPendingPhotos(),
  ]);

  let dailyTargets = [];
  if (backend === 'indexeddb' && db) {
    dailyTargets = await idbGetAll(STORES.dailyTargets);
  } else {
    dailyTargets = Object.values(memoryStore.dailyTargets).map(cloneSafe);
  }
  dailyTargets.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    app: 'CalorieTrack',
    data: {
      profile,
      meals,
      weights,
      customFoods,
      dailyTargets,
      pendingPhotos,
    },
  };
}

function validateBackupPayload(rawPayload) {
  let payload = rawPayload;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch (_) {
      throw new Error('备份文件不是有效的 JSON 格式');
    }
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('备份数据结构无效');
  }
  if (payload.app !== 'CalorieTrack') {
    throw new Error('非本应用（CalorieTrack）导出的备份文件');
  }
  if (payload.version !== 1) {
    throw new Error(`不支持的备份版本号: ${String(payload.version)}`);
  }
  if (!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    throw new Error('备份文件缺少 data 字段');
  }

  const { profile, meals, weights, customFoods, dailyTargets, pendingPhotos } = payload.data;

  if (profile !== undefined && profile !== null && (typeof profile !== 'object' || Array.isArray(profile))) {
    throw new Error('备份中的 profile 格式无效');
  }
  if (meals !== undefined && !Array.isArray(meals)) {
    throw new Error('备份中的 meals 必须是数组');
  }
  if (weights !== undefined && !Array.isArray(weights)) {
    throw new Error('备份中的 weights 必须是数组');
  }
  if (customFoods !== undefined && !Array.isArray(customFoods)) {
    throw new Error('备份中的 customFoods 必须是数组');
  }
  if (pendingPhotos !== undefined && !Array.isArray(pendingPhotos)) {
    throw new Error('备份中的 pendingPhotos 必须是数组');
  }

  const validMeals = (meals || []).map((m, idx) => {
    if (!m || typeof m !== 'object' || !m.id || !m.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(m.date))) {
      throw new Error(`饮食记录 #${idx + 1} 缺少有效 id 或日期`);
    }
    if (!Number.isFinite(Number(m.calories)) || Number(m.calories) < 0) {
      throw new Error(`饮食记录 #${idx + 1} 热量数值无效`);
    }
    return normalizeMealEntry(m);
  });

  const validWeights = (weights || []).map((w, idx) => {
    if (!w || typeof w !== 'object' || !w.id || !w.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(w.date))) {
      throw new Error(`体重记录 #${idx + 1} 缺少有效 id 或日期`);
    }
    const kg = Number(w.weightKg);
    if (!Number.isFinite(kg) || kg <= 0) {
      throw new Error(`体重记录 #${idx + 1} 体重数值无效`);
    }
    return {
      id: String(w.id),
      date: formatDateLocal(w.date),
      timestamp: Number.isFinite(Number(w.timestamp)) ? Number(w.timestamp) : Date.now(),
      weightKg: round2(kg),
      note: String(w.note ?? ''),
      targetAtLog:
        w.targetAtLog !== undefined && w.targetAtLog !== null && Number.isFinite(Number(w.targetAtLog))
          ? Math.round(Number(w.targetAtLog))
          : null,
    };
  });

  const validCustomFoods = (customFoods || []).map((f, idx) => {
    if (!f || typeof f !== 'object' || !f.id || !String(f.name || '').trim()) {
      throw new Error(`自定义食物 #${idx + 1} 缺少有效 id 或名称`);
    }
    return {
      id: String(f.id),
      name: String(f.name).trim(),
      aliases: Array.isArray(f.aliases) ? f.aliases.map((a) => String(a)) : [],
      category: String(f.category || 'custom'),
      caloriesPer100g: Math.max(0, Math.round(Number(f.caloriesPer100g) || 0)),
      proteinPer100g: Math.max(0, round1(Number(f.proteinPer100g) || 0)),
      carbsPer100g: Math.max(0, round1(Number(f.carbsPer100g) || 0)),
      fatPer100g: Math.max(0, round1(Number(f.fatPer100g) || 0)),
      defaultGrams: Math.max(1, Math.round(Number(f.defaultGrams) || 100)),
      servingLabel: String(f.servingLabel || '1份'),
      isFavorite: Boolean(f.isFavorite),
      isCustom: true,
      createdAt: f.createdAt || new Date().toISOString(),
      updatedAt: f.updatedAt || new Date().toISOString(),
    };
  });

  let rawTargets = [];
  if (Array.isArray(dailyTargets)) {
    rawTargets = dailyTargets;
  } else if (dailyTargets && typeof dailyTargets === 'object') {
    rawTargets = Object.entries(dailyTargets).map(([date, val]) =>
      typeof val === 'object' && val !== null ? { ...val, date: val.date || date } : { date, targetCalories: Number(val) }
    );
  } else if (dailyTargets !== undefined && dailyTargets !== null) {
    throw new Error('备份中的 dailyTargets 格式无效');
  }

  const validDailyTargets = rawTargets.map((dt, idx) => {
    if (!dt || typeof dt !== 'object' || !dt.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(dt.date))) {
      throw new Error(`每日目标记录 #${idx + 1} 日期无效`);
    }
    return {
      ...dt,
      date: formatDateLocal(dt.date),
      targetCalories: Math.max(0, Math.round(Number(dt.targetCalories ?? dt.target) || 0)),
      updatedAt: dt.updatedAt || new Date().toISOString(),
    };
  });

  const validPendingPhotos = (pendingPhotos || []).filter((p) => p && typeof p === 'object' && p.id);

  return {
    profile: profile ? mergeProfileWithDefaults(profile) : null,
    meals: validMeals,
    weights: validWeights,
    customFoods: validCustomFoods,
    dailyTargets: validDailyTargets,
    pendingPhotos: validPendingPhotos,
  };
}

function pickNewerIso(a, b) {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta)) return b;
  if (Number.isNaN(tb)) return a;
  return ta >= tb ? a : b;
}

export async function importAllData(payload, mode = 'merge') {
  await ensureInit();
  if (mode !== 'merge' && mode !== 'replace') {
    throw new Error(`不支持的导入模式: ${String(mode)}`);
  }

  const validated = validateBackupPayload(payload);
  const existingProfile = await getProfile();
  const existingWeights = mode === 'merge' ? await getWeights() : [];

  // Deduplicate weights by date during merge so one date never gets conflicting duplicate rows
  const existingWeightByDate = new Map();
  for (const w of existingWeights) {
    existingWeightByDate.set(w.date, w);
  }

  const resolvedWeights = validated.weights.map((w) => {
    if (mode === 'merge') {
      const sameDay = existingWeightByDate.get(w.date);
      if (sameDay && sameDay.id !== w.id) {
        return { ...w, id: sameDay.id };
      }
    }
    return w;
  });

  let nextProfile;
  if (mode === 'replace') {
    nextProfile = validated.profile ? mergeProfileWithDefaults(validated.profile) : createDefaultProfile();
  } else if (validated.profile) {
    const keepKey =
      !validated.profile.aiConfig?.apiKey && existingProfile.aiConfig?.apiKey
        ? existingProfile.aiConfig.apiKey
        : validated.profile.aiConfig?.apiKey || '';
    const keepLastBackupAt = pickNewerIso(existingProfile.lastBackupAt, validated.profile.lastBackupAt);
    nextProfile = mergeProfileWithDefaults({
      ...existingProfile,
      ...validated.profile,
      lastBackupAt: keepLastBackupAt,
      aiConfig: {
        ...existingProfile.aiConfig,
        ...validated.profile.aiConfig,
        apiKey: keepKey,
      },
      updatedAt: new Date().toISOString(),
    });
  } else {
    nextProfile = existingProfile;
  }

  if (backend === 'indexeddb' && db) {
    await new Promise((resolve, reject) => {
      const storeNames = Object.values(STORES);
      const tx = db.transaction(storeNames, 'readwrite');

      if (mode === 'replace') {
        for (const name of storeNames) {
          tx.objectStore(name).clear();
        }
      }

      tx.objectStore(STORES.profile).put(nextProfile);

      const mealStore = tx.objectStore(STORES.meals);
      for (const m of validated.meals) mealStore.put(m);

      const weightStore = tx.objectStore(STORES.weights);
      for (const w of resolvedWeights) weightStore.put(w);

      const foodStore = tx.objectStore(STORES.customFoods);
      for (const cf of validated.customFoods) foodStore.put(cf);

      const targetStore = tx.objectStore(STORES.dailyTargets);
      for (const dt of validated.dailyTargets) targetStore.put(dt);

      const pendingStore = tx.objectStore(STORES.pendingPhotos);
      for (const pp of validated.pendingPhotos) pendingStore.put(pp);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('数据导入事务失败'));
      tx.onabort = () => reject(tx.error || new Error('数据导入事务中止'));
    });
  } else {
    if (mode === 'replace') {
      memoryStore = createEmptyMemoryStore();
    }
    memoryStore.profile = cloneSafe(nextProfile);

    const mergeById = (existingArr, incomingArr) => {
      const byId = new Map(existingArr.map((item) => [item.id, item]));
      for (const item of incomingArr) {
        byId.set(item.id, cloneSafe(item));
      }
      return Array.from(byId.values());
    };

    memoryStore.meals = mergeById(memoryStore.meals, validated.meals);
    memoryStore.weights = mergeById(memoryStore.weights, resolvedWeights);
    memoryStore.customFoods = mergeById(memoryStore.customFoods, validated.customFoods);
    memoryStore.pendingPhotos = mergeById(memoryStore.pendingPhotos, validated.pendingPhotos);
    for (const dt of validated.dailyTargets) {
      memoryStore.dailyTargets[dt.date] = cloneSafe(dt);
    }
    syncPendingFallback();
  }

  await syncMirror();

  return {
    imported: {
      meals: validated.meals.length,
      weights: resolvedWeights.length,
      customFoods: validated.customFoods.length,
      dailyTargets: validated.dailyTargets.length,
    },
  };
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const MEAL_TYPE_CN = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  snack: '加餐',
};

/**
 * Exports all meals as a UTF-8 BOM CSV string compatible with Excel and Apple Numbers.
 */
export async function exportMealsCSV() {
  await ensureInit();
  const meals = await getAllMeals();
  const header = [
    '日期',
    '时间',
    '餐次',
    '食物名称',
    '热量(kcal)',
    '蛋白质(g)',
    '碳水化合物(g)',
    '脂肪(g)',
    '克重(g)',
    '份量说明',
    '来源',
    '备注',
  ];

  const rows = [header.map(escapeCsvCell).join(',')];

  for (const meal of meals) {
    const dt = new Date(Number(meal.timestamp) || Date.now());
    const timeStr = Number.isNaN(dt.getTime())
      ? ''
      : `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;

    const row = [
      meal.date || '',
      timeStr,
      MEAL_TYPE_CN[meal.mealType] || meal.mealType || '加餐',
      meal.name || '',
      meal.calories ?? 0,
      meal.protein ?? 0,
      meal.carbs ?? 0,
      meal.fat ?? 0,
      meal.grams ?? '',
      meal.servingLabel || '',
      meal.source || 'manual',
      meal.notes || '',
    ];
    rows.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${rows.join('\r\n')}`;
}

function isHeicLikeFile(fileOrBlob) {
  const type = String(fileOrBlob?.type || '').toLowerCase();
  const name = String(fileOrBlob?.name || '').toLowerCase();
  return type.includes('heic') || type.includes('heif') || /\.heic$|\.heif$/.test(name);
}

function loadImageElementFromUrl(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
        } catch (_) {
          // Image already fired onload; decode() is best-effort
        }
      }
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      if (w <= 0 || h <= 0) {
        reject(new Error('图片尺寸无效（0×0）'));
        return;
      }
      resolve({ source: img, width: w, height: h });
    };
    img.onerror = () => reject(new Error('无法解析所选图片'));
    img.src = src;
  });
}

function readBlobAsDataUrl(fileOrBlob) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('当前环境不支持读取图片文件'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('读取图片内容为空'));
      }
    };
    reader.onerror = () => reject(new Error('无法读取图片文件'));
    reader.readAsDataURL(fileOrBlob);
  });
}

async function decodeImageSource(fileOrBlob) {
  // 1. Primary path: createImageBitmap (handles EXIF orientation & 12MP iOS photos with lower memory)
  if (typeof createImageBitmap === 'function') {
    let bitmap = null;
    try {
      try {
        bitmap = await createImageBitmap(fileOrBlob, { imageOrientation: 'from-image' });
      } catch (_) {
        bitmap = await createImageBitmap(fileOrBlob);
      }
      if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            try {
              if (typeof bitmap.close === 'function') bitmap.close();
            } catch (_) {}
          },
        };
      }
      if (bitmap && typeof bitmap.close === 'function') {
        try {
          bitmap.close();
        } catch (_) {}
      }
    } catch (_) {
      // Fall through cleanly to URL.createObjectURL / FileReader + Image
    }
  }

  // 2. Fallback path A: URL.createObjectURL -> HTMLImageElement (revoke only after canvas draw)
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    let objectUrl = null;
    try {
      objectUrl = URL.createObjectURL(fileOrBlob);
      const loaded = await loadImageElementFromUrl(objectUrl);
      return {
        ...loaded,
        cleanup: () => {
          if (objectUrl && typeof URL.revokeObjectURL === 'function') {
            try {
              URL.revokeObjectURL(objectUrl);
            } catch (_) {}
          }
        },
      };
    } catch (_) {
      if (objectUrl && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch (_) {}
      }
    }
  }

  // 3. Fallback path B: FileReader -> DataURL -> HTMLImageElement
  try {
    const dataUrl = await readBlobAsDataUrl(fileOrBlob);
    const loaded = await loadImageElementFromUrl(dataUrl);
    return {
      ...loaded,
      cleanup: () => {},
    };
  } catch (_) {
    if (isHeicLikeFile(fileOrBlob)) {
      throw new Error('当前浏览器暂不支持该 HEIC 照片解码，请在 iPhone 相机设置选择「兼容性最好」或截图后重试');
    }
    throw new Error('无法解析所选照片（文件可能已损坏或格式不受支持），请重新拍照或改选 JPG/PNG 图片');
  }
}

/**
 * Compresses an uploaded/captured image File or Blob client-side using Canvas.
 * Hardened for iOS Safari / standalone PWA 12MP camera snapshots (JPEG/HEIC/PNG).
 * @param {File|Blob} fileOrBlob
 * @param {number} [maxDim=800]
 * @param {number} [quality=0.72]
 * @returns {Promise<{ dataUrl: string, base64: string, mimeType: string, width: number, height: number, sizeBytes: number }>}
 */
export async function compressImageFile(fileOrBlob, maxDim = 800, quality = 0.72) {
  if (!fileOrBlob || typeof fileOrBlob !== 'object') {
    throw new Error('未提供有效的图片文件');
  }
  if (typeof fileOrBlob.size === 'number' && fileOrBlob.size <= 0) {
    throw new Error('所选图片文件为空，请重新拍照或选择照片');
  }
  const rawType = String(fileOrBlob.type || '').trim().toLowerCase();
  if (rawType && !rawType.startsWith('image/') && rawType !== 'application/octet-stream') {
    throw new Error(`不支持的文件格式（${rawType}），请选择 JPG、PNG 或 HEIC 照片`);
  }

  const decoded = await decodeImageSource(fileOrBlob);
  const canvas = document.createElement('canvas');

  try {
    const srcW = Number(decoded.width) || 0;
    const srcH = Number(decoded.height) || 0;
    if (srcW <= 0 || srcH <= 0) {
      throw new Error('无法读取图片尺寸，请重新拍照或更换图片');
    }

    const parsedMax = Number(maxDim);
    const limit = Math.max(64, Math.min(4096, Math.round(Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 800)));
    const scale = Math.min(1, limit / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法初始化图片压缩画布，请刷新页面后重试');
    }

    // Paint white backdrop to avoid black borders on transparent PNG/WebP
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(decoded.source, 0, 0, width, height);

    const parsedQuality = Number(quality);
    const safeQuality = Math.max(
      0.1,
      Math.min(0.98, Number.isFinite(parsedQuality) && parsedQuality > 0 ? parsedQuality : 0.72)
    );
    const mimeType = 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, safeQuality);

    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/') || dataUrl === 'data:,') {
      throw new Error('图片压缩输出为空（设备内存受限或图片异常），请重新拍照或改选较小图片');
    }
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
    if (!base64) {
      throw new Error('图片编码失败，请重试或更换照片');
    }
    const sizeBytes = Math.round((base64.length * 3) / 4);

    return {
      dataUrl,
      base64,
      mimeType,
      width,
      height,
      sizeBytes,
    };
  } finally {
    decoded.cleanup();
    // Free backing canvas memory immediately (critical on iOS standalone PWAs)
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Clears all persisted app data across IndexedDB, localStorage mirror, and in-memory fallback.
 */
export async function clearAllData() {
  await ensureInit();
  if (backend === 'indexeddb' && db) {
    await Promise.all(Object.values(STORES).map((storeName) => idbClear(storeName)));
  }
  memoryStore = createEmptyMemoryStore();
  removeLocalStorageKey(MIRROR_KEY);
  removeLocalStorageKey(PENDING_FALLBACK_KEY);
}

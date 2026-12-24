/**
 * Comprehensive Browser-Runnable Unit & Integration Test Suite
 * Tests: js/calculator.js, js/food-db.js, js/storage.js
 */

import {
  ACTIVITY_MULTIPLIERS,
  formatDateLocal,
  shiftDate,
  calculateBMR,
  calculateTDEE,
  computeMacroTargets,
  calculateCalorieTarget,
  computeWeightMovingAverage,
  evaluateWeightGoalAdjustment,
  summarizeDayMeals,
  computeWeeklySummary,
  kgToLb,
  lbToKg,
} from '../js/calculator.js';

import {
  FOOD_CATEGORIES,
  FOOD_DB,
  searchFoods,
  computeFoodNutrition,
} from '../js/food-db.js';

import {
  initStorage,
  getProfile,
  saveProfile,
  getMealsByDate,
  getMealsInRange,
  getAllMeals,
  addMeal,
  updateMeal,
  deleteMeal,
  getWeights,
  addOrUpdateWeight,
  deleteWeight,
  getCustomFoods,
  saveCustomFood,
  deleteCustomFood,
  getDailyTarget,
  setDailyTarget,
  getDailyTargetsInRange,
  getPendingPhotos,
  addPendingPhoto,
  updatePendingPhoto,
  deletePendingPhoto,
  getStorageStats,
  exportAllData,
  importAllData,
  exportMealsCSV,
  compressImageFile,
  clearAllData,
} from '../js/storage.js';

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(
      `${message || 'Value mismatch'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertApprox(actual, expected, tolerance, message) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(
      `${message || 'Approx mismatch'}: expected ${expected} ± ${tolerance}, got ${actual}`
    );
  }
}

async function assertRejects(fn, message) {
  let rejected = false;
  try {
    await fn();
  } catch (_) {
    rejected = true;
  }
  if (!rejected) {
    throw new Error(message || 'Expected promise to reject, but it resolved');
  }
}

function deleteIndexedDB(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('deleteDatabase failed'));
    req.onblocked = () => resolve();
  });
}

function createSyntheticImageBlob(width, height) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#10b981';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, Math.min(width, height) / 3, 0, Math.PI * 2);
    ctx.fill();
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to create test image blob'));
    }, 'image/png');
  });
}

const tests = [];

function test(group, name, fn) {
  tests.push({ group, name, fn });
}

// =========================================================================
// 1. Calculator Tests
// =========================================================================

test('Calculator', 'formatDateLocal & shiftDate calendar math', () => {
  const local = new Date(2026, 1, 28, 23, 30, 0); // 2026-02-28 local
  assertEqual(formatDateLocal(local), '2026-02-28', 'local date format');
  assertEqual(shiftDate('2026-02-28', 1), '2026-03-01', 'non-leap Feb -> Mar');
  assertEqual(shiftDate('2024-02-28', 1), '2024-02-29', 'leap year Feb 29');
  assertEqual(shiftDate('2026-01-01', -1), '2025-12-31', 'year boundary back');
  assertEqual(shiftDate('2026-12-31', 1), '2027-01-01', 'year boundary forward');
});

test('Calculator', 'kgToLb and lbToKg conversions', () => {
  assertApprox(kgToLb(70), 154.3, 0.1, '70 kg -> lb');
  assertApprox(lbToKg(154.3), 70.0, 0.05, '154.3 lb -> kg');
  assertEqual(kgToLb(lbToKg(132.5)), 132.5, 'round-trip lb->kg->lb');
});

test('Calculator', 'Mifflin-St Jeor BMR & TDEE across activity levels', () => {
  // Male: 10*70 + 6.25*172 - 5*28 + 5 = 700 + 1075 - 140 + 5 = 1640
  const maleBmr = calculateBMR({ gender: 'male', age: 28, heightCm: 172, weightKg: 70 });
  assertEqual(maleBmr, 1640, 'male BMR');

  // Female: 10*55 + 6.25*162 - 5*26 - 161 = 550 + 1012.5 - 130 - 161 = 1271.5 -> 1272
  const femaleBmr = calculateBMR({ gender: 'female', age: 26, heightCm: 162, weightKg: 55 });
  assertEqual(femaleBmr, 1272, 'female BMR');

  assertEqual(ACTIVITY_MULTIPLIERS.sedentary, 1.2);
  assertEqual(ACTIVITY_MULTIPLIERS.moderate, 1.55);
  assertEqual(calculateTDEE(1640, 'sedentary'), Math.round(1640 * 1.2), 'sedentary TDEE');
  assertEqual(calculateTDEE(1640, 'moderate'), Math.round(1640 * 1.55), 'moderate TDEE');
  assertEqual(calculateTDEE(1640, 'very_active'), Math.round(1640 * 1.9), 'very_active TDEE');
});

test('Calculator', 'computeMacroTargets calculates grams accurately', () => {
  const m = computeMacroTargets(2000, { proteinPct: 30, carbsPct: 40, fatPct: 30 });
  assertEqual(m.proteinG, 150, 'protein grams (600/4)');
  assertEqual(m.carbsG, 200, 'carbs grams (800/4)');
  assertEqual(m.fatG, 67, 'fat grams (600/9 rounded)');
});

test('Calculator', 'calculateCalorieTarget modes, safe floors & manual override', () => {
  const maleProfile = {
    gender: 'male',
    age: 28,
    heightCm: 172,
    currentWeightKg: 70,
    activityLevel: 'moderate',
    goalMode: 'lose',
    weeklyRateKg: 0.5,
    manualTargetOverride: null,
    macroSplit: { proteinPct: 30, carbsPct: 40, fatPct: 30 },
  };
  const loseRes = calculateCalorieTarget(maleProfile);
  assertEqual(loseRes.bmr, 1640);
  assertEqual(loseRes.tdee, 2542);
  assertEqual(loseRes.minSafeCalories, 1500);
  assertEqual(loseRes.targetCalories, 2542 - 550, 'lose 0.5kg/wk = TDEE - 550');
  assertEqual(loseRes.deltaFromTdee, -550);

  const gainRes = calculateCalorieTarget({ ...maleProfile, goalMode: 'gain', weeklyRateKg: 0.25 });
  assertEqual(gainRes.targetCalories, 2542 + 275, 'gain 0.25kg/wk = TDEE + 275');

  const maintainRes = calculateCalorieTarget({ ...maleProfile, goalMode: 'maintain' });
  assertEqual(maintainRes.targetCalories, 2542, 'maintain = TDEE');

  // Safe floor for small sedentary female
  const smallFemale = {
    gender: 'female',
    age: 32,
    heightCm: 155,
    currentWeightKg: 46,
    activityLevel: 'sedentary',
    goalMode: 'lose',
    weeklyRateKg: 0.75,
  };
  const femaleFloor = calculateCalorieTarget(smallFemale);
  assertEqual(femaleFloor.minSafeCalories, 1200);
  assertEqual(femaleFloor.targetCalories, 1200, 'female safe floor enforced at 1200');

  // Safe floor for light sedentary male
  const smallMale = {
    gender: 'male',
    age: 35,
    heightCm: 165,
    currentWeightKg: 55,
    activityLevel: 'sedentary',
    goalMode: 'lose',
    weeklyRateKg: 0.75,
  };
  const maleFloor = calculateCalorieTarget(smallMale);
  assertEqual(maleFloor.minSafeCalories, 1500);
  assertEqual(maleFloor.targetCalories, 1500, 'male safe floor enforced at 1500');

  // Manual override
  const manualRes = calculateCalorieTarget({ ...maleProfile, manualTargetOverride: 1850 });
  assertEqual(manualRes.targetCalories, 1850, 'manualTargetOverride respected');

  // Weight override
  const weightOverRes = calculateCalorieTarget(maleProfile, 65);
  assert(weightOverRes.bmr < loseRes.bmr, 'weight override lowers BMR');
});

test('Calculator', 'computeWeightMovingAverage smooths within 7-day calendar window', () => {
  const weights = [
    { id: 'w3', date: '2026-01-03', weightKg: 69.0 },
    { id: 'w1', date: '2026-01-01', weightKg: 70.0 },
    { id: 'w2', date: '2026-01-02', weightKg: 69.5 },
    { id: 'w4', date: '2026-01-15', weightKg: 68.0 }, // > 7 days gap
  ];
  const series = computeWeightMovingAverage(weights, 7);
  assertEqual(series.length, 4);
  assertEqual(series[0].date, '2026-01-01', 'sorted ascending');
  assertEqual(series[0].movingAvg, 70.0);
  assertEqual(series[1].movingAvg, 69.75);
  assertEqual(series[2].movingAvg, 69.5);
  assertEqual(series[3].movingAvg, 68.0, 'stale entries beyond 7-day window excluded');
});

test('Calculator', 'evaluateWeightGoalAdjustment handles short span, plateau, fast loss & safe floor', () => {
  const baseProfile = {
    gender: 'male',
    age: 28,
    heightCm: 172,
    currentWeightKg: 70,
    activityLevel: 'moderate',
    goalMode: 'lose',
    weeklyRateKg: 0.5,
    dailyCalorieTarget: 1992,
  };

  // 1) Short span (<10 days): BMR updates, no adaptive nudge
  const shortWeights = [
    { id: 'a', date: '2026-01-01', weightKg: 70.0 },
    { id: 'b', date: '2026-01-05', weightKg: 67.0 },
  ];
  const shortEval = evaluateWeightGoalAdjustment(baseProfile, shortWeights, 67.0);
  assertEqual(shortEval.actualWeeklyRateKg, null, 'no weekly rate when span < 10 days');
  assertEqual(shortEval.adaptiveNudge, 0, 'no adaptive nudge when span < 10 days');
  assert(shortEval.recommendedTarget < baseProfile.dailyCalorieTarget, 'target lowers with lower weight');
  assert(shortEval.shouldSuggest === true, 'suggests update for meaningful weight drop');
  assert(shortEval.reason.includes('67'), 'Chinese explanation mentions weight');

  // 2) Plateau (>=10 days): negative adaptive nudge clamped to [-150, 0)
  const plateauWeights = [
    { id: 'p1', date: '2026-01-01', weightKg: 70.0 },
    { id: 'p2', date: '2026-01-08', weightKg: 70.0 },
    { id: 'p3', date: '2026-01-15', weightKg: 69.9 },
  ];
  const plateauEval = evaluateWeightGoalAdjustment(baseProfile, plateauWeights, 69.9);
  assert(plateauEval.actualWeeklyRateKg !== null, 'weekly rate calculated');
  assert(plateauEval.adaptiveNudge < 0 && plateauEval.adaptiveNudge >= -150, 'clamped negative nudge');
  assertEqual(plateauEval.recommendedTarget, plateauEval.bmrBasedTarget + plateauEval.adaptiveNudge);
  assert(plateauEval.shouldSuggest === true);

  // 3) Losing too fast (>=10 days): positive adaptive nudge clamped to (0, +150]
  const fastLossWeights = [
    { id: 'f1', date: '2026-01-01', weightKg: 70.0 },
    { id: 'f2', date: '2026-01-15', weightKg: 67.4 },
  ];
  const fastEval = evaluateWeightGoalAdjustment(baseProfile, fastLossWeights, 67.4);
  assert(fastEval.adaptiveNudge > 0 && fastEval.adaptiveNudge <= 150, 'clamped positive nudge');

  // 4) Safe calorie floor never violated during plateau
  const floorProfile = {
    gender: 'female',
    age: 30,
    heightCm: 155,
    currentWeightKg: 48,
    activityLevel: 'sedentary',
    goalMode: 'lose',
    weeklyRateKg: 0.5,
    dailyCalorieTarget: 1200,
  };
  const floorWeights = [
    { id: 'fl1', date: '2026-01-01', weightKg: 48.0 },
    { id: 'fl2', date: '2026-01-15', weightKg: 48.0 },
  ];
  const floorEval = evaluateWeightGoalAdjustment(floorProfile, floorWeights, 48.0);
  assertEqual(floorEval.recommendedTarget, 1200, 'never dips below 1200 female safe floor');
});

test('Calculator', 'summarizeDayMeals groups meal types and sets under/near/over status', () => {
  const meals = [
    { mealType: 'breakfast', calories: 400, protein: 20, carbs: 45, fat: 12 },
    { mealType: 'lunch', calories: 700, protein: 40, carbs: 80, fat: 22 },
    { mealType: 'dinner', calories: 500, protein: 35, carbs: 40, fat: 18 },
    { mealType: 'snack', calories: 100, protein: 5, carbs: 15, fat: 2 },
  ];
  const under = summarizeDayMeals(meals, 2000);
  assertEqual(under.totalCalories, 1700);
  assertEqual(under.remaining, 300);
  assertEqual(under.overBy, 0);
  assertEqual(under.progressPct, 85);
  assertEqual(under.status, 'under');
  assertEqual(under.mealTypeTotals.lunch, 700);
  assertEqual(under.byMealType.breakfast.length, 1);

  const near = summarizeDayMeals(meals, 1800); // 1700/1800 = 94%
  assertEqual(near.status, 'near');

  const over = summarizeDayMeals(meals, 1600);
  assertEqual(over.status, 'over');
  assertEqual(over.overBy, 100);
  assertEqual(over.remaining, 0);
});

test('Calculator', 'computeWeeklySummary computes 7-day trend, averages, on-track & streak', () => {
  const meals = [
    { date: '2026-12-20', calories: 1800 },
    { date: '2026-12-21', calories: 2100 }, // over default 2000
    { date: '2026-12-22', calories: 1900 },
    { date: '2026-12-23', calories: 1950 },
    { date: '2026-12-24', calories: 1750 },
  ];
  const targetsMap = {
    '2026-12-21': { date: '2026-12-21', targetCalories: 2200 }, // now on-track!
  };
  const summary = computeWeeklySummary(meals, targetsMap, 2000, '2026-12-24', 7);
  assertEqual(summary.days.length, 7);
  assertEqual(summary.days[0].date, '2026-12-18');
  assertEqual(summary.days[6].date, '2026-12-24');
  assertEqual(summary.daysOnTrack, 5, 'all 5 logged days on track with target override');
  assertEqual(summary.streak, 5, '5 consecutive logged days ending 12-24');
  assertEqual(summary.avgCalories, Math.round((1800 + 2100 + 1900 + 1950 + 1750) / 5));
});

// =========================================================================
// 2. Food Database Tests
// =========================================================================

test('FoodDB', 'FOOD_DB has 130+ valid curated items with unique IDs', () => {
  assert(FOOD_DB.length >= 130, `Expected >= 130 foods, got ${FOOD_DB.length}`);
  const validCategories = new Set(FOOD_CATEGORIES.map((c) => c.id));
  const ids = new Set();
  for (const item of FOOD_DB) {
    assert(item.id && !ids.has(item.id), `Duplicate or missing food id: ${item.id}`);
    ids.add(item.id);
    assert(item.name && typeof item.name === 'string', 'Food name required');
    assert(validCategories.has(item.category), `Invalid category ${item.category} on ${item.id}`);
    assert(item.caloriesPer100g >= 0 && item.defaultGrams > 0, `Invalid nutrition on ${item.id}`);
  }
});

test('FoodDB', 'searchFoods matches Chinese names, aliases, pinyin initials & prioritizes custom/favorite', () => {
  const byChinese = searchFoods('番茄炒蛋');
  assert(byChinese.length > 0 && byChinese[0].name.includes('番茄炒蛋'), 'Chinese name match');

  const byAlias = searchFoods('西红柿炒鸡蛋');
  assert(byAlias.length > 0 && byAlias[0].id === 'dish_tomato_egg', 'Chinese alias match');

  const byBoiledEggAlias = searchFoods('水煮蛋');
  assert(byBoiledEggAlias.length > 0 && byBoiledEggAlias[0].id === 'protein_egg_boiled', '水煮蛋 alias match');
  const bySzd = searchFoods('szd');
  assert(bySzd.length > 0 && bySzd[0].id === 'protein_egg_boiled', 'szd pinyin alias match');

  const byPinyin = searchFoods('jxr');
  assert(byPinyin.length > 0 && byPinyin[0].id === 'protein_chicken_breast', 'Pinyin initials match jxr -> 鸡胸肉');

  const byCategory = searchFoods('', 'drink_snack');
  assert(byCategory.length >= 15 && byCategory.every((f) => f.category === 'drink_snack'), 'Category filter');

  const customFoods = [
    {
      id: 'cf_1',
      name: '自制鸡胸沙拉碗',
      aliases: [],
      category: 'custom',
      caloriesPer100g: 115,
      proteinPer100g: 14,
      carbsPer100g: 8,
      fatPer100g: 3,
      defaultGrams: 300,
      servingLabel: '1碗',
      isFavorite: true,
    },
  ];
  const withCustom = searchFoods('鸡胸', 'all', customFoods);
  assertEqual(withCustom[0].id, 'cf_1', 'Favorite custom food ranked ahead of built-in matches');
});

test('FoodDB', 'computeFoodNutrition scales accurately by grams', () => {
  const rice = FOOD_DB.find((f) => f.id === 'staple_rice');
  const n150 = computeFoodNutrition(rice, 150);
  assertEqual(n150.grams, 150);
  assertEqual(n150.calories, Math.round(rice.caloriesPer100g * 1.5));
  assertEqual(n150.protein, Math.round(rice.proteinPer100g * 1.5 * 10) / 10);
  assertEqual(n150.carbs, Math.round(rice.carbsPer100g * 1.5 * 10) / 10);
});

// =========================================================================
// 3. Storage Persistence, Mirror Recovery, Backup/Restore & CSV Tests
// =========================================================================

test('Storage', 'initStorage, Profile CRUD & nested merge', async () => {
  await clearAllData();
  const status = await initStorage();
  assert(status.backend === 'indexeddb' || status.backend === 'localstorage', 'valid backend');

  const initial = await getProfile();
  assertEqual(initial.id, 'default');
  assertEqual(initial.gender, 'male');
  assertEqual(initial.macroSplit.proteinPct, 30);

  const saved = await saveProfile({
    gender: 'female',
    age: 25,
    currentWeightKg: 54.5,
    aiConfig: { apiKey: 'test-key-123' },
  });
  assertEqual(saved.gender, 'female');
  assertEqual(saved.age, 25);
  assertEqual(saved.aiConfig.apiKey, 'test-key-123');
  assertEqual(saved.aiConfig.provider, 'gemini', 'nested aiConfig defaults preserved');
  assertEqual(saved.macroSplit.carbsPct, 40, 'macroSplit preserved on partial patch');
});

test('Storage', 'Meals CRUD & date/range queries', async () => {
  const m1 = await addMeal({
    date: '2026-12-22',
    mealType: 'breakfast',
    name: '燕麦牛奶',
    calories: 320,
    protein: 14,
    carbs: 48,
    fat: 7,
    grams: 300,
    servingLabel: '1碗',
    source: 'food_db',
  });
  assert(Boolean(m1.id) && m1.timestamp > 0, 'auto-generated id & timestamp');

  const m2 = await addMeal({
    date: '2026-12-24',
    mealType: 'lunch',
    name: '鸡胸肉沙拉',
    calories: 480,
    protein: 42,
    carbs: 28,
    fat: 18,
    photoDataUrl: 'data:image/jpeg;base64,/9j/FAKEPHOTO',
    source: 'photo_ai',
    notes: '少放沙拉酱, 多加蔬菜',
  });

  const day24 = await getMealsByDate('2026-12-24');
  assertEqual(day24.length, 1);
  assertEqual(day24[0].id, m2.id);

  const range = await getMealsInRange('2026-12-22', '2026-12-24');
  assertEqual(range.length, 2);

  const updated = await updateMeal(m1.id, { calories: 350, notes: '加了蓝莓' });
  assertEqual(updated.calories, 350);
  assertEqual(updated.notes, '加了蓝莓');
  assertEqual(updated.name, '燕麦牛奶', 'existing fields preserved');

  await deleteMeal(m1.id);
  const allAfterDelete = await getAllMeals();
  assertEqual(allAfterDelete.length, 1);
});

test('Storage', 'Weights CRUD & same-day deduplicating upsert', async () => {
  const w1 = await addOrUpdateWeight({ date: '2026-12-20', weightKg: 55.2, note: '晨起空腹', targetAtLog: 1550 });
  const w2 = await addOrUpdateWeight({ date: '2026-12-24', weightKg: 54.6, targetAtLog: 1540 });
  // Logging same date updates existing record instead of duplicating
  const w2Updated = await addOrUpdateWeight({ date: '2026-12-24', weightKg: 54.4, note: '复测' });
  assertEqual(w2Updated.id, w2.id, 'same date reuses id');

  const list = await getWeights();
  assertEqual(list.length, 2);
  assertEqual(list[0].date, '2026-12-20');
  assertEqual(list[1].weightKg, 54.4);

  await deleteWeight(w1.id);
  assertEqual((await getWeights()).length, 1);
});

test('Storage', 'CustomFoods, DailyTargets, PendingPhotos & StorageStats', async () => {
  const cf = await saveCustomFood({
    name: '自制酸奶碗',
    caloriesPer100g: 95,
    proteinPer100g: 8.5,
    carbsPer100g: 10.2,
    fatPer100g: 2.1,
    defaultGrams: 250,
    isFavorite: true,
  });
  assertEqual((await getCustomFoods()).length, 1);

  await setDailyTarget('2026-12-23', { targetCalories: 1560, bmr: 1270 });
  await setDailyTarget('2026-12-24', 1540);
  const t24 = await getDailyTarget('2026-12-24');
  assertEqual(t24.targetCalories, 1540);
  const targetMap = await getDailyTargetsInRange('2026-12-23', '2026-12-24');
  assertEqual(Object.keys(targetMap).length, 2);
  assertEqual(targetMap['2026-12-23'].targetCalories, 1560);

  const p = await addPendingPhoto({
    date: '2026-12-24',
    mealType: 'dinner',
    dataUrl: 'data:image/jpeg;base64,ABC',
    base64: 'ABC',
  });
  const pUp = await updatePendingPhoto(p.id, { status: 'failed', lastError: '离线' });
  assertEqual(pUp.status, 'failed');
  assertEqual((await getPendingPhotos()).length, 1);

  const stats = await getStorageStats();
  assertEqual(stats.counts.customFoods, 1);
  assertEqual(stats.counts.pendingPhotos, 1);
  assert(stats.usageBytes >= 0, 'usageBytes numeric');

  await deletePendingPhoto(p.id);
  await deleteCustomFood(cf.id);
  assertEqual((await getPendingPhotos()).length, 0);
  assertEqual((await getCustomFoods()).length, 0);
});

test('Storage', 'localStorage mirror strips photos and auto-recovers after IndexedDB wipe', async () => {
  await clearAllData();
  await initStorage();

  await saveProfile({ gender: 'female', age: 29, currentWeightKg: 58.0, onboardingDone: true });
  await addMeal({
    id: 'meal_mirror_1',
    date: '2026-12-24',
    mealType: 'lunch',
    name: '番茄炒蛋盖饭',
    calories: 560,
    protein: 22,
    carbs: 72,
    fat: 19,
    photoDataUrl: 'data:image/jpeg;base64,HUGE_IMAGE_DATA',
  });
  await addOrUpdateWeight({ id: 'wt_mirror_1', date: '2026-12-24', weightKg: 58.0 });
  await saveCustomFood({ id: 'cf_mirror_1', name: '低脂拿铁', caloriesPer100g: 36 });
  await setDailyTarget('2026-12-24', { targetCalories: 1580 });

  // Verify mirror exists and excludes photoDataUrl
  const rawMirror = JSON.parse(localStorage.getItem('calorietrack_mirror_v1'));
  assert(rawMirror && rawMirror.meals.length === 1, 'mirror populated');
  assert(!('photoDataUrl' in rawMirror.meals[0]), 'mirror strips photoDataUrl to save quota');

  // Simulate iOS wiping IndexedDB while localStorage mirror remains intact
  if (typeof indexedDB !== 'undefined') {
    await deleteIndexedDB('CalorieTrackerDB');
    const recovery = await initStorage();
    assertEqual(recovery.backend, 'indexeddb');
    assertEqual(recovery.recoveredFromMirror, true, 'detected IDB wipe and recovered from mirror');

    const recProfile = await getProfile();
    assertEqual(recProfile.age, 29);
    assertEqual(recProfile.onboardingDone, true);

    const recMeals = await getAllMeals();
    assertEqual(recMeals.length, 1);
    assertEqual(recMeals[0].name, '番茄炒蛋盖饭');

    const recWeights = await getWeights();
    assertEqual(recWeights.length, 1);
    assertEqual(recWeights[0].weightKg, 58.0);

    const recFoods = await getCustomFoods();
    assertEqual(recFoods.length, 1);

    const recTarget = await getDailyTarget('2026-12-24');
    assertEqual(recTarget.targetCalories, 1580);
  }
});

test('Storage', 'exportAllData & importAllData (validation, merge & replace)', async () => {
  const backup = await exportAllData();
  assertEqual(backup.version, 1);
  assertEqual(backup.app, 'CalorieTrack');
  assertEqual(backup.data.meals.length, 1);

  // Strict validation rejects bad payloads
  await assertRejects(() => importAllData({ app: 'OtherApp', version: 1, data: {} }), 'reject wrong app');
  await assertRejects(() => importAllData({ app: 'CalorieTrack', version: 99, data: {} }), 'reject bad version');
  await assertRejects(
    () =>
      importAllData({
        app: 'CalorieTrack',
        version: 1,
        data: { meals: [{ id: 'bad', date: 'not-a-date', calories: 100 }] },
      }),
    'reject invalid meal date'
  );

  // Add a second local meal & newer lastBackupAt, then test MERGE mode (keeps both & preserves newer lastBackupAt!)
  const newerBackupTs = '2026-12-24T12:00:00.000Z';
  await saveProfile({ lastBackupAt: newerBackupTs });
  await addMeal({ id: 'meal_local_extra', date: '2026-12-24', mealType: 'dinner', name: '清蒸鲈鱼', calories: 220 });
  const backupWithNullLastBackup = {
    ...backup,
    data: { ...backup.data, profile: { ...backup.data.profile, lastBackupAt: null } },
  };
  const mergeRes = await importAllData(backupWithNullLastBackup, 'merge');
  assertEqual(mergeRes.imported.meals, 1);
  assertEqual((await getAllMeals()).length, 2, 'merge preserves local records while restoring backup');
  assertEqual((await getProfile()).lastBackupAt, newerBackupTs, 'merge preserves newer non-null lastBackupAt');

  // Test REPLACE mode (only backup meal remains)
  const replaceRes = await importAllData(backup, 'replace');
  assertEqual(replaceRes.imported.meals, 1);
  const mealsAfterReplace = await getAllMeals();
  assertEqual(mealsAfterReplace.length, 1, 'replace clears extra local records');
  assertEqual(mealsAfterReplace[0].id, 'meal_mirror_1');
});

test('Storage', 'exportMealsCSV outputs UTF-8 BOM CSV with escaped fields', async () => {
  await addMeal({
    id: 'meal_csv_quote',
    date: '2026-12-24',
    mealType: 'snack',
    name: '坚果,"原味"',
    calories: 150,
    protein: 4.5,
    carbs: 5.0,
    fat: 12.8,
    notes: '带逗号,和"引号"',
  });
  const csv = await exportMealsCSV();
  assert(csv.startsWith('\uFEFF'), 'starts with UTF-8 BOM');
  assert(csv.includes('日期,时间,餐次,食物名称,热量(kcal)'), 'includes Chinese header row');
  assert(csv.includes('"坚果,""原味"""'), 'properly escapes quotes and commas');
});

test('Storage', 'compressImageFile resizes large image to JPEG within maxDim', async () => {
  const bigBlob = await createSyntheticImageBlob(1200, 900);
  const compressed = await compressImageFile(bigBlob, 600, 0.72);
  assertEqual(compressed.mimeType, 'image/jpeg');
  assertEqual(compressed.width, 600, 'scaled down preserving aspect ratio');
  assertEqual(compressed.height, 450, 'height scaled proportionally');
  assert(compressed.dataUrl.startsWith('data:image/jpeg;base64,'), 'valid JPEG dataUrl');
  assert(compressed.base64.length > 50 && compressed.sizeBytes > 0, 'non-empty base64');
});

test('Storage', 'compressImageFile clamps maxDim>=64, falls back cleanly & rejects invalid files', async () => {
  const smallBlob = await createSyntheticImageBlob(100, 80);

  // maxDim < 64 safely clamped to 64
  const clamped = await compressImageFile(smallBlob, 20, 0.72);
  assertEqual(clamped.width, 64, 'maxDim clamped to >= 64');
  assertEqual(clamped.height, 51, 'height proportional to clamped width');

  // Does not upscale smaller images
  const unscaled = await compressImageFile(smallBlob, 800, 0.72);
  assertEqual(unscaled.width, 100, 'no upscaling');
  assertEqual(unscaled.height, 80, 'no upscaling height');

  // Fallback path when createImageBitmap fails (e.g. unsupported format or older WebKit)
  const origCIB = globalThis.createImageBitmap;
  try {
    globalThis.createImageBitmap = () => Promise.reject(new Error('Simulated bitmap error'));
    const fallbackRes = await compressImageFile(smallBlob, 800, 0.72);
    assertEqual(fallbackRes.width, 100, 'URL/FileReader fallback decoded image');
    assert(fallbackRes.dataUrl.startsWith('data:image/jpeg;base64,'), 'fallback produces valid JPEG');
  } finally {
    globalThis.createImageBitmap = origCIB;
  }

  // Rejects empty, non-image, and corrupt files with clear Chinese errors
  await assertRejects(
    () => compressImageFile(new Blob([], { type: 'image/jpeg' })),
    'rejects empty image blob'
  );
  await assertRejects(
    () => compressImageFile(new Blob(['hello world'], { type: 'text/plain' })),
    'rejects non-image MIME'
  );
  await assertRejects(
    () => compressImageFile(new Blob([new Uint8Array([0, 1, 2, 3, 4, 5])], { type: 'image/jpeg' })),
    'rejects corrupt image bytes'
  );
});

test('Storage', 'clearAllData wipes IndexedDB and localStorage mirror cleanly', async () => {
  await clearAllData();
  assertEqual(localStorage.getItem('calorietrack_mirror_v1'), null);
  assertEqual((await getAllMeals()).length, 0);
  assertEqual((await getWeights()).length, 0);
});

export async function runAllTests() {
  const details = [];
  let passed = 0;
  let failed = 0;

  for (const t of tests) {
    const start = performance.now();
    try {
      await t.fn();
      const durationMs = Math.round((performance.now() - start) * 10) / 10;
      passed += 1;
      details.push({ group: t.group, name: t.name, status: 'PASS', durationMs, error: null });
    } catch (err) {
      const durationMs = Math.round((performance.now() - start) * 10) / 10;
      failed += 1;
      details.push({
        group: t.group,
        name: t.name,
        status: 'FAIL',
        durationMs,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const results = { passed, failed, total: tests.length, details };
  if (typeof window !== 'undefined') {
    window.__TEST_RESULTS__ = results;
  }
  return results;
}

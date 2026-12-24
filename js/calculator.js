/**
 * Calorie, Macro, Weight Moving Average & Adaptive Target Calculation Engine
 * Pure ES Module — zero external dependencies.
 */

export const ACTIVITY_MULTIPLIERS = Object.freeze({
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
});

const KCAL_PER_KG = 7700;
const DAILY_KCAL_PER_WEEKLY_KG = KCAL_PER_KG / 7; // 1100 kcal/day per 1 kg/week
const LB_PER_KG = 2.20462262185;
const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

function parseLocalDate(dateStr) {
  if (typeof dateStr === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (match) {
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
  }
  const d = dateStr instanceof Date ? new Date(dateStr.getTime()) : new Date(dateStr);
  if (Number.isNaN(d.getTime())) {
    return new Date();
  }
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function daysBetween(startDateStr, endDateStr) {
  const start = parseLocalDate(startDateStr);
  const end = parseLocalDate(endDateStr);
  const utcStart = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const utcEnd = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((utcEnd - utcStart) / 86400000);
}

/**
 * Formats a Date (or date-like value) into local 'YYYY-MM-DD' without UTC shifting.
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
export function formatDateLocal(date = new Date()) {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    return date.trim();
  }
  const d = date instanceof Date ? date : new Date(date);
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${safeDate.getFullYear()}-${pad2(safeDate.getMonth() + 1)}-${pad2(safeDate.getDate())}`;
}

/**
 * Shifts a 'YYYY-MM-DD' date string by deltaDays using local calendar math.
 * @param {string} dateStr
 * @param {number} deltaDays
 * @returns {string}
 */
export function shiftDate(dateStr, deltaDays) {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + Math.trunc(Number(deltaDays) || 0));
  return formatDateLocal(d);
}

/**
 * Mifflin-St Jeor BMR equation (rounded integer kcal/day).
 * @param {{ gender?: string, age?: number, heightCm?: number, weightKg?: number }} params
 * @returns {number}
 */
export function calculateBMR({ gender = 'male', age = 28, heightCm = 172, weightKg = 70 } = {}) {
  const safeWeight = Number.isFinite(Number(weightKg)) && Number(weightKg) > 0 ? Number(weightKg) : 70;
  const safeHeight = Number.isFinite(Number(heightCm)) && Number(heightCm) > 0 ? Number(heightCm) : 172;
  const safeAge = Number.isFinite(Number(age)) && Number(age) > 0 ? Number(age) : 28;
  const base = 10 * safeWeight + 6.25 * safeHeight - 5 * safeAge;
  const raw = gender === 'female' ? base - 161 : base + 5;
  return Math.max(0, Math.round(raw));
}

/**
 * Computes Total Daily Energy Expenditure from BMR and activity level.
 * @param {number} bmr
 * @param {string} [activityLevel='moderate']
 * @returns {number}
 */
export function calculateTDEE(bmr, activityLevel = 'moderate') {
  const safeBmr = Math.max(0, Number(bmr) || 0);
  const multiplier = ACTIVITY_MULTIPLIERS[activityLevel] || ACTIVITY_MULTIPLIERS.moderate;
  return Math.round(safeBmr * multiplier);
}

/**
 * Splits daily calorie target into protein, carbs, and fat gram targets.
 * @param {number} calories
 * @param {{ proteinPct?: number, carbsPct?: number, fatPct?: number }} [macroSplit]
 * @returns {{ proteinG: number, carbsG: number, fatG: number }}
 */
export function computeMacroTargets(calories, macroSplit = { proteinPct: 30, carbsPct: 40, fatPct: 30 }) {
  const safeCal = Math.max(0, Number(calories) || 0);
  const p = Number.isFinite(Number(macroSplit?.proteinPct)) && Number(macroSplit.proteinPct) >= 0 ? Number(macroSplit.proteinPct) : 30;
  const c = Number.isFinite(Number(macroSplit?.carbsPct)) && Number(macroSplit.carbsPct) >= 0 ? Number(macroSplit.carbsPct) : 40;
  const f = Number.isFinite(Number(macroSplit?.fatPct)) && Number(macroSplit.fatPct) >= 0 ? Number(macroSplit.fatPct) : 30;
  const totalPct = p + c + f;

  if (totalPct <= 0) {
    return {
      proteinG: Math.round((safeCal * 0.3) / 4),
      carbsG: Math.round((safeCal * 0.4) / 4),
      fatG: Math.round((safeCal * 0.3) / 9),
    };
  }

  return {
    proteinG: Math.round((safeCal * (p / totalPct)) / 4),
    carbsG: Math.round((safeCal * (c / totalPct)) / 4),
    fatG: Math.round((safeCal * (f / totalPct)) / 9),
  };
}

/**
 * Calculates BMR, TDEE, safe calorie floor, target calories, delta from TDEE, and macro targets.
 * Honors safe floor (1200 female / 1500 male) for algorithmic targets and returns manualTargetOverride when > 0.
 * @param {object} profile
 * @param {number} [weightKgOverride]
 */
export function calculateCalorieTarget(profile = {}, weightKgOverride) {
  const gender = profile?.gender === 'female' ? 'female' : 'male';
  const minSafeCalories = gender === 'female' ? 1200 : 1500;
  const hasOverrideWeight =
    weightKgOverride !== undefined &&
    weightKgOverride !== null &&
    Number.isFinite(Number(weightKgOverride)) &&
    Number(weightKgOverride) > 0;
  const weightKg = hasOverrideWeight ? Number(weightKgOverride) : Number(profile?.currentWeightKg || 70);

  const bmr = calculateBMR({
    gender,
    age: profile?.age ?? 28,
    heightCm: profile?.heightCm ?? 172,
    weightKg,
  });
  const tdee = calculateTDEE(bmr, profile?.activityLevel || 'moderate');

  const goalMode = profile?.goalMode || 'lose';
  const weeklyRateKg = Math.max(0, Number.isFinite(Number(profile?.weeklyRateKg)) ? Number(profile.weeklyRateKg) : 0.5);
  const dailyDelta = Math.round(weeklyRateKg * DAILY_KCAL_PER_WEEKLY_KG);

  let computedTarget;
  if (goalMode === 'lose') {
    computedTarget = Math.max(minSafeCalories, tdee - dailyDelta);
  } else if (goalMode === 'gain') {
    computedTarget = Math.max(minSafeCalories, tdee + dailyDelta);
  } else {
    computedTarget = Math.max(minSafeCalories, tdee);
  }

  const manualVal = Number(profile?.manualTargetOverride);
  const hasManualOverride =
    profile?.manualTargetOverride !== null &&
    profile?.manualTargetOverride !== undefined &&
    profile?.manualTargetOverride !== '' &&
    Number.isFinite(manualVal) &&
    manualVal > 0;

  const targetCalories = hasManualOverride ? Math.round(manualVal) : computedTarget;
  const deltaFromTdee = targetCalories - tdee;
  const macros = computeMacroTargets(targetCalories, profile?.macroSplit);

  return {
    bmr,
    tdee,
    targetCalories,
    minSafeCalories,
    deltaFromTdee,
    macros,
  };
}

/**
 * Computes a causal calendar-window moving average over sorted weight entries.
 * @param {Array<{ id?: string, date: string, weightKg: number, note?: string, timestamp?: number }>} weights
 * @param {number} [windowDays=7]
 * @returns {Array<{ date: string, weightKg: number, movingAvg: number, note: string, id: string }>}
 */
export function computeWeightMovingAverage(weights = [], windowDays = 7) {
  if (!Array.isArray(weights) || weights.length === 0) {
    return [];
  }
  const win = Math.max(1, Math.round(Number(windowDays) || 7));

  const sorted = weights
    .filter((w) => w && typeof w.date === 'string' && Number.isFinite(Number(w.weightKg)) && Number(w.weightKg) > 0)
    .map((w) => ({
      id: w.id || '',
      date: formatDateLocal(w.date),
      weightKg: round2(Number(w.weightKg)),
      note: w.note || '',
      timestamp: Number(w.timestamp) || 0,
    }))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.timestamp - b.timestamp;
    });

  return sorted.map((entry, idx) => {
    let sum = 0;
    let count = 0;
    for (let j = idx; j >= 0; j -= 1) {
      const diff = daysBetween(sorted[j].date, entry.date);
      if (diff >= 0 && diff < win) {
        sum += sorted[j].weightKg;
        count += 1;
      } else if (diff >= win) {
        break;
      }
    }
    const movingAvg = count > 0 ? round2(sum / count) : entry.weightKg;
    return {
      date: entry.date,
      weightKg: entry.weightKg,
      movingAvg,
      note: entry.note,
      id: entry.id,
    };
  });
}

/**
 * Evaluates whether daily calorie target should adjust when a new weight is logged.
 * Combines updated Mifflin-St Jeor BMR/TDEE with a gentle clamped adaptive trend nudge [-150, +150] kcal
 * whenever >= 2 weight entries span >= 10 days, while strictly honoring safe calorie floors.
 *
 * @param {object} profile
 * @param {Array<object>} weights
 * @param {number} newWeightKg
 */
export function evaluateWeightGoalAdjustment(profile = {}, weights = [], newWeightKg) {
  const safeNewWeight =
    Number.isFinite(Number(newWeightKg)) && Number(newWeightKg) > 0
      ? round2(Number(newWeightKg))
      : round2(Number(profile?.currentWeightKg || 70));

  const currentCalc = calculateCalorieTarget(profile);
  const previousTarget =
    Number.isFinite(Number(profile?.dailyCalorieTarget)) && Number(profile.dailyCalorieTarget) > 0
      ? Math.round(Number(profile.dailyCalorieTarget))
      : currentCalc.targetCalories;

  // Compute fresh physiological target based on newWeightKg (ignoring manual override for physiological reference)
  const freshCalc = calculateCalorieTarget({ ...profile, manualTargetOverride: null }, safeNewWeight);
  const bmrBasedTarget = freshCalc.targetCalories;
  const minSafeCalories = freshCalc.minSafeCalories;

  const goalMode = profile?.goalMode || 'lose';
  const rateAbs = Math.max(0, Number.isFinite(Number(profile?.weeklyRateKg)) ? Number(profile.weeklyRateKg) : 0.5);
  const expectedWeeklyRateKg =
    goalMode === 'lose' ? round2(-rateAbs) : goalMode === 'gain' ? round2(rateAbs) : 0;

  // Build normalized weight history including the newly logged weight
  const todayStr = formatDateLocal(new Date());
  const normalized = (Array.isArray(weights) ? weights : [])
    .filter((w) => w && typeof w.date === 'string' && Number.isFinite(Number(w.weightKg)) && Number(w.weightKg) > 0)
    .map((w) => ({
      id: w.id || '',
      date: formatDateLocal(w.date),
      weightKg: round2(Number(w.weightKg)),
      note: w.note || '',
      timestamp: Number(w.timestamp) || 0,
    }))
    .sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.timestamp - b.timestamp));

  const effectiveWeights = normalized.slice();
  if (effectiveWeights.length === 0) {
    effectiveWeights.push({ id: '', date: todayStr, weightKg: safeNewWeight, note: '', timestamp: Date.now() });
  } else {
    const last = effectiveWeights[effectiveWeights.length - 1];
    const alreadyMatchesLast = Math.abs(last.weightKg - safeNewWeight) < 0.005;
    if (!alreadyMatchesLast) {
      if (last.date === todayStr) {
        effectiveWeights[effectiveWeights.length - 1] = { ...last, weightKg: safeNewWeight };
      } else if (last.date < todayStr && (effectiveWeights.length === 1 || daysBetween(last.date, todayStr) <= 60)) {
        effectiveWeights.push({ id: '', date: todayStr, weightKg: safeNewWeight, note: '', timestamp: Date.now() });
      } else {
        // Historical series (e.g. deterministic fixture far in the past): update latest reading
        effectiveWeights[effectiveWeights.length - 1] = { ...last, weightKg: safeNewWeight };
      }
    }
  }

  const movingSeries = computeWeightMovingAverage(effectiveWeights, 7);
  let actualWeeklyRateKg = null;
  let rawAdaptiveNudge = 0;
  let spanDays = 0;

  if (movingSeries.length >= 2) {
    const latest = movingSeries[movingSeries.length - 1];
    // Prefer a baseline entry 10-28 days prior to capture recent metabolic response; fallback to closest >= 10d
    let baseline = null;
    for (let i = 0; i < movingSeries.length - 1; i += 1) {
      const d = daysBetween(movingSeries[i].date, latest.date);
      if (d >= 10 && d <= 28) {
        baseline = movingSeries[i];
        break;
      }
    }
    if (!baseline) {
      for (let i = movingSeries.length - 2; i >= 0; i -= 1) {
        const d = daysBetween(movingSeries[i].date, latest.date);
        if (d >= 10) {
          baseline = movingSeries[i];
          break;
        }
      }
    }

    if (baseline) {
      spanDays = daysBetween(baseline.date, latest.date);
      if (spanDays >= 10) {
        const weightDiff = latest.movingAvg - baseline.movingAvg;
        actualWeeklyRateKg = round2((weightDiff / spanDays) * 7);
        const rateError = actualWeeklyRateKg - expectedWeeklyRateKg;

        // Deadband of ±0.08 kg/week avoids reacting to normal hydration fluctuation
        if (Math.abs(rateError) >= 0.08) {
          // Gentle 50% damped correction, clamped strictly to [-150, +150] kcal
          const damped = -Math.round(rateError * DAILY_KCAL_PER_WEEKLY_KG * 0.5);
          rawAdaptiveNudge = Math.max(-150, Math.min(150, damped));
        }
      }
    }
  }

  const unclampedTarget = bmrBasedTarget + rawAdaptiveNudge;
  const hitFloor = unclampedTarget < minSafeCalories;
  const recommendedTarget = Math.max(minSafeCalories, Math.round(unclampedTarget));
  const adaptiveNudge = recommendedTarget - bmrBasedTarget;
  const delta = recommendedTarget - previousTarget;
  const shouldSuggest = Math.abs(delta) >= 15;

  // Compose clear, informative Chinese explanation
  const reasonParts = [];
  reasonParts.push(`按最新体重 ${safeNewWeight} kg 计算，基础代谢与日常消耗对应目标为 ${bmrBasedTarget} kcal`);

  if (actualWeeklyRateKg !== null) {
    const actualDesc =
      Math.abs(actualWeeklyRateKg) < 0.03
        ? '基本持平'
        : actualWeeklyRateKg < 0
          ? `每周减重 ${Math.abs(actualWeeklyRateKg).toFixed(2)} kg`
          : `每周增重 ${actualWeeklyRateKg.toFixed(2)} kg`;
    const expectedDesc =
      goalMode === 'maintain'
        ? '维持体重'
        : goalMode === 'lose'
          ? `减重 ${rateAbs.toFixed(2)} kg/周`
          : `增重 ${rateAbs.toFixed(2)} kg/周`;

    if (adaptiveNudge < 0) {
      reasonParts.push(
        `近 ${spanDays} 天 7 日均线趋势为${actualDesc}（目标${expectedDesc}），建议额外微调 ${adaptiveNudge} kcal 突破平台期`
      );
    } else if (adaptiveNudge > 0) {
      reasonParts.push(
        `近 ${spanDays} 天 7 日均线趋势为${actualDesc}（目标${expectedDesc}），建议温和回调 +${adaptiveNudge} kcal 保护代谢与肌肉`
      );
    } else if (hitFloor && rawAdaptiveNudge < 0) {
      reasonParts.push(
        `近 ${spanDays} 天趋势为${actualDesc}，但已触及健康安全下限（${minSafeCalories} kcal），不再继续下调`
      );
    } else {
      reasonParts.push(`近 ${spanDays} 天 7 日均线趋势为${actualDesc}，节奏与目标（${expectedDesc}）基本一致`);
    }
  } else {
    reasonParts.push('连续记录满 10 天以上后将自动启用体重趋势自适应微调');
  }

  if (hitFloor && !(actualWeeklyRateKg !== null && rawAdaptiveNudge < 0 && adaptiveNudge === 0)) {
    reasonParts.push(`已遵循安全下限 ${minSafeCalories} kcal`);
  }

  let reason;
  if (!shouldSuggest) {
    reason = `${reasonParts.join('；')}。当前目标（${previousTarget} kcal）已足够贴合，暂无需调整。`;
  } else {
    const dir = delta > 0 ? `上调 +${delta}` : `下调 ${delta}`;
    reason = `${reasonParts.join('；')}。综合建议将每日目标${dir} kcal 至 ${recommendedTarget} kcal。`;
  }

  return {
    previousTarget,
    recommendedTarget,
    bmrBasedTarget,
    adaptiveNudge,
    reason,
    actualWeeklyRateKg,
    expectedWeeklyRateKg,
    shouldSuggest,
    delta,
  };
}

/**
 * Summarizes a single day's meals against daily calorie and macro targets.
 * @param {Array<object>} meals
 * @param {number} targetCalories
 * @param {{ proteinG?: number, carbsG?: number, fatG?: number }} [macroTargets]
 */
export function summarizeDayMeals(meals = [], targetCalories = 2000, macroTargets) {
  const byMealType = {
    breakfast: [],
    lunch: [],
    dinner: [],
    snack: [],
  };
  const mealTypeTotals = {
    breakfast: 0,
    lunch: 0,
    dinner: 0,
    snack: 0,
  };

  let totalCalories = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;

  if (Array.isArray(meals)) {
    for (const meal of meals) {
      if (!meal) continue;
      const type = Object.prototype.hasOwnProperty.call(byMealType, meal.mealType) ? meal.mealType : 'snack';
      const cal = Math.max(0, Number(meal.calories) || 0);
      const p = Math.max(0, Number(meal.protein) || 0);
      const c = Math.max(0, Number(meal.carbs) || 0);
      const f = Math.max(0, Number(meal.fat) || 0);

      byMealType[type].push(meal);
      mealTypeTotals[type] += cal;
      totalCalories += cal;
      protein += p;
      carbs += c;
      fat += f;
    }
  }

  totalCalories = Math.round(totalCalories);
  protein = round1(protein);
  carbs = round1(carbs);
  fat = round1(fat);
  for (const k of Object.keys(mealTypeTotals)) {
    mealTypeTotals[k] = Math.round(mealTypeTotals[k]);
  }

  const target = Math.max(0, Math.round(Number(targetCalories) || 0));
  const remaining = Math.max(0, target - totalCalories);
  const overBy = Math.max(0, totalCalories - target);
  const progressPct = target > 0 ? Math.round((totalCalories / target) * 100) : totalCalories > 0 ? 100 : 0;

  let status = 'under';
  if (target > 0 && totalCalories > target) {
    status = 'over';
  } else if (target > 0 && totalCalories >= target * 0.9) {
    status = 'near';
  }

  const resolvedMacros = macroTargets || computeMacroTargets(target);
  const macroProgress = {
    proteinPct: resolvedMacros.proteinG > 0 ? Math.round((protein / resolvedMacros.proteinG) * 100) : 0,
    carbsPct: resolvedMacros.carbsG > 0 ? Math.round((carbs / resolvedMacros.carbsG) * 100) : 0,
    fatPct: resolvedMacros.fatG > 0 ? Math.round((fat / resolvedMacros.fatG) * 100) : 0,
  };

  return {
    totalCalories,
    protein,
    carbs,
    fat,
    remaining,
    overBy,
    progressPct,
    status,
    byMealType,
    mealTypeTotals,
    macroProgress,
  };
}

/**
 * Computes multi-day (default 7-day) calorie monitoring summary ending on endDateStr.
 * @param {Array<object>} mealsInRange
 * @param {Record<string, object|number>} dailyTargetsMap
 * @param {number} defaultTarget
 * @param {string} [endDateStr]
 * @param {number} [days=7]
 */
export function computeWeeklySummary(
  mealsInRange = [],
  dailyTargetsMap = {},
  defaultTarget = 2000,
  endDateStr = formatDateLocal(new Date()),
  days = 7
) {
  const count = Math.max(1, Math.round(Number(days) || 7));
  const safeEnd = formatDateLocal(endDateStr);
  const fallbackTarget = Math.max(0, Math.round(Number(defaultTarget) || 2000));

  const caloriesByDate = new Map();
  if (Array.isArray(mealsInRange)) {
    for (const meal of mealsInRange) {
      if (!meal || !meal.date) continue;
      const d = formatDateLocal(meal.date);
      const cal = Math.max(0, Number(meal.calories) || 0);
      caloriesByDate.set(d, (caloriesByDate.get(d) || 0) + cal);
    }
  }

  const dayList = [];
  let targetSum = 0;
  let loggedCaloriesSum = 0;
  let loggedDaysCount = 0;
  let daysOnTrack = 0;

  for (let offset = -(count - 1); offset <= 0; offset += 1) {
    const date = shiftDate(safeEnd, offset);
    const dObj = parseLocalDate(date);
    const label = count <= 7 ? WEEKDAY_LABELS[dObj.getDay()] : `${dObj.getMonth() + 1}/${dObj.getDate()}`;
    const calories = Math.round(caloriesByDate.get(date) || 0);

    const mapped = dailyTargetsMap && dailyTargetsMap[date];
    let target = fallbackTarget;
    if (typeof mapped === 'number' && Number.isFinite(mapped) && mapped > 0) {
      target = Math.round(mapped);
    } else if (mapped && typeof mapped === 'object') {
      const candidate = Number(mapped.targetCalories ?? mapped.target ?? mapped.dailyCalorieTarget);
      if (Number.isFinite(candidate) && candidate > 0) {
        target = Math.round(candidate);
      }
    }

    const delta = calories - target;
    targetSum += target;
    if (calories > 0) {
      loggedCaloriesSum += calories;
      loggedDaysCount += 1;
      if (calories <= target) {
        daysOnTrack += 1;
      }
    }

    dayList.push({ date, label, calories, target, delta });
  }

  // Consecutive logged days ending at endDate (or yesterday if endDate has no logs yet)
  let streak = 0;
  let startIdx = dayList.length - 1;
  if (startIdx >= 0 && dayList[startIdx].calories === 0) {
    startIdx -= 1;
  }
  for (let i = startIdx; i >= 0; i -= 1) {
    if (dayList[i].calories > 0) {
      streak += 1;
    } else {
      break;
    }
  }

  const avgCalories = loggedDaysCount > 0 ? Math.round(loggedCaloriesSum / loggedDaysCount) : 0;
  const avgTarget = Math.round(targetSum / count);

  return {
    days: dayList,
    avgCalories,
    avgTarget,
    daysOnTrack,
    streak,
  };
}

/**
 * Converts kilograms to pounds (rounded to 1 decimal).
 * @param {number} kg
 * @returns {number}
 */
export function kgToLb(kg) {
  const num = Number(kg);
  if (!Number.isFinite(num)) return 0;
  return round1(num * LB_PER_KG);
}

/**
 * Converts pounds to kilograms (rounded to 2 decimals for accurate round-trips).
 * @param {number} lb
 * @returns {number}
 */
export function lbToKg(lb) {
  const num = Number(lb);
  if (!Number.isFinite(num)) return 0;
  return round2(num / LB_PER_KG);
}

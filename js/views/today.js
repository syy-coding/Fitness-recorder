import {
  getMealsByDate,
  getMealsInRange,
  getAllMeals,
  addMeal,
  updateMeal,
  deleteMeal,
  getCustomFoods,
  saveCustomFood,
  deleteCustomFood,
  getDailyTarget,
  setDailyTarget,
  getDailyTargetsInRange,
  getWeights,
  addOrUpdateWeight,
  saveProfile,
} from '../storage.js';
import {
  formatDateLocal,
  shiftDate,
  calculateCalorieTarget,
  computeMacroTargets,
  summarizeDayMeals,
  computeWeeklySummary,
  evaluateWeightGoalAdjustment,
  kgToLb,
  lbToKg,
} from '../calculator.js';
import {
  FOOD_CATEGORIES,
  searchFoods,
  computeFoodNutrition,
} from '../food-db.js';
import {
  renderCalorieRing,
  renderWeeklyBarChart,
} from '../charts.js';

function numOrZero(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function sourceBadgeHtml(source) {
  if (source === 'photo_ai') return '<span class="mini-tag mini-tag-ai">AI识图</span>';
  if (source === 'photo_offline') return '<span class="mini-tag mini-tag-photo">拍照</span>';
  if (source === 'custom') return '<span class="mini-tag mini-tag-custom">常用</span>';
  return '';
}

export async function renderTodayView(container, ctx, options = {}) {
  const { escapeHtml, profile, selectedDate, MEAL_TYPES, formatDateCN, guessDefaultMealType } = ctx;
  const todayStr = formatDateLocal();

  // Compute stable 7-day range: if selectedDate is within last 7 days, anchor end on todayStr
  const sixDaysAgo = shiftDate(todayStr, -6);
  const weekEndDate = selectedDate >= sixDaysAgo && selectedDate <= todayStr ? todayStr : selectedDate;
  const weekStartDate = shiftDate(weekEndDate, -6);

  const [dayMeals, savedDayTarget, weekMeals, weekTargetsMap] = await Promise.all([
    getMealsByDate(selectedDate),
    getDailyTarget(selectedDate),
    getMealsInRange(weekStartDate, weekEndDate),
    getDailyTargetsInRange(weekStartDate, weekEndDate),
  ]);

  const calc = calculateCalorieTarget(profile);
  const liveProfileTarget = Number(profile.dailyCalorieTarget) > 0
    ? Math.round(profile.dailyCalorieTarget)
    : calc.targetCalories;

  const isHistoricalSnapshot = Boolean(
    selectedDate !== todayStr && savedDayTarget && Number(savedDayTarget.targetCalories) > 0
  );
  const targetCalories = isHistoricalSnapshot
    ? Math.round(savedDayTarget.targetCalories)
    : liveProfileTarget;

  const macroTargets = (
    isHistoricalSnapshot &&
    savedDayTarget.proteinG > 0 &&
    savedDayTarget.carbsG > 0 &&
    savedDayTarget.fatG > 0
  )
    ? {
        proteinG: Math.round(savedDayTarget.proteinG),
        carbsG: Math.round(savedDayTarget.carbsG),
        fatG: Math.round(savedDayTarget.fatG),
      }
    : computeMacroTargets(targetCalories, profile.macroSplit);

  const summary = summarizeDayMeals(dayMeals, targetCalories, macroTargets);
  const weekly = computeWeeklySummary(weekMeals, weekTargetsMap, liveProfileTarget, weekEndDate, 7);

  const isToday = selectedDate === todayStr;
  const statusBadge =
    summary.status === 'over'
      ? `<span class="badge badge-danger">超出 ${Math.round(summary.overBy)} kcal</span>`
      : summary.status === 'near'
        ? `<span class="badge badge-warn">接近目标 · 余 ${Math.round(summary.remaining)} kcal</span>`
        : `<span class="badge badge-success">还可摄入 ${Math.round(summary.remaining)} kcal</span>`;

  const proteinPct = macroTargets.proteinG > 0 ? Math.min(100, Math.round((summary.protein / macroTargets.proteinG) * 100)) : 0;
  const carbsPct = macroTargets.carbsG > 0 ? Math.min(100, Math.round((summary.carbs / macroTargets.carbsG) * 100)) : 0;
  const fatPct = macroTargets.fatG > 0 ? Math.min(100, Math.round((summary.fat / macroTargets.fatG) * 100)) : 0;

  container.innerHTML = `
    <div class="view-stack">
      <!-- Date Switcher Bar -->
      <div class="date-bar card">
        <button type="button" class="date-nav-btn" id="today-prev-day" aria-label="前一天">‹</button>
        <div class="date-picker-trigger">
          <span class="date-picker-label">${escapeHtml(formatDateCN(selectedDate))}</span>
          <span class="date-picker-icon" aria-hidden="true">📅</span>
          <input type="date" id="today-date-input" class="date-native-input" value="${escapeHtml(selectedDate)}" aria-label="选择日期">
        </div>
        <button type="button" class="date-nav-btn" id="today-next-day" aria-label="后一天">›</button>
        ${!isToday ? `<button type="button" class="chip active back-today-chip" id="today-back-btn">回今天</button>` : ''}
      </div>

      <!-- Hero Calorie Monitor Card -->
      <section class="card hero-calorie-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">每日热量监控</h2>
            ${isHistoricalSnapshot ? '<span class="card-sub-hint">已使用当日目标快照</span>' : ''}
          </div>
          <div class="hero-header-right">
            ${statusBadge}
          </div>
        </div>

        <div class="calorie-ring-host" id="today-calorie-ring"></div>

        <div class="grid-3 kpi-strip">
          <div class="kpi-cell">
            <span class="kpi-label">每日目标</span>
            <strong class="kpi-value tabular-nums">${targetCalories}</strong>
            <span class="kpi-unit">kcal</span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">${isToday ? '今日已摄入' : '当日摄入'}</span>
            <strong class="kpi-value tabular-nums">${Math.round(summary.totalCalories)}</strong>
            <span class="kpi-unit">kcal</span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">${summary.status === 'over' ? '超出目标' : '距目标差值'}</span>
            <strong class="kpi-value tabular-nums ${summary.status === 'over' ? 'text-danger' : 'text-accent'}">
              ${summary.status === 'over' ? `+${Math.round(summary.overBy)}` : Math.round(summary.remaining)}
            </strong>
            <span class="kpi-unit">kcal</span>
          </div>
        </div>

        <div class="divider"></div>

        <div class="macro-bars">
          <div class="macro-row">
            <div class="macro-row-top">
              <span class="macro-name"><i class="macro-dot" style="background:var(--protein)"></i>蛋白质</span>
              <span class="macro-nums tabular-nums"><strong>${summary.protein.toFixed(1)}</strong> / ${macroTargets.proteinG} g</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${proteinPct}%; background:var(--protein)"></div>
            </div>
          </div>

          <div class="macro-row">
            <div class="macro-row-top">
              <span class="macro-name"><i class="macro-dot" style="background:var(--carbs)"></i>碳水化合物</span>
              <span class="macro-nums tabular-nums"><strong>${summary.carbs.toFixed(1)}</strong> / ${macroTargets.carbsG} g</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${carbsPct}%; background:var(--carbs)"></div>
            </div>
          </div>

          <div class="macro-row">
            <div class="macro-row-top">
              <span class="macro-name"><i class="macro-dot" style="background:var(--fat)"></i>脂肪</span>
              <span class="macro-nums tabular-nums"><strong>${summary.fat.toFixed(1)}</strong> / ${macroTargets.fatG} g</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${fatPct}%; background:var(--fat)"></div>
            </div>
          </div>
        </div>
      </section>

      <!-- Quick Action Row -->
      <div class="quick-actions-grid">
        <button type="button" class="quick-action-tile quick-action-primary" id="qa-add-food">
          <span class="qa-icon">＋</span>
          <span class="qa-text">记一笔食物</span>
        </button>
        <button type="button" class="quick-action-tile" id="qa-photo">
          <span class="qa-icon">📷</span>
          <span class="qa-text">拍照识别</span>
        </button>
        <button type="button" class="quick-action-tile" id="qa-weight">
          <span class="qa-icon">⚖️</span>
          <span class="qa-text">记今日体重</span>
        </button>
      </div>

      <!-- Meal Sections -->
      <div class="meals-stack">
        ${MEAL_TYPES.map((mt) => {
          const items = summary.byMealType?.[mt.id] || [];
          const subtotal = Math.round(summary.mealTypeTotals?.[mt.id] || 0);
          return `
            <section class="card meal-section-card" data-meal-section="${mt.id}">
              <div class="meal-section-header">
                <div class="meal-section-title-wrap">
                  <span class="meal-icon" aria-hidden="true">${mt.icon}</span>
                  <div>
                    <h3 class="meal-section-title">${escapeHtml(mt.label)}</h3>
                    <span class="meal-section-sub tabular-nums">${subtotal} kcal${items.length ? ` · ${items.length} 项` : ''}</span>
                  </div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm meal-add-btn" data-add-meal="${mt.id}">＋ 添加</button>
              </div>
              ${
                items.length === 0
                  ? `<div class="meal-empty-hint">暂未记录${escapeHtml(mt.label)}</div>`
                  : `<ul class="meal-list">
                      ${items
                        .map((item) => {
                          const portionText = item.servingLabel || (item.grams ? `${item.grams}g` : '');
                          const macroMeta = `蛋 ${numOrZero(item.protein).toFixed(0)}g · 碳 ${numOrZero(item.carbs).toFixed(0)}g · 脂 ${numOrZero(item.fat).toFixed(0)}g`;
                          return `
                            <li class="meal-item" data-meal-id="${escapeHtml(item.id)}">
                              ${
                                item.photoDataUrl
                                  ? `<img class="meal-thumb" src="${escapeHtml(item.photoDataUrl)}" alt="${escapeHtml(item.name)}" data-preview-photo="${escapeHtml(item.id)}">`
                                  : ''
                              }
                              <button type="button" class="meal-item-main" data-edit-meal="${escapeHtml(item.id)}">
                                <div class="meal-item-name-row">
                                  <span class="meal-item-name">${escapeHtml(item.name)}</span>
                                  ${sourceBadgeHtml(item.source)}
                                </div>
                                <div class="meal-item-meta">
                                  ${portionText ? `<span>${escapeHtml(portionText)}</span><span>·</span>` : ''}
                                  <span class="tabular-nums">${macroMeta}</span>
                                </div>
                              </button>
                              <div class="meal-item-right">
                                <span class="meal-item-kcal tabular-nums">${Math.round(numOrZero(item.calories))}<small>kcal</small></span>
                                <button type="button" class="icon-delete-btn" data-delete-meal="${escapeHtml(item.id)}" aria-label="删除 ${escapeHtml(item.name)}">✕</button>
                              </div>
                            </li>
                          `;
                        })
                        .join('')}
                    </ul>`
              }
            </section>
          `;
        }).join('')}
      </div>

      <!-- 7-Day Calorie Monitoring Card -->
      <section class="card weekly-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">近 7 天热量监控</h2>
            <span class="card-sub-hint">点击柱条可切换查看对应日期</span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="today-jump-goal">调整目标 ›</button>
        </div>

        <div class="weekly-chart-host" id="today-weekly-chart"></div>

        <div class="grid-3 kpi-strip compact-kpi-strip">
          <div class="kpi-cell">
            <span class="kpi-label">7日均摄入</span>
            <strong class="kpi-value tabular-nums">${Math.round(weekly.avgCalories)}</strong>
            <span class="kpi-unit">kcal</span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">达标天数</span>
            <strong class="kpi-value tabular-nums">${weekly.daysOnTrack} / 7</strong>
            <span class="kpi-unit">天</span>
          </div>
          <div class="kpi-cell">
            <span class="kpi-label">连续打卡</span>
            <strong class="kpi-value tabular-nums text-accent">${weekly.streak}</strong>
            <span class="kpi-unit">天</span>
          </div>
        </div>
      </section>
    </div>
  `;

  // Render SVG Charts
  const ringHost = container.querySelector('#today-calorie-ring');
  if (ringHost) {
    renderCalorieRing(ringHost, {
      consumed: Math.round(summary.totalCalories),
      target: targetCalories,
      remaining: Math.round(summary.remaining),
      status: summary.status,
    });
  }

  const weeklyHost = container.querySelector('#today-weekly-chart');
  if (weeklyHost) {
    renderWeeklyBarChart(weeklyHost, {
      days: weekly.days,
      selectedDate,
      onSelectDate: (date) => {
        ctx.setSelectedDate(date);
      },
    });
  }

  // Bind Date Controls
  container.querySelector('#today-prev-day')?.addEventListener('click', () => {
    ctx.setSelectedDate(shiftDate(selectedDate, -1));
  });
  container.querySelector('#today-next-day')?.addEventListener('click', () => {
    ctx.setSelectedDate(shiftDate(selectedDate, 1));
  });
  container.querySelector('#today-back-btn')?.addEventListener('click', () => {
    ctx.setSelectedDate(todayStr);
  });
  container.querySelector('#today-date-input')?.addEventListener('change', (e) => {
    if (e.target.value) {
      ctx.setSelectedDate(e.target.value);
    }
  });

  // Bind Quick Actions
  container.querySelector('#qa-add-food')?.addEventListener('click', () => {
    openFoodPickerSheet(ctx, guessDefaultMealType());
  });
  container.querySelector('#qa-photo')?.addEventListener('click', () => {
    ctx.navigateTo('photo', { mealType: guessDefaultMealType() });
  });
  container.querySelector('#qa-weight')?.addEventListener('click', () => {
    openQuickWeightSheet(ctx);
  });
  container.querySelector('#today-jump-goal')?.addEventListener('click', () => {
    ctx.navigateTo('weight');
  });

  // Bind Meal Section Add Buttons
  container.querySelectorAll('[data-add-meal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openFoodPickerSheet(ctx, btn.dataset.addMeal);
    });
  });

  // Bind Meal Item Edit, Photo Preview & Delete
  const mealsById = new Map(dayMeals.map((m) => [m.id, m]));

  container.querySelectorAll('[data-edit-meal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const meal = mealsById.get(btn.dataset.editMeal);
      if (meal) openEditMealSheet(ctx, meal);
    });
  });

  container.querySelectorAll('[data-preview-photo]').forEach((img) => {
    img.addEventListener('click', (e) => {
      e.stopPropagation();
      const meal = mealsById.get(img.dataset.previewPhoto);
      if (meal && meal.photoDataUrl) {
        ctx.openModal(meal.name || '餐食照片', (bodyEl) => {
          bodyEl.innerHTML = `
            <div class="photo-lightbox">
              <img src="${escapeHtml(meal.photoDataUrl)}" alt="${escapeHtml(meal.name)}" class="photo-lightbox-img">
              <div class="photo-lightbox-meta tabular-nums">
                <strong>${Math.round(numOrZero(meal.calories))} kcal</strong>
                <span>蛋 ${numOrZero(meal.protein).toFixed(1)}g · 碳 ${numOrZero(meal.carbs).toFixed(1)}g · 脂 ${numOrZero(meal.fat).toFixed(1)}g</span>
              </div>
            </div>
          `;
        });
      }
    });
  });

  container.querySelectorAll('[data-delete-meal]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const meal = mealsById.get(btn.dataset.deleteMeal);
      if (!meal) return;
      const backupCopy = { ...meal };
      await deleteMeal(meal.id);
      await ctx.refreshCurrentView();
      ctx.toast(`已删除「${meal.name}」`, 'info', {
        label: '撤销',
        onUndo: async () => {
          await addMeal(backupCopy);
          await ctx.refreshCurrentView();
          ctx.toast(`已恢复「${backupCopy.name}」`, 'success');
        },
      });
    });
  });

  if (options.openAddFood) {
    openFoodPickerSheet(ctx, options.mealType || guessDefaultMealType());
  }
}

async function openFoodPickerSheet(ctx, initialMealType) {
  const { escapeHtml, MEAL_TYPES, selectedDate, formatMealTypeLabel } = ctx;
  const [customFoods, allMeals] = await Promise.all([getCustomFoods(), getAllMeals()]);

  // Build recent & frequent meals list (deduplicated)
  const freqMap = new Map();
  for (const m of allMeals) {
    const key = `${(m.name || '').trim().toLowerCase()}|${Math.round(numOrZero(m.calories))}`;
    if (!m.name) continue;
    const existing = freqMap.get(key);
    if (!existing) {
      freqMap.set(key, { meal: m, count: 1, latestTs: m.timestamp || 0 });
    } else {
      existing.count += 1;
      if ((m.timestamp || 0) > existing.latestTs) {
        existing.latestTs = m.timestamp || 0;
        existing.meal = m;
      }
    }
  }
  const recentMeals = Array.from(freqMap.values())
    .sort((a, b) => b.count - a.count || b.latestTs - a.latestTs)
    .slice(0, 15);

  const sheetState = {
    mealType: initialMealType || 'lunch',
    activeTab: 'db', // 'db' | 'manual' | 'recent'
    query: '',
    category: 'all',
    selectedFood: null,
    grams: 100,
    customFoodsList: [...customFoods],
  };

  ctx.openModal('添加饮食记录', (bodyEl, { close }) => {
    bodyEl.innerHTML = `
      <div class="food-sheet">
        <div class="meal-type-picker" id="fs-meal-types">
          ${MEAL_TYPES.map(
            (mt) => `<button type="button" class="chip ${sheetState.mealType === mt.id ? 'active' : ''}" data-mt="${mt.id}">${mt.icon} ${escapeHtml(mt.label)}</button>`
          ).join('')}
        </div>

        <div class="sheet-tabs" id="fs-tabs">
          <button type="button" class="sheet-tab-btn active" data-tab="db">食物库搜索</button>
          <button type="button" class="sheet-tab-btn" data-tab="manual">手动快记</button>
          <button type="button" class="sheet-tab-btn" data-tab="recent">常用与最近</button>
        </div>

        <div id="fs-content"></div>
      </div>
    `;

    const mealTypesEl = bodyEl.querySelector('#fs-meal-types');
    const tabsEl = bodyEl.querySelector('#fs-tabs');
    const contentEl = bodyEl.querySelector('#fs-content');

    mealTypesEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mt]');
      if (!btn) return;
      sheetState.mealType = btn.dataset.mt;
      mealTypesEl.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      const submitBtn = contentEl.querySelector('[data-role="meal-cta-label"]');
      if (submitBtn) {
        submitBtn.textContent = `添加到${formatMealTypeLabel(sheetState.mealType)}`;
      }
    });

    tabsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      sheetState.activeTab = btn.dataset.tab;
      sheetState.selectedFood = null;
      tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      renderSheetContent();
    });

    function renderPortionPanel(food) {
      const defGrams = Number(food.defaultGrams) > 0 ? food.defaultGrams : 100;
      sheetState.grams = defGrams;
      const presets = [
        { label: `0.5份 (${Math.round(defGrams * 0.5)}g)`, grams: Math.max(10, Math.round(defGrams * 0.5)) },
        { label: `1份 (${defGrams}g)`, grams: defGrams },
        { label: `1.5份 (${Math.round(defGrams * 1.5)}g)`, grams: Math.round(defGrams * 1.5) },
        { label: '100g', grams: 100 },
        { label: '200g', grams: 200 },
      ];

      contentEl.innerHTML = `
        <div class="portion-panel">
          <button type="button" class="btn btn-ghost btn-sm portion-back-btn" id="portion-back">‹ 返回食物列表</button>

          <div class="portion-food-header">
            <div>
              <h3 class="portion-food-name">${escapeHtml(food.name)}</h3>
              <p class="portion-food-sub tabular-nums">每 100g：${Math.round(numOrZero(food.caloriesPer100g))} kcal · 常规份量 ${escapeHtml(food.servingLabel || `${defGrams}g`)}</p>
            </div>
          </div>

          <div class="portion-preview-card" id="portion-preview"></div>

          <div class="form-group">
            <label class="form-label" for="portion-grams-input">食用重量（克 g）</label>
            <input id="portion-grams-input" class="input tabular-nums" type="number" inputmode="decimal" min="1" max="5000" step="1" value="${defGrams}">
          </div>

          <div class="preset-chips-row" id="portion-presets">
            ${presets
              .map(
                (pr) => `<button type="button" class="chip ${pr.grams === defGrams ? 'active' : ''}" data-grams="${pr.grams}">${escapeHtml(pr.label)}</button>`
              )
              .join('')}
          </div>

          <div class="form-group">
            <label class="form-label" for="portion-notes-input">备注（可选）</label>
            <input id="portion-notes-input" class="input" type="text" placeholder="例如：少油、去皮、半糖">
          </div>

          <button type="button" class="btn btn-primary btn-block" id="portion-confirm-btn">
            <span data-role="meal-cta-label">添加到${escapeHtml(formatMealTypeLabel(sheetState.mealType))}</span>
          </button>
        </div>
      `;

      const previewEl = contentEl.querySelector('#portion-preview');
      const gramsInput = contentEl.querySelector('#portion-grams-input');
      const presetsEl = contentEl.querySelector('#portion-presets');

      const updatePreview = () => {
        const g = Math.max(1, numOrZero(gramsInput.value) || defGrams);
        sheetState.grams = g;
        const n = computeFoodNutrition(food, g);
        previewEl.innerHTML = `
          <div class="portion-kcal-main tabular-nums">${Math.round(n.calories)} <small>kcal</small></div>
          <div class="portion-macros-row tabular-nums">
            <span><i class="macro-dot" style="background:var(--protein)"></i>蛋白 ${n.protein.toFixed(1)}g</span>
            <span><i class="macro-dot" style="background:var(--carbs)"></i>碳水 ${n.carbs.toFixed(1)}g</span>
            <span><i class="macro-dot" style="background:var(--fat)"></i>脂肪 ${n.fat.toFixed(1)}g</span>
          </div>
        `;
      };

      updatePreview();

      gramsInput.addEventListener('input', () => {
        presetsEl.querySelectorAll('button').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.grams) === Number(gramsInput.value));
        });
        updatePreview();
      });

      presetsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-grams]');
        if (!btn) return;
        gramsInput.value = btn.dataset.grams;
        presetsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        updatePreview();
      });

      contentEl.querySelector('#portion-back')?.addEventListener('click', () => {
        sheetState.selectedFood = null;
        renderSheetContent();
      });

      contentEl.querySelector('#portion-confirm-btn')?.addEventListener('click', async () => {
        const g = Math.max(1, numOrZero(gramsInput.value));
        const n = computeFoodNutrition(food, g);
        const notes = (contentEl.querySelector('#portion-notes-input')?.value || '').trim();
        const servingLabel =
          Math.abs(g - defGrams) < 0.5 && food.servingLabel
            ? `${food.servingLabel} (${g}g)`
            : `${g}g`;

        await addMeal({
          date: selectedDate,
          mealType: sheetState.mealType,
          name: food.name,
          calories: Math.round(n.calories),
          protein: Number(n.protein.toFixed(1)),
          carbs: Number(n.carbs.toFixed(1)),
          fat: Number(n.fat.toFixed(1)),
          grams: Math.round(g),
          servingLabel,
          source: food.isCustom ? 'custom' : 'db',
          notes,
        });
        close();
        ctx.toast(`已记录「${food.name}」${Math.round(n.calories)} kcal`, 'success');
        await ctx.refreshCurrentView();
      });
    }

    function renderDbTab() {
      if (sheetState.selectedFood) {
        renderPortionPanel(sheetState.selectedFood);
        return;
      }

      const hasAllCat = FOOD_CATEGORIES.some((c) => c && c.id === 'all');
      const categories = hasAllCat
        ? FOOD_CATEGORIES
        : [{ id: 'all', label: '全部', icon: '🍽️' }, ...FOOD_CATEGORIES];
      contentEl.innerHTML = `
        <div class="search-box-wrap">
          <input type="search" id="fs-search-input" class="input search-input" value="${escapeHtml(sheetState.query)}" placeholder="搜食物名或拼音首字母（如 米饭、鸡胸肉、jxr）" autocomplete="off">
          ${sheetState.query ? '<button type="button" class="search-clear-btn" id="fs-search-clear" aria-label="清空">✕</button>' : ''}
        </div>

        <div class="cat-chips-scroll" id="fs-categories">
          ${categories
            .map(
              (c) => `<button type="button" class="chip ${sheetState.category === c.id ? 'active' : ''}" data-cat="${escapeHtml(c.id)}">${escapeHtml(c.icon || '')} ${escapeHtml(c.label)}</button>`
            )
            .join('')}
        </div>

        <div class="food-results-list" id="fs-results"></div>
      `;

      const searchInput = contentEl.querySelector('#fs-search-input');
      const resultsEl = contentEl.querySelector('#fs-results');
      const catsEl = contentEl.querySelector('#fs-categories');

      const renderResults = () => {
        const list = searchFoods(sheetState.query, sheetState.category, sheetState.customFoodsList);
        if (!list.length) {
          resultsEl.innerHTML = `
            <div class="empty-state compact-empty">
              <p>未找到匹配食物</p>
              <button type="button" class="btn btn-secondary btn-sm" id="fs-jump-manual">转到「手动快记」录入</button>
            </div>
          `;
          resultsEl.querySelector('#fs-jump-manual')?.addEventListener('click', () => {
            sheetState.activeTab = 'manual';
            tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'manual'));
            renderSheetContent();
          });
          return;
        }

        const shown = list.slice(0, 60);
        resultsEl.innerHTML = shown
          .map((food, idx) => {
            const defG = Number(food.defaultGrams) > 0 ? food.defaultGrams : 100;
            const n = computeFoodNutrition(food, defG);
            return `
              <button type="button" class="food-result-row" data-food-idx="${idx}">
                <div class="food-result-main">
                  <div class="food-result-name">
                    ${escapeHtml(food.name)}
                    ${food.isCustom ? '<span class="mini-tag mini-tag-custom">我的常用</span>' : ''}
                  </div>
                  <div class="food-result-sub tabular-nums">
                    ${escapeHtml(food.servingLabel || `${defG}g`)} · 约 ${Math.round(n.calories)} kcal（${Math.round(numOrZero(food.caloriesPer100g))} kcal/100g）
                  </div>
                </div>
                <span class="food-result-plus">＋</span>
              </button>
            `;
          })
          .join('');

        resultsEl.querySelectorAll('.food-result-row').forEach((row) => {
          row.addEventListener('click', () => {
            const food = shown[Number(row.dataset.foodIdx)];
            if (food) {
              sheetState.selectedFood = food;
              renderPortionPanel(food);
            }
          });
        });
      };

      renderResults();

      searchInput.addEventListener('input', () => {
        sheetState.query = searchInput.value;
        renderResults();
      });

      contentEl.querySelector('#fs-search-clear')?.addEventListener('click', () => {
        sheetState.query = '';
        searchInput.value = '';
        renderDbTab();
        contentEl.querySelector('#fs-search-input')?.focus();
      });

      catsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-cat]');
        if (!btn) return;
        sheetState.category = btn.dataset.cat;
        catsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        renderResults();
      });
    }

    function renderManualTab() {
      contentEl.innerHTML = `
        <form id="fs-manual-form" class="stack-sm">
          <div class="form-group">
            <label class="form-label" for="mf-name">食物名称 *</label>
            <input id="mf-name" class="input" type="text" placeholder="例如：家常炒青菜、美式咖啡" value="${escapeHtml(sheetState.query)}" required>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="mf-calories">热量 (kcal) *</label>
              <input id="mf-calories" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="10000" step="1" placeholder="250" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="mf-grams">重量 (g)</label>
              <input id="mf-grams" class="input tabular-nums" type="number" inputmode="decimal" min="1" max="5000" step="1" value="100">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="mf-serving">份量描述（可选）</label>
            <input id="mf-serving" class="input" type="text" placeholder="例如：1碗、1份、半个">
          </div>

          <div class="grid-3">
            <div class="form-group">
              <label class="form-label" for="mf-protein">蛋白质 (g)</label>
              <input id="mf-protein" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="500" step="0.1" placeholder="0">
            </div>
            <div class="form-group">
              <label class="form-label" for="mf-carbs">碳水 (g)</label>
              <input id="mf-carbs" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="1000" step="0.1" placeholder="0">
            </div>
            <div class="form-group">
              <label class="form-label" for="mf-fat">脂肪 (g)</label>
              <input id="mf-fat" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="500" step="0.1" placeholder="0">
            </div>
          </div>

          <label class="checkbox-row">
            <input type="checkbox" id="mf-save-custom">
            <span>同时保存到「我的常用食物」以便下次一键复记</span>
          </label>

          <button type="submit" class="btn btn-primary btn-block">
            <span data-role="meal-cta-label">添加到${escapeHtml(formatMealTypeLabel(sheetState.mealType))}</span>
          </button>
        </form>
      `;

      contentEl.querySelector('#fs-manual-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = (contentEl.querySelector('#mf-name').value || '').trim();
        const calories = Math.round(numOrZero(contentEl.querySelector('#mf-calories').value));
        const grams = Math.max(1, Math.round(numOrZero(contentEl.querySelector('#mf-grams').value) || 100));
        const servingLabel = (contentEl.querySelector('#mf-serving').value || '').trim() || `${grams}g`;
        const protein = Number(numOrZero(contentEl.querySelector('#mf-protein').value).toFixed(1));
        const carbs = Number(numOrZero(contentEl.querySelector('#mf-carbs').value).toFixed(1));
        const fat = Number(numOrZero(contentEl.querySelector('#mf-fat').value).toFixed(1));
        const saveToCustom = Boolean(contentEl.querySelector('#mf-save-custom').checked);

        if (!name) {
          ctx.toast('请输入食物名称', 'warn');
          return;
        }

        if (saveToCustom) {
          const scale = 100 / grams;
          await saveCustomFood({
            name,
            aliases: [],
            category: 'custom',
            caloriesPer100g: Math.round(calories * scale),
            proteinPer100g: Number((protein * scale).toFixed(1)),
            carbsPer100g: Number((carbs * scale).toFixed(1)),
            fatPer100g: Number((fat * scale).toFixed(1)),
            defaultGrams: grams,
            servingLabel,
            isCustom: true,
          });
        }

        await addMeal({
          date: selectedDate,
          mealType: sheetState.mealType,
          name,
          calories,
          protein,
          carbs,
          fat,
          grams,
          servingLabel,
          source: saveToCustom ? 'custom' : 'manual',
          notes: '',
        });

        close();
        ctx.toast(`已记录「${name}」${calories} kcal`, 'success');
        await ctx.refreshCurrentView();
      });
    }

    function renderRecentTab() {
      const hasCustom = sheetState.customFoodsList.length > 0;
      const hasRecent = recentMeals.length > 0;

      if (!hasCustom && !hasRecent) {
        contentEl.innerHTML = `
          <div class="empty-state compact-empty">
            <p>还没有常用或历史记录</p>
            <p class="text-muted">添加过食物后，这里会出现一键复记列表</p>
          </div>
        `;
        return;
      }

      contentEl.innerHTML = `
        <div class="stack-md">
          ${
            hasCustom
              ? `<div>
                   <h4 class="sheet-subheading">我的常用食物 (${sheetState.customFoodsList.length})</h4>
                   <div class="food-results-list">
                     ${sheetState.customFoodsList
                       .map((cf, idx) => {
                         const defG = Number(cf.defaultGrams) > 0 ? cf.defaultGrams : 100;
                         const n = computeFoodNutrition(cf, defG);
                         return `
                           <div class="recent-item-row">
                             <button type="button" class="recent-item-main" data-pick-custom="${idx}">
                               <div class="food-result-name">${escapeHtml(cf.name)}</div>
                               <div class="food-result-sub tabular-nums">${escapeHtml(cf.servingLabel || `${defG}g`)} · ${Math.round(n.calories)} kcal</div>
                             </button>
                             <button type="button" class="btn btn-secondary btn-sm" data-quick-custom="${idx}">＋ 记1份</button>
                             <button type="button" class="icon-delete-btn" data-del-custom="${escapeHtml(cf.id)}" aria-label="删除常用食物">✕</button>
                           </div>
                         `;
                       })
                       .join('')}
                   </div>
                 </div>`
              : ''
          }
          ${
            hasRecent
              ? `<div>
                   <h4 class="sheet-subheading">最近常吃</h4>
                   <div class="food-results-list">
                     ${recentMeals
                       .map(
                         (entry, idx) => `
                           <div class="recent-item-row">
                             <div class="recent-item-main">
                               <div class="food-result-name">${escapeHtml(entry.meal.name)}</div>
                               <div class="food-result-sub tabular-nums">
                                 ${escapeHtml(entry.meal.servingLabel || (entry.meal.grams ? `${entry.meal.grams}g` : ''))} · ${Math.round(numOrZero(entry.meal.calories))} kcal
                                 ${entry.count > 1 ? ` · 记录过 ${entry.count} 次` : ''}
                               </div>
                             </div>
                             <button type="button" class="btn btn-secondary btn-sm" data-relog="${idx}">＋ 再记</button>
                           </div>
                         `
                       )
                       .join('')}
                   </div>
                 </div>`
              : ''
          }
        </div>
      `;

      contentEl.querySelectorAll('[data-pick-custom]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cf = sheetState.customFoodsList[Number(btn.dataset.pickCustom)];
          if (cf) {
            sheetState.selectedFood = { ...cf, isCustom: true };
            renderPortionPanel(sheetState.selectedFood);
          }
        });
      });

      contentEl.querySelectorAll('[data-quick-custom]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const cf = sheetState.customFoodsList[Number(btn.dataset.quickCustom)];
          if (!cf) return;
          const defG = Number(cf.defaultGrams) > 0 ? cf.defaultGrams : 100;
          const n = computeFoodNutrition(cf, defG);
          await addMeal({
            date: selectedDate,
            mealType: sheetState.mealType,
            name: cf.name,
            calories: Math.round(n.calories),
            protein: Number(n.protein.toFixed(1)),
            carbs: Number(n.carbs.toFixed(1)),
            fat: Number(n.fat.toFixed(1)),
            grams: defG,
            servingLabel: cf.servingLabel || `${defG}g`,
            source: 'custom',
            notes: '',
          });
          close();
          ctx.toast(`已一键记录「${cf.name}」${Math.round(n.calories)} kcal`, 'success');
          await ctx.refreshCurrentView();
        });
      });

      contentEl.querySelectorAll('[data-del-custom]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.delCustom;
          await deleteCustomFood(id);
          sheetState.customFoodsList = sheetState.customFoodsList.filter((c) => c.id !== id);
          ctx.toast('已从常用食物中移除', 'info');
          renderRecentTab();
        });
      });

      contentEl.querySelectorAll('[data-relog]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const entry = recentMeals[Number(btn.dataset.relog)];
          if (!entry) return;
          const m = entry.meal;
          await addMeal({
            date: selectedDate,
            mealType: sheetState.mealType,
            name: m.name,
            calories: Math.round(numOrZero(m.calories)),
            protein: Number(numOrZero(m.protein).toFixed(1)),
            carbs: Number(numOrZero(m.carbs).toFixed(1)),
            fat: Number(numOrZero(m.fat).toFixed(1)),
            grams: Math.round(numOrZero(m.grams) || 100),
            servingLabel: m.servingLabel || '',
            source: m.source || 'manual',
            notes: m.notes || '',
          });
          close();
          ctx.toast(`已复记「${m.name}」${Math.round(numOrZero(m.calories))} kcal`, 'success');
          await ctx.refreshCurrentView();
        });
      });
    }

    function renderSheetContent() {
      if (sheetState.activeTab === 'db') renderDbTab();
      else if (sheetState.activeTab === 'manual') renderManualTab();
      else renderRecentTab();
    }

    renderSheetContent();
  });
}

function openEditMealSheet(ctx, meal) {
  const { escapeHtml, MEAL_TYPES } = ctx;
  ctx.openModal('编辑饮食记录', (bodyEl, { close }) => {
    bodyEl.innerHTML = `
      <form id="edit-meal-form" class="stack-sm">
        ${
          meal.photoDataUrl
            ? `<div class="edit-meal-photo-wrap"><img src="${escapeHtml(meal.photoDataUrl)}" alt="${escapeHtml(meal.name)}" class="edit-meal-photo"></div>`
            : ''
        }

        <div class="form-group">
          <label class="form-label" for="em-mealtype">餐别</label>
          <select id="em-mealtype" class="select">
            ${MEAL_TYPES.map(
              (mt) => `<option value="${mt.id}" ${meal.mealType === mt.id ? 'selected' : ''}>${mt.icon} ${escapeHtml(mt.label)}</option>`
            ).join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="em-name">食物名称</label>
          <input id="em-name" class="input" type="text" value="${escapeHtml(meal.name)}" required>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label" for="em-calories">热量 (kcal)</label>
            <input id="em-calories" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="10000" step="1" value="${Math.round(numOrZero(meal.calories))}" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="em-grams">重量 (g)</label>
            <input id="em-grams" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="5000" step="1" value="${Math.round(numOrZero(meal.grams))}">
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="em-serving">份量描述</label>
          <input id="em-serving" class="input" type="text" value="${escapeHtml(meal.servingLabel || '')}">
        </div>

        <div class="grid-3">
          <div class="form-group">
            <label class="form-label" for="em-protein">蛋白质 (g)</label>
            <input id="em-protein" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="500" step="0.1" value="${numOrZero(meal.protein)}">
          </div>
          <div class="form-group">
            <label class="form-label" for="em-carbs">碳水 (g)</label>
            <input id="em-carbs" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="1000" step="0.1" value="${numOrZero(meal.carbs)}">
          </div>
          <div class="form-group">
            <label class="form-label" for="em-fat">脂肪 (g)</label>
            <input id="em-fat" class="input tabular-nums" type="number" inputmode="decimal" min="0" max="500" step="0.1" value="${numOrZero(meal.fat)}">
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="em-notes">备注</label>
          <input id="em-notes" class="input" type="text" value="${escapeHtml(meal.notes || '')}" placeholder="可选备注">
        </div>

        <div class="modal-footer-actions">
          <button type="button" class="btn btn-danger" id="em-delete-btn">删除</button>
          <button type="submit" class="btn btn-primary">保存修改</button>
        </div>
      </form>
    `;

    bodyEl.querySelector('#em-delete-btn')?.addEventListener('click', async () => {
      const backupCopy = { ...meal };
      await deleteMeal(meal.id);
      close();
      await ctx.refreshCurrentView();
      ctx.toast(`已删除「${meal.name}」`, 'info', {
        label: '撤销',
        onUndo: async () => {
          await addMeal(backupCopy);
          await ctx.refreshCurrentView();
        },
      });
    });

    bodyEl.querySelector('#edit-meal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = (bodyEl.querySelector('#em-name').value || '').trim();
      if (!name) return;

      await updateMeal(meal.id, {
        mealType: bodyEl.querySelector('#em-mealtype').value,
        name,
        calories: Math.round(numOrZero(bodyEl.querySelector('#em-calories').value)),
        grams: Math.round(numOrZero(bodyEl.querySelector('#em-grams').value)),
        servingLabel: (bodyEl.querySelector('#em-serving').value || '').trim(),
        protein: Number(numOrZero(bodyEl.querySelector('#em-protein').value).toFixed(1)),
        carbs: Number(numOrZero(bodyEl.querySelector('#em-carbs').value).toFixed(1)),
        fat: Number(numOrZero(bodyEl.querySelector('#em-fat').value).toFixed(1)),
        notes: (bodyEl.querySelector('#em-notes').value || '').trim(),
      });

      close();
      ctx.toast('饮食记录已更新', 'success');
      await ctx.refreshCurrentView();
    });
  });
}

function openQuickWeightSheet(ctx) {
  const { profile, escapeHtml, formatWeight } = ctx;
  const isLb = profile.unit === 'lb';
  const todayStr = formatDateLocal();
  const displayCur = isLb
    ? kgToLb(profile.currentWeightKg || 70).toFixed(1)
    : Number(profile.currentWeightKg || 70).toFixed(1);

  ctx.openModal('快速记录今日体重', (bodyEl, { close }) => {
    bodyEl.innerHTML = `
      <form id="qw-form" class="stack-sm">
        <div class="form-group">
          <label class="form-label" for="qw-weight">体重（${isLb ? 'lb' : 'kg'}）</label>
          <input id="qw-weight" class="input tabular-nums input-lg" type="number" inputmode="decimal" min="25" max="500" step="0.1" value="${displayCur}" required>
        </div>

        <div class="form-group">
          <label class="form-label" for="qw-date">日期</label>
          <input id="qw-date" class="input" type="date" value="${escapeHtml(ctx.selectedDate || todayStr)}" required>
        </div>

        <div class="form-group">
          <label class="form-label" for="qw-note">备注（可选）</label>
          <input id="qw-note" class="input" type="text" placeholder="例如：晨起空腹、运动后">
        </div>

        <button type="submit" class="btn btn-primary btn-block">保存体重并检查热量目标</button>
      </form>
    `;

    bodyEl.querySelector('#qw-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rawVal = Number(bodyEl.querySelector('#qw-weight').value);
      const date = bodyEl.querySelector('#qw-date').value || todayStr;
      const note = (bodyEl.querySelector('#qw-note').value || '').trim();
      const weightKg = Number((isLb ? lbToKg(rawVal) : rawVal).toFixed(1));

      if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 300) {
        ctx.toast('请输入合理的体重数值', 'warn');
        return;
      }

      const prevTarget = profile.dailyCalorieTarget;
      await addOrUpdateWeight({
        date,
        weightKg,
        note,
        targetAtLog: prevTarget,
      });

      const allWeights = await getWeights();
      const latestEntry = allWeights[allWeights.length - 1];
      const latestWeightKg = latestEntry ? latestEntry.weightKg : weightKg;

      const evalRes = evaluateWeightGoalAdjustment(profile, allWeights, latestWeightKg);

      if (profile.autoAdjustCalories && !profile.manualTargetOverride && evalRes.shouldSuggest && evalRes.recommendedTarget !== prevTarget) {
        const updatedProfile = await saveProfile({
          currentWeightKg: latestWeightKg,
          dailyCalorieTarget: evalRes.recommendedTarget,
        });
        const macros = computeMacroTargets(evalRes.recommendedTarget, updatedProfile.macroSplit);
        await setDailyTarget(todayStr, {
          date: todayStr,
          targetCalories: evalRes.recommendedTarget,
          proteinG: macros.proteinG,
          carbsG: macros.carbsG,
          fatG: macros.fatG,
          weightKg: latestWeightKg,
          reason: evalRes.reason,
        });
        ctx.setProfile(updatedProfile);
        close();
        await ctx.refreshCurrentView();
        ctx.toast(
          `体重 ${formatWeight(weightKg, profile.unit)} 已记录 · 每日目标已自动校准为 ${evalRes.recommendedTarget} kcal`,
          'success',
          {
            label: '撤销校准',
            onUndo: async () => {
              const reverted = await saveProfile({ dailyCalorieTarget: prevTarget });
              const oldMacros = computeMacroTargets(prevTarget, reverted.macroSplit);
              await setDailyTarget(todayStr, {
                date: todayStr,
                targetCalories: prevTarget,
                proteinG: oldMacros.proteinG,
                carbsG: oldMacros.carbsG,
                fatG: oldMacros.fatG,
                weightKg: latestWeightKg,
              });
              ctx.setProfile(reverted);
              await ctx.refreshCurrentView();
              ctx.toast(`已恢复原目标 ${prevTarget} kcal`, 'info');
            },
          }
        );
      } else {
        const updatedProfile = await saveProfile({ currentWeightKg: latestWeightKg });
        ctx.setProfile(updatedProfile);
        close();
        await ctx.refreshCurrentView();
        if (evalRes.shouldSuggest && evalRes.recommendedTarget !== prevTarget) {
          ctx.toast(`体重已记录！建议前往「体重目标」查看热量校准建议 (${evalRes.recommendedTarget} kcal)`, 'info');
        } else {
          ctx.toast(`已记录体重 ${formatWeight(weightKg, profile.unit)}`, 'success');
        }
      }
    });
  });
}

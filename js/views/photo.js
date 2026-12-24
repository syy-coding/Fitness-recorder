import {
  addMeal,
  getCustomFoods,
  getPendingPhotos,
  addPendingPhoto,
  deletePendingPhoto,
  compressImageFile,
  getMealsByDate,
  getDailyTarget,
} from '../storage.js';
import {
  formatDateLocal,
  calculateCalorieTarget,
  summarizeDayMeals,
} from '../calculator.js';
import {
  FOOD_DB,
  searchFoods,
  computeFoodNutrition,
} from '../food-db.js';
import {
  analyzeMealPhoto,
  analyzePhotoOffline,
} from '../photo-analyzer.js';

let itemUidCounter = 1;

const photoState = {
  mealType: null,
  image: null, // { dataUrl, base64, mimeType, width, height, sizeBytes }
  analyzing: false,
  compressing: false,
  result: null,
  items: [],
  mergeAsSingle: true,
  activePendingId: null,
  showInlineSearch: false,
  searchQuery: '',
};

function numOrZero(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function makeDraftItem(raw, foodRef = null) {
  const item = {
    _uid: `pi_${itemUidCounter++}`,
    name: String(raw.name || '').trim() || '未命名食物',
    grams: Math.max(0, Math.round(numOrZero(raw.grams) || 100)),
    calories: Math.max(0, Math.round(numOrZero(raw.calories))),
    protein: Number(numOrZero(raw.protein).toFixed(1)),
    carbs: Number(numOrZero(raw.carbs).toFixed(1)),
    fat: Number(numOrZero(raw.fat).toFixed(1)),
    confidence: raw.confidence || '',
    _per100g: foodRef
      ? {
          calories: numOrZero(foodRef.caloriesPer100g),
          protein: numOrZero(foodRef.proteinPer100g),
          carbs: numOrZero(foodRef.carbsPer100g),
          fat: numOrZero(foodRef.fatPer100g),
        }
      : null,
  };
  return item;
}

function computeItemsTotals(items) {
  return items.reduce(
    (acc, it) => {
      acc.calories += numOrZero(it.calories);
      acc.protein += numOrZero(it.protein);
      acc.carbs += numOrZero(it.carbs);
      acc.fat += numOrZero(it.fat);
      acc.grams += numOrZero(it.grams);
      return acc;
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0, grams: 0 }
  );
}

function confidenceBadgeHtml(conf) {
  if (conf === 'high') return '<span class="mini-tag mini-tag-high">高置信</span>';
  if (conf === 'medium') return '<span class="mini-tag mini-tag-med">中置信</span>';
  if (conf === 'low') return '<span class="mini-tag mini-tag-low">估算</span>';
  return '';
}

function resetPhotoDraft() {
  photoState.image = null;
  photoState.analyzing = false;
  photoState.compressing = false;
  photoState.result = null;
  photoState.items = [];
  photoState.activePendingId = null;
  photoState.showInlineSearch = false;
  photoState.searchQuery = '';
}

export async function renderPhotoView(container, ctx, options = {}) {
  const { escapeHtml, profile, selectedDate, MEAL_TYPES, formatDateCN, formatMealTypeLabel, guessDefaultMealType } = ctx;

  if (options.mealType) {
    photoState.mealType = options.mealType;
  } else if (!photoState.mealType) {
    photoState.mealType = guessDefaultMealType();
  }

  const [pendingPhotos, customFoods, dayMeals, savedDayTarget] = await Promise.all([
    getPendingPhotos(),
    getCustomFoods(),
    getMealsByDate(selectedDate),
    getDailyTarget(selectedDate),
  ]);

  const todayStr = formatDateLocal();
  const calc = calculateCalorieTarget(profile);
  const targetCalories = (selectedDate !== todayStr && savedDayTarget?.targetCalories > 0)
    ? Math.round(savedDayTarget.targetCalories)
    : (Number(profile.dailyCalorieTarget) > 0 ? Math.round(profile.dailyCalorieTarget) : calc.targetCalories);
  const daySummary = summarizeDayMeals(dayMeals, targetCalories, calc.macros);

  const isOnline = navigator.onLine;
  const aiConfig = profile.aiConfig || {};
  const hasApiKey = Boolean(aiConfig.apiKey && aiConfig.apiKey.trim());
  const providerLabel =
    aiConfig.provider === 'openai_compat'
      ? (aiConfig.model || '自定义视觉模型')
      : (aiConfig.model || 'gemini-2.5-flash');

  // Build quick suggestion chips from result.suggestedFoodIds or popular defaults
  const foodById = new Map(FOOD_DB.map((f) => [f.id, f]));
  let suggestedFoods = [];
  if (photoState.result?.suggestedFoodIds?.length) {
    suggestedFoods = photoState.result.suggestedFoodIds
      .map((id) => foodById.get(id))
      .filter(Boolean);
  }
  if (suggestedFoods.length === 0) {
    suggestedFoods = FOOD_DB.slice(0, 8);
  }

  const totals = computeItemsTotals(photoState.items);

  container.innerHTML = `
    <div class="view-stack">
      <!-- Meal Type & Date Bar -->
      <section class="card photo-top-card">
        <div class="row-between">
          <span class="photo-date-tag">📅 记录至 ${escapeHtml(formatDateCN(selectedDate))}</span>
          <span class="photo-budget-hint tabular-nums">当日余 ${Math.max(0, Math.round(daySummary.remaining))} kcal</span>
        </div>
        <div class="meal-type-picker" id="photo-meal-types">
          ${MEAL_TYPES.map(
            (mt) => `<button type="button" class="chip ${photoState.mealType === mt.id ? 'active' : ''}" data-mt="${mt.id}">${mt.icon} ${escapeHtml(mt.label)}</button>`
          ).join('')}
        </div>
      </section>

      <!-- Transparent Mode Banner -->
      ${
        isOnline && hasApiKey
          ? `<div class="mode-banner mode-banner-ai">
               <div class="mode-banner-text">
                 <strong>✨ 已连接免费 AI 视觉模型（${escapeHtml(providerLabel)}）</strong>
                 <span>拍照或选图后点击「开始分析」，由你本机直连 AI 服务商估算热量。</span>
               </div>
               <button type="button" class="btn btn-ghost btn-sm" id="photo-goto-ai-cfg">配置</button>
             </div>`
          : `<div class="mode-banner mode-banner-offline">
               <div class="mode-banner-text">
                 <strong>${isOnline ? '📱 当前使用离线模式（未配置 AI Key）' : '✈️ 当前处于离线模式'}</strong>
                 <span>支持离线画面参考 + 快速组件拼配，也可在「数据设置」填入免费的 Google Gemini API Key 开启 AI 自动识图（0元服务器成本）。</span>
               </div>
               <button type="button" class="btn btn-secondary btn-sm" id="photo-goto-ai-cfg">配置免费 AI</button>
             </div>`
      }

      <!-- Camera / Upload Card -->
      <section class="card photo-capture-card">
        <input type="file" id="photo-camera-input" class="hidden" accept="image/*" capture="environment">
        <input type="file" id="photo-gallery-input" class="hidden" accept="image/*">

        ${
          !photoState.image
            ? `<div class="photo-dropzone">
                 <div class="photo-dropzone-icon" aria-hidden="true">📸</div>
                 <h2 class="photo-dropzone-title">拍下这一餐，快速估算卡路里</h2>
                 <p class="photo-dropzone-desc">支持现场拍照或从 iPhone 相册选图，照片自动本地压缩保存</p>
                 <div class="photo-capture-btns">
                   <button type="button" class="btn btn-primary" id="btn-open-camera" ${photoState.compressing ? 'disabled' : ''}>
                     📷 拍照分析
                   </button>
                   <button type="button" class="btn btn-secondary" id="btn-open-gallery" ${photoState.compressing ? 'disabled' : ''}>
                     🖼️ 从相册选择
                   </button>
                 </div>
                 ${photoState.compressing ? '<p class="photo-loading-hint">正在本地压缩照片…</p>' : ''}
               </div>`
            : `<div class="photo-preview-stage">
                 <div class="photo-preview-frame">
                   <img src="${escapeHtml(photoState.image.dataUrl)}" alt="待分析餐食照片" class="photo-preview-img">
                   <span class="photo-size-pill tabular-nums">
                     已本地压缩至 ${Math.max(1, Math.round(photoState.image.sizeBytes / 1024))} KB · 可安全离线保存
                   </span>
                 </div>

                 <div class="photo-retake-row">
                   <button type="button" class="btn btn-ghost btn-sm" id="btn-open-camera">📷 重拍</button>
                   <button type="button" class="btn btn-ghost btn-sm" id="btn-open-gallery">🖼️ 换图</button>
                   <button type="button" class="btn btn-ghost btn-sm text-danger" id="btn-clear-photo">清空</button>
                 </div>

                 ${
                   photoState.analyzing
                     ? `<div class="analyzing-box">
                          <div class="analyzing-spinner" aria-hidden="true"></div>
                          <div>
                            <strong>${isOnline && hasApiKey ? '正在调用 AI 视觉识别食物成分…' : '正在本地分析照片画面参考…'}</strong>
                            <p class="text-muted">估算克重、热量与宏量营养素，请稍候</p>
                          </div>
                        </div>`
                     : `<div class="photo-action-stack">
                          <button type="button" class="btn btn-primary btn-block" id="btn-run-analyze">
                            🔍 ${isOnline && hasApiKey ? '开始 AI 识别食物成分' : '开始离线画面参考与拼配'}
                          </button>
                          <div class="grid-2">
                            <button type="button" class="btn btn-secondary btn-sm" id="btn-save-pending">
                              📥 暂存待联网分析
                            </button>
                            <button type="button" class="btn btn-secondary btn-sm" id="btn-manual-compose">
                              🧩 直接手动拼配
                            </button>
                          </div>
                        </div>`
                 }
               </div>`
        }
      </section>

      <!-- Analysis Result & Editable Food Composer -->
      ${
        photoState.image && (photoState.result || photoState.items.length > 0)
          ? `<section class="card photo-result-card" id="photo-result-section">
               <div class="card-header">
                 <div>
                   <h2 class="card-title">识别与成分清单</h2>
                   <span class="card-sub-hint">所有项目均可直接修改克重与营养数值</span>
                 </div>
                 ${
                   photoState.result?.mode === 'ai'
                     ? '<span class="badge badge-success">✨ AI 视觉识别</span>'
                     : '<span class="badge badge-warn">📱 离线画面参考</span>'
                 }
               </div>

               ${
                 photoState.result?.errorFallbackReason
                   ? `<div class="fallback-alert">
                        <div class="fallback-alert-text">
                          <strong>AI 识别未完成，已自动切换为离线拼配</strong>
                          <p>${escapeHtml(photoState.result.errorFallbackReason)}</p>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-fallback-queue">📥 暂存队列稍后重试</button>
                      </div>`
                   : ''
               }

               ${
                 photoState.result?.summary
                   ? `<div class="analysis-summary-box">
                        <p class="analysis-summary-text">${escapeHtml(photoState.result.summary)}</p>
                        ${photoState.result.tips ? `<p class="analysis-tips-text">💡 ${escapeHtml(photoState.result.tips)}</p>` : ''}
                        ${
                          photoState.result.visualCues?.length
                            ? `<div class="visual-cues-row">
                                 ${photoState.result.visualCues
                                   .map((cue) => `<span class="cue-pill">${escapeHtml(cue)}</span>`)
                                   .join('')}
                               </div>`
                            : ''
                        }
                      </div>`
                   : ''
               }

               <!-- Editable Items -->
               <div class="detected-items-list" id="photo-items-list">
                 ${
                   photoState.items.length === 0
                     ? `<div class="empty-state compact-empty">
                          <p>还没有食物成分条目</p>
                          <p class="text-muted">点下方推荐食物快捷拼配，或搜索 130+ 离线食物库添加</p>
                        </div>`
                     : photoState.items
                         .map(
                           (it, idx) => `
                             <div class="detected-item-card" data-item-uid="${escapeHtml(it._uid)}">
                               <div class="detected-item-top">
                                 <input type="text" class="input detected-name-input" data-field="name" data-idx="${idx}" value="${escapeHtml(it.name)}" aria-label="食物名称">
                                 ${confidenceBadgeHtml(it.confidence)}
                                 <button type="button" class="icon-delete-btn" data-remove-item="${idx}" aria-label="移除该项">✕</button>
                               </div>
                               <div class="detected-metrics-grid">
                                 <label class="metric-field">
                                   <span>克重 g</span>
                                   <input type="number" inputmode="decimal" min="0" step="1" class="input input-compact tabular-nums" data-field="grams" data-idx="${idx}" value="${it.grams}">
                                 </label>
                                 <label class="metric-field">
                                   <span>热量 kcal</span>
                                   <input type="number" inputmode="decimal" min="0" step="1" class="input input-compact tabular-nums" data-field="calories" data-idx="${idx}" value="${it.calories}">
                                 </label>
                                 <label class="metric-field">
                                   <span>蛋白 g</span>
                                   <input type="number" inputmode="decimal" min="0" step="0.1" class="input input-compact tabular-nums" data-field="protein" data-idx="${idx}" value="${it.protein}">
                                 </label>
                                 <label class="metric-field">
                                   <span>碳水 g</span>
                                   <input type="number" inputmode="decimal" min="0" step="0.1" class="input input-compact tabular-nums" data-field="carbs" data-idx="${idx}" value="${it.carbs}">
                                 </label>
                                 <label class="metric-field">
                                   <span>脂肪 g</span>
                                   <input type="number" inputmode="decimal" min="0" step="0.1" class="input input-compact tabular-nums" data-field="fat" data-idx="${idx}" value="${it.fat}">
                                 </label>
                               </div>
                             </div>
                           `
                         )
                         .join('')
                 }
               </div>

               <!-- Suggested Foods Quick Chips -->
               <div class="quick-suggest-block">
                 <div class="row-between">
                   <span class="form-label">一键补充常见食物（离线食物库）</span>
                 </div>
                 <div class="suggest-chips-wrap" id="photo-suggest-chips">
                   ${suggestedFoods
                     .map((f) => {
                       const g = Number(f.defaultGrams) > 0 ? f.defaultGrams : 100;
                       return `<button type="button" class="chip" data-add-food-id="${escapeHtml(f.id)}">＋ ${escapeHtml(f.name)} (${g}g)</button>`;
                     })
                     .join('')}
                 </div>
               </div>

               <!-- Inline Offline Search & Add Custom Blank Item -->
               <div class="photo-add-controls">
                 <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-inline-search">
                   ${photoState.showInlineSearch ? '收起食物库搜索' : '🔎 搜索食物库补充成分'}
                 </button>
                 <button type="button" class="btn btn-ghost btn-sm" id="btn-add-blank-item">
                   ＋ 手动加一项
                 </button>
               </div>

               ${
                 photoState.showInlineSearch
                   ? `<div class="inline-food-picker" id="photo-inline-picker">
                        <input type="search" id="photo-inline-search-input" class="input" value="${escapeHtml(photoState.searchQuery)}" placeholder="搜索 130+ 离线食物（如 米饭、牛肉、西兰花、mlt）">
                        <div class="inline-search-results" id="photo-inline-results"></div>
                      </div>`
                   : ''
               }

               <div class="divider"></div>

               ${
                 photoState.items.length > 1
                   ? `<label class="checkbox-row">
                        <input type="checkbox" id="photo-merge-checkbox" ${photoState.mergeAsSingle ? 'checked' : ''}>
                        <span>合并为 1 条餐食记录保存（推荐，详情写入备注更省空间）</span>
                      </label>`
                   : ''
               }

               <!-- Live Totals Footer -->
               <div class="photo-totals-footer" id="photo-totals-bar">
                 <div class="row-between">
                   <span class="photo-totals-label">本餐合计</span>
                   <strong class="photo-totals-kcal tabular-nums" id="photo-total-kcal">${Math.round(totals.calories)} <small>kcal</small></strong>
                 </div>
                 <div class="photo-totals-macros tabular-nums" id="photo-total-macros">
                   <span>蛋白 ${totals.protein.toFixed(1)}g</span>
                   <span>·</span>
                   <span>碳水 ${totals.carbs.toFixed(1)}g</span>
                   <span>·</span>
                   <span>脂肪 ${totals.fat.toFixed(1)}g</span>
                 </div>
               </div>

               <button type="button" class="btn btn-primary btn-block" id="btn-save-photo-meal" ${photoState.items.length === 0 ? 'disabled' : ''}>
                 ✅ 保存到${escapeHtml(formatMealTypeLabel(photoState.mealType))}（附带照片）
               </button>
             </section>`
          : ''
      }

      <!-- Offline Pending Queue Card -->
      ${
        pendingPhotos.length > 0
          ? `<section class="card pending-queue-card">
               <div class="card-header">
                 <div>
                   <h2 class="card-title">离线待分析队列 (${pendingPhotos.length})</h2>
                   <span class="card-sub-hint">无网时先拍照暂存，联网后一键补做 AI 识别</span>
                 </div>
               </div>
               <div class="pending-list">
                 ${pendingPhotos
                   .map(
                     (pq) => `
                       <div class="pending-row" data-pending-id="${escapeHtml(pq.id)}">
                         <img src="${escapeHtml(pq.dataUrl || pq.photoDataUrl || '')}" alt="待分析餐食" class="pending-thumb">
                         <div class="pending-info">
                           <div class="pending-title">${escapeHtml(formatDateCN(pq.date))} · ${escapeHtml(formatMealTypeLabel(pq.mealType))}</div>
                           <div class="pending-sub tabular-nums">
                             ${pq.sizeBytes ? `${Math.max(1, Math.round(pq.sizeBytes / 1024))} KB` : '已本地缓存'}
                           </div>
                           <div class="pending-actions">
                             <button type="button" class="btn btn-primary btn-sm" data-pending-ai="${escapeHtml(pq.id)}">✨ 联网 AI 分析</button>
                             <button type="button" class="btn btn-secondary btn-sm" data-pending-offline="${escapeHtml(pq.id)}">离线拼配</button>
                             <button type="button" class="btn btn-ghost btn-sm text-danger" data-pending-del="${escapeHtml(pq.id)}">删除</button>
                           </div>
                         </div>
                       </div>
                     `
                   )
                   .join('')}
               </div>
             </section>`
          : ''
      }
    </div>
  `;

  // Helper to update live totals DOM without full re-render (preserves focus while typing!)
  const syncLiveTotalsDom = () => {
    const t = computeItemsTotals(photoState.items);
    const kcalEl = container.querySelector('#photo-total-kcal');
    const macrosEl = container.querySelector('#photo-total-macros');
    const saveBtn = container.querySelector('#btn-save-photo-meal');
    if (kcalEl) kcalEl.innerHTML = `${Math.round(t.calories)} <small>kcal</small>`;
    if (macrosEl) {
      macrosEl.innerHTML = `<span>蛋白 ${t.protein.toFixed(1)}g</span><span>·</span><span>碳水 ${t.carbs.toFixed(1)}g</span><span>·</span><span>脂肪 ${t.fat.toFixed(1)}g</span>`;
    }
    if (saveBtn) saveBtn.disabled = photoState.items.length === 0;
  };

  // Meal type switcher
  container.querySelector('#photo-meal-types')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mt]');
    if (!btn) return;
    photoState.mealType = btn.dataset.mt;
    container.querySelectorAll('#photo-meal-types button').forEach((b) => b.classList.toggle('active', b === btn));
    const saveBtn = container.querySelector('#btn-save-photo-meal');
    if (saveBtn) {
      saveBtn.textContent = `✅ 保存到${formatMealTypeLabel(photoState.mealType)}（附带照片）`;
    }
  });

  // Jump to AI settings
  container.querySelector('#photo-goto-ai-cfg')?.addEventListener('click', () => {
    ctx.navigateTo('settings', { focusAi: true });
  });

  // File input triggers
  const cameraInput = container.querySelector('#photo-camera-input');
  const galleryInput = container.querySelector('#photo-gallery-input');

  container.querySelectorAll('#btn-open-camera').forEach((btn) => {
    btn.addEventListener('click', () => cameraInput?.click());
  });
  container.querySelectorAll('#btn-open-gallery').forEach((btn) => {
    btn.addEventListener('click', () => galleryInput?.click());
  });

  const handleSelectedFile = async (file) => {
    if (!file) return;
    photoState.compressing = true;
    await renderPhotoView(container, ctx);
    try {
      const compressed = await compressImageFile(file, 800, 0.72);
      photoState.image = compressed;
      photoState.result = null;
      photoState.items = [];
      photoState.activePendingId = null;
      photoState.compressing = false;
      ctx.toast(`照片已本地压缩至 ${Math.max(1, Math.round(compressed.sizeBytes / 1024))} KB`, 'success');
      await renderPhotoView(container, ctx);
    } catch (err) {
      photoState.compressing = false;
      ctx.toast(`照片处理失败：${err?.message || '请重试'}`, 'danger');
      await renderPhotoView(container, ctx);
    }
  };

  cameraInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    handleSelectedFile(file);
  });
  galleryInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    handleSelectedFile(file);
  });

  container.querySelector('#btn-clear-photo')?.addEventListener('click', () => {
    resetPhotoDraft();
    renderPhotoView(container, ctx);
  });

  // Run Analysis (AI or Offline fallback)
  const runAnalysis = async (forceOffline = false) => {
    if (!photoState.image || photoState.analyzing) return;
    photoState.analyzing = true;
    await renderPhotoView(container, ctx);

    try {
      const res = forceOffline
        ? await analyzePhotoOffline(photoState.image.dataUrl)
        : await analyzeMealPhoto(photoState.image, profile.aiConfig || {});

      photoState.result = res;
      photoState.items = Array.isArray(res.items) ? res.items.map((it) => makeDraftItem(it)) : [];
      if (res.mode === 'ai' && photoState.items.length > 0) {
        ctx.toast(`AI 已识别 ${photoState.items.length} 种食物，共约 ${Math.round(res.totalCalories)} kcal`, 'success');
      } else if (res.errorFallbackReason) {
        ctx.toast('AI 调用失败，已切换到离线拼配模式', 'warn');
      } else {
        ctx.toast('已完成离线画面参考，点击下方食物即可快速拼配', 'info');
      }
    } catch (err) {
      ctx.toast(`分析失败：${err?.message || '请稍后重试'}`, 'danger');
    } finally {
      photoState.analyzing = false;
      await renderPhotoView(container, ctx);
      container.querySelector('#photo-result-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  container.querySelector('#btn-run-analyze')?.addEventListener('click', () => runAnalysis(false));

  container.querySelector('#btn-manual-compose')?.addEventListener('click', async () => {
    if (!photoState.result) {
      await runAnalysis(true);
    } else {
      photoState.showInlineSearch = true;
      await renderPhotoView(container, ctx);
    }
  });

  // Save current photo to offline pending queue
  const saveCurrentToPending = async () => {
    if (!photoState.image) return;
    await addPendingPhoto({
      date: selectedDate,
      mealType: photoState.mealType,
      dataUrl: photoState.image.dataUrl,
      photoDataUrl: photoState.image.dataUrl,
      base64: photoState.image.base64,
      mimeType: photoState.image.mimeType,
      width: photoState.image.width,
      height: photoState.image.height,
      sizeBytes: photoState.image.sizeBytes,
      createdAt: new Date().toISOString(),
    });
    resetPhotoDraft();
    ctx.toast('已暂存至离线待分析队列，联网后随时一键识别', 'success');
    await renderPhotoView(container, ctx);
  };

  container.querySelector('#btn-save-pending')?.addEventListener('click', saveCurrentToPending);
  container.querySelector('#btn-fallback-queue')?.addEventListener('click', saveCurrentToPending);

  // Editable item inputs (live update without losing focus!)
  const itemsListEl = container.querySelector('#photo-items-list');
  itemsListEl?.addEventListener('input', (e) => {
    const input = e.target.closest('input[data-field]');
    if (!input) return;
    const idx = Number(input.dataset.idx);
    const field = input.dataset.field;
    const item = photoState.items[idx];
    if (!item) return;

    if (field === 'name') {
      item.name = input.value;
    } else {
      const val = numOrZero(input.value);
      if (field === 'grams' && item._per100g) {
        item.grams = Math.round(val);
        const factor = val / 100;
        item.calories = Math.round(item._per100g.calories * factor);
        item.protein = Number((item._per100g.protein * factor).toFixed(1));
        item.carbs = Number((item._per100g.carbs * factor).toFixed(1));
        item.fat = Number((item._per100g.fat * factor).toFixed(1));

        const card = input.closest('.detected-item-card');
        if (card) {
          const setVal = (f, v) => {
            const el = card.querySelector(`input[data-field="${f}"]`);
            if (el) el.value = v;
          };
          setVal('calories', item.calories);
          setVal('protein', item.protein);
          setVal('carbs', item.carbs);
          setVal('fat', item.fat);
        }
      } else {
        item[field] = field === 'grams' || field === 'calories' ? Math.round(val) : Number(val.toFixed(1));
        if (field !== 'grams') {
          // User manually overrode nutrition, detach auto-scaling
          item._per100g = null;
        }
      }
      syncLiveTotalsDom();
    }
  });

  itemsListEl?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-remove-item]');
    if (!delBtn) return;
    const idx = Number(delBtn.dataset.removeItem);
    photoState.items.splice(idx, 1);
    renderPhotoView(container, ctx);
  });

  // Add from suggested food chips
  container.querySelector('#photo-suggest-chips')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-add-food-id]');
    if (!btn) return;
    const food = foodById.get(btn.dataset.addFoodId);
    if (!food) return;
    const g = Number(food.defaultGrams) > 0 ? food.defaultGrams : 100;
    const n = computeFoodNutrition(food, g);
    photoState.items.push(
      makeDraftItem(
        {
          name: food.name,
          grams: g,
          calories: n.calories,
          protein: n.protein,
          carbs: n.carbs,
          fat: n.fat,
        },
        food
      )
    );
    ctx.toast(`已添加「${food.name}」`, 'info');
    renderPhotoView(container, ctx);
  });

  // Toggle inline offline search & add blank item
  container.querySelector('#btn-toggle-inline-search')?.addEventListener('click', () => {
    photoState.showInlineSearch = !photoState.showInlineSearch;
    renderPhotoView(container, ctx);
  });

  container.querySelector('#btn-add-blank-item')?.addEventListener('click', () => {
    photoState.items.push(
      makeDraftItem({
        name: '自定义食材',
        grams: 100,
        calories: 150,
        protein: 5,
        carbs: 20,
        fat: 5,
      })
    );
    renderPhotoView(container, ctx);
  });

  // Inline search logic
  const inlineSearchInput = container.querySelector('#photo-inline-search-input');
  const inlineResultsEl = container.querySelector('#photo-inline-results');
  if (inlineSearchInput && inlineResultsEl) {
    const renderInlineResults = () => {
      const matches = searchFoods(photoState.searchQuery, 'all', customFoods).slice(0, 20);
      if (!matches.length) {
        inlineResultsEl.innerHTML = '<div class="text-muted inline-empty">无匹配食物，可点击「手动加一项」</div>';
        return;
      }
      inlineResultsEl.innerHTML = matches
        .map((f, idx) => {
          const g = Number(f.defaultGrams) > 0 ? f.defaultGrams : 100;
          const n = computeFoodNutrition(f, g);
          return `
            <button type="button" class="inline-search-row" data-inline-idx="${idx}">
              <span>${escapeHtml(f.name)} <small class="text-muted">(${escapeHtml(f.servingLabel || `${g}g`)})</small></span>
              <strong class="tabular-nums">${Math.round(n.calories)} kcal ＋</strong>
            </button>
          `;
        })
        .join('');

      inlineResultsEl.querySelectorAll('[data-inline-idx]').forEach((row) => {
        row.addEventListener('click', () => {
          const f = matches[Number(row.dataset.inlineIdx)];
          if (!f) return;
          const g = Number(f.defaultGrams) > 0 ? f.defaultGrams : 100;
          const n = computeFoodNutrition(f, g);
          photoState.items.push(
            makeDraftItem(
              {
                name: f.name,
                grams: g,
                calories: n.calories,
                protein: n.protein,
                carbs: n.carbs,
                fat: n.fat,
              },
              f
            )
          );
          photoState.searchQuery = '';
          renderPhotoView(container, ctx);
        });
      });
    };

    renderInlineResults();
    inlineSearchInput.addEventListener('input', () => {
      photoState.searchQuery = inlineSearchInput.value;
      renderInlineResults();
    });
  }

  // Merge checkbox
  container.querySelector('#photo-merge-checkbox')?.addEventListener('change', (e) => {
    photoState.mergeAsSingle = e.target.checked;
  });

  // Save Meal(s) with Photo
  container.querySelector('#btn-save-photo-meal')?.addEventListener('click', async () => {
    const validItems = photoState.items.filter((it) => (it.name || '').trim().length > 0);
    if (!validItems.length) {
      ctx.toast('请至少添加一项食物成分', 'warn');
      return;
    }

    const source = photoState.result?.mode === 'ai' ? 'photo_ai' : 'photo_offline';
    const photoDataUrl = photoState.image?.dataUrl || null;

    if (validItems.length === 1 || photoState.mergeAsSingle) {
      const t = computeItemsTotals(validItems);
      const combinedName =
        validItems.length === 1
          ? validItems[0].name.trim()
          : validItems.map((i) => i.name.trim()).slice(0, 3).join(' + ') + (validItems.length > 3 ? ` 等${validItems.length}项` : '');
      const notes =
        validItems.length > 1
          ? validItems.map((i) => `${i.name.trim()} ${i.grams}g (${i.calories}kcal)`).join('；')
          : (photoState.result?.summary || '');

      await addMeal({
        date: selectedDate,
        mealType: photoState.mealType,
        name: combinedName,
        calories: Math.round(t.calories),
        protein: Number(t.protein.toFixed(1)),
        carbs: Number(t.carbs.toFixed(1)),
        fat: Number(t.fat.toFixed(1)),
        grams: Math.round(t.grams),
        servingLabel: validItems.length === 1 ? `${validItems[0].grams}g` : `整餐拼配 (${Math.round(t.grams)}g)`,
        photoDataUrl,
        source,
        notes,
      });
    } else {
      for (let i = 0; i < validItems.length; i++) {
        const it = validItems[i];
        await addMeal({
          date: selectedDate,
          mealType: photoState.mealType,
          name: it.name.trim(),
          calories: Math.round(numOrZero(it.calories)),
          protein: Number(numOrZero(it.protein).toFixed(1)),
          carbs: Number(numOrZero(it.carbs).toFixed(1)),
          fat: Number(numOrZero(it.fat).toFixed(1)),
          grams: Math.round(numOrZero(it.grams)),
          servingLabel: `${Math.round(numOrZero(it.grams))}g`,
          photoDataUrl: i === 0 ? photoDataUrl : null,
          source,
          notes: '',
        });
      }
    }

    if (photoState.activePendingId) {
      await deletePendingPhoto(photoState.activePendingId);
    }

    const totalSavedKcal = Math.round(computeItemsTotals(validItems).calories);
    resetPhotoDraft();
    ctx.toast(`已保存到${formatMealTypeLabel(photoState.mealType)}（共 ${totalSavedKcal} kcal，含餐食照片）`, 'success');
    await ctx.navigateTo('today');
  });

  // Pending Queue Handlers
  const pendingById = new Map(pendingPhotos.map((p) => [p.id, p]));

  const loadPendingIntoWorkspace = (pq) => {
    const imgUrl = pq.dataUrl || pq.photoDataUrl || '';
    const base64 = pq.base64 || (imgUrl ? imgUrl.split(',')[1] || '' : '');
    photoState.image = {
      dataUrl: imgUrl,
      base64,
      mimeType: pq.mimeType || 'image/jpeg',
      width: pq.width || 800,
      height: pq.height || 600,
      sizeBytes: pq.sizeBytes || Math.round(base64.length * 0.75),
    };
    photoState.mealType = pq.mealType || photoState.mealType;
    photoState.result = null;
    photoState.items = [];
    photoState.activePendingId = pq.id;
    if (pq.date) {
      ctx.state.selectedDate = pq.date;
    }
  };

  container.querySelectorAll('[data-pending-ai]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pq = pendingById.get(btn.dataset.pendingAi);
      if (!pq) return;
      if (!navigator.onLine) {
        ctx.toast('当前仍处于离线状态，请联网后重试或先用「离线拼配」', 'warn');
        return;
      }
      if (!hasApiKey) {
        ctx.toast('尚未填写免费 AI API Key，请先在「数据设置」配置', 'warn');
        ctx.navigateTo('settings', { focusAi: true });
        return;
      }
      loadPendingIntoWorkspace(pq);
      await runAnalysis(false);
    });
  });

  container.querySelectorAll('[data-pending-offline]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pq = pendingById.get(btn.dataset.pendingOffline);
      if (!pq) return;
      loadPendingIntoWorkspace(pq);
      await runAnalysis(true);
    });
  });

  container.querySelectorAll('[data-pending-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.pendingDel;
      await deletePendingPhoto(id);
      if (photoState.activePendingId === id) {
        photoState.activePendingId = null;
      }
      ctx.toast('已从待分析队列移除', 'info');
      await renderPhotoView(container, ctx);
    });
  });
}

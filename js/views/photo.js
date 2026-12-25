import {
  addMeal,
  getCustomFoods,
  getPendingPhotos,
  addPendingPhoto,
  deletePendingPhoto,
  compressImageFile,
  getMealsByDate,
  getDailyTarget,
  saveProfile,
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
  listAvailableModels,
  refineMealAnalysisWithChat,
  refineItemsLocally,
  AI_PROVIDER_PRESETS,
  OFFLINE_MEAL_PRESETS,
  buildOfflinePresetItems,
} from '../photo-analyzer.js';

let itemUidCounter = 1;

const PORTION_OPTIONS = [
  { val: 0.7, label: '小份 0.7×' },
  { val: 1, label: '标准 1×' },
  { val: 1.35, label: '大份 1.35×' },
];

const OIL_OPTIONS = [
  { val: 'light', label: '清淡少油' },
  { val: 'normal', label: '家常适中' },
  { val: 'heavy', label: '重油重酱' },
];

const CHAT_QUICK_CORRECTIONS = [
  '只吃了一半',
  '少油/水煮做法',
  '外卖重油加酱',
  '饮料是无糖的',
  '份量偏小',
  '没喝汤',
];

const photoState = {
  mealType: null,
  image: null, // { dataUrl, base64, mimeType, width, height, sizeBytes }
  analyzing: false,
  compressing: false,
  fetchingModels: false,
  showModelSwitcher: false,
  result: null,
  items: [],
  mergeAsSingle: true,
  activePendingId: null,
  showInlineSearch: false,
  searchQuery: '',
  // Offline instant estimator state
  offlinePresetId: 'rice_box',
  portionMultiplier: 1,
  oilLevel: 'normal',
  // Inline Free AI quick-setup state
  showQuickAiSetup: false,
  quickAiPresetId: '',
  quickAiKeyDraft: '',
  // Conversational calorie correction state
  chatHistory: [], // { role: 'user'|'assistant', text, deltaKcal?, prevKcal?, newKcal?, mode?, isError?, ts }
  chatDraft: '',
  chatLoading: false,
  itemSnapshots: [], // stack of previous items arrays for 1-tap undo
};

function makeModelsScopeKey(provider, baseUrl = '') {
  if (provider !== 'openai_compat') return 'gemini';
  return `openai_compat:${String(baseUrl || '').trim().replace(/\/+$/, '').toLowerCase()}`;
}

function numOrZero(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function makeDraftItem(raw, foodRef = null) {
  return {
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
}

function cloneItemsSnapshot(items) {
  return items.map((it) => ({
    ...it,
    _per100g: it._per100g ? { ...it._per100g } : null,
  }));
}

function toPlainItems(items) {
  return items.map((it) => ({
    name: String(it.name || '').trim() || '未命名食物',
    grams: Math.max(0, Math.round(numOrZero(it.grams))),
    calories: Math.max(0, Math.round(numOrZero(it.calories))),
    protein: Number(numOrZero(it.protein).toFixed(1)),
    carbs: Number(numOrZero(it.carbs).toFixed(1)),
    fat: Number(numOrZero(it.fat).toFixed(1)),
    confidence: it.confidence || 'medium',
  }));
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

function detectAiPresetId(aiConfig = {}) {
  const presets = Array.isArray(AI_PROVIDER_PRESETS) ? AI_PROVIDER_PRESETS : [];
  if (!presets.length) return 'gemini';
  const provider = aiConfig.provider || 'gemini';
  const baseUrl = String(aiConfig.baseUrl || '').trim().replace(/\/+$/, '');
  if (provider === 'gemini') {
    return presets.find((p) => p.id === 'gemini')?.id || presets[0].id;
  }
  const byUrl = presets.find((p) => p.baseUrl && p.baseUrl.replace(/\/+$/, '') === baseUrl);
  return byUrl ? byUrl.id : presets[0].id;
}

function getPresetById(presetId) {
  const presets = Array.isArray(AI_PROVIDER_PRESETS) ? AI_PROVIDER_PRESETS : [];
  return presets.find((p) => p.id === presetId) || presets[0] || {
    id: 'gemini',
    label: 'Google Gemini（免费额度）',
    shortLabel: 'Gemini 免费',
    regionHint: '海外直连 · 推荐',
    provider: 'gemini',
    baseUrl: '',
    model: 'gemini-2.5-flash',
    keyPlaceholder: '粘贴 AIza... 开头的免费 Gemini Key',
    keyUrl: 'https://aistudio.google.com/apikey',
    guideTitle: 'Google AI Studio 免费申请',
  };
}

function resetChatState() {
  photoState.chatHistory = [];
  photoState.chatDraft = '';
  photoState.chatLoading = false;
  photoState.itemSnapshots = [];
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
  photoState.portionMultiplier = 1;
  photoState.oilLevel = 'normal';
  resetChatState();
}

async function persistAiDiscoveryUpdates(ctx, liveAiConfig, res) {
  if (!res || typeof res !== 'object') return false;
  const hasNewModel = Boolean(res.resolvedModel && res.resolvedModel !== liveAiConfig.model);
  const hasNewList = Array.isArray(res.availableModels) && res.availableModels.length > 0;
  if (!hasNewModel && !hasNewList) return false;

  const scope = makeModelsScopeKey(liveAiConfig.provider || 'gemini', liveAiConfig.baseUrl || '');
  const nextAiConfig = {
    ...liveAiConfig,
    ...(res.resolvedModel ? { model: res.resolvedModel } : {}),
    ...(hasNewList
      ? {
          availableModels: res.availableModels,
          modelsScope: scope,
          modelsFetchedAt: new Date().toISOString(),
        }
      : {}),
  };
  const updatedProfile = await saveProfile({ aiConfig: nextAiConfig });
  ctx.setProfile(updatedProfile);
  return true;
}

export async function renderPhotoView(container, ctx, options = {}) {
  const { escapeHtml, profile, selectedDate, MEAL_TYPES, formatDateCN, formatMealTypeLabel, guessDefaultMealType } = ctx;

  if (options.mealType) {
    photoState.mealType = options.mealType;
  } else if (!photoState.mealType) {
    photoState.mealType = guessDefaultMealType();
  }

  if (!photoState.quickAiPresetId) {
    photoState.quickAiPresetId = detectAiPresetId(profile.aiConfig);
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
  const activeProvider = aiConfig.provider || 'gemini';
  const activeScope = makeModelsScopeKey(activeProvider, aiConfig.baseUrl || '');
  const activeModel = aiConfig.model || (activeProvider === 'gemini' ? 'gemini-2.5-flash' : 'glm-4v-flash');
  const matchingAvailableModels = (
    Array.isArray(aiConfig.availableModels) &&
    aiConfig.availableModels.length > 0 &&
    (!aiConfig.modelsScope || aiConfig.modelsScope === activeScope)
  )
    ? aiConfig.availableModels
    : [];

  const matchedCfgPreset = AI_PROVIDER_PRESETS.find(
    (p) =>
      p.provider === activeProvider &&
      (!p.baseUrl || p.baseUrl.replace(/\/+$/, '') === String(aiConfig.baseUrl || '').trim().replace(/\/+$/, ''))
  );
  const providerShortName = matchedCfgPreset ? matchedCfgPreset.shortLabel : (activeProvider === 'gemini' ? 'Gemini' : '自定义 AI');

  const activeQuickPreset = getPresetById(photoState.quickAiPresetId);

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
  const isBusy = photoState.compressing || photoState.analyzing || photoState.chatLoading;
  const isAiErrorResult = photoState.result?.mode === 'ai_error';
  const isOfflineResult = photoState.result?.mode === 'offline';
  const isAiSuccessResult = photoState.result?.mode === 'ai';
  const showNormalResultCard = Boolean(
    photoState.image && !photoState.analyzing && !isAiErrorResult && (photoState.result || photoState.items.length > 0)
  );
  const showAiErrorCard = Boolean(photoState.image && !photoState.analyzing && isAiErrorResult);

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

      <!-- Transparent Mode Banner + Live Model Refresh / Switcher -->
      ${
        hasApiKey
          ? `<div class="mode-banner mode-banner-ai mode-banner-col">
               <div class="mode-banner-top-row">
                 <div class="mode-banner-text">
                   <strong>✨ AI 视觉估卡（${escapeHtml(providerShortName)}）${!isOnline ? ' · 离线' : ''}</strong>
                   <span>当前模型：<code class="inline-model-code">${escapeHtml(activeModel)}</code></span>
                 </div>
                 <div class="mode-banner-actions">
                   <button type="button" class="btn btn-secondary btn-sm" id="btn-photo-refresh-models" ${photoState.fetchingModels ? 'disabled' : ''}>
                     ${photoState.fetchingModels ? '更新中…' : '🔄 更新模型'}
                   </button>
                   <button type="button" class="btn btn-ghost btn-sm" id="photo-goto-ai-cfg">配置</button>
                 </div>
               </div>
               ${
                 matchingAvailableModels.length > 1 || photoState.showModelSwitcher
                   ? `<div class="photo-model-bar">
                        <label class="photo-model-bar-label" for="photo-model-select">切换模型</label>
                        <select id="photo-model-select" class="select photo-model-select">
                          ${
                            matchingAvailableModels.some((m) => m.id === activeModel)
                              ? ''
                              : `<option value="${escapeHtml(activeModel)}" selected>${escapeHtml(activeModel)}（当前）</option>`
                          }
                          ${matchingAvailableModels
                            .map(
                              (m) => `<option value="${escapeHtml(m.id)}" ${m.id === activeModel ? 'selected' : ''}>${escapeHtml((m.recommended ? '⭐ ' : '') + (m.label || m.id))}</option>`
                            )
                            .join('')}
                        </select>
                      </div>`
                   : ''
               }
             </div>`
          : `<div class="mode-banner mode-banner-offline">
               <div class="mode-banner-text">
                 <strong>${isOnline ? '📱 当前为离线初估模式（未配置 AI Key）' : '✈️ 当前处于离线模式'}</strong>
                 <span>${
                   isOnline
                     ? '拍完即出离线餐型初估，也可 30 秒填入免费 AI Key 开启真正看图识菜与对话纠偏（0 元成本）。'
                     : '拍完即出离线餐型初估 + 快速指令微调，也可暂存队列待联网后用 AI 精算。'
                 }</span>
               </div>
               ${
                 isOnline
                   ? `<button type="button" class="btn btn-primary btn-sm" id="btn-toggle-quick-ai">
                        ${photoState.showQuickAiSetup ? '收起配置' : '✨ 免费开 AI'}
                      </button>`
                   : `<button type="button" class="btn btn-secondary btn-sm" id="photo-goto-ai-cfg">AI 设置</button>`
               }
             </div>`
      }

      <!-- Inline Free AI Quick-Setup Card (when online & no API key) -->
      ${
        isOnline && !hasApiKey
          ? `<section class="card quick-ai-card ${photoState.showQuickAiSetup ? '' : 'quick-ai-collapsed'}" id="photo-quick-ai-card">
               ${
                 !photoState.showQuickAiSetup
                   ? `<button type="button" class="quick-ai-teaser" id="btn-expand-quick-ai">
                        <div class="quick-ai-teaser-left">
                          <strong>✨ 开启真正 AI 看图估卡 + 对话更正（0 元免费）</strong>
                          <span>支持智谱 GLM-4V-Flash（国内免翻墙免费）与 Google Gemini</span>
                        </div>
                        <span class="quick-ai-teaser-cta">去填写 ›</span>
                      </button>`
                   : `<div class="stack-sm">
                        <div class="row-between">
                          <div>
                            <h3 class="card-title">✨ 开启真正 AI 看图估卡（0 元免费）</h3>
                            <span class="card-sub-hint">保存后将自动匹配你 Key 实时可用的视觉模型</span>
                          </div>
                          <button type="button" class="btn btn-ghost btn-sm" id="btn-close-quick-ai">收起</button>
                        </div>

                        <div class="ai-preset-grid" id="quick-ai-presets">
                          ${AI_PROVIDER_PRESETS.map(
                            (p) => `
                              <button type="button" class="ai-preset-chip ${activeQuickPreset.id === p.id ? 'active' : ''}" data-quick-preset="${escapeHtml(p.id)}">
                                <strong>${escapeHtml(p.shortLabel)}</strong>
                                <span>${escapeHtml(p.regionHint)}</span>
                              </button>
                            `
                          ).join('')}
                        </div>

                        <div class="quick-ai-link-bar">
                          <span class="text-secondary">${escapeHtml(activeQuickPreset.guideTitle)} · 默认 ${escapeHtml(activeQuickPreset.model)}</span>
                          <a class="quick-ai-ext-link" href="${escapeHtml(activeQuickPreset.keyUrl)}" target="_blank" rel="noopener noreferrer">免费领取 Key ↗</a>
                        </div>

                        <div class="password-input-wrap">
                          <input id="quick-ai-key-input" class="input" type="password" value="${escapeHtml(photoState.quickAiKeyDraft)}" placeholder="${escapeHtml(activeQuickPreset.keyPlaceholder)}" autocomplete="off" spellcheck="false">
                          <button type="button" class="btn btn-ghost btn-sm password-toggle-btn" id="btn-quick-toggle-key">显示</button>
                        </div>

                        <div class="quick-ai-actions">
                          <button type="button" class="btn btn-primary btn-block" id="btn-save-quick-ai" ${photoState.fetchingModels ? 'disabled' : ''}>
                            ${photoState.fetchingModels ? '正在验证并同步可用模型…' : (photoState.image ? '✨ 保存 Key 并立即 AI 识别' : '✅ 保存 Key 并自动匹配模型')}
                          </button>
                          <button type="button" class="btn btn-ghost btn-sm" id="photo-goto-ai-cfg-2">更多高级选项 ›</button>
                        </div>
                      </div>`
               }
             </section>`
          : ''
      }

      <!-- Camera / Upload Card (iOS Safari reliable sr-only-file + native <label>) -->
      <section class="card photo-capture-card">
        <input type="file" id="photo-camera-input" class="sr-only-file" accept="image/*" capture="environment">
        <input type="file" id="photo-gallery-input" class="sr-only-file" accept="image/*">

        <div id="photo-compress-status" class="compress-status-bar ${photoState.compressing ? '' : 'hidden'}">
          <div class="analyzing-spinner spinner-sm" aria-hidden="true"></div>
          <span>正在本地压缩并读取照片，请稍候…</span>
        </div>

        ${
          !photoState.image
            ? `<div class="photo-dropzone">
                 <div class="photo-dropzone-icon" aria-hidden="true">📸</div>
                 <h2 class="photo-dropzone-title">拍下这一餐，自动估算卡路里</h2>
                 <p class="photo-dropzone-desc">拍照或选图后立即自动出估卡结果，并支持对话更正偏差</p>
                 <div class="photo-capture-btns">
                   <label for="photo-camera-input" class="btn btn-primary ${isBusy ? 'is-disabled' : ''}" role="button">
                     📷 拍照分析
                   </label>
                   <label for="photo-gallery-input" class="btn btn-secondary ${isBusy ? 'is-disabled' : ''}" role="button">
                     🖼️ 从相册选择
                   </label>
                 </div>
               </div>`
            : `<div class="photo-preview-stage">
                 <div class="photo-preview-frame">
                   <img src="${escapeHtml(photoState.image.dataUrl)}" alt="待分析餐食照片" class="photo-preview-img">
                   <span class="photo-size-pill tabular-nums">
                     已本地压缩至 ${Math.max(1, Math.round(photoState.image.sizeBytes / 1024))} KB · 可安全离线保存
                   </span>
                 </div>

                 <div class="photo-retake-row">
                   <label for="photo-camera-input" class="btn btn-ghost btn-sm ${isBusy ? 'is-disabled' : ''}" role="button">📷 重拍</label>
                   <label for="photo-gallery-input" class="btn btn-ghost btn-sm ${isBusy ? 'is-disabled' : ''}" role="button">🖼️ 换图</label>
                   <button type="button" class="btn btn-ghost btn-sm" id="btn-save-pending" ${isBusy ? 'disabled' : ''}>📥 暂存队列</button>
                   <button type="button" class="btn btn-ghost btn-sm text-danger" id="btn-clear-photo" ${isBusy ? 'disabled' : ''}>清空</button>
                 </div>

                 ${
                   photoState.analyzing
                     ? `<div class="analyzing-box">
                          <div class="analyzing-spinner" aria-hidden="true"></div>
                          <div>
                            <strong>${hasApiKey ? `正在调用 AI 视觉识别（${escapeHtml(activeModel)}）…` : '正在本地分析照片并生成热量初估…'}</strong>
                            <p class="text-muted">${hasApiKey ? '含断网唤醒重试与多模型自动容错，请稍候' : '估算克重、热量与宏量营养素，请稍候'}</p>
                          </div>
                        </div>`
                     : !showAiErrorCard
                       ? `<div class="photo-reanalyze-row">
                            <button type="button" class="btn btn-secondary btn-sm btn-block" id="btn-run-analyze">
                              🔍 ${hasApiKey ? `重新用 ${escapeHtml(activeModel)} AI 识别` : '重新分析照片'}
                            </button>
                          </div>`
                       : ''
                 }
               </div>`
        }
      </section>

      <!-- Dedicated AI Error Recovery Card (NEVER silently hijacks API-key users into offline presets!) -->
      ${
        showAiErrorCard
          ? `<section class="card ai-error-card" id="photo-result-section">
               <div class="card-header">
                 <div>
                   <h2 class="card-title">⚠️ AI 识别未能完成</h2>
                   <span class="card-sub-hint">已保留你的照片，未擅自切换为离线固定模板</span>
                 </div>
                 <span class="badge badge-danger">AI 请求失败</span>
               </div>

               <p class="ai-error-message">${escapeHtml(photoState.result.errorMessage || photoState.result.errorFallbackReason || 'AI 视觉接口暂未响应，请重试或切换模型。')}</p>

               ${
                 photoState.result.technicalDetail || photoState.result.attemptedModels?.length
                   ? `<details class="ai-error-details">
                        <summary>查看诊断信息（尝试模型与错误原因）</summary>
                        <div class="ai-error-details-body">
                          ${
                            photoState.result.attemptedModels?.length
                              ? `<div><strong>已自动尝试模型：</strong>${escapeHtml(photoState.result.attemptedModels.join(' → '))}</div>`
                              : ''
                          }
                          ${
                            photoState.result.technicalDetail
                              ? `<div><strong>技术详情：</strong><code>${escapeHtml(photoState.result.technicalDetail)}</code></div>`
                              : ''
                          }
                        </div>
                      </details>`
                   : ''
               }

               <div class="ai-error-actions">
                 <button type="button" class="btn btn-primary btn-block" id="btn-ai-retry">
                   🔄 立即重试 AI 识别
                 </button>
                 <button type="button" class="btn btn-secondary btn-block" id="btn-ai-switch-retry" ${photoState.fetchingModels ? 'disabled' : ''}>
                   ${photoState.fetchingModels ? '正在获取可用模型…' : '🔄 更新 / 换模型重试'}
                 </button>
                 <div class="grid-2">
                   <button type="button" class="btn btn-secondary btn-sm" id="btn-ai-err-queue">
                     📥 暂存队列稍后识别
                   </button>
                   <button type="button" class="btn btn-ghost btn-sm" id="btn-ai-err-offline">
                     改用离线餐型估算
                   </button>
                 </div>
               </div>
             </section>`
          : ''
      }

      <!-- Analysis Result + Conversational Refinement + Editable Food Composer -->
      ${
        showNormalResultCard
          ? `<section class="card photo-result-card" id="photo-result-section">
               <div class="card-header">
                 <div>
                   <h2 class="card-title">热量估算与成分清单</h2>
                   <span class="card-sub-hint">可对话直接纠正偏差，或点击下方数值精细微调</span>
                 </div>
                 ${
                   isAiSuccessResult
                     ? `<span class="badge badge-success">✨ AI 识别${photoState.result.resolvedModel ? ` · ${escapeHtml(photoState.result.resolvedModel)}` : ''}</span>`
                     : '<span class="badge badge-warn">📱 离线初估</span>'
                 }
               </div>

               <!-- Non-intrusive model auto-switch notice when AI self-healed -->
               ${
                 isAiSuccessResult && photoState.result.modelSwitchedFrom && photoState.result.resolvedModel && photoState.result.modelSwitchedFrom !== photoState.result.resolvedModel
                   ? `<div class="ai-switched-notice">
                        ⚡ <strong>${escapeHtml(photoState.result.modelSwitchedFrom)}</strong> ${escapeHtml(photoState.result.switchReason || '不可用/受限')}，已自动切换为 <strong>${escapeHtml(photoState.result.resolvedModel)}</strong> 完成识别并保存。
                      </div>`
                   : ''
               }

               <!-- AI Summary or Offline Hero -->
               ${
                 isOfflineResult
                   ? `<div class="offline-estimator-panel">
                        <div class="offline-estimate-hero">
                          <div class="offline-hero-top">
                            <div class="offline-hero-headline">
                              离线初估约 <strong class="tabular-nums" id="offline-hero-kcal">${Math.round(totals.calories)}</strong> <small>kcal</small>
                            </div>
                            ${
                              isOnline && !hasApiKey
                                ? `<button type="button" class="btn btn-primary btn-sm" id="btn-offline-open-ai">✨ 开启 AI 精算</button>`
                                : (hasApiKey
                                    ? `<button type="button" class="btn btn-primary btn-sm" id="btn-offline-try-ai">✨ 切回 AI 识别</button>`
                                    : '')
                            }
                          </div>
                          <p class="offline-hero-sub">可一键切换餐型、份量与油盐程度，或直接用下方快捷指令纠偏。</p>
                        </div>

                        <div class="tuning-block">
                          <span class="form-label">1. 切换餐型模板</span>
                          <div class="offline-presets-grid" id="offline-presets-grid">
                            ${OFFLINE_MEAL_PRESETS.map(
                              (preset) => `
                                <button type="button" class="offline-preset-btn ${photoState.offlinePresetId === preset.id ? 'active' : ''}" data-preset-id="${escapeHtml(preset.id)}">
                                  <span class="preset-icon" aria-hidden="true">${escapeHtml(preset.icon || '🍽️')}</span>
                                  <span class="preset-label">${escapeHtml(preset.label)}</span>
                                </button>
                              `
                            ).join('')}
                          </div>
                        </div>

                        <div class="tuning-duo">
                          <div class="tuning-block">
                            <span class="form-label">2. 份量大小</span>
                            <div class="tuning-chips-row" id="offline-portion-row">
                              ${PORTION_OPTIONS.map(
                                (opt) => `
                                  <button type="button" class="chip ${Math.abs(photoState.portionMultiplier - opt.val) < 0.05 ? 'active' : ''}" data-portion="${opt.val}">
                                    ${escapeHtml(opt.label)}
                                  </button>
                                `
                              ).join('')}
                            </div>
                          </div>

                          <div class="tuning-block">
                            <span class="form-label">3. 油盐程度</span>
                            <div class="tuning-chips-row" id="offline-oil-row">
                              ${OIL_OPTIONS.map(
                                (opt) => `
                                  <button type="button" class="chip ${photoState.oilLevel === opt.val ? 'active' : ''}" data-oil="${opt.val}">
                                    ${escapeHtml(opt.label)}
                                  </button>
                                `
                              ).join('')}
                            </div>
                          </div>
                        </div>

                        ${
                          photoState.result?.visualCues?.length || photoState.result?.summary || photoState.result?.tips
                            ? `<details class="cues-accordion">
                                 <summary>查看离线画面参考线索与说明（非云端 AI 精算）</summary>
                                 <div class="cues-accordion-body">
                                   ${photoState.result.summary ? `<p class="analysis-summary-text">${escapeHtml(photoState.result.summary)}</p>` : ''}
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
                                 </div>
                               </details>`
                            : ''
                        }
                      </div>`
                   : (
                       photoState.result?.summary
                         ? `<div class="analysis-summary-box">
                              <p class="analysis-summary-text">${escapeHtml(photoState.result.summary)}</p>
                              ${photoState.result.tips ? `<p class="analysis-tips-text">💡 ${escapeHtml(photoState.result.tips)}</p>` : ''}
                            </div>`
                         : ''
                     )
               }

               <!-- 💬 Conversational AI Calorie Correction Panel (prominently placed BEFORE detailed item inputs!) -->
               <div class="chat-refine-box" id="photo-chat-box">
                 <div class="chat-refine-header">
                   <div class="chat-refine-title-wrap">
                     <h3 class="chat-refine-title">💬 对话更正估算</h3>
                     <span class="badge ${isOnline && hasApiKey ? 'badge-success' : 'badge-warn'}">
                       ${isOnline && hasApiKey ? 'AI 结合原图重算' : '离线快捷指令'}
                     </span>
                   </div>
                   ${
                     photoState.itemSnapshots.length > 0
                       ? `<button type="button" class="btn btn-ghost btn-sm chat-undo-btn" id="btn-chat-undo" ${photoState.chatLoading ? 'disabled' : ''}>↩️ 撤销上次调整</button>`
                       : ''
                   }
                 </div>

                 <div class="chat-quick-chips" id="photo-chat-quick-chips">
                   ${CHAT_QUICK_CORRECTIONS.map(
                     (phrase) => `<button type="button" class="chip chat-quick-chip" data-chat-quick="${escapeHtml(phrase)}" ${photoState.chatLoading ? 'disabled' : ''}>${escapeHtml(phrase)}</button>`
                   ).join('')}
                 </div>

                 ${
                   photoState.chatHistory.length > 0 || photoState.chatLoading
                     ? `<div class="chat-messages" id="photo-chat-messages">
                          ${photoState.chatHistory
                            .map((msg) => {
                              if (msg.role === 'user') {
                                return `
                                  <div class="chat-row chat-row-user">
                                    <div class="chat-bubble chat-bubble-user">${escapeHtml(msg.text)}</div>
                                  </div>
                                `;
                              }
                              const hasDelta = Number.isFinite(msg.prevKcal) && Number.isFinite(msg.newKcal) && msg.prevKcal !== msg.newKcal;
                              const deltaSign = msg.deltaKcal > 0 ? '+' : '';
                              const deltaClass = msg.deltaKcal < 0 ? 'delta-down' : 'delta-up';
                              return `
                                <div class="chat-row chat-row-ai">
                                  <div class="chat-bubble chat-bubble-ai ${msg.isError ? 'chat-bubble-error' : ''}">
                                    <div class="chat-bubble-text">${escapeHtml(msg.text)}</div>
                                    ${
                                      hasDelta
                                        ? `<div class="chat-delta-pill tabular-nums ${deltaClass}">
                                             ${Math.round(msg.prevKcal)} → ${Math.round(msg.newKcal)} kcal (${deltaSign}${Math.round(msg.deltaKcal)})
                                           </div>`
                                        : ''
                                    }
                                    ${
                                      msg.mode === 'local' && !msg.isError
                                        ? '<div class="chat-mode-tag">本地规则快捷微调</div>'
                                        : ''
                                    }
                                  </div>
                                </div>
                              `;
                            })
                            .join('')}
                          ${
                            photoState.chatLoading
                              ? `<div class="chat-row chat-row-ai">
                                   <div class="chat-bubble chat-bubble-ai chat-bubble-loading">
                                     <span class="analyzing-spinner spinner-xs" aria-hidden="true"></span>
                                     <span>${isOnline && hasApiKey ? 'AI 正在结合原图重新核算…' : '正在按你的说明微调估算…'}</span>
                                   </div>
                                 </div>`
                              : ''
                          }
                        </div>`
                     : ''
                 }

                 <form class="chat-input-row" id="photo-chat-form">
                   <input type="text" id="photo-chat-input" class="input chat-input" value="${escapeHtml(photoState.chatDraft)}" placeholder="哪里估不准直接说，如：米饭只吃一半、那是无糖美式、底还有个卤蛋…" autocomplete="off" ${photoState.chatLoading ? 'disabled' : ''}>
                   <button type="submit" class="btn btn-primary btn-sm chat-send-btn" id="btn-chat-send" ${photoState.chatLoading ? 'disabled' : ''}>
                     ${photoState.chatLoading ? '核算中…' : '发送更正'}
                   </button>
                 </form>
               </div>

               <!-- Editable Items -->
               <div class="detected-items-list" id="photo-items-list">
                 ${
                   photoState.items.length === 0
                     ? `<div class="empty-state compact-empty">
                          <p>还没有食物成分条目</p>
                          <p class="text-muted">点上方餐型模板或下方常见食物即可一键添加</p>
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
                        <input type="search" id="photo-inline-search-input" class="input" value="${escapeHtml(photoState.searchQuery)}" placeholder="搜索 160+ 离线食物（如 米饭、牛肉、西兰花、mlt）">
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
                             <button type="button" class="btn btn-secondary btn-sm" data-pending-offline="${escapeHtml(pq.id)}">离线初估</button>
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

  // Helper to update live totals DOM without full re-render (preserves mobile keyboard focus!)
  const syncLiveTotalsDom = () => {
    const t = computeItemsTotals(photoState.items);
    const roundedCal = Math.round(t.calories);
    const kcalEl = container.querySelector('#photo-total-kcal');
    const heroKcalEl = container.querySelector('#offline-hero-kcal');
    const macrosEl = container.querySelector('#photo-total-macros');
    const saveBtn = container.querySelector('#btn-save-photo-meal');
    if (kcalEl) kcalEl.innerHTML = `${roundedCal} <small>kcal</small>`;
    if (heroKcalEl) heroKcalEl.textContent = String(roundedCal);
    if (macrosEl) {
      macrosEl.innerHTML = `<span>蛋白 ${t.protein.toFixed(1)}g</span><span>·</span><span>碳水 ${t.carbs.toFixed(1)}g</span><span>·</span><span>脂肪 ${t.fat.toFixed(1)}g</span>`;
    }
    if (saveBtn) saveBtn.disabled = photoState.items.length === 0;
  };

  // Run Analysis (NEVER silently hijacks API-key users into offline presets on AI failure!)
  const runAnalysis = async (forceOffline = false) => {
    if (!photoState.image || photoState.analyzing) return;
    photoState.analyzing = true;
    resetChatState();
    await renderPhotoView(container, ctx);

    const liveAiConfig = ctx.profile?.aiConfig || {};
    const liveHasKey = Boolean(liveAiConfig.apiKey && liveAiConfig.apiKey.trim());

    try {
      const res = forceOffline
        ? await analyzePhotoOffline(photoState.image.dataUrl)
        : await analyzeMealPhoto(photoState.image, liveAiConfig);

      photoState.result = res;

      if (res.mode === 'ai_error') {
        await persistAiDiscoveryUpdates(ctx, liveAiConfig, res);
        photoState.items = [];
        ctx.toast('AI 识别未能完成，可一键重试或切换可用模型', 'warn');
      } else if (res.mode === 'ai') {
        await persistAiDiscoveryUpdates(ctx, liveAiConfig, res);
        photoState.items = Array.isArray(res.items) ? res.items.map((it) => makeDraftItem(it)) : [];
        const finalTotal = Math.round(computeItemsTotals(photoState.items).calories);
        if (res.modelSwitchedFrom && res.resolvedModel && res.modelSwitchedFrom !== res.resolvedModel) {
          ctx.toast(`${res.modelSwitchedFrom} 不可用，已自动切换为 ${res.resolvedModel} 并保存`, 'success');
        } else if (photoState.items.length > 0) {
          ctx.toast(`AI 已识别 ${photoState.items.length} 种食物，共约 ${finalTotal} kcal`, 'success');
        } else {
          ctx.toast('AI 未在照片中识别到明显食物，可对话补充或手动添加', 'info');
        }
      } else {
        // Explicit offline mode or no API key configured
        const presetId = res.matchedPresetId || OFFLINE_MEAL_PRESETS[0]?.id || 'rice_box';
        photoState.offlinePresetId = presetId;
        photoState.portionMultiplier = Number(res.portionMultiplier) || 1;
        photoState.oilLevel = res.oilLevel || 'normal';

        if (Array.isArray(res.items) && res.items.length > 0) {
          photoState.items = res.items.map((it) => makeDraftItem(it));
        } else {
          const built = buildOfflinePresetItems(
            photoState.offlinePresetId,
            photoState.portionMultiplier,
            photoState.oilLevel
          );
          photoState.items = (built.items || []).map((it) => makeDraftItem(it));
        }
        const finalTotal = Math.round(computeItemsTotals(photoState.items).calories);
        ctx.toast(`已生成离线初估约 ${finalTotal} kcal，可切换餐型或对话微调`, 'info');
      }
    } catch (err) {
      if (!forceOffline && liveHasKey) {
        photoState.result = {
          mode: 'ai_error',
          provider: liveAiConfig.provider || 'gemini',
          items: [],
          totalCalories: 0,
          summary: '',
          tips: '',
          errorMessage: `AI 识别请求出现异常：${err?.message || '请稍后重试'}`,
          technicalDetail: err?.message || String(err),
          retryable: true,
          attemptedModels: [liveAiConfig.model || ''],
        };
        photoState.items = [];
        ctx.toast('AI 识别请求异常，请点击重试或换模型', 'warn');
      } else {
        const built = buildOfflinePresetItems(photoState.offlinePresetId, photoState.portionMultiplier, photoState.oilLevel);
        photoState.result = {
          mode: 'offline',
          provider: 'offline',
          matchedPresetId: photoState.offlinePresetId,
          items: built.items,
          totalCalories: built.totalCalories,
          summary: '已切换为本地离线餐型初估，可直接微调份量后保存。',
          tips: '在上方配置免费 AI Key 可开启自动识菜。',
        };
        photoState.items = (built.items || []).map((it) => makeDraftItem(it));
        ctx.toast(`已生成离线初估：${err?.message || '请检查并微调'}`, 'warn');
      }
    } finally {
      photoState.analyzing = false;
      await renderPhotoView(container, ctx);
      container.querySelector('#photo-result-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Refresh available models right from the Photo page (optionally switch to next available model!)
  const refreshModelsInline = async ({ pickAlternativeIfSame = false } = {}) => {
    const liveAiConfig = ctx.profile?.aiConfig || {};
    if (!liveAiConfig.apiKey?.trim()) {
      ctx.toast('请先填写 API Key', 'warn');
      return false;
    }
    if (!navigator.onLine) {
      ctx.toast('当前离线，联网后可更新可用模型列表', 'warn');
      return false;
    }
    if (photoState.fetchingModels) return false;

    photoState.fetchingModels = true;
    await renderPhotoView(container, ctx);

    try {
      const res = await listAvailableModels(liveAiConfig);
      if (res.ok && Array.isArray(res.models) && res.models.length > 0) {
        const scope = makeModelsScopeKey(liveAiConfig.provider || 'gemini', liveAiConfig.baseUrl || '');
        const curModel = liveAiConfig.model || '';
        const currentExists = res.models.some((m) => m.id === curModel);
        let nextModel = currentExists ? curModel : (res.recommendedModel || res.models[0].id);

        if (pickAlternativeIfSame && nextModel === curModel && res.models.length > 1) {
          const curIdx = res.models.findIndex((m) => m.id === curModel);
          nextModel = res.models[(curIdx + 1) % res.models.length].id;
        }

        const switched = nextModel !== curModel;
        const updated = await saveProfile({
          aiConfig: {
            ...liveAiConfig,
            model: nextModel,
            availableModels: res.models,
            modelsScope: scope,
            modelsFetchedAt: new Date().toISOString(),
          },
        });
        ctx.setProfile(updated);
        photoState.showModelSwitcher = true;
        ctx.toast(
          switched
            ? `已更新 ${res.models.length} 个可用模型，并切换为 ${nextModel}`
            : `已更新 ${res.models.length} 个可用模型（当前：${nextModel}）`,
          'success'
        );
        return true;
      }

      ctx.toast(res.message || '未能拉取模型列表，请检查 Key 或前往设置', 'warn');
      return false;
    } catch (err) {
      ctx.toast(`更新模型列表失败：${err?.message || '网络异常'}`, 'warn');
      return false;
    } finally {
      photoState.fetchingModels = false;
      await renderPhotoView(container, ctx);
    }
  };

  // Conversational Calorie Correction Flow
  const sendChatCorrection = async (rawText) => {
    const text = String(rawText || '').trim();
    if (!text || photoState.chatLoading) return;

    const currentPlainItems = toPlainItems(photoState.items);
    const prevKcal = Math.round(computeItemsTotals(photoState.items).calories);

    // Save snapshot for 1-tap undo (cap at 10)
    photoState.itemSnapshots.push(cloneItemsSnapshot(photoState.items));
    if (photoState.itemSnapshots.length > 10) {
      photoState.itemSnapshots.shift();
    }

    const priorTurns = photoState.chatHistory
      .filter((m) => !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    photoState.chatHistory.push({
      role: 'user',
      text,
      ts: Date.now(),
    });
    photoState.chatDraft = '';
    photoState.chatLoading = true;
    await renderPhotoView(container, ctx);

    const scrollChatToBottom = () => {
      const list = container.querySelector('#photo-chat-messages');
      if (list) list.scrollTop = list.scrollHeight;
    };
    scrollChatToBottom();

    const liveAiConfig = ctx.profile?.aiConfig || {};
    let res = null;
    try {
      res = await refineMealAnalysisWithChat(
        {
          photo: photoState.image,
          currentItems: currentPlainItems,
          chatHistory: priorTurns,
          userMessage: text,
        },
        liveAiConfig
      );
    } catch (err) {
      // If offline/no-key unexpected error, try local rules as safe fallback
      if (!liveAiConfig.apiKey?.trim()) {
        res = refineItemsLocally(currentPlainItems, text);
      } else {
        res = {
          ok: false,
          mode: 'error',
          reply: '',
          error: `对话更正失败：${err?.message || '网络异常，请重试'}`,
          items: currentPlainItems,
          totalCalories: prevKcal,
        };
      }
    }

    try {
      if (res && res.ok && Array.isArray(res.items)) {
        await persistAiDiscoveryUpdates(ctx, liveAiConfig, res);

        photoState.items = res.items.map((it) => makeDraftItem(it));
        const newKcal = Math.round(computeItemsTotals(photoState.items).calories);
        const deltaKcal = newKcal - prevKcal;

        if (!photoState.result) {
          photoState.result = {
            mode: res.mode === 'ai' ? 'ai' : 'offline',
            provider: res.mode === 'ai' ? (liveAiConfig.provider || 'gemini') : 'offline',
            items: res.items,
            totalCalories: newKcal,
            summary: res.summary || '',
            tips: res.tips || '',
          };
        } else {
          photoState.result = {
            ...photoState.result,
            ...(res.mode === 'ai' ? { mode: 'ai', resolvedModel: res.resolvedModel || photoState.result.resolvedModel } : {}),
            ...(res.summary ? { summary: res.summary } : {}),
            ...(res.tips ? { tips: res.tips } : {}),
            totalCalories: newKcal,
          };
        }

        photoState.chatHistory.push({
          role: 'assistant',
          text: res.reply || `已按你的说明更新估算为 ${newKcal} kcal`,
          deltaKcal,
          prevKcal,
          newKcal,
          mode: res.mode || 'ai',
          ts: Date.now(),
        });

        const deltaHint = deltaKcal !== 0 ? `（${deltaKcal > 0 ? '+' : ''}${deltaKcal}）` : '';
        ctx.toast(`已按你的说明更新估算：${newKcal} kcal${deltaHint}`, 'success');
      } else {
        // Restore unused undo snapshot on failed correction
        photoState.itemSnapshots.pop();
        if (res?.availableModels?.length) {
          await persistAiDiscoveryUpdates(ctx, liveAiConfig, res);
        }
        const errMsg = res?.error || res?.reply || '未能完成更正，请换一种说法重试或直接修改下方数值';
        photoState.chatHistory.push({
          role: 'assistant',
          text: errMsg,
          isError: true,
          mode: res?.mode || 'error',
          ts: Date.now(),
        });
        ctx.toast(errMsg, 'warn');
      }
    } finally {
      photoState.chatLoading = false;
      await renderPhotoView(container, ctx);
      scrollChatToBottom();
    }
  };

  // Bind AI Error Recovery Card Buttons
  container.querySelector('#btn-ai-retry')?.addEventListener('click', () => runAnalysis(false));
  container.querySelector('#btn-ai-switch-retry')?.addEventListener('click', async () => {
    const ok = await refreshModelsInline({ pickAlternativeIfSame: true });
    if (ok && photoState.image) {
      await runAnalysis(false);
    }
  });
  container.querySelector('#btn-ai-err-offline')?.addEventListener('click', () => runAnalysis(true));
  container.querySelector('#btn-offline-try-ai')?.addEventListener('click', () => runAnalysis(false));

  // Bind Photo Banner Model Refresh & Switcher
  container.querySelector('#btn-photo-refresh-models')?.addEventListener('click', () => refreshModelsInline());

  container.querySelector('#photo-model-select')?.addEventListener('change', async (e) => {
    const chosenModel = e.target.value;
    if (!chosenModel) return;
    const liveAiConfig = ctx.profile?.aiConfig || {};
    const updated = await saveProfile({
      aiConfig: {
        ...liveAiConfig,
        model: chosenModel,
      },
    });
    ctx.setProfile(updated);
    ctx.toast(`已切换 AI 模型为 ${chosenModel}`, 'success');
    await renderPhotoView(container, ctx);
  });

  // Bind Conversational Refinement Controls
  const chatInputEl = container.querySelector('#photo-chat-input');
  chatInputEl?.addEventListener('input', () => {
    photoState.chatDraft = chatInputEl.value;
  });

  container.querySelector('#photo-chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = chatInputEl ? chatInputEl.value : photoState.chatDraft;
    sendChatCorrection(val);
  });

  container.querySelector('#photo-chat-quick-chips')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-chat-quick]');
    if (!btn || photoState.chatLoading) return;
    sendChatCorrection(btn.dataset.chatQuick);
  });

  container.querySelector('#btn-chat-undo')?.addEventListener('click', () => {
    if (!photoState.itemSnapshots.length || photoState.chatLoading) return;
    const prevSnapshot = photoState.itemSnapshots.pop();
    if (prevSnapshot) {
      photoState.items = prevSnapshot;
      const restoredKcal = Math.round(computeItemsTotals(photoState.items).calories);
      if (photoState.result) {
        photoState.result = { ...photoState.result, totalCalories: restoredKcal };
      }
      ctx.toast(`已撤销上次对话调整，恢复为 ${restoredKcal} kcal`, 'info');
      renderPhotoView(container, ctx);
    }
  });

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

  // Navigation to full AI settings
  const goToAiSettings = () => ctx.navigateTo('settings', { focusAi: true });
  container.querySelector('#photo-goto-ai-cfg')?.addEventListener('click', goToAiSettings);
  container.querySelector('#photo-goto-ai-cfg-2')?.addEventListener('click', goToAiSettings);

  // Inline Free AI Quick-Setup toggles & actions
  const openQuickAiSetup = () => {
    photoState.showQuickAiSetup = true;
    renderPhotoView(container, ctx).then(() => {
      const card = container.querySelector('#photo-quick-ai-card');
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      container.querySelector('#quick-ai-key-input')?.focus();
    });
  };

  container.querySelector('#btn-toggle-quick-ai')?.addEventListener('click', () => {
    photoState.showQuickAiSetup = !photoState.showQuickAiSetup;
    renderPhotoView(container, ctx);
  });
  container.querySelector('#btn-expand-quick-ai')?.addEventListener('click', openQuickAiSetup);
  container.querySelector('#btn-offline-open-ai')?.addEventListener('click', openQuickAiSetup);
  container.querySelector('#btn-close-quick-ai')?.addEventListener('click', () => {
    photoState.showQuickAiSetup = false;
    renderPhotoView(container, ctx);
  });

  container.querySelector('#quick-ai-presets')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-quick-preset]');
    if (!btn) return;
    photoState.quickAiPresetId = btn.dataset.quickPreset;
    renderPhotoView(container, ctx);
  });

  const quickKeyInput = container.querySelector('#quick-ai-key-input');
  quickKeyInput?.addEventListener('input', () => {
    photoState.quickAiKeyDraft = quickKeyInput.value;
  });

  container.querySelector('#btn-quick-toggle-key')?.addEventListener('click', (e) => {
    if (!quickKeyInput) return;
    const isHidden = quickKeyInput.type === 'password';
    quickKeyInput.type = isHidden ? 'text' : 'password';
    e.currentTarget.textContent = isHidden ? '隐藏' : '显示';
  });

  container.querySelector('#btn-save-quick-ai')?.addEventListener('click', async () => {
    const keyVal = (quickKeyInput?.value || photoState.quickAiKeyDraft || '').trim();
    if (!keyVal) {
      ctx.toast('请先粘贴免费的 API Key', 'warn');
      quickKeyInput?.focus();
      return;
    }
    const preset = getPresetById(photoState.quickAiPresetId);
    const scope = makeModelsScopeKey(preset.provider, preset.baseUrl || '');
    const initialCfg = {
      provider: preset.provider,
      apiKey: keyVal,
      model: preset.model,
      baseUrl: preset.baseUrl || '',
      availableModels: [],
      modelsScope: '',
      modelsFetchedAt: null,
    };

    const savedInitial = await saveProfile({ aiConfig: initialCfg });
    ctx.setProfile(savedInitial);
    photoState.quickAiKeyDraft = '';

    if (photoState.image) {
      photoState.showQuickAiSetup = false;
      ctx.toast(`已保存 ${preset.shortLabel} Key，正在 AI 识别…`, 'success');
      await runAnalysis(false);
      return;
    }

    // No photo loaded yet: immediately discover available models so user starts with a valid model!
    photoState.fetchingModels = true;
    await renderPhotoView(container, ctx);

    try {
      const disc = await listAvailableModels(initialCfg);
      if (disc.ok && Array.isArray(disc.models) && disc.models.length > 0) {
        const currentExists = disc.models.some((m) => m.id === initialCfg.model);
        const activeM = currentExists ? initialCfg.model : (disc.recommendedModel || disc.models[0].id);
        const updated = await saveProfile({
          aiConfig: {
            ...initialCfg,
            model: activeM,
            availableModels: disc.models,
            modelsScope: scope,
            modelsFetchedAt: new Date().toISOString(),
          },
        });
        ctx.setProfile(updated);
        photoState.showQuickAiSetup = false;
        photoState.showModelSwitcher = disc.models.length > 1;
        ctx.toast(`已激活 ${preset.shortLabel}（模型：${activeM}，共 ${disc.models.length} 个可用）`, 'success');
      } else {
        photoState.showQuickAiSetup = false;
        ctx.toast(`已保存 ${preset.shortLabel} 免费 AI Key（默认模型：${preset.model}）`, 'success');
      }
    } catch (_) {
      photoState.showQuickAiSetup = false;
      ctx.toast(`已保存 ${preset.shortLabel} 免费 AI Key`, 'success');
    } finally {
      photoState.fetchingModels = false;
      await renderPhotoView(container, ctx);
    }
  });

  // File input handlers — keep DOM element alive until compression finishes, clear value in finally!
  const cameraInput = container.querySelector('#photo-camera-input');
  const galleryInput = container.querySelector('#photo-gallery-input');
  const compressStatusBar = container.querySelector('#photo-compress-status');

  const handleSelectedFile = async (file, inputEl) => {
    if (!file || photoState.compressing) return;
    photoState.compressing = true;
    compressStatusBar?.classList.remove('hidden');

    let compressed = null;
    try {
      compressed = await compressImageFile(file, 800, 0.72);
    } catch (err) {
      photoState.compressing = false;
      compressStatusBar?.classList.add('hidden');
      ctx.toast(`照片处理失败：${err?.message || '请重新拍摄或更换照片'}`, 'danger');
      return;
    } finally {
      if (inputEl) {
        try {
          inputEl.value = '';
        } catch (_) {
          // ignore readonly input edge case
        }
      }
    }

    photoState.image = compressed;
    photoState.result = null;
    photoState.items = [];
    photoState.activePendingId = null;
    photoState.compressing = false;
    resetChatState();

    // Immediately auto-estimate calories upon photo capture/selection!
    await runAnalysis(false);
  };

  cameraInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleSelectedFile(file, e.target);
  });
  galleryInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleSelectedFile(file, e.target);
  });

  container.querySelector('#btn-clear-photo')?.addEventListener('click', () => {
    resetPhotoDraft();
    renderPhotoView(container, ctx);
  });

  container.querySelector('#btn-run-analyze')?.addEventListener('click', () => runAnalysis(false));

  // Offline Instant Estimator: Meal Preset / Portion / Oil chips
  const applyOfflineTuning = () => {
    const built = buildOfflinePresetItems(
      photoState.offlinePresetId,
      photoState.portionMultiplier,
      photoState.oilLevel
    );
    photoState.items = (built.items || []).map((it) => makeDraftItem(it));
    if (photoState.result) {
      photoState.result = {
        ...photoState.result,
        matchedPresetId: photoState.offlinePresetId,
        portionMultiplier: photoState.portionMultiplier,
        oilLevel: photoState.oilLevel,
        totalCalories: built.totalCalories,
      };
    }
    renderPhotoView(container, ctx);
  };

  container.querySelector('#offline-presets-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-preset-id]');
    if (!btn) return;
    photoState.offlinePresetId = btn.dataset.presetId;
    applyOfflineTuning();
  });

  container.querySelector('#offline-portion-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-portion]');
    if (!btn) return;
    photoState.portionMultiplier = Number(btn.dataset.portion) || 1;
    applyOfflineTuning();
  });

  container.querySelector('#offline-oil-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-oil]');
    if (!btn) return;
    photoState.oilLevel = btn.dataset.oil || 'normal';
    applyOfflineTuning();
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
  container.querySelector('#btn-ai-err-queue')?.addEventListener('click', saveCurrentToPending);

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
        servingLabel: validItems.length === 1 ? `${validItems[0].grams}g` : `整餐估算 (${Math.round(t.grams)}g)`,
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
    resetChatState();
    if (pq.date) {
      ctx.state.selectedDate = pq.date;
    }
  };

  container.querySelectorAll('[data-pending-ai]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pq = pendingById.get(btn.dataset.pendingAi);
      if (!pq) return;
      if (!navigator.onLine) {
        ctx.toast('当前仍处于离线状态，请联网后重试或先用「离线初估」', 'warn');
        return;
      }
      if (!Boolean(ctx.profile?.aiConfig?.apiKey?.trim())) {
        ctx.toast('尚未填写免费 AI Key，可在上方 30 秒填入免费密钥', 'warn');
        loadPendingIntoWorkspace(pq);
        photoState.showQuickAiSetup = true;
        await renderPhotoView(container, ctx);
        container.querySelector('#photo-quick-ai-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

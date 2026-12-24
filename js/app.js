import {
  initStorage,
  getProfile,
  saveProfile,
  getAllMeals,
  getWeights,
  addOrUpdateWeight,
  setDailyTarget,
} from './storage.js';
import {
  formatDateLocal,
  shiftDate,
  calculateCalorieTarget,
  computeMacroTargets,
  kgToLb,
  lbToKg,
} from './calculator.js';
import { renderTodayView } from './views/today.js';
import { renderPhotoView } from './views/photo.js';
import { renderWeightView } from './views/weight.js';
import { renderSettingsView } from './views/settings.js';

export const MEAL_TYPES = [
  { id: 'breakfast', label: '早餐', icon: '🌅', timeHint: '06:00-10:00' },
  { id: 'lunch', label: '午餐', icon: '☀️', timeHint: '11:00-14:30' },
  { id: 'dinner', label: '晚餐', icon: '🌙', timeHint: '17:00-21:00' },
  { id: 'snack', label: '加餐', icon: '🍎', timeHint: '随时' },
];

export const ACTIVITY_OPTIONS = [
  { value: 'sedentary', label: '久坐办公（几乎不运动）', short: '久坐' },
  { value: 'light', label: '轻度活动（每周运动 1-3 次）', short: '轻度' },
  { value: 'moderate', label: '中度活动（每周运动 3-5 次）', short: '中度' },
  { value: 'active', label: '较高强度（每周运动 6-7 次）', short: '高强度' },
  { value: 'very_active', label: '极高强度（体力劳动/专业训练）', short: '极高' },
];

export const GOAL_MODES = [
  { id: 'lose', label: '科学减脂', desc: '制造温和热量缺口，稳步减重' },
  { id: 'maintain', label: '健康维持', desc: '收支平衡，保持当前体态' },
  { id: 'gain', label: '稳步增肌', desc: '适度热量盈余，配合力量训练' },
];

export const MACRO_PRESETS = [
  { id: 'balanced', label: '均衡饮食', desc: '30% 蛋白 · 40% 碳水 · 30% 脂肪', split: { proteinPct: 30, carbsPct: 40, fatPct: 30 } },
  { id: 'high_protein', label: '高蛋白减脂', desc: '35% 蛋白 · 35% 碳水 · 30% 脂肪', split: { proteinPct: 35, carbsPct: 35, fatPct: 30 } },
  { id: 'low_carb', label: '温和低碳', desc: '35% 蛋白 · 25% 碳水 · 40% 脂肪', split: { proteinPct: 35, carbsPct: 25, fatPct: 40 } },
];

const WEEKDAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function guessDefaultMealType() {
  const hour = new Date().getHours();
  if (hour < 10) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 21) return 'dinner';
  return 'snack';
}

export function formatMealTypeLabel(mealType) {
  const found = MEAL_TYPES.find((m) => m.id === mealType);
  return found ? found.label : '餐食';
}

export function formatDateCN(dateStr) {
  if (!dateStr) return '';
  const todayStr = formatDateLocal();
  const yesterdayStr = shiftDate(todayStr, -1);
  const tomorrowStr = shiftDate(todayStr, 1);

  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  const md = `${parts[1]}月${parts[2]}日`;
  const wd = WEEKDAYS_CN[dt.getDay()] || '';

  if (dateStr === todayStr) return `今天 · ${md} ${wd}`;
  if (dateStr === yesterdayStr) return `昨天 · ${md} ${wd}`;
  if (dateStr === tomorrowStr) return `明天 · ${md} ${wd}`;
  if (parts[0] !== new Date().getFullYear()) {
    return `${parts[0]}年${md} ${wd}`;
  }
  return `${md} ${wd}`;
}

export function formatWeight(kg, unit = 'kg') {
  const n = Number(kg);
  if (!Number.isFinite(n)) return '--';
  if (unit === 'lb') {
    return `${kgToLb(n).toFixed(1)} lb`;
  }
  return `${n.toFixed(1)} kg`;
}

export function formatWeightDelta(deltaKg, unit = 'kg') {
  const n = Number(deltaKg);
  if (!Number.isFinite(n)) return '--';
  const val = unit === 'lb' ? kgToLb(n) : n;
  const unitLabel = unit === 'lb' ? 'lb' : 'kg';
  const rounded = Math.abs(val) < 0.05 ? 0 : val;
  if (rounded === 0) return `0.0 ${unitLabel}`;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} ${unitLabel}`;
}

export function formatTimeHM(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

const appState = {
  activeTab: 'today',
  selectedDate: formatDateLocal(),
  profile: null,
  storageInfo: { persistent: false, backend: 'indexeddb', recoveredFromMirror: false },
  renderToken: 0,
  modalCloseHandler: null,
};

const VIEW_RENDERERS = {
  today: renderTodayView,
  photo: renderPhotoView,
  weight: renderWeightView,
  settings: renderSettingsView,
};

function getElements() {
  return {
    headerTitle: document.getElementById('header-title'),
    headerSubtitle: document.getElementById('header-subtitle'),
    statusPill: document.getElementById('header-status-pill'),
    offlineBanner: document.getElementById('offline-banner'),
    appMain: document.getElementById('app-main'),
    bottomNav: document.getElementById('bottom-nav'),
    modalRoot: document.getElementById('modal-root'),
    toastRoot: document.getElementById('toast-root'),
  };
}

function applyTheme(theme = 'auto') {
  const normalized = theme === 'light' || theme === 'dark' ? theme : 'auto';
  document.documentElement.dataset.theme = normalized;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = normalized === 'dark' || (normalized === 'auto' && prefersDark);
    metaTheme.setAttribute('content', isDark ? '#0f172a' : '#10b981');
  }
}

function updateNetworkAndStorageStatus() {
  const { offlineBanner, statusPill } = getElements();
  const online = navigator.onLine;
  const { persistent, backend } = appState.storageInfo;

  if (offlineBanner) {
    offlineBanner.classList.toggle('hidden', online);
  }
  if (statusPill) {
    statusPill.classList.toggle('offline', !online);
    statusPill.classList.toggle('is-offline', !online);
    statusPill.classList.toggle('is-persisted', online && persistent);
    if (!online) {
      statusPill.textContent = '离线模式';
      statusPill.title = '离线模式 · 所有记录安全保存至本机';
    } else if (persistent) {
      statusPill.textContent = '离线已保护';
      statusPill.title = '离线已保护 · 已获系统持久化授权';
    } else if (backend === 'indexeddb') {
      statusPill.textContent = '本地双备';
      statusPill.title = '离线就绪 · IndexedDB + LocalStorage 双重容灾';
    } else {
      statusPill.textContent = '本地存储';
      statusPill.title = '本地兼容存储模式';
    }
  }
}

function updateHeader() {
  const { headerTitle, headerSubtitle } = getElements();
  if (!headerTitle || !headerSubtitle) return;

  const target = appState.profile?.dailyCalorieTarget
    ? `${Math.round(appState.profile.dailyCalorieTarget)} kcal`
    : '';

  switch (appState.activeTab) {
    case 'today': {
      headerTitle.textContent = '今日概览';
      const dateLabel = formatDateCN(appState.selectedDate).replace(/^今天\s*·\s*/, '');
      headerSubtitle.textContent = `${dateLabel}${target ? ` · 目标 ${target}` : ''}`;
      break;
    }
    case 'photo':
      headerTitle.textContent = '拍照识卡';
      headerSubtitle.textContent = '免费 AI 视觉 + 100% 离线拼配';
      break;
    case 'weight':
      headerTitle.textContent = '体重与目标';
      headerSubtitle.textContent = '体重趋势 · 动态热量目标校准';
      break;
    case 'settings':
      headerTitle.textContent = '数据与设置';
      headerSubtitle.textContent = '持久化保护 · 备份恢复 · AI 配置';
      break;
    default:
      headerTitle.textContent = '轻卡记';
      headerSubtitle.textContent = '';
  }
}

function showToast(message, type = 'info', undoAction = null) {
  const { toastRoot } = getElements();
  if (!toastRoot) return;

  // Keep at most 2 active toasts so screen stays uncluttered
  while (toastRoot.children.length >= 2) {
    toastRoot.firstElementChild.remove();
  }

  const toastEl = document.createElement('div');
  toastEl.className = `toast toast-${type}`;
  toastEl.setAttribute('role', 'status');

  const msgSpan = document.createElement('span');
  msgSpan.className = 'toast-message';
  msgSpan.textContent = message;
  toastEl.appendChild(msgSpan);

  let dismissed = false;
  let timerId = null;

  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    if (timerId) clearTimeout(timerId);
    toastEl.classList.add('toast-leaving');
    setTimeout(() => toastEl.remove(), 220);
  };

  if (undoAction) {
    const label = typeof undoAction === 'function' ? '撤销' : (undoAction.label || '撤销');
    const handler = typeof undoAction === 'function' ? undoAction : undoAction.onUndo;
    if (typeof handler === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = label;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await handler();
        } catch (err) {
          console.error('Toast undo failed:', err);
        } finally {
          dismiss();
        }
      });
      toastEl.appendChild(btn);
    }
  }

  toastRoot.appendChild(toastEl);
  timerId = setTimeout(dismiss, undoAction ? 5500 : 3000);
}

function closeModal() {
  const { modalRoot } = getElements();
  if (!modalRoot) return;
  if (typeof appState.modalCloseHandler === 'function') {
    try {
      appState.modalCloseHandler();
    } catch (_) {
      // ignore cleanup error
    }
    appState.modalCloseHandler = null;
  }
  modalRoot.classList.add('hidden');
  modalRoot.setAttribute('aria-hidden', 'true');
  modalRoot.innerHTML = '';
  document.body.style.overflow = '';
}

function openModal(title, renderBodyFn, options = {}) {
  const { modalRoot } = getElements();
  if (!modalRoot) return;

  // Clean up any existing modal cleanly
  closeModal();

  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-role="backdrop"></div>
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-header">
        <h2 class="modal-title">${escapeHtml(title)}</h2>
        <button type="button" class="modal-close" data-role="close" aria-label="关闭">✕</button>
      </div>
      <div class="modal-body" data-role="body"></div>
    </div>
  `;

  const backdrop = modalRoot.querySelector('[data-role="backdrop"]');
  const closeBtn = modalRoot.querySelector('[data-role="close"]');
  const bodyEl = modalRoot.querySelector('[data-role="body"]');

  if (!options.preventBackdropClose && backdrop) {
    backdrop.addEventListener('click', closeModal);
  }
  if (closeBtn) {
    if (options.hideCloseButton) {
      closeBtn.classList.add('hidden');
    } else {
      closeBtn.addEventListener('click', closeModal);
    }
  }

  if (typeof options.onClose === 'function') {
    appState.modalCloseHandler = options.onClose;
  }

  modalRoot.classList.remove('hidden');
  modalRoot.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';

  if (typeof renderBodyFn === 'function' && bodyEl) {
    renderBodyFn(bodyEl, { close: closeModal });
  }
}

function confirmModal({
  title = '确认操作',
  message = '',
  confirmText = '确认',
  cancelText = '取消',
  danger = false,
  requirePhrase = '',
}) {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (val) => {
      if (resolved) return;
      resolved = true;
      closeModal();
      resolve(val);
    };

    openModal(
      title,
      (bodyEl) => {
        bodyEl.innerHTML = `
          <p class="confirm-message">${escapeHtml(message)}</p>
          ${
            requirePhrase
              ? `<div class="form-group">
                   <label class="form-label" for="confirm-phrase-input">请输入「${escapeHtml(requirePhrase)}」以确认</label>
                   <input id="confirm-phrase-input" class="input" type="text" placeholder="${escapeHtml(requirePhrase)}" autocomplete="off">
                 </div>`
              : ''
          }
          <div class="modal-footer-actions">
            <button type="button" class="btn btn-secondary" data-act="cancel">${escapeHtml(cancelText)}</button>
            <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="confirm" ${requirePhrase ? 'disabled' : ''}>${escapeHtml(confirmText)}</button>
          </div>
        `;

        const cancelBtn = bodyEl.querySelector('[data-act="cancel"]');
        const confirmBtn = bodyEl.querySelector('[data-act="confirm"]');
        const phraseInput = bodyEl.querySelector('#confirm-phrase-input');

        if (phraseInput && confirmBtn) {
          phraseInput.addEventListener('input', () => {
            confirmBtn.disabled = phraseInput.value.trim() !== requirePhrase;
          });
        }

        cancelBtn?.addEventListener('click', () => finish(false));
        confirmBtn?.addEventListener('click', () => finish(true));
      },
      {
        onClose: () => {
          if (!resolved) {
            resolved = true;
            resolve(false);
          }
        },
      }
    );
  });
}

async function renderActiveView(options = {}) {
  const token = ++appState.renderToken;
  const tab = appState.activeTab;
  const panel = document.getElementById(`view-${tab}`);
  const renderer = VIEW_RENDERERS[tab];
  if (!panel || typeof renderer !== 'function') return;

  updateHeader();

  try {
    await renderer(panel, ctx, options);
  } catch (err) {
    if (token !== appState.renderToken) return;
    console.error(`Failed to render view "${tab}":`, err);
    panel.innerHTML = `
      <div class="card empty-state">
        <p class="empty-state-title">页面加载遇到问题</p>
        <p class="text-muted">${escapeHtml(err?.message || '请稍后重试')}</p>
        <button type="button" class="btn btn-primary btn-sm" id="retry-view-btn">重新加载</button>
      </div>
    `;
    panel.querySelector('#retry-view-btn')?.addEventListener('click', () => renderActiveView());
  }
}

async function navigateTo(tab, options = {}) {
  if (!VIEW_RENDERERS[tab]) return;
  const changedTab = appState.activeTab !== tab;
  appState.activeTab = tab;

  if (options.date) {
    appState.selectedDate = options.date;
  }

  document.querySelectorAll('.view-panel').forEach((panel) => {
    const isMatch = panel.id === `view-${tab}`;
    panel.classList.toggle('active', isMatch);
  });

  document.querySelectorAll('#bottom-nav .tab-btn').forEach((btn) => {
    const isMatch = btn.dataset.tab === tab;
    btn.classList.toggle('active', isMatch);
    if (isMatch) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });

  await renderActiveView(options);

  if (changedTab) {
    const { appMain } = getElements();
    if (appMain && typeof appMain.scrollTo === 'function') {
      appMain.scrollTo({ top: 0, behavior: 'auto' });
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

const ctx = {
  get state() {
    return appState;
  },
  get profile() {
    return appState.profile;
  },
  get selectedDate() {
    return appState.selectedDate;
  },
  get activeTab() {
    return appState.activeTab;
  },
  get storageInfo() {
    return appState.storageInfo;
  },
  setSelectedDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
    appState.selectedDate = dateStr;
    renderActiveView();
  },
  setProfile(profile) {
    appState.profile = profile;
    applyTheme(profile?.theme || 'auto');
    updateHeader();
  },
  async reloadProfile() {
    appState.profile = await getProfile();
    applyTheme(appState.profile?.theme || 'auto');
    updateHeader();
    return appState.profile;
  },
  applyTheme,
  navigateTo,
  refreshCurrentView(options = {}) {
    return renderActiveView(options);
  },
  refreshHeader: updateHeader,
  toast: showToast,
  openModal,
  closeModal,
  confirmModal,
  escapeHtml,
  guessDefaultMealType,
  formatMealTypeLabel,
  formatDateCN,
  formatWeight,
  formatWeightDelta,
  formatTimeHM,
  MEAL_TYPES,
  ACTIVITY_OPTIONS,
  GOAL_MODES,
  MACRO_PRESETS,
};

function openOnboardingModal() {
  const p = appState.profile;
  const isLb = p.unit === 'lb';

  const draft = {
    gender: p.gender || 'male',
    age: p.age || 28,
    heightCm: p.heightCm || 172,
    currentWeightKg: p.currentWeightKg || 70,
    goalWeightKg: p.goalWeightKg || 65,
    activityLevel: p.activityLevel || 'moderate',
    goalMode: p.goalMode || 'lose',
    weeklyRateKg: p.weeklyRateKg || 0.5,
    macroSplit: p.macroSplit || { proteinPct: 30, carbsPct: 40, fatPct: 30 },
  };

  openModal('欢迎使用轻卡记', (bodyEl, { close }) => {
    bodyEl.innerHTML = `
      <div class="onboarding-intro">
        <p>只需 15 秒完善基础身体参数，我们将依据 <strong>Mifflin-St Jeor</strong> 科学公式为你定制每日卡路里目标。所有数据 <strong>100% 保存在本机</strong>，离线随时可用。</p>
      </div>

      <form id="onboarding-form" class="stack-md">
        <div class="form-group">
          <label class="form-label">性别</label>
          <div class="segmented-row" data-field="gender">
            <button type="button" class="chip ${draft.gender === 'male' ? 'active' : ''}" data-val="male">男</button>
            <button type="button" class="chip ${draft.gender === 'female' ? 'active' : ''}" data-val="female">女</button>
          </div>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label" for="ob-age">年龄（岁）</label>
            <input id="ob-age" class="input tabular-nums" type="number" inputmode="numeric" min="14" max="95" value="${draft.age}" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="ob-height">身高（cm）</label>
            <input id="ob-height" class="input tabular-nums" type="number" inputmode="decimal" min="120" max="230" step="0.5" value="${draft.heightCm}" required>
          </div>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label" for="ob-weight">当前体重（${isLb ? 'lb' : 'kg'}）</label>
            <input id="ob-weight" class="input tabular-nums" type="number" inputmode="decimal" min="25" max="500" step="0.1" value="${isLb ? kgToLb(draft.currentWeightKg).toFixed(1) : draft.currentWeightKg}" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="ob-goal-weight">目标体重（${isLb ? 'lb' : 'kg'}）</label>
            <input id="ob-goal-weight" class="input tabular-nums" type="number" inputmode="decimal" min="25" max="500" step="0.1" value="${isLb ? kgToLb(draft.goalWeightKg).toFixed(1) : draft.goalWeightKg}" required>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="ob-activity">日常活动量</label>
          <select id="ob-activity" class="select">
            ${ACTIVITY_OPTIONS.map(
              (opt) => `<option value="${opt.value}" ${draft.activityLevel === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
            ).join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">目标模式</label>
          <div class="segmented-row" data-field="goalMode">
            ${GOAL_MODES.map(
              (m) => `<button type="button" class="chip ${draft.goalMode === m.id ? 'active' : ''}" data-val="${m.id}">${escapeHtml(m.label)}</button>`
            ).join('')}
          </div>
        </div>

        <div class="formula-preview-box" id="ob-preview"></div>

        <div class="stack-sm">
          <button type="submit" class="btn btn-primary btn-block">开始记录（应用定制目标）</button>
          <button type="button" class="btn btn-ghost btn-block btn-sm" id="ob-skip-btn">稍后设置，先直接体验</button>
        </div>
      </form>
    `;

    const previewEl = bodyEl.querySelector('#ob-preview');
    const ageInput = bodyEl.querySelector('#ob-age');
    const heightInput = bodyEl.querySelector('#ob-height');
    const weightInput = bodyEl.querySelector('#ob-weight');
    const goalWeightInput = bodyEl.querySelector('#ob-goal-weight');
    const activitySelect = bodyEl.querySelector('#ob-activity');

    const syncDraftFromInputs = () => {
      const age = Number(ageInput.value);
      const height = Number(heightInput.value);
      const curW = Number(weightInput.value);
      const goalW = Number(goalWeightInput.value);
      if (Number.isFinite(age) && age >= 14 && age <= 95) draft.age = Math.round(age);
      if (Number.isFinite(height) && height >= 120 && height <= 230) draft.heightCm = height;
      if (Number.isFinite(curW) && curW > 20) draft.currentWeightKg = isLb ? lbToKg(curW) : curW;
      if (Number.isFinite(goalW) && goalW > 20) draft.goalWeightKg = isLb ? lbToKg(goalW) : goalW;
      draft.activityLevel = activitySelect.value;

      const res = calculateCalorieTarget({
        ...p,
        ...draft,
        manualTargetOverride: null,
      });

      previewEl.innerHTML = `
        <div class="row-between">
          <span class="formula-preview-label">推荐每日热量目标</span>
          <span class="formula-preview-kcal tabular-nums">${res.targetCalories} <small>kcal</small></span>
        </div>
        <div class="formula-preview-meta tabular-nums">
          <span>BMR ${res.bmr}</span>
          <span>·</span>
          <span>TDEE ${res.tdee}</span>
          <span>·</span>
          <span>蛋 ${res.macros.proteinG}g / 碳 ${res.macros.carbsG}g / 脂 ${res.macros.fatG}g</span>
        </div>
      `;
      return res;
    };

    bodyEl.querySelectorAll('.segmented-row').forEach((group) => {
      const field = group.dataset.field;
      group.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-val]');
        if (!btn) return;
        draft[field] = btn.dataset.val;
        group.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        syncDraftFromInputs();
      });
    });

    [ageInput, heightInput, weightInput, goalWeightInput, activitySelect].forEach((el) => {
      el.addEventListener('input', syncDraftFromInputs);
      el.addEventListener('change', syncDraftFromInputs);
    });

    syncDraftFromInputs();

    bodyEl.querySelector('#ob-skip-btn')?.addEventListener('click', async () => {
      const updated = await saveProfile({ onboardingDone: true });
      ctx.setProfile(updated);
      close();
      showToast('已跳过初始向导，随时可在「体重目标」调整档案', 'info');
    });

    bodyEl.querySelector('#onboarding-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = syncDraftFromInputs();
      const todayStr = formatDateLocal();
      const updatedProfile = await saveProfile({
        gender: draft.gender,
        age: draft.age,
        heightCm: Number(draft.heightCm.toFixed(1)),
        currentWeightKg: Number(draft.currentWeightKg.toFixed(1)),
        goalWeightKg: Number(draft.goalWeightKg.toFixed(1)),
        activityLevel: draft.activityLevel,
        goalMode: draft.goalMode,
        weeklyRateKg: draft.goalMode === 'maintain' ? 0 : draft.weeklyRateKg,
        dailyCalorieTarget: res.targetCalories,
        manualTargetOverride: null,
        onboardingDone: true,
      });

      await addOrUpdateWeight({
        date: todayStr,
        weightKg: Number(draft.currentWeightKg.toFixed(1)),
        note: '初始建档记录',
        targetAtLog: res.targetCalories,
      });

      await setDailyTarget(todayStr, {
        date: todayStr,
        targetCalories: res.targetCalories,
        proteinG: res.macros.proteinG,
        carbsG: res.macros.carbsG,
        fatG: res.macros.fatG,
        weightKg: Number(draft.currentWeightKg.toFixed(1)),
        reason: '初始个人档案计算',
      });

      ctx.setProfile(updatedProfile);
      close();
      showToast(`已开启个性化方案：每日目标 ${res.targetCalories} kcal`, 'success');
      await renderActiveView();
    });
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (window.location.protocol !== 'https:' && window.location.protocol !== 'http:') return;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          showToast('轻卡记已有新版本就绪，刷新即可生效', 'info', {
            label: '立即更新',
            onUndo: () => {
              worker.postMessage({ type: 'SKIP_WAITING' });
              window.location.reload();
            },
          });
        }
      });
    });
  } catch (err) {
    console.warn('Service worker registration skipped:', err);
  }
}

async function bootstrap() {
  // Wire Escape key for modal dismissal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const { modalRoot } = getElements();
      if (modalRoot && !modalRoot.classList.contains('hidden')) {
        closeModal();
      }
    }
  });

  // Wire bottom tab navigation
  const { bottomNav, statusPill } = getElements();
  if (bottomNav) {
    bottomNav.addEventListener('click', (e) => {
      const btn = e.target.closest('.tab-btn[data-tab]');
      if (!btn) return;
      navigateTo(btn.dataset.tab);
    });
  }

  // Clicking status pill navigates to settings storage card
  if (statusPill) {
    statusPill.style.cursor = 'pointer';
    statusPill.addEventListener('click', () => {
      navigateTo('settings');
    });
  }

  // Online / Offline & System color scheme listeners
  window.addEventListener('online', () => {
    updateNetworkAndStorageStatus();
    showToast('网络已恢复，可进行 AI 拍照识图', 'success');
    if (appState.activeTab === 'photo') {
      renderActiveView();
    }
  });
  window.addEventListener('offline', () => {
    updateNetworkAndStorageStatus();
    showToast('已切换为离线模式，记录照常本地保存', 'info');
    if (appState.activeTab === 'photo') {
      renderActiveView();
    }
  });

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSchemeChange = () => {
      if ((appState.profile?.theme || 'auto') === 'auto') {
        applyTheme('auto');
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onSchemeChange);
    }
  }

  // Register Service Worker in background
  registerServiceWorker();

  // Initialize local persistent storage
  try {
    const storageInfo = await initStorage();
    appState.storageInfo = storageInfo;
    appState.profile = await getProfile();
  } catch (err) {
    console.error('Storage initialization error:', err);
    showToast('本地存储初始化受限，已尝试降级运行', 'danger');
    appState.profile = {
      id: 'default',
      gender: 'male',
      age: 28,
      heightCm: 172,
      currentWeightKg: 70,
      goalWeightKg: 65,
      activityLevel: 'moderate',
      goalMode: 'lose',
      weeklyRateKg: 0.5,
      dailyCalorieTarget: 1950,
      autoAdjustCalories: true,
      manualTargetOverride: null,
      macroSplit: { proteinPct: 30, carbsPct: 40, fatPct: 30 },
      unit: 'kg',
      theme: 'auto',
      aiConfig: { provider: 'gemini', apiKey: '', model: 'gemini-2.5-flash', baseUrl: '' },
      onboardingDone: true,
      lastBackupAt: null,
    };
  }

  applyTheme(appState.profile.theme || 'auto');
  updateNetworkAndStorageStatus();

  // Ensure today has a daily target snapshot if missing
  try {
    const todayStr = formatDateLocal();
    const calc = calculateCalorieTarget(appState.profile);
    const targetCalories = Number(appState.profile.dailyCalorieTarget) > 0
      ? Math.round(appState.profile.dailyCalorieTarget)
      : calc.targetCalories;
    const macros = computeMacroTargets(targetCalories, appState.profile.macroSplit);
    await setDailyTarget(todayStr, {
      date: todayStr,
      targetCalories,
      proteinG: macros.proteinG,
      carbsG: macros.carbsG,
      fatG: macros.fatG,
      weightKg: appState.profile.currentWeightKg,
    });
  } catch (_) {
    // non-fatal
  }

  if (appState.storageInfo.recoveredFromMirror) {
    showToast('检测到本地数据库重建，已从容灾镜像自动恢复数据', 'success');
  }

  // Render initial Today view
  await navigateTo('today');

  // Show gentle first-launch onboarding if fresh user
  if (!appState.profile.onboardingDone) {
    try {
      const [meals, weights] = await Promise.all([getAllMeals(), getWeights()]);
      if (meals.length === 0 && weights.length === 0) {
        openOnboardingModal();
      } else {
        const updated = await saveProfile({ onboardingDone: true });
        ctx.setProfile(updated);
      }
    } catch (_) {
      // ignore
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}

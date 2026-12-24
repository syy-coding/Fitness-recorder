import {
  getStorageStats,
  exportAllData,
  importAllData,
  exportMealsCSV,
  clearAllData,
  saveProfile,
} from '../storage.js';
import { formatDateLocal } from '../calculator.js';
import {
  testAiConnection,
  listAvailableModels,
  AI_PROVIDER_PRESETS,
} from '../photo-analyzer.js';

const DEFAULT_GEMINI_MODELS = [
  { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash（推荐 · 速度快精度高）', recommended: true },
  { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash（稳定备选）' },
  { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite（轻量高速）' },
  { id: 'gemini-2.0-flash-lite', label: 'gemini-2.0-flash-lite（轻量备选）' },
  { id: 'gemini-1.5-flash', label: 'gemini-1.5-flash（经典视觉模型）' },
];

function makeModelsScopeKey(provider, baseUrl = '') {
  if (provider !== 'openai_compat') return 'gemini';
  return `openai_compat:${String(baseUrl || '').trim().replace(/\/+$/, '').toLowerCase()}`;
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 KB';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatIsoCN(iso) {
  if (!iso) return '尚未备份（建议定期存至 iCloud 文件）';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未知时间';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function formatShortTimeCN(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${hh}:${mm}`;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

async function shareOrDownloadFile(content, filename, mimeType, shareTitle) {
  const blob = new Blob([content], { type: mimeType });
  try {
    if (typeof File !== 'undefined' && navigator.share && navigator.canShare) {
      const file = new File([blob], filename, { type: mimeType });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: shareTitle,
        });
        return 'shared';
      }
    }
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return 'cancelled';
    }
  }
  triggerBlobDownload(blob, filename);
  return 'downloaded';
}

function matchPresetFromConfig(ai) {
  const presets = Array.isArray(AI_PROVIDER_PRESETS) ? AI_PROVIDER_PRESETS : [];
  if ((ai.provider || 'gemini') === 'gemini') {
    return presets.find((p) => p.id === 'gemini') || null;
  }
  const cleanUrl = String(ai.baseUrl || '').trim().replace(/\/+$/, '');
  return presets.find((p) => p.baseUrl && p.baseUrl.replace(/\/+$/, '') === cleanUrl) || null;
}

function buildModelOptions({ provider, baseUrl, currentModel, liveModels, liveScope }) {
  const scope = makeModelsScopeKey(provider, baseUrl);
  const hasMatchingLive = Array.isArray(liveModels) && liveModels.length > 0 && (!liveScope || liveScope === scope);

  const seen = new Set();
  const options = [];
  const pushOpt = (id, label, recommended = false) => {
    const cleanId = String(id || '').trim();
    if (!cleanId || seen.has(cleanId)) return;
    seen.add(cleanId);
    const displayLabel = label ? String(label) : cleanId;
    options.push({
      id: cleanId,
      label: recommended && !displayLabel.includes('推荐') ? `⭐ ${displayLabel}` : displayLabel,
      recommended,
    });
  };

  if (hasMatchingLive) {
    for (const m of liveModels) {
      pushOpt(m.id, m.label || m.id, Boolean(m.recommended));
    }
  } else if (provider === 'gemini') {
    for (const m of DEFAULT_GEMINI_MODELS) {
      pushOpt(m.id, m.label, Boolean(m.recommended));
    }
  } else {
    const preset = matchPresetFromConfig({ provider, baseUrl });
    if (preset && preset.model) {
      pushOpt(preset.model, `${preset.model}（${preset.shortLabel} 推荐）`, true);
    }
    for (const p of AI_PROVIDER_PRESETS) {
      if (p.provider === 'openai_compat' && p.model && (!preset || p.id !== preset.id)) {
        if (!baseUrl || p.baseUrl.replace(/\/+$/, '') === String(baseUrl).trim().replace(/\/+$/, '')) {
          pushOpt(p.model, `${p.model}（${p.shortLabel}）`);
        }
      }
    }
  }

  const trimmedCurrent = String(currentModel || '').trim();
  const currentInList = trimmedCurrent && seen.has(trimmedCurrent);
  if (trimmedCurrent && !currentInList) {
    options.unshift({
      id: trimmedCurrent,
      label: `${trimmedCurrent}（当前配置）`,
      recommended: false,
    });
  }

  return {
    options,
    hasMatchingLive,
    liveCount: hasMatchingLive ? liveModels.length : 0,
  };
}

export async function renderSettingsView(container, ctx, options = {}) {
  const { escapeHtml, profile } = ctx;
  const stats = await getStorageStats();

  const isStandalone =
    window.navigator.standalone === true ||
    Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

  const usageBytes = Number(stats.usageBytes) || 0;
  const quotaBytes = Number(stats.quotaBytes) || 0;
  const usagePct = quotaBytes > 0 ? Math.min(100, Math.max(1, Math.round((usageBytes / quotaBytes) * 100))) : 0;

  const ai = {
    provider: profile.aiConfig?.provider || 'gemini',
    apiKey: profile.aiConfig?.apiKey || '',
    model: profile.aiConfig?.model || 'gemini-2.5-flash',
    baseUrl: profile.aiConfig?.baseUrl || '',
    availableModels: Array.isArray(profile.aiConfig?.availableModels) ? profile.aiConfig.availableModels : [],
    modelsScope: profile.aiConfig?.modelsScope || (profile.aiConfig?.availableModels?.length ? makeModelsScopeKey(profile.aiConfig?.provider || 'gemini', profile.aiConfig?.baseUrl || '') : ''),
    modelsFetchedAt: profile.aiConfig?.modelsFetchedAt || null,
  };
  const hasAiKey = Boolean(ai.apiKey.trim());
  const matchedPreset = matchPresetFromConfig(ai);
  const initialPresetId = matchedPreset ? matchedPreset.id : '';

  const canWebShareFiles = (() => {
    try {
      if (typeof File === 'undefined' || !navigator.canShare) return false;
      return navigator.canShare({ files: [new File(['{}'], 'test.json', { type: 'application/json' })] });
    } catch (_) {
      return false;
    }
  })();

  container.innerHTML = `
    <div class="view-stack">
      <!-- 1. Data Persistence & Storage Health Card -->
      <section class="card storage-health-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">数据持久化与存储健康</h2>
            <span class="card-sub-hint">数据仅保留在你本机设备，无云端隐私泄露</span>
          </div>
          ${
            stats.persisted
              ? '<span class="badge badge-success">已获持久化授权</span>'
              : '<span class="badge badge-warn">双重镜像保护中</span>'
          }
        </div>

        <div class="storage-engine-row">
          <span class="text-secondary">存储引擎</span>
          <strong class="storage-engine-val">
            ${stats.backend === 'indexeddb' ? 'IndexedDB + LocalStorage 双重容灾' : 'LocalStorage 兼容模式'}
          </strong>
        </div>

        <div class="grid-3 storage-counts-grid">
          <div class="stat-tile">
            <span class="stat-label">饮食记录</span>
            <strong class="stat-val tabular-nums">${stats.counts?.meals ?? 0}</strong>
          </div>
          <div class="stat-tile">
            <span class="stat-label">体重记录</span>
            <strong class="stat-val tabular-nums">${stats.counts?.weights ?? 0}</strong>
          </div>
          <div class="stat-tile">
            <span class="stat-label">常用食物</span>
            <strong class="stat-val tabular-nums">${stats.counts?.customFoods ?? 0}</strong>
          </div>
        </div>

        <div class="storage-meter-wrap">
          <div class="row-between storage-meter-labels">
            <span class="text-secondary">本地空间占用</span>
            <span class="tabular-nums text-secondary">
              ${formatBytes(usageBytes)}${quotaBytes > 0 ? ` / ${formatBytes(quotaBytes)}` : '（系统按需分配）'}
            </span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${quotaBytes > 0 ? usagePct : 4}%; background:var(--accent)"></div>
          </div>
        </div>

        <div class="storage-backup-row">
          <span class="text-secondary">上次导出备份</span>
          <span class="tabular-nums">${escapeHtml(formatIsoCN(profile.lastBackupAt))}</span>
        </div>
      </section>

      <!-- 2. Backup & Restore Card -->
      <section class="card backup-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">完整储存保障 · 备份与恢复</h2>
            <span class="card-sub-hint">一键导出 JSON 到 iCloud Drive / 文件，换机或清理缓存永不丢数据</span>
          </div>
        </div>

        <div class="stack-sm">
          <button type="button" class="btn btn-primary btn-block" id="btn-export-json">
            📤 导出完整备份 (JSON)${canWebShareFiles ? ' · 存至 iCloud / 文件' : ''}
          </button>

          <div class="grid-2">
            <button type="button" class="btn btn-secondary" id="btn-import-json">
              📥 恢复备份 (JSON)
            </button>
            <button type="button" class="btn btn-secondary" id="btn-export-csv">
              📊 导出饮食明细 (CSV)
            </button>
          </div>
        </div>
      </section>

      <!-- 3. Free AI Photo Recognition Config Card -->
      <section class="card ai-config-card" id="settings-ai-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">免费 AI 拍照识图配置</h2>
            <span class="card-sub-hint">BYOK 架构 · 支持自动拉取你的 Key 实时可用模型</span>
          </div>
          <span class="badge ${hasAiKey ? 'badge-success' : 'badge-warn'}" id="ai-cfg-badge">
            ${hasAiKey ? '已配置 Key' : '离线初估模式'}
          </span>
        </div>

        <form id="ai-config-form" class="stack-sm">
          <div class="form-group">
            <label class="form-label">一键填入免费视觉服务商预设</label>
            <div class="ai-preset-grid" id="settings-ai-presets">
              ${AI_PROVIDER_PRESETS.map(
                (p) => `
                  <button type="button" class="ai-preset-chip ${initialPresetId === p.id ? 'active' : ''}" data-preset-id="${escapeHtml(p.id)}">
                    <strong>${escapeHtml(p.shortLabel)}</strong>
                    <span>${escapeHtml(p.regionHint)}</span>
                  </button>
                `
              ).join('')}
            </div>
            <div class="quick-ai-link-bar" id="settings-preset-link-bar">
              ${
                matchedPreset
                  ? `<span class="text-secondary">${escapeHtml(matchedPreset.guideTitle)}</span>
                     <a class="quick-ai-ext-link" href="${escapeHtml(matchedPreset.keyUrl)}" target="_blank" rel="noopener noreferrer">免费领取 Key ↗</a>`
                  : `<span class="text-secondary">自定义 OpenAI 兼容视觉接口</span>`
              }
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">接口协议类型</label>
            <div class="segmented-row" id="ai-provider-group">
              <button type="button" class="chip ${ai.provider === 'gemini' ? 'active' : ''}" data-provider="gemini">
                Google Gemini
              </button>
              <button type="button" class="chip ${ai.provider === 'openai_compat' ? 'active' : ''}" data-provider="openai_compat">
                OpenAI 兼容接口
              </button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="ai-api-key">API Key</label>
            <div class="password-input-wrap">
              <input id="ai-api-key" class="input" type="password" value="${escapeHtml(ai.apiKey)}" placeholder="${escapeHtml(matchedPreset?.keyPlaceholder || (ai.provider === 'gemini' ? '粘贴 AIza... 开头的免费 Gemini Key' : '粘贴 sk-... 开头的 API Key'))}" autocomplete="off" spellcheck="false">
              <button type="button" class="btn btn-ghost btn-sm password-toggle-btn" id="btn-toggle-key">显示</button>
            </div>
            <p class="field-hint">🔒 密钥仅保存在你本机 IndexedDB 中，绝不上传至任何第三方中转服务器。</p>
          </div>

          <div id="ai-openai-fields" class="${ai.provider === 'openai_compat' ? '' : 'hidden'}">
            <div class="form-group">
              <label class="form-label" for="ai-base-url">接口 Base URL</label>
              <input id="ai-base-url" class="input" type="url" value="${escapeHtml(ai.baseUrl)}" placeholder="例如 https://open.bigmodel.cn/api/paas/v4">
            </div>
          </div>

          <!-- Dynamic Model Selector (works for Gemini & OpenAI-compat) -->
          <div class="form-group">
            <div class="model-label-row">
              <label class="form-label" for="ai-model-select">视觉模型</label>
              <button type="button" class="btn btn-secondary btn-sm model-refresh-btn" id="btn-fetch-models">
                🔄 自动获取可用模型
              </button>
            </div>
            <select id="ai-model-select" class="select"></select>
            <input id="ai-custom-model" class="input hidden" type="text" placeholder="输入自定义模型 ID，例如 gemini-2.5-flash 或 glm-4v-flash" autocomplete="off" spellcheck="false">
            <p class="models-meta-hint" id="ai-models-meta"></p>
          </div>

          <div id="ai-test-result" class="ai-test-result hidden"></div>

          <div class="grid-2">
            <button type="submit" class="btn btn-primary" id="btn-save-ai-cfg">保存 AI 配置</button>
            <button type="button" class="btn btn-secondary" id="btn-test-ai">⚡ 测试连接</button>
          </div>
        </form>

        <details class="guide-accordion">
          <summary>📖 如何 0 成本申请免费 AI 拍照 Key（国内免翻墙 / 海外）？</summary>
          <div class="guide-dual-box">
            <div class="guide-section">
              <h4 class="guide-section-title">方案一：智谱 GLM-4V-Flash（国内免翻墙 · 免费视觉模型）</h4>
              <ol class="guide-steps-list">
                <li>打开 <a href="https://open.bigmodel.cn/usercenter/apikeys" target="_blank" rel="noopener noreferrer">智谱开放平台 API Keys ↗</a>，使用手机号注册登录。</li>
                <li>点击 <strong>「添加新的 API Key」</strong> 并复制生成的密钥。</li>
                <li>回到本页点击上方 <strong>「智谱免费（国内直连）」</strong> 预设（自动填入 <code>glm-4v-flash</code> 与国内直连地址），粘贴 Key 后点 <strong>「测试连接」</strong> 即可！</li>
              </ol>
            </div>

            <div class="guide-section">
              <h4 class="guide-section-title">方案二：Google Gemini（海外免费额度 · 推荐）</h4>
              <ol class="guide-steps-list">
                <li>打开 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio API Key ↗</a> 并登录 Google 账号。</li>
                <li>点击 <strong>「Create API key」</strong> 免费生成一串以 <code>AIza</code> 开头的密钥。</li>
                <li>回到本页点击 <strong>「Gemini 免费」</strong> 预设，粘贴 Key 后点 <strong>「🔄 自动获取可用模型」</strong> 或 <strong>「测试连接」</strong>，系统会自动同步你的 Key 可用模型列表！</li>
              </ol>
            </div>

            <p class="field-hint">💡 若无网或暂不配置 Key，拍照页仍提供 100% 离线餐型初估 + 份量/油盐微调 + 160+ 本地食物库拼配。</p>
          </div>
        </details>
      </section>

      <!-- 4. iOS Install as Offline Home Screen App Guide -->
      <section class="card ios-guide-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">iPhone 安装为离线桌面 App</h2>
            <span class="card-sub-hint">添加后支持全屏运行、无地址栏与飞行模式离线使用</span>
          </div>
          <span class="badge ${isStandalone ? 'badge-success' : 'badge-warn'}">
            ${isStandalone ? '✅ 桌面 App 模式' : '浏览器模式'}
          </span>
        </div>

        <ol class="ios-steps-list">
          <li>
            <span class="step-num">1</span>
            <div>使用 iPhone 自带的 <strong>Safari 浏览器</strong> 打开本页面。</div>
          </li>
          <li>
            <span class="step-num">2</span>
            <div>点击屏幕底部工具栏中央的 <strong>「分享」按钮 (□↑)</strong>。</div>
          </li>
          <li>
            <span class="step-num">3</span>
            <div>向上轻滑菜单，点击 <strong>「添加到主屏幕」</strong>，再点右上角 <strong>「添加」</strong>。</div>
          </li>
          <li>
            <span class="step-num">4</span>
            <div>以后直接点桌面 <strong>「轻卡记」</strong> 图标启动，断网也可秒开记录！</div>
          </li>
        </ol>

        <div class="ios-tip-box">
          <strong>🛡️ iOS 长期数据保存小贴士：</strong>
          添加到主屏幕并保持日常打开可显著提升 iOS 保留本地数据的优先级；同时本应用已内置 IndexedDB + LocalStorage 双重容灾镜像，建议每月点一次上方「导出完整备份」存到 iCloud 文件，万无一失。
        </div>
      </section>

      <!-- 5. App Preferences & Danger Zone -->
      <section class="card prefs-card">
        <div class="card-header">
          <h2 class="card-title">偏好设置与数据管理</h2>
        </div>

        <div class="stack-md">
          <div class="form-group">
            <label class="form-label">外观主题</label>
            <div class="segmented-row" id="pref-theme-group">
              ${[
                { val: 'auto', label: '跟随系统' },
                { val: 'light', label: '浅色' },
                { val: 'dark', label: '深色' },
              ]
                .map(
                  (t) => `<button type="button" class="chip ${(profile.theme || 'auto') === t.val ? 'active' : ''}" data-theme-val="${t.val}">${t.label}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">体重显示单位</label>
            <div class="segmented-row" id="pref-unit-group">
              <button type="button" class="chip ${(profile.unit || 'kg') === 'kg' ? 'active' : ''}" data-unit-val="kg">公斤 (kg)</button>
              <button type="button" class="chip ${profile.unit === 'lb' ? 'active' : ''}" data-unit-val="lb">磅 (lb)</button>
            </div>
          </div>

          <div class="divider"></div>

          <div class="danger-zone">
            <div>
              <h3 class="danger-title">危险操作区</h3>
              <p class="text-muted">清空本机所有饮食、体重、自定义食物、照片和配置，操作不可撤销。</p>
            </div>
            <button type="button" class="btn btn-danger btn-block" id="btn-clear-all">清空所有本地数据</button>
          </div>
        </div>
      </section>
    </div>
  `;

  // Focus & highlight AI card if navigated from Photo view
  if (options.focusAi) {
    const aiCard = container.querySelector('#settings-ai-card');
    if (aiCard) {
      setTimeout(() => {
        aiCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        aiCard.classList.add('card-highlight-pulse');
        setTimeout(() => aiCard.classList.remove('card-highlight-pulse'), 1800);
      }, 60);
    }
  }

  // Export JSON Backup
  container.querySelector('#btn-export-json')?.addEventListener('click', async () => {
    try {
      const payload = await exportAllData();
      const backupIso = payload.exportedAt || new Date().toISOString();
      if (payload?.data?.profile && typeof payload.data.profile === 'object') {
        payload.data.profile.lastBackupAt = backupIso;
      }
      const jsonText = JSON.stringify(payload, null, 2);
      const filename = `lightcal-backup-${formatDateLocal()}.json`;
      const outcome = await shareOrDownloadFile(jsonText, filename, 'application/json', '轻卡记完整数据备份');
      if (outcome !== 'cancelled') {
        const updated = await saveProfile({ lastBackupAt: backupIso });
        ctx.setProfile(updated);
        ctx.toast(
          outcome === 'shared'
            ? '已调起系统分享面板，可保存到 iCloud / 文件'
            : `完整备份已下载：${filename}`,
          'success'
        );
        await renderSettingsView(container, ctx);
      }
    } catch (err) {
      ctx.toast(`备份导出失败：${err?.message || '请重试'}`, 'danger');
    }
  });

  // Export CSV
  container.querySelector('#btn-export-csv')?.addEventListener('click', async () => {
    try {
      const csvText = await exportMealsCSV();
      const filename = `lightcal-meals-${formatDateLocal()}.csv`;
      const outcome = await shareOrDownloadFile(csvText, filename, 'text/csv;charset=utf-8', '轻卡记饮食明细 CSV');
      if (outcome !== 'cancelled') {
        ctx.toast(
          outcome === 'shared' ? '已调起 CSV 分享面板' : `饮食明细已导出：${filename}`,
          'success'
        );
      }
    } catch (err) {
      ctx.toast(`CSV 导出失败：${err?.message || '请重试'}`, 'danger');
    }
  });

  // Import JSON Backup Modal
  container.querySelector('#btn-import-json')?.addEventListener('click', () => {
    openImportBackupModal(ctx, () => renderSettingsView(container, ctx));
  });

  // Dynamic AI Config + Live Model Discovery State
  let selectedProvider = ai.provider;
  let liveModels = ai.availableModels;
  let liveModelsScope = ai.modelsScope;
  let liveModelsFetchedAt = ai.modelsFetchedAt;
  let lastAutoFetchedKey = ai.apiKey;
  let isFetchingModels = false;

  const presetsGroup = container.querySelector('#settings-ai-presets');
  const presetLinkBar = container.querySelector('#settings-preset-link-bar');
  const providerGroup = container.querySelector('#ai-provider-group');
  const openaiFields = container.querySelector('#ai-openai-fields');
  const apiKeyInput = container.querySelector('#ai-api-key');
  const baseUrlInput = container.querySelector('#ai-base-url');
  const modelSelect = container.querySelector('#ai-model-select');
  const customModelInput = container.querySelector('#ai-custom-model');
  const modelsMetaEl = container.querySelector('#ai-models-meta');
  const fetchModelsBtn = container.querySelector('#btn-fetch-models');
  const testResultEl = container.querySelector('#ai-test-result');

  const getSelectedModelValue = () => {
    if (!modelSelect) return ai.model || 'gemini-2.5-flash';
    if (modelSelect.value === '__custom__') {
      return (customModelInput?.value || '').trim();
    }
    return (modelSelect.value || '').trim();
  };

  const renderModelDropdown = (preferredModel) => {
    if (!modelSelect) return;
    const baseUrl = selectedProvider === 'openai_compat' ? (baseUrlInput?.value || '').trim() : '';
    const built = buildModelOptions({
      provider: selectedProvider,
      baseUrl,
      currentModel: preferredModel,
      liveModels,
      liveScope: liveModelsScope,
    });

    modelSelect.innerHTML = [
      ...built.options.map(
        (opt) => `<option value="${escapeHtml(opt.id)}">${escapeHtml(opt.label)}</option>`
      ),
      '<option value="__custom__">✏️ 自定义输入模型名...</option>',
    ].join('');

    const targetVal = String(preferredModel || '').trim();
    if (targetVal && built.options.some((o) => o.id === targetVal)) {
      modelSelect.value = targetVal;
      customModelInput?.classList.add('hidden');
    } else if (built.options.length > 0 && !targetVal) {
      modelSelect.value = built.options[0].id;
      customModelInput?.classList.add('hidden');
    } else if (targetVal) {
      modelSelect.value = '__custom__';
      if (customModelInput) {
        customModelInput.value = targetVal;
        customModelInput.classList.remove('hidden');
      }
    } else {
      modelSelect.value = '__custom__';
      customModelInput?.classList.remove('hidden');
    }

    if (modelsMetaEl) {
      if (built.hasMatchingLive) {
        const tsText = liveModelsFetchedAt ? ` · 更新于 ${formatShortTimeCN(liveModelsFetchedAt)}` : '';
        modelsMetaEl.textContent = `✅ 已同步 ${built.liveCount} 个你的 Key 实时可用模型${tsText}`;
        modelsMetaEl.classList.add('is-live');
      } else {
        modelsMetaEl.textContent =
          selectedProvider === 'gemini'
            ? '粘贴 Key 后点击「🔄 自动获取可用模型」，避免 404 模型不可用'
            : '可点「🔄 自动获取可用模型」同步列表，或选「自定义输入模型名」手动填写';
        modelsMetaEl.classList.remove('is-live');
      }
    }
  };

  const syncProviderFields = (provider, nextModel) => {
    selectedProvider = provider;
    providerGroup?.querySelectorAll('button[data-provider]').forEach((b) => {
      b.classList.toggle('active', b.dataset.provider === provider);
    });
    openaiFields?.classList.toggle('hidden', provider !== 'openai_compat');
    renderModelDropdown(nextModel !== undefined ? nextModel : getSelectedModelValue());
  };

  modelSelect?.addEventListener('change', () => {
    if (modelSelect.value === '__custom__') {
      customModelInput?.classList.remove('hidden');
      customModelInput?.focus();
    } else {
      customModelInput?.classList.add('hidden');
    }
  });

  // Initial model dropdown render
  renderModelDropdown(ai.model);

  const collectAiDraft = () => {
    const baseUrl = selectedProvider === 'openai_compat' ? (baseUrlInput?.value || '').trim() : '';
    const scope = makeModelsScopeKey(selectedProvider, baseUrl);
    const model = getSelectedModelValue() || (selectedProvider === 'gemini' ? 'gemini-2.5-flash' : 'glm-4v-flash');
    const keepLive = Array.isArray(liveModels) && liveModels.length > 0 && (!liveModelsScope || liveModelsScope === scope);
    return {
      provider: selectedProvider,
      apiKey: (apiKeyInput?.value || '').trim(),
      model,
      baseUrl,
      availableModels: keepLive ? liveModels : [],
      modelsScope: keepLive ? scope : '',
      modelsFetchedAt: keepLive ? liveModelsFetchedAt : null,
    };
  };

  const runLiveModelDiscovery = async ({ quiet = false, persist = true } = {}) => {
    if (isFetchingModels) return null;
    const cfg = collectAiDraft();
    if (!cfg.apiKey) {
      if (!quiet) ctx.toast('请先粘贴 API Key 再获取可用模型列表', 'warn');
      return null;
    }
    if (!navigator.onLine) {
      if (!quiet) ctx.toast('当前处于离线状态，联网后可获取可用模型', 'warn');
      return null;
    }

    isFetchingModels = true;
    if (fetchModelsBtn) {
      fetchModelsBtn.disabled = true;
      fetchModelsBtn.textContent = '获取中…';
    }

    try {
      const res = await listAvailableModels(cfg);
      if (res.ok && Array.isArray(res.models) && res.models.length > 0) {
        const scope = makeModelsScopeKey(cfg.provider, cfg.baseUrl);
        const nowIso = new Date().toISOString();
        liveModels = res.models;
        liveModelsScope = scope;
        liveModelsFetchedAt = nowIso;
        lastAutoFetchedKey = cfg.apiKey;

        const currentExists = res.models.some((m) => m.id === cfg.model);
        const switched = !currentExists && Boolean(res.recommendedModel);
        const nextModel = switched ? res.recommendedModel : (cfg.model || res.recommendedModel || res.models[0].id);

        renderModelDropdown(nextModel);

        if (persist) {
          const updated = await saveProfile({
            aiConfig: {
              provider: cfg.provider,
              apiKey: cfg.apiKey,
              baseUrl: cfg.baseUrl,
              model: nextModel,
              availableModels: res.models,
              modelsScope: scope,
              modelsFetchedAt: nowIso,
            },
          });
          ctx.setProfile(updated);
          const badge = container.querySelector('#ai-cfg-badge');
          if (badge) {
            badge.className = 'badge badge-success';
            badge.textContent = '已同步模型';
          }
        }

        if (switched) {
          ctx.toast(`已同步 ${res.models.length} 个可用模型，已自动切换为 ${nextModel}`, 'success');
        } else if (!quiet) {
          ctx.toast(res.message || `已同步 ${res.models.length} 个可用模型`, 'success');
        }
        return { ...res, selectedModel: nextModel, switched };
      }

      if (!quiet) {
        ctx.toast(res.message || '未能拉取模型列表，可手动选择或输入模型名', 'warn');
      }
      return res;
    } catch (err) {
      if (!quiet) {
        ctx.toast(`获取可用模型失败：${err?.message || '网络异常'}`, 'warn');
      }
      return null;
    } finally {
      isFetchingModels = false;
      if (fetchModelsBtn) {
        fetchModelsBtn.disabled = false;
        fetchModelsBtn.textContent = '🔄 自动获取可用模型';
      }
    }
  };

  fetchModelsBtn?.addEventListener('click', () => runLiveModelDiscovery({ quiet: false, persist: true }));

  // Auto-discover available models when user pastes/changes a Gemini key and blurs
  apiKeyInput?.addEventListener('blur', () => {
    const keyVal = (apiKeyInput.value || '').trim();
    if (!keyVal || keyVal.length < 25 || !navigator.onLine) return;
    if (selectedProvider !== 'gemini') return;
    const scope = makeModelsScopeKey('gemini', '');
    const alreadyFetchedForKey = keyVal === lastAutoFetchedKey && liveModels.length > 0 && liveModelsScope === scope;
    if (!alreadyFetchedForKey) {
      lastAutoFetchedKey = keyVal;
      runLiveModelDiscovery({ quiet: true, persist: true });
    }
  });

  presetsGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-preset-id]');
    if (!btn) return;
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === btn.dataset.presetId);
    if (!preset) return;

    presetsGroup.querySelectorAll('button[data-preset-id]').forEach((b) => b.classList.toggle('active', b === btn));
    if (baseUrlInput) baseUrlInput.value = preset.baseUrl || '';

    const targetScope = makeModelsScopeKey(preset.provider, preset.baseUrl || '');
    const cachedMatch = liveModels.length > 0 && liveModelsScope === targetScope;
    const targetModel = cachedMatch
      ? (liveModels.find((m) => m.recommended)?.id || liveModels[0].id)
      : (preset.model || '');

    syncProviderFields(preset.provider, targetModel);

    if (apiKeyInput) {
      apiKeyInput.placeholder = preset.keyPlaceholder || '';
    }
    if (presetLinkBar) {
      presetLinkBar.innerHTML = `
        <span class="text-secondary">${escapeHtml(preset.guideTitle)}</span>
        <a class="quick-ai-ext-link" href="${escapeHtml(preset.keyUrl)}" target="_blank" rel="noopener noreferrer">免费领取 Key ↗</a>
      `;
    }
    ctx.toast(`已切换至「${preset.shortLabel}」预设`, 'info');
  });

  providerGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-provider]');
    if (!btn) return;
    const nextProvider = btn.dataset.provider;
    const defaultModel = nextProvider === 'gemini' ? 'gemini-2.5-flash' : (baseUrlInput?.value ? getSelectedModelValue() : 'glm-4v-flash');
    syncProviderFields(nextProvider, defaultModel);
    if (apiKeyInput) {
      apiKeyInput.placeholder =
        selectedProvider === 'gemini'
          ? '粘贴 AIza... 开头的免费 Gemini Key'
          : '粘贴 sk-... 开头的 API Key';
    }
  });

  baseUrlInput?.addEventListener('change', () => {
    renderModelDropdown(getSelectedModelValue());
  });

  container.querySelector('#btn-toggle-key')?.addEventListener('click', (e) => {
    if (!apiKeyInput) return;
    const isHidden = apiKeyInput.type === 'password';
    apiKeyInput.type = isHidden ? 'text' : 'password';
    e.currentTarget.textContent = isHidden ? '隐藏' : '显示';
  });

  container.querySelector('#ai-config-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = container.querySelector('#btn-save-ai-cfg');
    let cfg = collectAiDraft();

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = '保存中…';
    }

    try {
      const updated = await saveProfile({ aiConfig: cfg });
      ctx.setProfile(updated);

      // Best-effort auto-fetch if key present & no live models cached for current scope yet
      const scope = makeModelsScopeKey(cfg.provider, cfg.baseUrl);
      const needsFetch = cfg.apiKey.length >= 25 && navigator.onLine && (!liveModels.length || liveModelsScope !== scope);
      if (needsFetch) {
        const disc = await runLiveModelDiscovery({ quiet: true, persist: true });
        if (disc?.ok && disc.switched) {
          // Toast already shown by runLiveModelDiscovery
          return;
        }
      }

      ctx.toast(cfg.apiKey ? `AI 拍照配置已保存（模型：${ctx.profile?.aiConfig?.model || cfg.model}）` : '已清除 API Key，当前使用离线初估模式', 'success');
      await renderSettingsView(container, ctx);
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = '保存 AI 配置';
      }
    }
  });

  container.querySelector('#btn-test-ai')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const cfg = collectAiDraft();
    if (!cfg.apiKey) {
      ctx.toast('请先粘贴 API Key 再测试连接', 'warn');
      return;
    }
    if (!navigator.onLine) {
      ctx.toast('当前设备处于离线状态，联网后再测试连接', 'warn');
      return;
    }

    btn.disabled = true;
    btn.textContent = '测试中…';
    if (testResultEl) {
      testResultEl.className = 'ai-test-result ai-test-pending';
      testResultEl.textContent = '正在测试模型连通性（若当前模型 404 将自动发现可用模型）…';
    }

    try {
      const res = await testAiConnection(cfg);
      const scope = makeModelsScopeKey(cfg.provider, cfg.baseUrl);
      const nowIso = new Date().toISOString();

      if (Array.isArray(res.availableModels) && res.availableModels.length > 0) {
        liveModels = res.availableModels;
        liveModelsScope = scope;
        liveModelsFetchedAt = nowIso;
        lastAutoFetchedKey = cfg.apiKey;
      }

      if (res.ok) {
        const finalModel = res.resolvedModel || cfg.model;
        const switched = Boolean(res.resolvedModel && res.resolvedModel !== cfg.model);
        renderModelDropdown(finalModel);

        const updated = await saveProfile({
          aiConfig: {
            provider: cfg.provider,
            apiKey: cfg.apiKey,
            baseUrl: cfg.baseUrl,
            model: finalModel,
            availableModels: liveModelsScope === scope ? liveModels : cfg.availableModels,
            modelsScope: liveModelsScope === scope ? scope : cfg.modelsScope,
            modelsFetchedAt: liveModelsScope === scope ? liveModelsFetchedAt : cfg.modelsFetchedAt,
          },
        });
        ctx.setProfile(updated);

        const badge = container.querySelector('#ai-cfg-badge');
        if (badge) {
          badge.className = 'badge badge-success';
          badge.textContent = '已验证可用';
        }

        if (testResultEl) {
          testResultEl.className = 'ai-test-result ai-test-ok';
          testResultEl.textContent = switched
            ? `✅ 原模型（${cfg.model}）不可用，已自动切换并保存为 ${finalModel}！`
            : `✅ ${res.message || `连接成功（当前模型：${finalModel}）`}`;
        }

        ctx.toast(
          switched
            ? `原模型不可用，已自动切换并保存为 ${finalModel}`
            : `连接成功，已自动保存配置（${finalModel}）`,
          'success'
        );
      } else {
        if (liveModels.length > 0 && liveModelsScope === scope) {
          renderModelDropdown(cfg.model);
        }
        if (testResultEl) {
          testResultEl.className = 'ai-test-result ai-test-fail';
          testResultEl.textContent = `❌ ${res.message || '连接测试未通过'}`;
        }
        ctx.toast('连接测试未通过，请检查下方提示', 'warn');
      }
    } catch (err) {
      if (testResultEl) {
        testResultEl.className = 'ai-test-result ai-test-fail';
        testResultEl.textContent = `❌ 测试失败：${err?.message || '网络异常'}`;
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '⚡ 测试连接';
    }
  });

  // Theme & Unit Preferences
  container.querySelector('#pref-theme-group')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-theme-val]');
    if (!btn) return;
    const theme = btn.dataset.themeVal;
    const updated = await saveProfile({ theme });
    ctx.setProfile(updated);
    container.querySelectorAll('#pref-theme-group button').forEach((b) => b.classList.toggle('active', b === btn));
    ctx.toast('外观主题已更新', 'info');
  });

  container.querySelector('#pref-unit-group')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-unit-val]');
    if (!btn) return;
    const unit = btn.dataset.unitVal;
    const updated = await saveProfile({ unit });
    ctx.setProfile(updated);
    container.querySelectorAll('#pref-unit-group button').forEach((b) => b.classList.toggle('active', b === btn));
    ctx.toast(`体重单位已切换为 ${unit === 'lb' ? '磅 (lb)' : '公斤 (kg)'}`, 'info');
  });

  // Danger Zone: Clear All Data
  container.querySelector('#btn-clear-all')?.addEventListener('click', async () => {
    const confirmed = await ctx.confirmModal({
      title: '清空所有本地数据',
      message: '此操作将永久删除本机所有饮食记录、餐食照片、体重历史、常用食物和个人档案。建议先导出完整 JSON 备份！',
      confirmText: '确认永久清空',
      cancelText: '先取消',
      danger: true,
      requirePhrase: '清空',
    });
    if (!confirmed) return;

    await clearAllData();
    await ctx.reloadProfile();
    ctx.toast('已清空所有本地数据并恢复初始状态', 'info');
    await renderSettingsView(container, ctx);
  });
}

function openImportBackupModal(ctx, onImported) {
  const { escapeHtml } = ctx;
  let parsedPayload = null;
  let selectedMode = 'merge';

  ctx.openModal('恢复备份（导入 JSON）', (bodyEl, { close }) => {
    bodyEl.innerHTML = `
      <div class="stack-md">
        <div class="form-group">
          <label class="form-label">1. 选择恢复模式</label>
          <div class="import-mode-grid" id="import-mode-group">
            <button type="button" class="import-mode-card active" data-mode="merge">
              <strong>智能合并（推荐）</strong>
              <span>保留现有记录，并合入备份文件中的历史数据</span>
            </button>
            <button type="button" class="import-mode-card" data-mode="replace">
              <strong>完整覆盖恢复</strong>
              <span>清空当前设备数据，完全还原为备份文件内容</span>
            </button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="import-file-input">2. 选择备份文件 (.json)</label>
          <input id="import-file-input" class="input" type="file" accept=".json,application/json">
        </div>

        <div id="import-preview-box" class="import-preview-box hidden"></div>

        <div class="modal-footer-actions">
          <button type="button" class="btn btn-secondary" id="import-cancel-btn">取消</button>
          <button type="button" class="btn btn-primary" id="import-confirm-btn" disabled>开始恢复数据</button>
        </div>
      </div>
    `;

    const modeGroup = bodyEl.querySelector('#import-mode-group');
    const fileInput = bodyEl.querySelector('#import-file-input');
    const previewBox = bodyEl.querySelector('#import-preview-box');
    const confirmBtn = bodyEl.querySelector('#import-confirm-btn');

    modeGroup.addEventListener('click', (e) => {
      const card = e.target.closest('[data-mode]');
      if (!card) return;
      selectedMode = card.dataset.mode;
      modeGroup.querySelectorAll('[data-mode]').forEach((c) => c.classList.toggle('active', c === card));
    });

    fileInput.addEventListener('change', async () => {
      parsedPayload = null;
      confirmBtn.disabled = true;
      const file = fileInput.files?.[0];
      if (!file) {
        previewBox.classList.add('hidden');
        return;
      }

      try {
        const text = await file.text();
        const obj = JSON.parse(text);
        if (!obj || typeof obj !== 'object' || obj.app !== 'CalorieTrack' || obj.version !== 1 || !obj.data || typeof obj.data !== 'object') {
          throw new Error('文件结构不符合轻卡记备份格式（请确认是本应用导出的 v1 JSON 备份）');
        }
        const d = obj.data;
        const mealsCount = Array.isArray(d.meals) ? d.meals.length : 0;
        const weightsCount = Array.isArray(d.weights) ? d.weights.length : 0;
        const customCount = Array.isArray(d.customFoods) ? d.customFoods.length : 0;
        const targetsCount = Array.isArray(d.dailyTargets)
          ? d.dailyTargets.length
          : (d.dailyTargets && typeof d.dailyTargets === 'object' ? Object.keys(d.dailyTargets).length : 0);

        parsedPayload = obj;
        confirmBtn.disabled = false;
        previewBox.className = 'import-preview-box import-preview-valid';
        previewBox.innerHTML = `
          <strong>✅ 备份文件校验通过</strong>
          <div class="import-preview-meta tabular-nums">
            <span>备份时间：${escapeHtml(formatIsoCN(obj.exportedAt))}</span>
            <span>包含：饮食 ${mealsCount} 条 · 体重 ${weightsCount} 条 · 常用食物 ${customCount} 项 · 目标快照 ${targetsCount} 条</span>
          </div>
        `;
      } catch (err) {
        previewBox.className = 'import-preview-box import-preview-error';
        previewBox.innerHTML = `<strong>❌ 无法解析备份文件</strong><p>${escapeHtml(err?.message || '请确认选择的是正确的 .json 备份文件')}</p>`;
      }
    });

    bodyEl.querySelector('#import-cancel-btn')?.addEventListener('click', close);

    confirmBtn.addEventListener('click', async () => {
      if (!parsedPayload) return;
      confirmBtn.disabled = true;
      confirmBtn.textContent = '正在恢复…';
      try {
        const res = await importAllData(parsedPayload, selectedMode);
        await ctx.reloadProfile();
        close();
        const imp = res?.imported || {};
        ctx.toast(
          `恢复成功：饮食 ${imp.meals ?? 0} 条、体重 ${imp.weights ?? 0} 条、常用食物 ${imp.customFoods ?? 0} 项`,
          'success'
        );
        if (typeof onImported === 'function') await onImported();
      } catch (err) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = '开始恢复数据';
        ctx.toast(`导入失败：${err?.message || '数据格式错误'}`, 'danger');
      }
    });
  });
}

/**
 * Photo Calorie Analysis & Conversational Refinement Module (Zero-Build Vanilla ESM)
 *
 * Mode A: Online Free-Tier AI Vision (BYOK, $0 backend)
 *   - Google Gemini direct browser HTTPS POST with iOS network-wake retry,
 *     live model discovery (/v1beta/models), and 4-model self-healing across 404/429/503/JSON errors.
 *   - OpenAI-compatible Vision API (/chat/completions): Zhipu GLM-4V-Flash (mainland China direct),
 *     SiliconFlow, OpenRouter, etc.
 *   - Multi-turn conversational calorie refinement (`refineMealAnalysisWithChat`) re-evaluating
 *     the meal photo + current item breakdown + user corrections.
 *   - Never silently dumps API-key users into offline estimates on AI failure (`mode: 'ai_error'`).
 * Mode B: 100% Offline Photo Analyzer & Local Quick-Correction Rules
 *   - On-device Canvas HSV color-region & brightness analysis (honestly labeled as offline estimate)
 *   - Realistic meal archetypes (`OFFLINE_MEAL_PRESETS`) + local `FOOD_DB` quick picks
 *   - Deterministic Chinese local refinement helper (`refineItemsLocally`)
 */

import { FOOD_DB, computeFoodNutrition } from './food-db.js';

const AI_REQUEST_TIMEOUT_MS = 45000;
const TEST_REQUEST_TIMEOUT_MS = 15000;
const MODEL_LIST_TIMEOUT_MS = 15000;
const BEST_EFFORT_MODEL_LIST_TIMEOUT_MS = 6000;
const IOS_OFFLINE_SETTLE_MS = 350;
const TRANSIENT_RETRY_DELAY_MS = 900;
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

const GEMINI_STATIC_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-flash-latest'
];

const GEMINI_EXCLUDED_MODEL_RE =
  /(embedding|aqa|imagen|veo|tts|audio|native-audio|(^|[-_])live($|[-_])|dialog|robotics|computer-use|deep-research|bisection|image-generation)/i;

const OPENAI_VISION_MODEL_RE =
  /(vl|vision|4v|4o|gemini|claude|flash|omni|pixtral|llava|internvl)/i;

const OPENAI_NON_CHAT_MODEL_RE =
  /(embedding|rerank|whisper|tts|speech|audio|dall-e|flux|stable-diffusion|sdxl|moderation|bge-|gte-)/i;

// Tiny valid 1x1 PNG used ONLY as a fallback probe when a vision-only endpoint rejects text-only pings with 400
const TINY_PROBE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export const AI_PROVIDER_PRESETS = [
  {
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
  },
  {
    id: 'zhipu',
    label: '智谱 GLM-4V-Flash（免费直连）',
    shortLabel: '智谱免费（国内直连）',
    regionHint: '国内免翻墙 · 免费视觉模型',
    provider: 'openai_compat',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4v-flash',
    keyPlaceholder: '粘贴智谱开放平台 API Key',
    keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    guideTitle: '智谱开放平台免费申请（国内直连）',
  },
  {
    id: 'siliconflow',
    label: '硅基流动（Qwen2.5-VL）',
    shortLabel: '硅基流动',
    regionHint: '国内高速 · 视觉模型',
    provider: 'openai_compat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct',
    keyPlaceholder: '粘贴 sk-... 开头的硅基流动 Key',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    guideTitle: '硅基流动 API Key',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter（多模型聚合）',
    shortLabel: 'OpenRouter',
    regionHint: '海外多款免费视觉模型',
    provider: 'openai_compat',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'qwen/qwen2.5-vl-72b-instruct:free',
    keyPlaceholder: '粘贴 sk-or-... 开头的 OpenRouter Key',
    keyUrl: 'https://openrouter.ai/keys',
    guideTitle: 'OpenRouter API Key',
  },
];

export const OFFLINE_MEAL_PRESETS = [
  {
    id: 'fitness_bowl',
    label: '健身减脂餐',
    icon: '🥗',
    desc: '糙米饭 + 煎鸡胸肉 + 清炒西兰花，约 470 kcal',
    items: [
      { name: '糙米饭', grams: 150, calories: 170, protein: 3.8, carbs: 35.4, fat: 1.4 },
      { name: '煎鸡胸肉', grams: 150, calories: 210, protein: 36.5, carbs: 1.5, fat: 6.2 },
      { name: '清炒西兰花', grams: 150, calories: 90, protein: 4.8, carbs: 8.2, fat: 4.2 },
    ],
  },
  {
    id: 'rice_box',
    label: '盖饭/盒饭',
    icon: '🍱',
    desc: '白米饭 + 荤菜炒肉 + 炒时蔬，约 680 kcal',
    items: [
      { name: '白米饭', grams: 200, calories: 232, protein: 5.2, carbs: 51.8, fat: 0.6 },
      { name: '荤菜炒肉', grams: 140, calories: 338, protein: 21.0, carbs: 9.5, fat: 24.0 },
      { name: '炒时蔬', grams: 120, calories: 110, protein: 2.5, carbs: 6.8, fat: 8.1 },
    ],
  },
  {
    id: 'noodles',
    label: '汤面/粉面',
    icon: '🍜',
    desc: '煮面条/米粉 + 牛肉/浇头 + 汤底配菜，约 540 kcal',
    items: [
      { name: '煮面条/米粉', grams: 250, calories: 285, protein: 9.0, carbs: 58.5, fat: 1.6 },
      { name: '牛肉/浇头', grams: 80, calories: 165, protein: 17.6, carbs: 4.5, fat: 8.5 },
      { name: '汤底与配菜', grams: 100, calories: 90, protein: 2.5, carbs: 5.5, fat: 6.4 },
    ],
  },
  {
    id: 'home_stirfry',
    label: '家常两菜一饭',
    icon: '🍲',
    desc: '白米饭 + 番茄炒蛋 + 清炒青菜，约 620 kcal',
    items: [
      { name: '白米饭', grams: 180, calories: 209, protein: 4.7, carbs: 46.6, fat: 0.5 },
      { name: '番茄炒蛋', grams: 150, calories: 265, protein: 11.0, carbs: 10.0, fat: 20.1 },
      { name: '清炒青菜', grams: 120, calories: 146, protein: 2.6, carbs: 6.0, fat: 12.4 },
    ],
  },
  {
    id: 'salad_light',
    label: '轻食沙拉碗',
    icon: '🥬',
    desc: '生菜蔬菜沙拉 + 鸡胸/虾仁/鸡蛋 + 酱料坚果，约 350 kcal',
    items: [
      { name: '生菜蔬菜沙拉', grams: 180, calories: 45, protein: 2.5, carbs: 7.5, fat: 0.6 },
      { name: '鸡胸/虾仁/鸡蛋', grams: 120, calories: 175, protein: 27.0, carbs: 1.5, fat: 6.8 },
      { name: '沙拉酱/坚果', grams: 25, calories: 130, protein: 2.5, carbs: 4.5, fat: 11.4 },
    ],
  },
  {
    id: 'breakfast_combo',
    label: '早餐组合',
    icon: '🍳',
    desc: '全麦面包/包子 + 水煮鸡蛋 + 牛奶/拿铁，约 410 kcal',
    items: [
      { name: '全麦面包/包子', grams: 100, calories: 225, protein: 8.5, carbs: 40.5, fat: 3.2 },
      { name: '水煮鸡蛋', grams: 60, calories: 85, protein: 7.8, carbs: 0.7, fat: 5.7 },
      { name: '牛奶/拿铁', grams: 250, calories: 100, protein: 7.5, carbs: 11.5, fat: 2.7 },
    ],
  },
  {
    id: 'fast_food',
    label: '快餐/汉堡/炸鸡',
    icon: '🍔',
    desc: '汉堡/披萨主餐 + 薯条/炸鸡配餐，约 780 kcal',
    items: [
      { name: '汉堡/披萨主餐', grams: 220, calories: 500, protein: 24.5, carbs: 46.0, fat: 24.2 },
      { name: '薯条/炸鸡配餐', grams: 100, calories: 280, protein: 8.0, carbs: 29.0, fat: 14.7 },
    ],
  },
  {
    id: 'drink_snack',
    label: '饮品/水果/加餐',
    icon: '☕',
    desc: '拿铁/奶茶/水果拼盘，约 230 kcal',
    items: [
      { name: '拿铁/奶茶/水果拼盘', grams: 250, calories: 230, protein: 4.5, carbs: 36.5, fat: 7.3 },
    ],
  },
];

const MEAL_ANALYSIS_PROMPT = `你是一位专业的中国注册营养师，擅长识别中餐家常菜、外卖、食堂套餐、面点小吃、饮品以及西餐/轻食健身餐。
请仔细观察图片中的食物与饮品，估算每种可见食物的名称、克重与营养成分，并严格仅输出一个合法的 JSON 对象（不要输出任何 Markdown 代码块标记或额外说明文字）。

输出 JSON 结构必须严格符合以下格式：
{
  "items": [
    {
      "name": "具体食物名称（简体中文，如：白米饭、清炒西兰花、煎鸡胸肉）",
      "grams": 150,
      "calories": 174,
      "protein": 3.9,
      "carbs": 38.9,
      "fat": 0.4,
      "confidence": "high"
    }
  ],
  "summary": "1-2句简体中文总结本餐热量密度、主食/蛋白/蔬果结构",
  "tips": "1-2句实用的简体中文饮食优化建议（如补充蛋白、控制油脂或搭配蔬菜）"
}

估算规则：
1. 根据餐盘、碗、筷子或杯子的常见尺寸合理估算克重（grams 必须为正整数）。
2. calories（千卡）为非负整数；protein、carbs、fat（克）保留 1 位小数，并与热量大致自洽（蛋白*4 + 碳水*4 + 脂肪*9 ≈ 热量）。
3. 若菜品明显含烹调油或酱汁，请将合理油脂热量计入该菜品，或单独列出一项。
4. confidence 只能是 "high"、"medium" 或 "low" 之一。
5. 如果图片中未发现明显食物或画面过于模糊无法判断，请返回 "items": []，并在 summary 与 tips 中诚实说明原因。`;

/**
 * Semantic buckets used to map offline visual color cues to real FOOD_DB entries
 * without relying on hardcoded food IDs.
 */
const OFFLINE_CUE_BUCKETS = {
  green: {
    keywords: [
      '西兰花', '生菜', '沙拉', '黄瓜', '菠菜', '油麦菜', '青菜', '空心菜',
      '上海青', '芹菜', '牛油果', '芦笋', '菜心', '生菜沙拉', '清炒西兰花', '秋葵'
    ],
    categories: ['vegetable', 'veg', 'salad', 'fruit']
  },
  warmProteinGrain: {
    keywords: [
      '鸡胸肉', '鸡蛋', '卤鸡腿', '瘦牛肉', '宫保鸡丁', '全麦面包', '红薯',
      '玉米', '煎饼果子', '饺子', '包子', '面条', '拌面', '鸡腿', '牛肉'
    ],
    categories: ['protein', 'meat', 'staple', 'dish', 'fastfood']
  },
  lightNeutral: {
    keywords: [
      '米饭', '白米饭', '糙米饭', '豆腐', '燕麦', '馒头', '无糖酸奶',
      '酸奶', '牛奶', '豆浆', '面条', '粥', '水煮蛋', '清蒸鲈鱼', '虾仁'
    ],
    categories: ['staple', 'dairy', 'protein']
  },
  redOrange: {
    keywords: [
      '番茄炒蛋', '三文鱼', '圣女果', '红烧肉', '麻辣烫', '牛肉面',
      '虾仁', '苹果', '番茄', '胡萝卜', '草莓', '西瓜', '木瓜'
    ],
    categories: ['dish', 'fruit', 'protein']
  },
  darkRich: {
    keywords: [
      '美式咖啡', '拿铁', '黑巧克力', '珍珠奶茶', '可乐', '牛肉',
      '红烧肉', '卤鸡腿', '卤蛋', '坚果', '蓝莓', '黑芝麻', '海带'
    ],
    categories: ['drink', 'beverage', 'snack', 'dish']
  },
  balancedDefaults: {
    keywords: [
      '米饭', '鸡胸肉', '鸡蛋', '清炒西兰花', '番茄炒蛋', '生菜沙拉',
      '全麦面包', '无糖酸奶', '苹果', '香蕉', '美式咖啡', '牛肉面'
    ],
    categories: ['staple', 'protein', 'dish', 'vegetable']
  }
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeProvider(provider) {
  const raw = String(provider || 'gemini').trim().toLowerCase();
  if (raw === 'openai_compat' || raw === 'openai-compat' || raw === 'openai') {
    return 'openai_compat';
  }
  return 'gemini';
}

function normalizePhotoInput(photoInput) {
  if (typeof photoInput === 'string') {
    return normalizePhotoInput({ dataUrl: photoInput });
  }
  const input = photoInput && typeof photoInput === 'object' ? photoInput : {};
  let dataUrl = typeof input.dataUrl === 'string' ? input.dataUrl.trim() : '';
  let base64 = typeof input.base64 === 'string' ? input.base64.trim() : '';
  let mimeType = typeof input.mimeType === 'string' ? input.mimeType.trim() : '';

  if (dataUrl && (!base64 || !mimeType)) {
    const match = /^data:([^;,]+);base64,(.+)$/s.exec(dataUrl);
    if (match) {
      if (!mimeType) mimeType = match[1].trim();
      if (!base64) base64 = match[2].trim();
    }
  }

  if (!mimeType) {
    mimeType = 'image/jpeg';
  }

  if (!dataUrl && base64) {
    dataUrl = `data:${mimeType};base64,${base64}`;
  }

  return { dataUrl, base64, mimeType };
}

function normalizeOpenAiEndpoint(baseUrl) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (/\/chat\/completions$/i.test(clean)) {
    return clean;
  }
  return `${clean}/chat/completions`;
}

function normalizeOpenAiModelsEndpoint(baseUrl) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (/\/chat\/completions$/i.test(clean)) {
    return clean.replace(/\/chat\/completions$/i, '/models');
  }
  if (/\/models$/i.test(clean)) {
    return clean;
  }
  return `${clean}/models`;
}

function isOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/**
 * Only Gemini 2.5 / 3.x Flash models (and flash-latest) accept thinkingBudget: 0.
 * Gemini 2.5 Pro rejects thinkingBudget: 0 with HTTP 400.
 */
function isGeminiFlashThinkingModel(model) {
  const clean = String(model || '').trim();
  return /^gemini-(2\.5|3(\.\d+)?)-flash/i.test(clean) || /^gemini-flash-latest$/i.test(clean);
}

function isThinkingConfigError(status, errText) {
  if (status !== 400) return false;
  return /thinkingconfig|thinking_config|thinkingbudget|thinking_budget|budget\s*0|thinking|reasoning|unsupported.*config|unknown name.*thinking/i.test(
    String(errText || '')
  );
}

function isResponseMimeTypeError(status, errText) {
  if (status !== 400) return false;
  return /responsemimetype|response_mime_type|json mode|application\/json|mime.?type/i.test(
    String(errText || '')
  );
}

function isMaxTokensError(status, errText) {
  if (status !== 400) return false;
  return /max_tokens|1210|exceed.*token|token.*limit|too large/i.test(String(errText || ''));
}

function isTransientHttpStatus(status) {
  return status === 502 || status === 503 || status === 504;
}

function isGeminiAuthError(status, errText) {
  if (status === 401 || status === 403) return true;
  const lower = String(errText || '').toLowerCase();
  return (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied')
  );
}

function sanitizeDiagnostic(text, apiKey = '') {
  let clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (apiKey) {
    clean = clean.split(apiKey).join('[REDACTED]');
    clean = clean.split(encodeURIComponent(apiKey)).join('[REDACTED]');
  }
  return clean.slice(0, 180);
}

async function fetchJsonWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    const rawText = await response.text();
    let json = null;
    if (rawText) {
      try {
        json = JSON.parse(rawText);
      } catch {
        json = null;
      }
    }
    return { response, rawText, json };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const timeoutError = new Error('REQUEST_TIMEOUT');
      timeoutError.code = 'TIMEOUT';
      throw timeoutError;
    }
    const netError = new Error(err?.message || 'NETWORK_ERROR');
    netError.code = 'NETWORK';
    throw netError;
  } finally {
    clearTimeout(timerId);
  }
}

/**
 * Resilient fetch wrapper that handles iOS Safari standalone PWA camera-resume
 * network-wake glitches (`TypeError: Load failed`) and transient 502/503/504 responses.
 */
async function fetchWithTransientRetry(url, options, timeoutMs, { retryOnTransient = true } = {}) {
  // On iOS PWA, navigator.onLine can lag briefly when returning from native Camera overlay
  if (!isOnline()) {
    await sleep(IOS_OFFLINE_SETTLE_MS);
  }

  let attempt = 0;
  while (true) {
    try {
      const result = await fetchJsonWithTimeout(url, options, timeoutMs);
      if (retryOnTransient && attempt === 0 && isTransientHttpStatus(result.response.status)) {
        attempt += 1;
        await sleep(TRANSIENT_RETRY_DELAY_MS);
        continue;
      }
      return result;
    } catch (err) {
      if (retryOnTransient && attempt === 0 && err?.code === 'NETWORK') {
        attempt += 1;
        await sleep(TRANSIENT_RETRY_DELAY_MS);
        continue;
      }
      throw err;
    }
  }
}

function extractApiErrorText(json, rawText) {
  if (json && typeof json === 'object') {
    if (typeof json.error === 'string') return json.error;
    if (json.error && typeof json.error.message === 'string') return json.error.message;
    if (typeof json.message === 'string') return json.message;
  }
  return String(rawText || '').slice(0, 240);
}

function isModelNotFoundError(status, errText) {
  if (status === 404) return true;
  const lower = String(errText || '').toLowerCase();
  return (
    status === 400 &&
    (lower.includes('not found') ||
      lower.includes('not supported for generatecontent') ||
      lower.includes('not supported') ||
      lower.includes('is not available') ||
      lower.includes('invalid model') ||
      lower.includes('unknown model'))
  );
}

function scoreGeminiModel(id) {
  const lower = String(id || '').toLowerCase();
  const isFlash = lower.includes('flash');
  const isLite = lower.includes('lite');
  const isPro = /(^|[-_])pro($|[-_])/.test(lower);
  const isLatest = lower.endsWith('-latest');
  const isPreviewOrExp = /(preview|exp|experimental|-\d{2}-\d{2}$|-\d{4}$)/.test(lower);
  const isDatedPin = /-\d{3}$/.test(lower);
  const isThinking = lower.includes('thinking');

  const verMatch = /gemini-(\d+(?:\.\d+)?)/.exec(lower);
  const version = verMatch ? Number(verMatch[1]) : 0;

  let baseScore = 100;
  if (isFlash && !isPreviewOrExp) {
    if (version >= 2.0 && !isLite) {
      baseScore = 700;
    } else if (version >= 2.0 && isLite) {
      baseScore = 640;
    } else if (!version && isLatest && !isLite) {
      baseScore = 620;
    } else {
      baseScore = 580;
    }
  } else if (isFlash && isPreviewOrExp) {
    baseScore = isLite ? 420 : 450;
  } else if (isPro && !isPreviewOrExp) {
    baseScore = 300;
  } else if (isPro && isPreviewOrExp) {
    baseScore = 200;
  }

  let score = baseScore + version * 20;
  if (isDatedPin) score -= 2;
  if (isLatest) score -= 1;
  if (isThinking) score -= 8;
  return score;
}

function scoreOpenAiModel(id) {
  const lower = String(id || '').toLowerCase();
  let score = 0;
  if (OPENAI_VISION_MODEL_RE.test(lower)) score += 200;
  if (lower === 'glm-4v-flash' || lower.includes('glm-4v')) score += 60;
  if (lower.includes('qwen') && lower.includes('vl')) score += 55;
  if (lower.includes(':free')) score += 30;
  if (lower.includes('flash') || lower.includes('mini')) score += 20;
  if (lower.includes('4o')) score += 25;
  if (OPENAI_NON_CHAT_MODEL_RE.test(lower)) score -= 300;
  return score;
}

function buildGeminiFallbackCandidates(primaryModel, liveModels = [], cachedModels = []) {
  const seen = new Set([String(primaryModel || '').trim().toLowerCase()]);
  const queue = [];
  const pushUnique = (id) => {
    const clean = String(id || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queue.push(clean);
  };

  if (Array.isArray(liveModels)) {
    for (const item of liveModels) {
      pushUnique(typeof item === 'string' ? item : item?.id);
    }
  }
  if (Array.isArray(cachedModels)) {
    for (const item of cachedModels) {
      pushUnique(typeof item === 'string' ? item : item?.id);
    }
  }
  for (const fallback of GEMINI_STATIC_FALLBACK_MODELS) {
    pushUnique(fallback);
  }
  return queue;
}

function describeAttemptOutcome(err) {
  if (!err) return 'error';
  if (err.status) return String(err.status);
  if (err.code) return String(err.code).toLowerCase();
  return 'error';
}

function describeSwitchReason(primaryErr) {
  if (!primaryErr) return '原模型调用受限，已自动切换备用模型';
  if (primaryErr.status === 429) return '原模型免费额度受限（429），已自动切换备用模型';
  if (isModelNotFoundError(primaryErr.status, primaryErr.rawErrorText)) {
    return '原模型当前不可用（404），已自动切换可用模型';
  }
  if (primaryErr.status >= 500) return `原模型服务繁忙（${primaryErr.status}），已自动切换备用模型`;
  if (primaryErr.code === 'JSON_PARSE_FAILED' || primaryErr.code === 'GEMINI_EMPTY_RESPONSE') {
    return '原模型输出格式异常，已自动切换备用模型';
  }
  return '原模型额度受限/不可用，已自动切换备用模型';
}

function buildTechnicalDetail(provider, attemptedModels, err, apiKey = '') {
  const parts = [`provider=${provider}`];
  if (Array.isArray(attemptedModels) && attemptedModels.length > 0) {
    parts.push(`models=${attemptedModels.join(' -> ')}`);
  }
  if (err?.status) {
    parts.push(`HTTP ${err.status}`);
  } else if (err?.code) {
    parts.push(`code=${err.code}`);
  }
  const rawSnippet = sanitizeDiagnostic(err?.rawErrorText || err?.message || '', apiKey);
  if (rawSnippet) {
    parts.push(rawSnippet);
  }
  return parts.join(' | ');
}

/**
 * Fetches live available vision/multimodal models for the configured AI provider & key.
 */
export async function listAvailableModels(aiConfig = {}, timeoutOverrideMs = MODEL_LIST_TIMEOUT_MS) {
  const provider = normalizeProvider(aiConfig?.provider);
  const apiKey = String(aiConfig?.apiKey || '').trim();
  const baseUrl = String(aiConfig?.baseUrl || '').trim();
  const timeoutMs = Number(timeoutOverrideMs) > 0 ? Number(timeoutOverrideMs) : MODEL_LIST_TIMEOUT_MS;

  if (!apiKey) {
    return {
      ok: false,
      models: [],
      recommendedModel: null,
      message: '请先输入 API Key 再获取可用模型列表。'
    };
  }

  if (provider === 'openai_compat' && !baseUrl) {
    return {
      ok: false,
      models: [],
      recommendedModel: null,
      message: '请先填写兼容接口的 Base URL（如 https://open.bigmodel.cn/api/paas/v4）再获取模型列表。'
    };
  }

  try {
    if (provider === 'gemini') {
      const fetchPage = async (pageToken = '') => {
        const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
        const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100${tokenParam}`;
        return fetchWithTransientRetry(url, { method: 'GET' }, timeoutMs, { retryOnTransient: true });
      };

      const firstPage = await fetchPage();
      if (!firstPage.response.ok) {
        return {
          ok: false,
          models: [],
          recommendedModel: null,
          message: formatGeminiError(
            firstPage.response.status,
            extractApiErrorText(firstPage.json, firstPage.rawText),
            true
          )
        };
      }

      const rawModels = Array.isArray(firstPage.json?.models) ? [...firstPage.json.models] : [];
      const nextToken = typeof firstPage.json?.nextPageToken === 'string'
        ? firstPage.json.nextPageToken.trim()
        : '';

      if (nextToken) {
        try {
          const secondPage = await fetchPage(nextToken);
          if (secondPage.response.ok && Array.isArray(secondPage.json?.models)) {
            rawModels.push(...secondPage.json.models);
          }
        } catch {
          // Keep page 1 results if optional pagination request fails
        }
      }

      const seen = new Set();
      const filtered = [];

      for (const m of rawModels) {
        if (!m || typeof m !== 'object') continue;
        const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        if (!methods.includes('generateContent')) continue;

        const id = String(m.name || '').replace(/^models\//i, '').trim();
        if (!id || !/^gemini/i.test(id)) continue;

        const lowerId = id.toLowerCase();
        if (seen.has(lowerId)) continue;

        const displayName = String(m.displayName || '').trim();
        if (GEMINI_EXCLUDED_MODEL_RE.test(lowerId) || GEMINI_EXCLUDED_MODEL_RE.test(displayName)) {
          continue;
        }
        // Exclude legacy 1.0 text-only gemini-pro aliases (vision variants include "vision")
        if ((lowerId === 'gemini-pro' || /^gemini-1\.0-pro/.test(lowerId)) && !lowerId.includes('vision')) {
          continue;
        }

        seen.add(lowerId);
        const label = displayName && displayName.toLowerCase() !== lowerId
          ? `${displayName} (${id})`
          : id;
        const desc = typeof m.description === 'string' ? m.description.trim() : '';

        filtered.push({
          id,
          label,
          ...(desc ? { description: desc.slice(0, 140) } : {}),
          _score: scoreGeminiModel(id)
        });
      }

      filtered.sort((a, b) => b._score - a._score || a.id.localeCompare(b.id));

      const models = filtered.map((item, idx) => {
        const entry = {
          id: item.id,
          label: item.label,
          ...(item.description ? { description: item.description } : {})
        };
        if (idx === 0) entry.recommended = true;
        return entry;
      });

      if (models.length === 0) {
        return {
          ok: false,
          models: [],
          recommendedModel: null,
          message: '当前 Gemini API Key 未返回可用的图文识别模型，请检查 Google AI Studio 权限。'
        };
      }

      return {
        ok: true,
        models,
        recommendedModel: models[0].id,
        message: `已获取到 ${models.length} 个可用模型，推荐 ${models[0].id}`
      };
    }

    // OpenAI-compatible GET /models
    const endpoint = normalizeOpenAiModelsEndpoint(baseUrl);
    const { response, rawText, json } = await fetchWithTransientRetry(
      endpoint,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`
        }
      },
      timeoutMs,
      { retryOnTransient: true }
    );

    if (!response.ok) {
      if (response.status === 401 || response.status === 402 || response.status === 403) {
        return {
          ok: false,
          models: [],
          recommendedModel: null,
          message: formatOpenAiError(response.status, extractApiErrorText(json, rawText))
        };
      }
      return {
        ok: false,
        models: [],
        recommendedModel: null,
        message: `当前服务商暂不支持自动拉取模型列表（HTTP ${response.status}），可直接使用预设或手动输入模型名。`
      };
    }

    const rawList = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json?.models)
        ? json.models
        : Array.isArray(json)
          ? json
          : null;

    if (!rawList) {
      return {
        ok: false,
        models: [],
        recommendedModel: null,
        message: '服务商返回的模型列表格式暂不兼容，请直接使用预设或手动填写模型名。'
      };
    }

    const seen = new Set();
    const parsed = [];
    for (const item of rawList) {
      const id = typeof item === 'string'
        ? item.trim()
        : String(item?.id || item?.name || '').trim();
      if (!id) continue;
      const lowerId = id.toLowerCase();
      if (seen.has(lowerId)) continue;
      seen.add(lowerId);

      const displayName = typeof item === 'object' && item
        ? String(item.name || item.display_name || '').trim()
        : '';
      const label = displayName && displayName.toLowerCase() !== lowerId
        ? `${displayName} (${id})`
        : id;
      const desc = typeof item === 'object' && item && typeof item.description === 'string'
        ? item.description.trim()
        : '';

      parsed.push({
        id,
        label,
        ...(desc ? { description: desc.slice(0, 140) } : {}),
        _score: scoreOpenAiModel(id)
      });
    }

    parsed.sort((a, b) => b._score - a._score || a.id.localeCompare(b.id));

    const capped = parsed.slice(0, 50).map((item, idx) => {
      const entry = {
        id: item.id,
        label: item.label,
        ...(item.description ? { description: item.description } : {})
      };
      if (idx === 0) entry.recommended = true;
      return entry;
    });

    if (capped.length === 0) {
      return {
        ok: false,
        models: [],
        recommendedModel: null,
        message: '接口返回了空的模型列表，请直接使用预设或手动输入模型名。'
      };
    }

    return {
      ok: true,
      models: capped,
      recommendedModel: capped[0].id,
      message: `已获取到 ${capped.length} 个可用模型，推荐 ${capped[0].id}`
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      recommendedModel: null,
      message: formatFriendlyRuntimeError(err, provider, Math.round(timeoutMs / 1000))
    };
  }
}

function formatGeminiError(status, errText, isTest = false) {
  const lower = String(errText || '').toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key')
  ) {
    return 'Gemini API Key 无效，请在「数据设置」中核对是否完整复制了正确的密钥。';
  }
  if (status === 401 || status === 403 || lower.includes('permission_denied')) {
    return 'Gemini API Key 无访问权限或已被禁用，请在 Google AI Studio 检查密钥状态。';
  }
  if (status === 404) {
    return '所选 Gemini 模型当前不可用（404），请点击「更新/换模型重试」自动切换到可用模型。';
  }
  if (status === 429 || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return isTest
      ? 'Gemini 免费额度频率已达上限（429），密钥本身通常有效，请等待 1 分钟或切换其他模型再试。'
      : 'Gemini 当前模型免费额度已达上限（429），已尝试自动切换备用模型仍受限，请稍等片刻后重试。';
  }
  if (status >= 500) {
    return `Google Gemini 服务暂时繁忙（HTTP ${status}），请点击「立即重试」或切换备用模型。`;
  }
  if (status === 400) {
    return 'Gemini 接口拒绝了本次请求（400），请检查模型名称或尝试重新拍摄更清晰的照片。';
  }
  return `Gemini 请求失败（HTTP ${status || '未知'}），请稍后重试。`;
}

function formatOpenAiError(status, errText) {
  const lower = String(errText || '').toLowerCase();
  if (status === 401 || lower.includes('invalid_api_key') || lower.includes('unauthorized') || lower.includes('token')) {
    return 'API Key 认证失败（401），请检查「数据设置」中的密钥是否正确。';
  }
  if (status === 402 || lower.includes('insufficient') || lower.includes('balance')) {
    return '接口账户余额或免费额度不足（402），请检查对应 AI 服务商账户。';
  }
  if (status === 403) {
    return '接口拒绝访问（403），请确认 API Key 权限及所选模型是否可用。';
  }
  if (status === 404) {
    return '接口地址或模型名称不存在（404），请检查 Base URL（通常以 /v1 或 /v4 结尾）与模型名。';
  }
  if (status === 429 || lower.includes('rate limit')) {
    return '接口调用频率或额度超限（429），请稍后再试。';
  }
  if (status >= 500) {
    return `自定义 AI 服务暂时不可用（HTTP ${status}），请点击「立即重试」或稍后再试。`;
  }
  if (status === 400) {
    if (lower.includes('image') || lower.includes('vision') || lower.includes('multimodal')) {
      return '当前所选模型可能不支持图片视觉识别（400），请切换为支持视觉输入的模型（如 glm-4v-flash / Qwen2.5-VL）。';
    }
    return '自定义 AI 接口参数校验失败（400），请检查模型名是否支持视觉输入。';
  }
  return `自定义 AI 接口请求失败（HTTP ${status || '未知'}），请检查配置后重试。`;
}

function formatFriendlyRuntimeError(err, provider, timeoutSec) {
  if (err && err.friendlyMessage) {
    return err.friendlyMessage;
  }
  if (err && err.code === 'TIMEOUT') {
    return `AI 请求超时（超过 ${timeoutSec} 秒），网络可能较慢或接口繁忙，可点击「立即重试」。`;
  }
  if (err && err.code === 'NETWORK') {
    if (!isOnline()) {
      return '当前设备处于离线状态，无法连接云端 AI。恢复网络后可点击「立即重试」，或先暂存队列。';
    }
    return provider === 'gemini'
      ? '无法连接到 Google Gemini 服务器（可能是网络波动，或当前网络环境无法直连 Google；中国大陆网络可免费改用「智谱 GLM-4V-Flash」直连）。'
      : '无法连接到自定义 AI 接口（请检查网络、Base URL 是否正确以及服务商是否允许浏览器跨域 CORS 访问）。';
  }
  return 'AI 分析服务暂时异常，请点击「立即重试」或切换备用模型。';
}

/**
 * Robustly extracts a JSON object from model output, handling:
 * - Reasoning tags (<think>...</think>)
 * - GLM bounding-box/special wrapper tags (<|begin_of_box|>...<|end_of_box|>)
 * - Markdown code fences (```json ... ```)
 * - Leading/trailing explanatory text
 * - Minor trailing commas
 */
function extractJsonFromText(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    const emptyErr = new Error('EMPTY_MODEL_TEXT');
    emptyErr.code = 'JSON_PARSE_FAILED';
    emptyErr.friendlyMessage = 'AI 未返回有效文本内容，请点击重试。';
    throw emptyErr;
  }

  let cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\|begin_of_box\|>[\s\S]*?<\|end_of_box\|>/gi, '')
    .replace(/<\|(?:begin|end)_of_[^|]+\|>/gi, '')
    .trim();

  const tryParse = (candidate) => {
    try {
      return JSON.parse(candidate);
    } catch {
      const noTrailingComma = candidate.replace(/,\s*([}\]])/g, '$1');
      try {
        return JSON.parse(noTrailingComma);
      } catch {
        return null;
      }
    }
  };

  let parsed = tryParse(cleaned);
  if (parsed && typeof parsed === 'object') return parsed;

  // Strip fenced markdown code blocks
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenceMatch && fenceMatch[1]) {
    parsed = tryParse(fenceMatch[1].trim());
    if (parsed && typeof parsed === 'object') return parsed;
  }

  // Locate balanced outer JSON object while honoring string escapes
  const startIdx = cleaned.indexOf('{');
  if (startIdx !== -1) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    let endIdx = -1;

    for (let i = startIdx; i < cleaned.length; i += 1) {
      const ch = cleaned[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }

    if (endIdx > startIdx) {
      parsed = tryParse(cleaned.slice(startIdx, endIdx + 1));
      if (parsed && typeof parsed === 'object') return parsed;
    }

    const lastBrace = cleaned.lastIndexOf('}');
    if (lastBrace > startIdx) {
      parsed = tryParse(cleaned.slice(startIdx, lastBrace + 1));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  }

  const parseErr = new Error('JSON_PARSE_FAILED');
  parseErr.code = 'JSON_PARSE_FAILED';
  parseErr.friendlyMessage = 'AI 返回结果格式异常，未能解析食物列表，请点击重试或切换模型。';
  throw parseErr;
}

function round1(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 10) / 10;
}

function normalizeConfidence(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value >= 0.78) return 'high';
    if (value >= 0.45) return 'medium';
    return 'low';
  }
  const str = String(value || '').trim().toLowerCase();
  if (str === 'high' || str === '高' || str === '较高') return 'high';
  if (str === 'low' || str === '低' || str === '较低') return 'low';
  return 'medium';
}

function findMatchingDbFood(name) {
  if (!name || !Array.isArray(FOOD_DB) || FOOD_DB.length === 0) return null;
  const needle = String(name).trim().toLowerCase();
  if (!needle) return null;

  for (const food of FOOD_DB) {
    if (!food || !food.name) continue;
    const foodName = String(food.name).toLowerCase();
    if (foodName === needle) return food;
    if (Array.isArray(food.aliases) && food.aliases.some((a) => String(a).toLowerCase() === needle)) {
      return food;
    }
  }

  for (const food of FOOD_DB) {
    if (!food || !food.name) continue;
    const foodName = String(food.name).toLowerCase();
    if (needle.includes(foodName) || foodName.includes(needle)) {
      return food;
    }
  }

  return null;
}

function normalizeAiItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const items = [];

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name || raw.food || raw.title || '').trim();
    if (!name) continue;

    const rawGrams = Number(raw.grams ?? raw.weight ?? raw.portionGrams ?? 100);
    const grams = Number.isFinite(rawGrams) && rawGrams > 0
      ? Math.min(5000, Math.max(1, Math.round(rawGrams)))
      : 100;

    let calories = Number(raw.calories ?? raw.kcal ?? 0);
    let protein = Number(raw.protein ?? raw.proteinG ?? 0);
    let carbs = Number(raw.carbs ?? raw.carbsG ?? raw.carbohydrate ?? 0);
    let fat = Number(raw.fat ?? raw.fatG ?? 0);

    calories = Number.isFinite(calories) && calories > 0 ? Math.round(calories) : 0;
    protein = round1(protein);
    carbs = round1(carbs);
    fat = round1(fat);

    // If AI omitted nutrition values completely, cross-fill from local FOOD_DB
    if (calories === 0 && protein === 0 && carbs === 0 && fat === 0) {
      const dbMatch = findMatchingDbFood(name);
      if (dbMatch && typeof computeFoodNutrition === 'function') {
        const computed = computeFoodNutrition(dbMatch, grams);
        calories = Math.round(Number(computed.calories) || 0);
        protein = round1(computed.protein);
        carbs = round1(computed.carbs);
        fat = round1(computed.fat);
      }
    } else if (calories === 0 && (protein > 0 || carbs > 0 || fat > 0)) {
      calories = Math.round(protein * 4 + carbs * 4 + fat * 9);
    }

    items.push({
      name,
      grams,
      calories,
      protein,
      carbs,
      fat,
      confidence: normalizeConfidence(raw.confidence)
    });
  }

  return items;
}

function buildAiResult(parsed, provider, modelUsed) {
  const items = normalizeAiItems(parsed.items);
  const totalCalories = items.reduce((sum, item) => sum + item.calories, 0);

  const defaultSummary = items.length > 0
    ? `AI 共识别出 ${items.length} 种食物，估算总热量约 ${totalCalories} kcal，保存前可用下方对话或数值框微调。`
    : '照片中未识别到明确食物，您可以重新拍摄或在下方补充说明/点选本地食物库。';

  const defaultTips = items.length > 0
    ? '拍照估算受角度、容器大小及烹调油量影响，如有偏差可直接在下方输入对话更正（如“米饭只吃一半”）。'
    : '建议在光线充足处俯拍整份餐食，让主食、肉类与蔬菜尽量清晰入镜。';

  const result = {
    mode: 'ai',
    provider,
    model: modelUsed,
    resolvedModel: modelUsed,
    items,
    totalCalories,
    summary: typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : defaultSummary,
    tips: typeof parsed.tips === 'string' && parsed.tips.trim()
      ? parsed.tips.trim()
      : defaultTips
  };

  if (items.length === 0) {
    result.suggestedFoodIds = pickFallbackFoodIds(6);
  }

  return result;
}

/**
 * Executes a single Gemini JSON generation call (supports image+text or text-only).
 * Handles thinkingBudget 400 retries and responseMimeType/MAX_TOKENS/JSON-parse retries transparently.
 */
async function callGeminiJsonSingle(
  { promptText, photo },
  apiKey,
  model,
  { omitThinkingConfig = false, omitResponseMimeType = false } = {}
) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const generationConfig = {
    temperature: 0.2,
    maxOutputTokens: 4096
  };

  if (!omitResponseMimeType) {
    generationConfig.responseMimeType = 'application/json';
  }

  if (!omitThinkingConfig && isGeminiFlashThinkingModel(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const effectivePrompt = omitResponseMimeType
    ? `${promptText}\n\n重要：请仅输出一个标准 JSON 对象，不要包含任何 Markdown 代码块或多余文字。`
    : promptText;

  const parts = [{ text: effectivePrompt }];
  if (photo && photo.base64) {
    parts.push({
      inline_data: {
        mime_type: photo.mimeType || 'image/jpeg',
        data: photo.base64
      }
    });
  }

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig
  };

  const { response, rawText, json } = await fetchWithTransientRetry(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    },
    AI_REQUEST_TIMEOUT_MS,
    { retryOnTransient: true }
  );

  if (!response.ok) {
    const errText = extractApiErrorText(json, rawText);
    if (!omitThinkingConfig && isThinkingConfigError(response.status, errText)) {
      return callGeminiJsonSingle({ promptText, photo }, apiKey, model, {
        omitThinkingConfig: true,
        omitResponseMimeType
      });
    }
    if (!omitResponseMimeType && isResponseMimeTypeError(response.status, errText)) {
      return callGeminiJsonSingle({ promptText, photo }, apiKey, model, {
        omitThinkingConfig,
        omitResponseMimeType: true
      });
    }
    const err = new Error(errText || `HTTP_${response.status}`);
    err.status = response.status;
    err.rawErrorText = errText;
    err.friendlyMessage = formatGeminiError(response.status, errText, false);
    throw err;
  }

  const candidate = json?.candidates?.[0];
  const blockReason = json?.promptFeedback?.blockReason;
  if (!candidate && blockReason) {
    const err = new Error(`BLOCKED_${blockReason}`);
    err.code = 'SAFETY_BLOCKED';
    err.friendlyMessage = '图片被模型安全策略拦截，未能完成识别，请尝试更换清晰的食物照片。';
    throw err;
  }

  const finishReason = String(candidate?.finishReason || '').toUpperCase();
  const resParts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text = resParts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('\n')
    .trim();

  if (!text) {
    if (!omitResponseMimeType) {
      return callGeminiJsonSingle({ promptText, photo }, apiKey, model, {
        omitThinkingConfig,
        omitResponseMimeType: true
      });
    }
    const err = new Error('GEMINI_EMPTY_RESPONSE');
    err.code = 'GEMINI_EMPTY_RESPONSE';
    err.friendlyMessage = 'Gemini 未返回有效识别内容，请点击重试或切换备用模型。';
    throw err;
  }

  try {
    return extractJsonFromText(text);
  } catch (parseErr) {
    if (!omitResponseMimeType || finishReason === 'MAX_TOKENS') {
      if (!omitResponseMimeType) {
        return callGeminiJsonSingle({ promptText, photo }, apiKey, model, {
          omitThinkingConfig,
          omitResponseMimeType: true
        });
      }
    }
    throw parseErr;
  }
}

/**
 * Runs Gemini JSON generation with broad cross-model self-healing (up to 4 fallback models)
 * across 404, 429, 5xx, 400 model/feature errors, empty outputs, and JSON parse failures.
 * Only stops early on genuine auth errors (401/403/API_KEY_INVALID) or confirmed offline state.
 */
async function callGeminiWithSelfHealing({ promptText, photo }, aiConfig) {
  const apiKey = String(aiConfig?.apiKey || '').trim();
  const primaryModel = String(aiConfig?.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const cachedModels = Array.isArray(aiConfig?.availableModels) ? aiConfig.availableModels : [];
  const attemptedModels = [];

  try {
    const parsed = await callGeminiJsonSingle({ promptText, photo }, apiKey, primaryModel);
    attemptedModels.push(`${primaryModel} (ok)`);
    return {
      parsed,
      resolvedModel: primaryModel,
      attemptedModels
    };
  } catch (primaryErr) {
    attemptedModels.push(`${primaryModel} (${describeAttemptOutcome(primaryErr)})`);

    if (
      isGeminiAuthError(primaryErr?.status, primaryErr?.rawErrorText) ||
      (primaryErr?.code === 'NETWORK' && !isOnline()) ||
      primaryErr?.code === 'SAFETY_BLOCKED'
    ) {
      primaryErr.attemptedModels = attemptedModels;
      throw primaryErr;
    }

    let liveModels = [];
    let availableModels;
    try {
      const discovery = await listAvailableModels({ provider: 'gemini', apiKey }, MODEL_LIST_TIMEOUT_MS);
      if (discovery.ok && discovery.models.length > 0) {
        liveModels = discovery.models;
        availableModels = discovery.models;
      }
    } catch {
      // Fall back cleanly to cached + static models if discovery fails
    }

    const candidates = buildGeminiFallbackCandidates(primaryModel, liveModels, cachedModels).slice(0, 4);
    let lastErr = primaryErr;

    for (const candidateModel of candidates) {
      try {
        const parsed = await callGeminiJsonSingle({ promptText, photo }, apiKey, candidateModel);
        attemptedModels.push(`${candidateModel} (ok)`);
        return {
          parsed,
          resolvedModel: candidateModel,
          modelSwitchedFrom: primaryModel,
          switchReason: describeSwitchReason(primaryErr),
          attemptedModels,
          ...(availableModels ? { availableModels } : {})
        };
      } catch (candidateErr) {
        attemptedModels.push(`${candidateModel} (${describeAttemptOutcome(candidateErr)})`);
        lastErr = candidateErr;
        if (
          isGeminiAuthError(candidateErr?.status, candidateErr?.rawErrorText) ||
          (candidateErr?.code === 'NETWORK' && !isOnline())
        ) {
          break;
        }
      }
    }

    lastErr.attemptedModels = attemptedModels;
    if (availableModels) {
      lastErr.availableModels = availableModels;
    }
    throw lastErr;
  }
}

async function callGeminiVision(photo, aiConfig) {
  const { parsed, resolvedModel, modelSwitchedFrom, switchReason, attemptedModels, availableModels } =
    await callGeminiWithSelfHealing({ promptText: MEAL_ANALYSIS_PROMPT, photo }, aiConfig);

  const result = buildAiResult(parsed, 'gemini', resolvedModel);
  result.attemptedModels = attemptedModels;
  if (modelSwitchedFrom) {
    result.modelSwitchedFrom = modelSwitchedFrom;
    result.switchReason = switchReason;
  }
  if (availableModels) {
    result.availableModels = availableModels;
  }
  return result;
}

/**
 * Executes an OpenAI-compatible JSON request (multimodal or text-only) with:
 * - max_tokens: 1536 (auto-retrying with 1024 if endpoint enforces <=1024 like glm-4v-flash)
 * - Automatic iOS network-wake & 502/503/504 transient retry
 * - Automatic single retry on JSON_PARSE_FAILED or empty content
 */
async function callOpenAiJsonSingle(
  { promptText, photo },
  apiKey,
  baseUrl,
  model,
  { maxTokens = 1536, allowJsonRetry = true } = {}
) {
  const endpoint = normalizeOpenAiEndpoint(baseUrl);
  const content = photo && photo.dataUrl
    ? [
        { type: 'text', text: promptText },
        { type: 'image_url', image_url: { url: photo.dataUrl } }
      ]
    : [{ type: 'text', text: promptText }];

  const body = {
    model,
    temperature: 0.2,
    max_tokens: maxTokens,
    messages: [{ role: 'user', content }]
  };

  const { response, rawText, json } = await fetchWithTransientRetry(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body)
    },
    AI_REQUEST_TIMEOUT_MS,
    { retryOnTransient: true }
  );

  if (!response.ok) {
    const errText = extractApiErrorText(json, rawText);
    if (maxTokens > 1024 && isMaxTokensError(response.status, errText)) {
      return callOpenAiJsonSingle({ promptText, photo }, apiKey, baseUrl, model, {
        maxTokens: 1024,
        allowJsonRetry
      });
    }
    const err = new Error(errText || `HTTP_${response.status}`);
    err.status = response.status;
    err.rawErrorText = errText;
    err.friendlyMessage = formatOpenAiError(response.status, errText);
    throw err;
  }

  const messageContent = json?.choices?.[0]?.message?.content;
  let text = '';
  if (typeof messageContent === 'string') {
    text = messageContent;
  } else if (Array.isArray(messageContent)) {
    text = messageContent
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join('\n');
  }

  if (!text.trim()) {
    if (allowJsonRetry) {
      return callOpenAiJsonSingle(
        {
          promptText: `${promptText}\n\n请务必返回严格合法的 JSON 对象，不要留空。`,
          photo
        },
        apiKey,
        baseUrl,
        model,
        { maxTokens, allowJsonRetry: false }
      );
    }
    const err = new Error('OPENAI_EMPTY_RESPONSE');
    err.code = 'OPENAI_EMPTY_RESPONSE';
    err.friendlyMessage = '自定义 AI 接口未返回有效文本内容，请确认所选模型支持视觉识图。';
    throw err;
  }

  try {
    return extractJsonFromText(text);
  } catch (parseErr) {
    if (allowJsonRetry) {
      return callOpenAiJsonSingle(
        {
          promptText: `${promptText}\n\n重要：上次回复未能解析，请严格仅输出一个纯 JSON 对象。`,
          photo
        },
        apiKey,
        baseUrl,
        model,
        { maxTokens, allowJsonRetry: false }
      );
    }
    throw parseErr;
  }
}

async function callOpenAiCompatVision(photo, apiKey, baseUrl, model) {
  const attemptedModels = [];
  try {
    const parsed = await callOpenAiJsonSingle(
      { promptText: MEAL_ANALYSIS_PROMPT, photo },
      apiKey,
      baseUrl,
      model
    );
    attemptedModels.push(`${model} (ok)`);
    const result = buildAiResult(parsed, 'openai_compat', model);
    result.attemptedModels = attemptedModels;
    return result;
  } catch (err) {
    attemptedModels.push(`${model} (${describeAttemptOutcome(err)})`);
    err.attemptedModels = attemptedModels;
    throw err;
  }
}

/**
 * RGB (0-255) -> HSV (h: 0-360, s: 0-1, v: 0-1)
 */
function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h = 0;
  if (delta > 0) {
    if (max === rn) {
      h = 60 * (((gn - bn) / delta) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / delta + 2);
    } else {
      h = 60 * ((rn - gn) / delta + 4);
    }
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : delta / max;
  return { h, s, v: max };
}

function loadImageElement(dataUrl) {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined' || !dataUrl) {
      reject(new Error('IMAGE_UNAVAILABLE'));
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
    img.src = dataUrl;
  });
}

async function analyzeCanvasPixels(dataUrl) {
  if (typeof document === 'undefined' || !dataUrl) {
    return null;
  }

  const img = await loadImageElement(dataUrl);
  const naturalW = img.naturalWidth || img.width || 0;
  const naturalH = img.naturalHeight || img.height || 0;
  if (naturalW <= 0 || naturalH <= 0) {
    return null;
  }

  const maxSide = 144;
  const scale = Math.min(1, maxSide / Math.max(naturalW, naturalH));
  const width = Math.max(16, Math.round(naturalW * scale));
  const height = Math.max(16, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const pixels = imageData.data;

  const cx = width / 2;
  const cy = height / 2;
  const rx = width * 0.42;
  const ry = height * 0.42;

  let totalWeight = 0;
  let greenWeight = 0;
  let warmBrownWeight = 0;
  let redOrangeWeight = 0;
  let lightNeutralWeight = 0;
  let darkRichWeight = 0;
  let brightnessSum = 0;
  let saturationSum = 0;
  const hueBuckets = new Array(12).fill(0);

  for (let y = 0; y < height; y += 1) {
    const dy = (y - cy) / ry;
    const dy2 = dy * dy;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const alpha = pixels[idx + 3];
      if (alpha < 64) continue;

      const dx = (x - cx) / rx;
      const dist2 = dx * dx + dy2;
      // Weight center dish area higher than outer table/plate edges
      const weight = dist2 <= 0.72 ? 2.0 : dist2 <= 1.25 ? 1.0 : 0.35;

      const { h, s, v } = rgbToHsv(pixels[idx], pixels[idx + 1], pixels[idx + 2]);
      totalWeight += weight;
      brightnessSum += v * weight;
      saturationSum += s * weight;

      if (s >= 0.2 && v >= 0.16) {
        const bucket = Math.min(11, Math.floor(h / 30));
        hueBuckets[bucket] += weight;
      }

      if (v < 0.23) {
        darkRichWeight += weight;
      } else if (s < 0.17 && v >= 0.72) {
        lightNeutralWeight += dist2 <= 0.9 ? weight : weight * 0.25;
      } else if (h >= 68 && h <= 168 && s >= 0.2 && v >= 0.18) {
        greenWeight += weight;
      } else if (h >= 18 && h < 68 && s >= 0.2 && v >= 0.2 && v <= 0.92) {
        warmBrownWeight += weight;
      } else if ((h < 18 || h >= 338) && s >= 0.28 && v >= 0.2) {
        redOrangeWeight += weight;
      }
    }
  }

  if (totalWeight <= 0) return null;

  const activeHueBuckets = hueBuckets.filter((w) => w / totalWeight >= 0.045).length;

  return {
    greenRatio: greenWeight / totalWeight,
    warmBrownRatio: warmBrownWeight / totalWeight,
    redOrangeRatio: redOrangeWeight / totalWeight,
    lightNeutralRatio: lightNeutralWeight / totalWeight,
    darkRichRatio: darkRichWeight / totalWeight,
    avgBrightness: brightnessSum / totalWeight,
    avgSaturation: saturationSum / totalWeight,
    colorDiversity: activeHueBuckets
  };
}

function findFoodsByBucket(bucketKey, excludeSet, limit) {
  if (!Array.isArray(FOOD_DB) || FOOD_DB.length === 0) return [];
  const spec = OFFLINE_CUE_BUCKETS[bucketKey];
  if (!spec) return [];

  const matched = [];
  const addIfNew = (food) => {
    if (!food || !food.id || excludeSet.has(food.id)) return false;
    excludeSet.add(food.id);
    matched.push(food.id);
    return matched.length >= limit;
  };

  for (const kw of spec.keywords) {
    const kwLower = kw.toLowerCase();
    let hit = FOOD_DB.find((food) => {
      if (!food || !food.id || excludeSet.has(food.id)) return false;
      const name = String(food.name || '').toLowerCase();
      if (name === kwLower) return true;
      return Array.isArray(food.aliases) && food.aliases.some((a) => String(a).toLowerCase() === kwLower);
    });
    if (!hit) {
      hit = FOOD_DB.find((food) => {
        if (!food || !food.id || excludeSet.has(food.id)) return false;
        return String(food.name || '').toLowerCase().includes(kwLower);
      });
    }
    if (!hit) {
      hit = FOOD_DB.find((food) => {
        if (!food || !food.id || excludeSet.has(food.id)) return false;
        return Array.isArray(food.aliases) && food.aliases.some((a) => String(a).toLowerCase().includes(kwLower));
      });
    }
    if (hit && addIfNew(hit)) return matched;
  }

  if (matched.length < limit && Array.isArray(spec.categories)) {
    for (const food of FOOD_DB) {
      if (!food || !food.id || excludeSet.has(food.id)) continue;
      const cat = String(food.category || '').toLowerCase();
      if (spec.categories.some((c) => cat.includes(c))) {
        if (addIfNew(food)) return matched;
      }
    }
  }

  return matched;
}

function pickFallbackFoodIds(limit = 8) {
  const chosen = new Set();
  const ids = findFoodsByBucket('balancedDefaults', chosen, limit);
  if (ids.length < limit && Array.isArray(FOOD_DB)) {
    for (const food of FOOD_DB) {
      if (!food || !food.id || chosen.has(food.id)) continue;
      chosen.add(food.id);
      ids.push(food.id);
      if (ids.length >= limit) break;
    }
  }
  return ids;
}

function buildOfflineSuggestions(stats) {
  if (!stats) {
    return pickFallbackFoodIds(8);
  }

  const rankedBuckets = [
    { key: 'green', score: stats.greenRatio * 1.45, quota: 2 },
    { key: 'warmProteinGrain', score: stats.warmBrownRatio * 1.15, quota: 2 },
    { key: 'lightNeutral', score: stats.lightNeutralRatio * 1.05, quota: 2 },
    { key: 'redOrange', score: stats.redOrangeRatio * 1.35, quota: 2 },
    { key: 'darkRich', score: stats.darkRichRatio * 1.1, quota: 2 }
  ]
    .filter((b) => b.score >= 0.1)
    .sort((a, b) => b.score - a.score);

  const chosen = new Set();
  const result = [];
  const perBucketQuota = rankedBuckets.length <= 2 ? 3 : 2;

  for (const bucket of rankedBuckets) {
    const picks = findFoodsByBucket(bucket.key, chosen, perBucketQuota);
    result.push(...picks);
    if (result.length >= 8) break;
  }

  if (result.length < 8) {
    const extras = findFoodsByBucket('balancedDefaults', chosen, 8 - result.length);
    result.push(...extras);
  }

  if (result.length < 8 && Array.isArray(FOOD_DB)) {
    for (const food of FOOD_DB) {
      if (!food || !food.id || chosen.has(food.id)) continue;
      chosen.add(food.id);
      result.push(food.id);
      if (result.length >= 8) break;
    }
  }

  return result.slice(0, 8);
}

/**
 * Maps local HSV pixel statistics to the closest meal archetype in OFFLINE_MEAL_PRESETS.
 */
function matchOfflinePresetId(stats) {
  if (!stats) {
    return 'home_stirfry';
  }

  if (stats.darkRichRatio >= 0.32 && stats.greenRatio < 0.08 && stats.colorDiversity <= 3) {
    return 'drink_snack';
  }
  if (stats.greenRatio >= 0.24 && stats.warmBrownRatio < 0.22) {
    return 'salad_light';
  }
  if (stats.greenRatio >= 0.11 && stats.warmBrownRatio >= 0.14) {
    return 'fitness_bowl';
  }
  if (stats.redOrangeRatio >= 0.11 && stats.warmBrownRatio >= 0.14) {
    return 'rice_box';
  }
  if (stats.warmBrownRatio >= 0.34 && stats.greenRatio < 0.06 && stats.lightNeutralRatio < 0.14) {
    return 'fast_food';
  }
  if (stats.lightNeutralRatio >= 0.26 && stats.warmBrownRatio >= 0.12 && stats.greenRatio < 0.08) {
    return 'noodles';
  }
  if (stats.lightNeutralRatio >= 0.2 && stats.avgBrightness >= 0.56 && stats.colorDiversity <= 3) {
    return 'breakfast_combo';
  }
  if (stats.darkRichRatio >= 0.24 && stats.colorDiversity <= 2) {
    return 'drink_snack';
  }

  return 'home_stirfry';
}

/**
 * Scales an offline meal preset by portion multiplier and oil/seasoning level.
 */
export function buildOfflinePresetItems(presetId, portionMultiplier = 1, oilLevel = 'normal') {
  const preset =
    OFFLINE_MEAL_PRESETS.find((p) => p.id === presetId) ||
    OFFLINE_MEAL_PRESETS.find((p) => p.id === 'home_stirfry') ||
    OFFLINE_MEAL_PRESETS[0];

  const rawMult = Number(portionMultiplier);
  const mult = Number.isFinite(rawMult) ? Math.min(2.5, Math.max(0.4, rawMult)) : 1;
  const normalizedOil = oilLevel === 'light' || oilLevel === 'heavy' ? oilLevel : 'normal';

  const items = preset.items.map((base) => {
    const grams = Math.max(1, Math.round(base.grams * mult));
    const protein = round1(base.protein * mult);
    const carbs = round1(base.carbs * mult);
    let fat = round1(base.fat * mult);
    let calories = Math.max(0, Math.round(base.calories * mult));

    if (normalizedOil === 'light' && fat > 0) {
      const reducedFat = round1(fat * 0.75);
      const fatDelta = Math.max(0, fat - reducedFat);
      fat = reducedFat;
      calories = Math.max(0, Math.round(calories - fatDelta * 9));
    }

    return {
      name: base.name,
      grams,
      calories,
      protein,
      carbs,
      fat,
      confidence: 'low',
    };
  });

  if (normalizedOil === 'heavy') {
    items.push({
      name: '烹调油/酱汁（重油估算）',
      grams: Math.max(1, Math.round(12 * mult)),
      calories: Math.max(1, Math.round(108 * mult)),
      protein: 0,
      carbs: 0,
      fat: round1(12 * mult),
      confidence: 'low',
    });
  }

  const totalCalories = items.reduce((sum, item) => sum + item.calories, 0);
  return { preset, items, totalCalories };
}

function buildOfflineVisualCues(stats) {
  if (!stats) {
    return [
      '离线初估（非云端 AI 精算）：未获取到像素特征',
      '已为您匹配常见家常餐型模板，可直接切换餐型或微调份量'
    ];
  }

  const cues = [];
  const pct = (ratio) => Math.round(ratio * 100);

  if (stats.greenRatio >= 0.08) {
    cues.push(`绿色区域占比约 ${pct(stats.greenRatio)}%（常见于绿叶菜、西兰花、黄瓜或沙拉）`);
  }
  if (stats.warmBrownRatio >= 0.14) {
    cues.push(`暖黄/棕色调占比约 ${pct(stats.warmBrownRatio)}%（常见于谷物主食、肉蛋、煎烤或炒菜）`);
  }
  if (stats.redOrangeRatio >= 0.08) {
    cues.push(`红橙色调占比约 ${pct(stats.redOrangeRatio)}%（常见于番茄菜肴、三文鱼、胡萝卜或红烧酱汁）`);
  }
  if (stats.lightNeutralRatio >= 0.14) {
    cues.push(`浅白/米色调占比约 ${pct(stats.lightNeutralRatio)}%（常见于米饭、面条、豆腐、牛奶或酸奶）`);
  }
  if (stats.darkRichRatio >= 0.16) {
    cues.push(`深色调占比约 ${pct(stats.darkRichRatio)}%（常见于黑咖啡、酱卤菜肴或深色饮品）`);
  }
  if (stats.colorDiversity >= 4) {
    cues.push('画面色彩层次丰富（常见于多菜组合、盒饭套餐或混合沙拉碗）');
  }

  if (stats.avgBrightness < 0.28) {
    cues.push(`整体画面偏暗（亮度 ${pct(stats.avgBrightness)}%），色块参考有限，建议按实际餐型微调`);
  } else if (stats.avgBrightness > 0.86 && stats.avgSaturation < 0.18) {
    cues.push(`整体画面偏亮且色调柔和（亮度 ${pct(stats.avgBrightness)}%）`);
  } else if (cues.length === 0) {
    cues.push(`画面亮度适中（约 ${pct(stats.avgBrightness)}%），色调分布较均匀`);
  }

  return cues.slice(0, 5);
}

function buildOfflineSummary(stats, preset, totalCalories) {
  if (!stats) {
    return `离线初估（非云端 AI 精算）：已按常见「${preset.label}」初估约 ${totalCalories} kcal，可一键切换餐型、调节份量/油盐，或填入免费 API Key 开启真正的 AI 看图识别。`;
  }

  const highlights = [];
  if (stats.greenRatio >= 0.1) highlights.push('绿色蔬果色调');
  if (stats.warmBrownRatio >= 0.18) highlights.push('暖棕主食/蛋白色调');
  if (stats.redOrangeRatio >= 0.1) highlights.push('红橙酱汁/菜肴色调');
  if (stats.lightNeutralRatio >= 0.18) highlights.push('浅白米面/乳豆色调');
  if (stats.darkRichRatio >= 0.2) highlights.push('深色饮品/酱卤色调');

  const cuePhrase = highlights.length > 0
    ? `检测到${highlights.slice(0, 3).join('、')}，`
    : '';

  return `离线初估（非云端 AI 精算）：${cuePhrase}已初选「${preset.label}」模板（约 ${totalCalories} kcal），可切换餐型与份量油盐，或配置免费 AI Key 获取精准识图。`;
}

/**
 * 100% Offline Photo Analyzer (Mode B).
 * Runs local Canvas HSV color-region sampling, selects a realistic meal preset so
 * the user immediately gets a non-zero editable calorie estimate, and recommends local FOOD_DB picks.
 * Never fakes AI recognition.
 */
export async function analyzePhotoOffline(dataUrl) {
  let stats = null;
  try {
    stats = await analyzeCanvasPixels(dataUrl);
  } catch {
    stats = null;
  }

  const matchedPresetId = matchOfflinePresetId(stats);
  const { preset, items, totalCalories } = buildOfflinePresetItems(matchedPresetId, 1, 'normal');
  const visualCues = buildOfflineVisualCues(stats);
  const suggestedFoodIds = buildOfflineSuggestions(stats);
  const summary = buildOfflineSummary(stats, preset, totalCalories);
  const tips =
    '当前为纯离线本地初估，照片仅保存在您的设备中不会上传。您可以一键切换餐型模板、份量大小与油盐程度，或点击上方免费配置智谱 GLM-4V-Flash（国内免翻墙）/ Google Gemini 开启 AI 精准看图。';

  return {
    mode: 'offline',
    provider: 'offline',
    matchedPresetId,
    portionMultiplier: 1,
    oilLevel: 'normal',
    items,
    totalCalories,
    summary,
    tips,
    visualCues,
    suggestedFoodIds
  };
}

function buildAiErrorResult(provider, errorMessage, { technicalDetail = '', attemptedModels = [], availableModels } = {}) {
  return {
    mode: 'ai_error',
    provider,
    items: [],
    totalCalories: 0,
    summary: '',
    tips: '',
    errorMessage,
    technicalDetail,
    retryable: true,
    attemptedModels,
    ...(availableModels ? { availableModels } : {}),
    errorFallbackReason: errorMessage
  };
}

/**
 * Main entry point for meal photo analysis.
 * - Without API key: cleanly returns Mode B offline estimate (`mode: 'offline'`).
 * - With API key: runs hardened AI Vision with network-wake retry & multi-model self-healing.
 *   Never silently dumps API-key users into offline mode on failure; returns `mode: 'ai_error'` instead.
 */
export async function analyzeMealPhoto(photoInput = {}, aiConfig = {}) {
  const photo = normalizePhotoInput(photoInput);
  const provider = normalizeProvider(aiConfig?.provider);
  const apiKey = String(aiConfig?.apiKey || '').trim();
  const baseUrl = String(aiConfig?.baseUrl || '').trim();

  // Mode B: No API key configured -> intentional offline estimator
  if (!apiKey) {
    return analyzePhotoOffline(photo.dataUrl);
  }

  if (!photo.base64) {
    return buildAiErrorResult(
      provider,
      '未能读取到有效图片数据，请重新拍照或选择清晰的餐食照片。',
      { technicalDetail: `provider=${provider} | empty_image_base64` }
    );
  }

  if (provider === 'openai_compat' && !baseUrl) {
    return buildAiErrorResult(
      provider,
      '尚未填写 OpenAI 兼容接口地址（Base URL），请在「数据设置」中一键选择预设（如智谱免费直连）或补全接口地址。',
      { technicalDetail: `provider=${provider} | missing_base_url` }
    );
  }

  try {
    if (provider === 'gemini') {
      return await callGeminiVision(photo, aiConfig);
    }

    const openAiModel = String(aiConfig?.model || DEFAULT_OPENAI_MODEL).trim() || DEFAULT_OPENAI_MODEL;
    return await callOpenAiCompatVision(photo, apiKey, baseUrl, openAiModel);
  } catch (err) {
    const attemptedModels = Array.isArray(err?.attemptedModels) ? err.attemptedModels : [];
    const availableModels = Array.isArray(err?.availableModels) && err.availableModels.length > 0
      ? err.availableModels
      : undefined;
    const errorMessage = err?.code === 'NETWORK' && !isOnline()
      ? '当前设备似乎处于离线状态（或刚从相机切回网络未就绪）。请确认网络连接后点击「立即重试」，也可先暂存队列或改用离线餐型估算。'
      : formatFriendlyRuntimeError(err, provider, AI_REQUEST_TIMEOUT_MS / 1000);
    const technicalDetail = buildTechnicalDetail(provider, attemptedModels, err, apiKey);

    return buildAiErrorResult(provider, errorMessage, {
      technicalDetail,
      attemptedModels,
      availableModels
    });
  }
}

/* ============================================================================
 * PART 2: Conversational Calorie Refinement (Local Rules + Multi-Turn AI Chat)
 * ============================================================================ */

const LOCAL_DRINK_RE = /(饮料|饮品|咖啡|美式|拿铁|奶茶|可乐|果汁|豆浆|牛奶|茶|雪碧|苏打|汽水)/i;
const LOCAL_SOUP_RE = /(汤底|汤|底料|面汤|汤面)/i;
const LOCAL_OIL_ITEM_RE = /(烹调油|酱汁|食用油|沙拉酱|蘸料)/i;

const LOCAL_CATEGORY_GROUPS = [
  { trigger: /(米饭|白饭|糙米饭|主食|米)/i, match: /(米饭|糙米|主食|米)/i },
  { trigger: /(面条|米粉|粉面|拉面|拌面|面)/i, match: /(面条|米粉|面|粉)/i },
  { trigger: /(鸡胸|鸡肉|鸡腿|鸡)/i, match: /(鸡胸|鸡肉|鸡腿|鸡)/i },
  { trigger: /(牛肉|牛排|牛)/i, match: /(牛)/i },
  { trigger: /(猪肉|瘦肉|肉|荤菜)/i, match: /(肉|猪|牛|鸡|鸭|排骨|荤)/i },
  { trigger: /(鸡蛋|卤蛋|水煮蛋|煎蛋|蛋)/i, match: /(蛋)/i },
  { trigger: /(虾仁|虾|鱼|三文鱼|海鲜)/i, match: /(虾|鱼|三文鱼|贝|海鲜)/i },
  { trigger: /(蔬菜|青菜|西兰花|沙拉|生菜|时蔬|配菜|绿叶菜)/i, match: /(菜|西兰花|沙拉|黄瓜|番茄|时蔬|瓜)/i },
  { trigger: LOCAL_DRINK_RE, match: LOCAL_DRINK_RE },
  { trigger: /(面包|包子|馒头|饺子|汉堡|披萨|薯条)/i, match: /(面包|包子|馒头|饺子|汉堡|披萨|薯条)/i },
  { trigger: /(沙拉酱|酱料|酱汁|坚果|调料)/i, match: /(酱|坚果|油)/i },
];

function cloneCleanItems(currentItems) {
  if (!Array.isArray(currentItems)) return [];
  return currentItems
    .filter((it) => it && typeof it === 'object' && String(it.name || '').trim())
    .map((it) => ({
      name: String(it.name).trim(),
      grams: Math.max(1, Math.round(Number(it.grams) || 100)),
      calories: Math.max(0, Math.round(Number(it.calories) || 0)),
      protein: round1(it.protein),
      carbs: round1(it.carbs),
      fat: round1(it.fat),
      confidence: normalizeConfidence(it.confidence || 'low')
    }));
}

function findScopedItemIndices(items, msg) {
  if (!items.length || !msg) return [];

  // 1. Direct name or meaningful sub-token match
  const direct = [];
  items.forEach((item, idx) => {
    const cleanName = item.name.replace(/（[^）]*）|\([^)]*\)/g, '');
    const tokens = cleanName
      .split(/[/、\s·+]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    if (
      (cleanName.length >= 2 && msg.includes(cleanName)) ||
      tokens.some((tok) => msg.includes(tok))
    ) {
      direct.push(idx);
    }
  });
  if (direct.length > 0) return direct;

  // 2. Semantic food-group alias match
  const byCategory = new Set();
  for (const group of LOCAL_CATEGORY_GROUPS) {
    if (group.trigger.test(msg)) {
      items.forEach((item, idx) => {
        if (group.match.test(item.name)) {
          byCategory.add(idx);
        }
      });
    }
  }
  return Array.from(byCategory);
}

function scaleItemFields(item, ratio) {
  const safeRatio = Math.max(0.05, Math.min(5, ratio));
  return {
    ...item,
    grams: Math.max(1, Math.round(item.grams * safeRatio)),
    calories: Math.max(0, Math.round(item.calories * safeRatio)),
    protein: round1(item.protein * safeRatio),
    carbs: round1(item.carbs * safeRatio),
    fat: round1(item.fat * safeRatio)
  };
}

/**
 * Deterministic local refinement helper for common Chinese correction phrases
 * when offline or without an AI API key. Honestly labeled as local rule adjustment.
 */
export function refineItemsLocally(currentItems = [], userMessage = '') {
  const baseItems = cloneCleanItems(currentItems);
  const prevTotal = baseItems.reduce((sum, it) => sum + it.calories, 0);
  const msg = String(userMessage || '').trim();

  if (!msg) {
    return {
      ok: false,
      mode: 'local',
      reply: '请输入想要更正的内容，例如“只吃了一半”或“少油水煮做法”。',
      items: baseItems,
      totalCalories: prevTotal,
      summary: '',
      tips: ''
    };
  }

  let items = baseItems.map((it) => ({ ...it }));
  const changes = [];

  // 1. Remove item rule ("去掉XX" / "没吃XX" / "不要XX" / "不吃XX" / "删掉XX" / "没有XX")
  const removeMatch = /(?:去掉|没吃|不要|不吃|删掉|删除|没有|去除)\s*([^\s，,。；;!！]{1,16})/.exec(msg);
  if (removeMatch && !/没喝汤|不喝汤|没放油|不放油/.test(msg)) {
    const targetPhrase = removeMatch[1];
    const removeIndices = findScopedItemIndices(items, targetPhrase);
    if (removeIndices.length > 0 && removeIndices.length < items.length) {
      const removedNames = removeIndices.map((i) => items[i].name);
      const removeSet = new Set(removeIndices);
      items = items.filter((_, idx) => !removeSet.has(idx));
      changes.push(`已移除「${removedNames.join('、')}」`);
    } else if (removeIndices.length === items.length && items.length === 1) {
      const removedName = items[0].name;
      items = [];
      changes.push(`已移除「${removedName}」`);
    }
  }

  const scopedIndices = findScopedItemIndices(items, msg);
  const targetIndices = scopedIndices.length > 0 ? scopedIndices : items.map((_, i) => i);
  const targetLabel = scopedIndices.length > 0
    ? scopedIndices.map((i) => items[i].name).join('、')
    : '整餐';

  // 2. Sugar-free / Zero-cal drink rule ("无糖" / "零卡" / "0卡" / "美式")
  if (/(无糖|零卡|0卡|0糖|无糖美式|冰美式|纯美式|黑咖啡|美式)/.test(msg)) {
    const drinkIndices = items
      .map((it, idx) => (LOCAL_DRINK_RE.test(it.name) ? idx : -1))
      .filter((idx) => idx >= 0);
    const chosenDrinkIndices = drinkIndices.length > 0
      ? drinkIndices
      : (items.length === 1 ? [0] : []);

    if (chosenDrinkIndices.length > 0) {
      const isAmericano = /美式|黑咖啡/.test(msg);
      const isZero = /零卡|0卡/.test(msg);
      chosenDrinkIndices.forEach((idx) => {
        const prev = items[idx];
        const nextName = isAmericano
          ? (prev.name.includes('美式') ? prev.name : '无糖美式咖啡')
          : (prev.name.includes('无糖') ? prev.name : `${prev.name}（无糖）`);
        items[idx] = {
          ...prev,
          name: nextName,
          calories: isZero ? 0 : 5,
          protein: isZero ? 0 : round1(Math.min(prev.protein, 0.3)),
          carbs: isZero ? 0 : 0.5,
          fat: 0
        };
      });
      changes.push(
        `已将饮品调整为${isZero ? '零卡（0 kcal）' : isAmericano ? '无糖美式（约 5 kcal）' : '无糖低卡（约 5 kcal）'}`
      );
    }
  }

  // 3. Explicit gram override for a single matched item (e.g., "米饭只有100克" / "改成120g")
  const gramMatch = /(?:只有|改为|改成|约|大约|实际|总共|一共)?\s*(\d{2,4})\s*(?:g|克)/i.exec(msg);
  let portionAdjusted = false;
  if (gramMatch && (scopedIndices.length === 1 || items.length === 1)) {
    const targetIdx = scopedIndices.length === 1 ? scopedIndices[0] : 0;
    const desiredGrams = Math.min(3000, Math.max(5, Number(gramMatch[1])));
    const orig = items[targetIdx];
    if (orig && orig.grams > 0) {
      const ratio = desiredGrams / orig.grams;
      items[targetIdx] = { ...scaleItemFields(orig, ratio), grams: desiredGrams };
      changes.push(`已将「${orig.name}」份量调整为 ${desiredGrams}g`);
      portionAdjusted = true;
    }
  }

  // 4. Fraction / portion multiplier rule
  if (!portionAdjusted) {
    let ratio = null;
    let ratioDesc = '';

    if (/(三分之一|1\/3)/.test(msg)) {
      ratio = 0.33;
      ratioDesc = '1/3 份量';
    } else if (/(三分之二|2\/3)/.test(msg)) {
      ratio = 0.67;
      ratioDesc = '2/3 份量';
    } else if (/(四分之一|1\/4)/.test(msg)) {
      ratio = 0.25;
      ratioDesc = '1/4 份量';
    } else if (/(四分之三|3\/4)/.test(msg)) {
      ratio = 0.75;
      ratioDesc = '3/4 份量';
    } else if (/(一半|半份|半碗|半盘|50%|只吃了半)/.test(msg)) {
      ratio = 0.5;
      ratioDesc = '一半（50%）';
    } else if (/(两倍|2倍|双份|2份|两份)/.test(msg)) {
      ratio = 2.0;
      ratioDesc = '双份（2×）';
    } else if (/(1\.5倍|一点五倍|一份半|1\.5份)/.test(msg)) {
      ratio = 1.5;
      ratioDesc = '1.5 倍';
    } else if (/(三分之四|1\.3倍|多一点|偏大|大份|加量)/.test(msg)) {
      ratio = 1.3;
      ratioDesc = '偏大（1.3×）';
    } else if (/(偏小|小份|少一点|份量小|碗很小|很小)/.test(msg)) {
      ratio = 0.75;
      ratioDesc = '偏小（0.75×）';
    } else {
      const pctMatch = /(\d{2,3})\s*%/.exec(msg);
      const multMatch = /(\d(?:\.\d+)?)\s*倍/.exec(msg);
      if (pctMatch) {
        const pct = Math.min(250, Math.max(10, Number(pctMatch[1])));
        ratio = pct / 100;
        ratioDesc = `${pct}%`;
      } else if (multMatch) {
        const m = Math.min(3, Math.max(0.2, Number(multMatch[1])));
        ratio = m;
        ratioDesc = `${m} 倍`;
      }
    }

    if (ratio !== null && targetIndices.length > 0) {
      targetIndices.forEach((idx) => {
        items[idx] = scaleItemFields(items[idx], ratio);
      });
      changes.push(`已将${targetLabel}按${ratioDesc}重算`);
    }
  }

  // 5. Oil / cooking method tweaks
  if (/(无油|水煮|清蒸|白灼|少油|清淡|没放油|不放油)/.test(msg)) {
    const oilTargets = targetIndices.length > 0 ? targetIndices : items.map((_, i) => i);
    let anyFatReduced = false;
    oilTargets.forEach((idx) => {
      const it = items[idx];
      if (!it || it.fat <= 0) return;
      const newFat = round1(it.fat * 0.65);
      const fatDiff = Math.max(0, it.fat - newFat);
      if (fatDiff > 0) {
        items[idx] = {
          ...it,
          fat: newFat,
          calories: Math.max(0, Math.round(it.calories - fatDiff * 9))
        };
        anyFatReduced = true;
      }
    });
    if (anyFatReduced) {
      changes.push(`已按少油/水煮做法将${targetLabel}脂肪下调 35% 并扣减对应热量`);
    }
  } else if (/(重油|外卖很油|很油|多油|加酱|油很大|油多|重酱)/.test(msg)) {
    const existingOilIdx = items.findIndex((it) => LOCAL_OIL_ITEM_RE.test(it.name));
    if (existingOilIdx >= 0) {
      const cur = items[existingOilIdx];
      items[existingOilIdx] = {
        ...cur,
        grams: cur.grams + 10,
        calories: cur.calories + 90,
        fat: round1(cur.fat + 10)
      };
    } else {
      items.push({
        name: '烹调油/酱汁（额外估算）',
        grams: 10,
        calories: 90,
        protein: 0,
        carbs: 0,
        fat: 10,
        confidence: 'low'
      });
    }
    changes.push('已按重油/外食加酱补充约 +90 kcal（+10g 脂肪）');
  }

  // 6. No soup tweak ("没喝汤" / "不喝汤")
  if (/(没喝汤|不喝汤|把汤倒了|没吃汤)/.test(msg)) {
    const soupIndices = items
      .map((it, idx) => (LOCAL_SOUP_RE.test(it.name) ? idx : -1))
      .filter((idx) => idx >= 0);
    if (soupIndices.length > 0) {
      soupIndices.forEach((idx) => {
        items[idx] = scaleItemFields(items[idx], 0.35);
      });
      changes.push('已按未喝汤扣减汤底热量');
    } else if (items.length > 0) {
      items = items.map((it) => scaleItemFields(it, 0.85));
      changes.push('已按未喝汤下调整体估算约 15%');
    }
  }

  const totalCalories = items.reduce((sum, it) => sum + it.calories, 0);

  if (changes.length === 0) {
    return {
      ok: false,
      mode: 'local',
      reply: '离线规则暂无法理解这条复杂描述，可直接在下方修改数值，或配置免费 AI Key 开启完整对话纠偏。',
      items: baseItems,
      totalCalories: prevTotal,
      summary: '',
      tips: ''
    };
  }

  const delta = totalCalories - prevTotal;
  const deltaText = delta === 0 ? '热量基本不变' : `${delta > 0 ? '+' : ''}${delta} kcal`;
  return {
    ok: true,
    mode: 'local',
    reply: `离线规则调整（非云端 AI 精算）：${changes.join('；')}。总热量由 ${prevTotal} kcal 更新为 ${totalCalories} kcal（${deltaText}）。`,
    items,
    totalCalories,
    summary: `已按离线规则更新本餐估算，当前总热量约 ${totalCalories} kcal。`,
    tips: '离线指令仅做比例/油盐规则微调；如需结合照片做复杂菜品语义纠偏，可配置免费 AI Key。'
  };
}

function buildChatRefinementPrompt(currentItems, chatHistory, userMessage) {
  const prevTotal = currentItems.reduce((sum, it) => sum + it.calories, 0);
  const recentHistory = Array.isArray(chatHistory) ? chatHistory.slice(-8) : [];
  const historyBlock = recentHistory.length > 0
    ? recentHistory
        .map((turn) => {
          const speaker = turn?.role === 'assistant' ? '营养师' : '用户';
          const text = String(turn?.text || turn?.content || '').trim();
          return text ? `${speaker}：${text}` : '';
        })
        .filter(Boolean)
        .join('\n')
    : '（无更早对话）';

  const itemsJson = JSON.stringify(
    currentItems.map(({ name, grams, calories, protein, carbs, fat }) => ({
      name,
      grams,
      calories,
      protein,
      carbs,
      fat
    }))
  );

  return `你是一位专业的中国注册营养师，正在帮助用户通过多轮对话更正餐食照片的卡路里与营养成分预估。

【当前餐食预估明细（总热量 ${prevTotal} kcal）】
${itemsJson}

【近期对话记录】
${historyBlock}

【用户最新更正说明】
${userMessage}

请结合附带的餐食原图（如有）以及用户的更正说明，重新核算整份餐食，并严格仅输出一个合法的 JSON 对象（不要输出 Markdown 代码块或任何额外解释文字）：
{
  "reply": "1-2句简明简体中文回复，清晰交代具体修改了哪些项目以及总热量增减了多少 kcal",
  "items": [
    {
      "name": "食物名称（简体中文）",
      "grams": 100,
      "calories": 116,
      "protein": 2.6,
      "carbs": 25.9,
      "fat": 0.3,
      "confidence": "high"
    }
  ],
  "summary": "更新后的1-2句简体中文整餐热量与营养结构总结",
  "tips": "更新后的1-2句实用简体中文饮食建议"
}

更正规则：
1. 必须严格尊重用户给出的事实（如“只吃了一半”“那是无糖美式不是拿铁”“鸡胸肉是水煮没放油”“碗底还藏了一个卤蛋”“碗很小只有100克”“外卖很油”“去掉某道菜”等）。
2. 用户未提及且不受影响的原有食物条目应保持原有克重与热量，不要无故删改。
3. grams 为正整数，calories 为非负整数，protein/carbs/fat 保留 1 位小数，并与热量大致自洽（蛋白*4 + 碳水*4 + 脂肪*9 ≈ 热量）。
4. confidence 只能是 "high"、"medium" 或 "low" 之一。`;
}

/**
 * Multi-turn conversational calorie refinement.
 * Uses online AI (with original meal photo + full retry & Gemini multi-model self-healing)
 * when configured & online, or honest local rule adjustments (`refineItemsLocally`) when offline/no-key.
 */
export async function refineMealAnalysisWithChat(
  { photo, currentItems = [], chatHistory = [], userMessage = '' } = {},
  aiConfig = {}
) {
  const cleanItems = cloneCleanItems(currentItems);
  const prevTotal = cleanItems.reduce((sum, it) => sum + it.calories, 0);
  const trimmedMsg = String(userMessage || '').trim();

  if (!trimmedMsg) {
    return {
      ok: false,
      mode: 'error',
      reply: '请输入想要更正的说明，例如“米饭只吃了一半”或“那是无糖美式”。',
      items: cleanItems,
      totalCalories: prevTotal,
      summary: '',
      tips: '',
      error: '更正说明不能为空。'
    };
  }

  const provider = normalizeProvider(aiConfig?.provider);
  const apiKey = String(aiConfig?.apiKey || '').trim();
  const baseUrl = String(aiConfig?.baseUrl || '').trim();

  // No API key configured -> local deterministic correction rules
  if (!apiKey) {
    return refineItemsLocally(cleanItems, trimmedMsg);
  }

  if (provider === 'openai_compat' && !baseUrl) {
    const errMsg = '尚未填写 OpenAI 兼容接口地址（Base URL），请在「数据设置」补全后再使用 AI 对话纠偏。';
    return {
      ok: false,
      mode: 'error',
      reply: errMsg,
      items: cleanItems,
      totalCalories: prevTotal,
      summary: '',
      tips: '',
      error: errMsg,
      technicalDetail: `provider=${provider} | missing_base_url`
    };
  }

  const normalizedPhoto = photo ? normalizePhotoInput(photo) : { dataUrl: '', base64: '', mimeType: 'image/jpeg' };
  const promptText = buildChatRefinementPrompt(cleanItems, chatHistory, trimmedMsg);

  try {
    let parsed;
    let resolvedModel;
    let modelSwitchedFrom;
    let availableModels;

    if (provider === 'gemini') {
      const healed = await callGeminiWithSelfHealing(
        { promptText, photo: normalizedPhoto.base64 ? normalizedPhoto : null },
        aiConfig
      );
      parsed = healed.parsed;
      resolvedModel = healed.resolvedModel;
      modelSwitchedFrom = healed.modelSwitchedFrom;
      availableModels = healed.availableModels;
    } else {
      const model = String(aiConfig?.model || DEFAULT_OPENAI_MODEL).trim() || DEFAULT_OPENAI_MODEL;
      parsed = await callOpenAiJsonSingle(
        { promptText, photo: normalizedPhoto.dataUrl ? normalizedPhoto : null },
        apiKey,
        baseUrl,
        model
      );
      resolvedModel = model;
    }

    const updatedItems = normalizeAiItems(parsed.items);
    const totalCalories = updatedItems.reduce((sum, it) => sum + it.calories, 0);
    const delta = totalCalories - prevTotal;
    const defaultReply = `已按你的说明重新核算，总热量由 ${prevTotal} kcal 调整为 ${totalCalories} kcal（${delta >= 0 ? '+' : ''}${delta} kcal）。`;

    return {
      ok: true,
      mode: 'ai',
      reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : defaultReply,
      items: updatedItems,
      totalCalories,
      summary: typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : `已结合对话说明更新本餐估算，当前总热量约 ${totalCalories} kcal。`,
      tips: typeof parsed.tips === 'string' && parsed.tips.trim()
        ? parsed.tips.trim()
        : '如果还有份量或做法差异，可以继续对话补充，满意后点击保存即可。',
      resolvedModel,
      ...(modelSwitchedFrom ? { modelSwitchedFrom } : {}),
      ...(availableModels ? { availableModels } : {})
    };
  } catch (err) {
    // If truly offline, attempt honest local rule fallback before failing
    if (err?.code === 'NETWORK' && !isOnline()) {
      const localAttempt = refineItemsLocally(cleanItems, trimmedMsg);
      if (localAttempt.ok) {
        return localAttempt;
      }
      return {
        ...localAttempt,
        reply: '当前处于离线状态，无法连接云端 AI；离线规则也暂无法理解这条复杂描述，可恢复联网后重试或直接修改下方数值。',
        error: '设备处于离线状态'
      };
    }

    const attemptedModels = Array.isArray(err?.attemptedModels) ? err.attemptedModels : [];
    const availableModels = Array.isArray(err?.availableModels) && err.availableModels.length > 0
      ? err.availableModels
      : undefined;
    const errorMessage = formatFriendlyRuntimeError(err, provider, AI_REQUEST_TIMEOUT_MS / 1000);
    const technicalDetail = buildTechnicalDetail(provider, attemptedModels, err, apiKey);

    return {
      ok: false,
      mode: 'error',
      reply: errorMessage,
      items: cleanItems,
      totalCalories: prevTotal,
      summary: '',
      tips: '',
      error: errorMessage,
      technicalDetail,
      ...(availableModels ? { availableModels } : {})
    };
  }
}

/**
 * Lightweight ping to verify the user's free Gemini or OpenAI-compatible API key.
 */
export async function testAiConnection(aiConfig = {}) {
  const provider = normalizeProvider(aiConfig?.provider);
  const apiKey = String(aiConfig?.apiKey || '').trim();
  const baseUrl = String(aiConfig?.baseUrl || '').trim();

  if (!apiKey) {
    return { ok: false, message: '请先输入 API Key 再测试连接。' };
  }

  if (provider === 'openai_compat' && !baseUrl) {
    return { ok: false, message: '请先填写兼容接口的 Base URL（例如 https://open.bigmodel.cn/api/paas/v4）。' };
  }

  try {
    if (provider === 'gemini') {
      const primaryModel = String(aiConfig?.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;

      const pingGemini = async (modelName, omitThinkingConfig = false) => {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const generationConfig = { temperature: 0.1, maxOutputTokens: 64 };
        if (!omitThinkingConfig && isGeminiFlashThinkingModel(modelName)) {
          generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        const body = {
          contents: [{ role: 'user', parts: [{ text: '请仅回复：OK' }] }],
          generationConfig
        };
        const res = await fetchWithTransientRetry(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          },
          TEST_REQUEST_TIMEOUT_MS,
          { retryOnTransient: true }
        );
        if (!res.response.ok && !omitThinkingConfig) {
          const errText = extractApiErrorText(res.json, res.rawText);
          if (isThinkingConfigError(res.response.status, errText)) {
            return pingGemini(modelName, true);
          }
        }
        return res;
      };

      let { response, rawText, json } = await pingGemini(primaryModel);
      if (response.ok) {
        let availableModels;
        try {
          const discovery = await listAvailableModels(
            { provider: 'gemini', apiKey },
            BEST_EFFORT_MODEL_LIST_TIMEOUT_MS
          );
          if (discovery.ok && discovery.models.length > 0) {
            availableModels = discovery.models;
          }
        } catch {
          // Best-effort model discovery must never break a passing ping
        }
        return {
          ok: true,
          message: `连接成功！已连通 Google Gemini（模型：${primaryModel}），可以开始拍照 AI 识别。`,
          resolvedModel: primaryModel,
          ...(availableModels ? { availableModels } : {})
        };
      }

      const primaryErrText = extractApiErrorText(json, rawText);
      if (!isGeminiAuthError(response.status, primaryErrText)) {
        const discovery = await listAvailableModels({ provider: 'gemini', apiKey });
        const availableModels = discovery.ok && discovery.models.length > 0 ? discovery.models : undefined;
        const candidates = buildGeminiFallbackCandidates(primaryModel, discovery.models).slice(0, 4);

        for (const candidateModel of candidates) {
          const fallback = await pingGemini(candidateModel);
          if (fallback.response.ok) {
            return {
              ok: true,
              message: `连接成功！原模型 ${primaryModel} 当前受限/不可用，已自动切换为 ${candidateModel} 并验证通过。`,
              resolvedModel: candidateModel,
              modelSwitchedFrom: primaryModel,
              ...(availableModels ? { availableModels } : {})
            };
          }
          response = fallback.response;
          rawText = fallback.rawText;
          json = fallback.json;
          const candErr = extractApiErrorText(json, rawText);
          if (isGeminiAuthError(response.status, candErr)) {
            break;
          }
        }

        return {
          ok: false,
          message: formatGeminiError(response.status, extractApiErrorText(json, rawText), true),
          ...(availableModels ? { availableModels } : {})
        };
      }

      return {
        ok: false,
        message: formatGeminiError(response.status, primaryErrText, true)
      };
    }

    const model = String(aiConfig?.model || DEFAULT_OPENAI_MODEL).trim() || DEFAULT_OPENAI_MODEL;
    const endpoint = normalizeOpenAiEndpoint(baseUrl);

    const pingOpenAi = async (includeTinyImage = false) => {
      const content = includeTinyImage
        ? [
            { type: 'text', text: '请仅回复：OK' },
            { type: 'image_url', image_url: { url: TINY_PROBE_PNG_DATA_URL } }
          ]
        : [{ type: 'text', text: '请仅回复：OK' }];

      return fetchWithTransientRetry(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model,
            temperature: 0.1,
            max_tokens: 16,
            messages: [{ role: 'user', content }]
          })
        },
        TEST_REQUEST_TIMEOUT_MS,
        { retryOnTransient: true }
      );
    };

    let { response, rawText, json } = await pingOpenAi(false);

    // Some strict vision-only endpoints (e.g. glm-4v-flash) reject text-only pings with HTTP 400
    if (!response.ok && response.status === 400) {
      const retry = await pingOpenAi(true);
      if (retry.response.ok) {
        response = retry.response;
        rawText = retry.rawText;
        json = retry.json;
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        message: formatOpenAiError(response.status, extractApiErrorText(json, rawText))
      };
    }

    if (!json || !Array.isArray(json.choices)) {
      return {
        ok: false,
        message: '接口返回成功但响应结构不符合 OpenAI 格式，请确认 Base URL 是否正确。'
      };
    }

    let availableModels;
    try {
      const discovery = await listAvailableModels(
        { provider: 'openai_compat', apiKey, baseUrl },
        BEST_EFFORT_MODEL_LIST_TIMEOUT_MS
      );
      if (discovery.ok && discovery.models.length > 0) {
        availableModels = discovery.models;
      }
    } catch {
      // Best-effort discovery only
    }

    return {
      ok: true,
      message: `连接成功！已连通接口（模型：${model}），可进行拍照分析。`,
      resolvedModel: model,
      ...(availableModels ? { availableModels } : {})
    };
  } catch (err) {
    return {
      ok: false,
      message: formatFriendlyRuntimeError(err, provider, TEST_REQUEST_TIMEOUT_MS / 1000)
    };
  }
}

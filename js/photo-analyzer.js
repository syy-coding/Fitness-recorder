/**
 * Photo Calorie Analysis Module (Zero-Build Vanilla ESM)
 *
 * Mode A: Online Free-Tier AI Vision (BYOK, $0 backend)
 *   - Google Gemini API direct browser HTTPS POST (gemini-2.5-flash with thinkingBudget: 0 + fallback to gemini-2.0-flash)
 *   - OpenAI-compatible Vision API (/chat/completions): Zhipu GLM-4V-Flash (mainland China direct), SiliconFlow, OpenRouter, etc.
 * Mode B: 100% Offline Photo Analyzer
 *   - On-device Canvas HSV color-region & brightness analysis (honestly labeled as offline estimate)
 *   - Auto-matches a realistic meal archetype from OFFLINE_MEAL_PRESETS so taking a photo immediately produces
 *     a non-zero, editable calorie estimate, plus dynamic quick-pick suggestions from local FOOD_DB.
 */

import { FOOD_DB, computeFoodNutrition } from './food-db.js';

const AI_REQUEST_TIMEOUT_MS = 45000;
const TEST_REQUEST_TIMEOUT_MS = 15000;
const MODEL_LIST_TIMEOUT_MS = 15000;
const BEST_EFFORT_MODEL_LIST_TIMEOUT_MS = 6000;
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

function isGemini25Model(model) {
  return /^gemini-2\.5/i.test(String(model || '').trim());
}

function isThinkingConfigError(status, errText) {
  if (status !== 400) return false;
  return /thinkingconfig|thinking_config|thinkingbudget|thinking_budget|unknown name.*thinking/i.test(
    String(errText || '')
  );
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

function buildGeminiFallbackCandidates(primaryModel, liveModels = []) {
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
  for (const fallback of GEMINI_STATIC_FALLBACK_MODELS) {
    pushUnique(fallback);
  }
  return queue;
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

  if (!isOnline()) {
    return {
      ok: false,
      models: [],
      recommendedModel: null,
      message: '当前设备处于离线状态，无法拉取云端模型列表。'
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
        return fetchJsonWithTimeout(url, { method: 'GET' }, timeoutMs);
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
    const { response, rawText, json } = await fetchJsonWithTimeout(
      endpoint,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`
        }
      },
      timeoutMs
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
    return '所选 Gemini 模型当前不可用（404），请在「数据设置」中切换为 gemini-2.5-flash 或 gemini-2.0-flash。';
  }
  if (status === 429 || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return isTest
      ? 'Gemini 免费额度频率已达上限（429），密钥本身通常有效，请等待 1 分钟后再试。'
      : 'Gemini 免费额度调用频率已达上限（429），请等待 1 分钟后再试，或先暂存到离线待分析队列。';
  }
  if (status >= 500) {
    return `Google Gemini 服务暂时繁忙（HTTP ${status}），请稍后重试。`;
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
    return `自定义 AI 服务暂时不可用（HTTP ${status}），请稍后重试。`;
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
    return `AI 请求超时（超过 ${timeoutSec} 秒），网络可能较慢或接口繁忙。`;
  }
  if (err && err.code === 'NETWORK') {
    if (!isOnline()) {
      return '设备已断开网络连接，无法调用云端 AI。';
    }
    return provider === 'gemini'
      ? '无法连接到 Google Gemini 服务器（中国大陆网络可免费改用「智谱 GLM-4V-Flash」直连）。'
      : '无法连接到自定义 AI 接口（请检查网络、Base URL 是否正确以及服务商是否允许浏览器跨域 CORS 访问）。';
  }
  return 'AI 分析服务暂时异常，已自动切换为本地离线估算。';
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
    throw new Error('EMPTY_MODEL_TEXT');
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
  parseErr.friendlyMessage = 'AI 返回结果格式异常，未能解析食物列表，请重试或手动微调。';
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
    ? `AI 共识别出 ${items.length} 种食物，估算总热量约 ${totalCalories} kcal，保存前可按实际份量微调。`
    : '照片中未识别到明确食物，您可以重新拍摄或在下方直接点选本地食物库补充记录。';

  const defaultTips = items.length > 0
    ? '拍照估算受角度、容器大小及烹调油量影响，建议根据实际份量适当微调克重与热量。'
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

async function callGeminiVisionSingle({ base64, mimeType }, apiKey, model, omitThinkingConfig = false) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const generationConfig = {
    responseMimeType: 'application/json',
    temperature: 0.2,
    maxOutputTokens: 2048
  };

  if (!omitThinkingConfig && isGemini25Model(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: MEAL_ANALYSIS_PROMPT },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64
            }
          }
        ]
      }
    ],
    generationConfig
  };

  const { response, rawText, json } = await fetchJsonWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    },
    AI_REQUEST_TIMEOUT_MS
  );

  if (!response.ok) {
    const errText = extractApiErrorText(json, rawText);
    if (!omitThinkingConfig && isThinkingConfigError(response.status, errText)) {
      return callGeminiVisionSingle({ base64, mimeType }, apiKey, model, true);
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
    err.friendlyMessage = '图片被模型安全策略拦截，未能完成识别，请尝试更换清晰的食物照片。';
    throw err;
  }

  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text = parts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('\n')
    .trim();

  if (!text) {
    const err = new Error('GEMINI_EMPTY_RESPONSE');
    err.friendlyMessage = 'Gemini 未返回有效识别内容，请稍后重试或手动添加食物。';
    throw err;
  }

  const parsed = extractJsonFromText(text);
  return buildAiResult(parsed, 'gemini', model);
}

/**
 * Gemini Vision call with automatic 404 live-model discovery & fallback self-healing.
 */
async function callGeminiVision(photo, apiKey, primaryModel) {
  try {
    return await callGeminiVisionSingle(photo, apiKey, primaryModel);
  } catch (primaryErr) {
    if (!isModelNotFoundError(primaryErr?.status, primaryErr?.rawErrorText)) {
      throw primaryErr;
    }

    const discovery = await listAvailableModels({ provider: 'gemini', apiKey });
    const availableModels = discovery.ok && discovery.models.length > 0 ? discovery.models : undefined;
    const candidates = buildGeminiFallbackCandidates(primaryModel, discovery.models).slice(0, 3);

    let lastErr = primaryErr;
    for (const candidateModel of candidates) {
      try {
        const result = await callGeminiVisionSingle(photo, apiKey, candidateModel);
        return {
          ...result,
          resolvedModel: candidateModel,
          modelSwitchedFrom: primaryModel,
          ...(availableModels ? { availableModels } : {})
        };
      } catch (candidateErr) {
        lastErr = candidateErr;
        if (!isModelNotFoundError(candidateErr?.status, candidateErr?.rawErrorText)) {
          throw candidateErr;
        }
      }
    }

    throw lastErr;
  }
}

async function callOpenAiCompatVision({ dataUrl }, apiKey, baseUrl, model) {
  const endpoint = normalizeOpenAiEndpoint(baseUrl);
  // Single user message + max_tokens 1024 ensures full compatibility across Zhipu glm-4v-flash,
  // SiliconFlow Qwen2.5-VL, OpenRouter, and OpenAI endpoints.
  const body = {
    model,
    temperature: 0.2,
    max_tokens: 1024,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: MEAL_ANALYSIS_PROMPT },
          { type: 'image_url', image_url: { url: dataUrl } }
        ]
      }
    ]
  };

  const { response, rawText, json } = await fetchJsonWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body)
    },
    AI_REQUEST_TIMEOUT_MS
  );

  if (!response.ok) {
    const errText = extractApiErrorText(json, rawText);
    const err = new Error(errText || `HTTP_${response.status}`);
    err.status = response.status;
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
    const err = new Error('OPENAI_EMPTY_RESPONSE');
    err.friendlyMessage = '自定义 AI 接口未返回有效文本内容，请确认所选模型支持视觉识图。';
    throw err;
  }

  const parsed = extractJsonFromText(text);
  return buildAiResult(parsed, 'openai_compat', model);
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
        // Only count inner food region strongly for light neutrals to reduce white-plate bias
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

  // Pass 1: prioritized keyword matching (exact name/alias -> name substring -> alias substring)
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

  // Pass 2: category match fallback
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

  // Dark/low-variety scene -> coffee, milk tea, dark snack
  if (stats.darkRichRatio >= 0.32 && stats.greenRatio < 0.08 && stats.colorDiversity <= 3) {
    return 'drink_snack';
  }

  // Strongly green-dominant -> light salad bowl
  if (stats.greenRatio >= 0.24 && stats.warmBrownRatio < 0.22) {
    return 'salad_light';
  }

  // Distinct green + warm protein/grain tones -> fitness meal bowl
  if (stats.greenRatio >= 0.11 && stats.warmBrownRatio >= 0.14) {
    return 'fitness_bowl';
  }

  // Rich red/orange sauce + warm meat/rice -> rice box / stir-fry over rice
  if (stats.redOrangeRatio >= 0.11 && stats.warmBrownRatio >= 0.14) {
    return 'rice_box';
  }

  // Golden-brown fried/baked dominant with minimal greens/white rice -> fast food
  if (stats.warmBrownRatio >= 0.34 && stats.greenRatio < 0.06 && stats.lightNeutralRatio < 0.14) {
    return 'fast_food';
  }

  // Bright neutral noodles/broth + warm topping -> noodles
  if (stats.lightNeutralRatio >= 0.26 && stats.warmBrownRatio >= 0.12 && stats.greenRatio < 0.08) {
    return 'noodles';
  }

  // Bright/creamy lower-diversity tones -> breakfast combo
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

/**
 * Main entry point for meal photo analysis.
 * Automatically uses Online Free-Tier AI Vision when configured & online,
 * and falls back gracefully to Offline Photo Analysis with clear Chinese reason on failure.
 */
export async function analyzeMealPhoto(photoInput = {}, aiConfig = {}) {
  const photo = normalizePhotoInput(photoInput);
  const provider = normalizeProvider(aiConfig?.provider);
  const apiKey = String(aiConfig?.apiKey || '').trim();
  const baseUrl = String(aiConfig?.baseUrl || '').trim();

  // Mode B: No API key configured -> clean offline analysis without error banner
  if (!apiKey) {
    return analyzePhotoOffline(photo.dataUrl);
  }

  // Offline device -> immediate graceful fallback with helpful reason
  if (!isOnline()) {
    const offline = await analyzePhotoOffline(photo.dataUrl);
    return {
      ...offline,
      errorFallbackReason:
        '当前设备处于离线模式，无法连接云端 AI。已自动切换为离线初估模板，您也可以将照片暂存到「离线待分析队列」，恢复联网后再 AI 识别。'
    };
  }

  if (!photo.base64) {
    const offline = await analyzePhotoOffline(photo.dataUrl);
    return {
      ...offline,
      errorFallbackReason: '未能读取到有效图片数据，请重新拍照或选择清晰的餐食照片。'
    };
  }

  if (provider === 'openai_compat' && !baseUrl) {
    const offline = await analyzePhotoOffline(photo.dataUrl);
    return {
      ...offline,
      errorFallbackReason:
        '尚未填写 OpenAI 兼容接口地址（Base URL），请在「数据设置」中一键选择预设（如智谱免费直连）或补全接口地址。'
    };
  }

  try {
    if (provider === 'gemini') {
      const primaryModel = String(aiConfig?.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
      return await callGeminiVision(photo, apiKey, primaryModel);
    }

    const openAiModel = String(aiConfig?.model || DEFAULT_OPENAI_MODEL).trim() || DEFAULT_OPENAI_MODEL;
    return await callOpenAiCompatVision(photo, apiKey, baseUrl, openAiModel);
  } catch (err) {
    const offline = await analyzePhotoOffline(photo.dataUrl);
    return {
      ...offline,
      errorFallbackReason: `${formatFriendlyRuntimeError(err, provider, AI_REQUEST_TIMEOUT_MS / 1000)} 已自动切换为离线初估，您也可暂存到离线待分析队列稍后重试。`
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

  if (!isOnline()) {
    return { ok: false, message: '当前设备处于离线状态，无法测试云端 AI 连接。' };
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
        if (!omitThinkingConfig && isGemini25Model(modelName)) {
          generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        const body = {
          contents: [{ role: 'user', parts: [{ text: '请仅回复：OK' }] }],
          generationConfig
        };
        const res = await fetchJsonWithTimeout(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          },
          TEST_REQUEST_TIMEOUT_MS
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
      if (isModelNotFoundError(response.status, primaryErrText)) {
        const discovery = await listAvailableModels({ provider: 'gemini', apiKey });
        const availableModels = discovery.ok && discovery.models.length > 0 ? discovery.models : undefined;
        const candidates = buildGeminiFallbackCandidates(primaryModel, discovery.models).slice(0, 3);

        for (const candidateModel of candidates) {
          const fallback = await pingGemini(candidateModel);
          if (fallback.response.ok) {
            return {
              ok: true,
              message: `连接成功！原模型 ${primaryModel} 当前不可用，已自动切换为 ${candidateModel} 并验证通过。`,
              resolvedModel: candidateModel,
              modelSwitchedFrom: primaryModel,
              ...(availableModels ? { availableModels } : {})
            };
          }
          response = fallback.response;
          rawText = fallback.rawText;
          json = fallback.json;
          const candErr = extractApiErrorText(json, rawText);
          if (!isModelNotFoundError(response.status, candErr)) {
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

      return fetchJsonWithTimeout(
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
        TEST_REQUEST_TIMEOUT_MS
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

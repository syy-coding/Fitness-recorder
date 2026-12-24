/**
 * 轻卡记 Service Worker
 * 离线优先 App Shell 缓存 + 后台静默更新 (Stale-While-Revalidate)
 * 所有跨域请求（如 Gemini API / 自定义 AI 接口）与非 GET 请求直接穿透网络，绝不缓存密钥或 API 响应。
 */

const CACHE_NAME = 'calorietrack-shell-v1';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './css/views.css',
  './js/app.js',
  './js/storage.js',
  './js/calculator.js',
  './js/food-db.js',
  './js/photo-analyzer.js',
  './js/charts.js',
  './js/views/today.js',
  './js/views/photo.js',
  './js/views/weight.js',
  './js/views/settings.js',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon.svg'
];

/**
 * 安装阶段：容错预缓存所有可用的静态 App Shell 资源，并立即激活等待中的新版本。
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_ASSETS.map(async (assetUrl) => {
          try {
            const request = new Request(assetUrl, { cache: 'reload' });
            const response = await fetch(request);
            if (response && response.ok && (response.type === 'basic' || response.type === 'default')) {
              await cache.put(assetUrl, response.clone());
            }
          } catch {
            // 单个资源暂时不可用时不阻塞整个离线外壳安装
          }
        })
      );
    }).then(() => self.skipWaiting())
  );
});

/**
 * 激活阶段：清理旧版本缓存并立即接管所有打开的客户端页面。
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

/**
 * 接收前端主动发送的控制指令（如立即切换新版本 Service Worker）。
 */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/**
 * 判断响应是否适合写入同源静态资源缓存。
 */
function isCacheableResponse(response) {
  return Boolean(
    response &&
    response.ok &&
    response.status === 200 &&
    (response.type === 'basic' || response.type === 'default')
  );
}

/**
 * 拦截网络请求：
 * - 非 GET 或跨域请求（如 generativelanguage.googleapis.com / 自定义 AI 接口）：直接放行不缓存
 * - 同源 GET 请求：Cache-First + 后台静默刷新 (Stale-While-Revalidate)
 * - 离线页面导航回退到缓存中的 ./index.html
 */
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // 非 GET 请求直接走网络
  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // 仅处理同源 http/https 请求；跨域 AI API 等绝不拦截或缓存
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== self.location.origin) {
    return;
  }

  const isNavigation = request.mode === 'navigate' || request.destination === 'document';

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cachedResponse = await cache.match(request, { ignoreSearch: isNavigation });

      const networkFetchPromise = fetch(request)
        .then((networkResponse) => {
          if (isCacheableResponse(networkResponse)) {
            cache.put(request, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        })
        .catch(() => null);

      // Cache-First + 后台刷新（Stale-While-Revalidate）
      if (cachedResponse) {
        event.waitUntil(networkFetchPromise);
        return cachedResponse;
      }

      // 缓存未命中时等待网络响应
      const networkResponse = await networkFetchPromise;
      if (networkResponse) {
        return networkResponse;
      }

      // 离线导航回退至已缓存的 index.html
      if (isNavigation) {
        const fallbackIndex = (await cache.match('./index.html')) || (await cache.match('./'));
        if (fallbackIndex) {
          return fallbackIndex;
        }
      }

      return new Response('当前处于离线状态，请求的资源尚未缓存。', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    })()
  );
});

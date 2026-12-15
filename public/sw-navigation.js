/**
 * 画面遷移（HTML）をネットワーク優先で返す。sw.js の先頭で importScripts される。
 *
 * HTML を precache から返すと、デプロイ後に「古い HTML が、もう存在しない古い CSS/JS を参照する」
 * ずれが起きて画面が崩れる。オンラインのときは常にサーバーの最新 HTML を返し、
 * オフラインや応答が遅いときだけ precache の HTML（同じビルドの CSS/JS と揃っている）を返す。
 *
 * workbox の fetch リスナーより先に登録されるので、ここで応答したら stopImmediatePropagation で
 * workbox 側（precache）には渡さない。
 */

const NETWORK_TIMEOUT_MS = 3000;

/** /users/detail/?id=... → /users/detail/index.html */
function htmlPath(url) {
  const path = url.pathname;
  if (path.endsWith('/')) return `${path}index.html`;
  if (path.endsWith('.html')) return path;
  return `${path}/index.html`;
}

/** precache に入っている同じページの HTML。precache のキーには ?__WB_REVISION__=... が付くのでクエリは無視する */
async function cachedPage(url) {
  const target = new URL(htmlPath(url), url.origin).href;
  for (const name of await caches.keys()) {
    if (!name.includes('precache')) continue;
    const cache = await caches.open(name);
    const res = await cache.match(target, { ignoreSearch: true });
    if (res) return res;
  }
  return undefined;
}

async function networkFirst(request) {
  const url = new URL(request.url);
  const network = fetch(request);
  // タイムアウトでキャッシュを返した後にネットワークが失敗しても、未処理の reject にしない
  network.catch(() => {});
  // 応答が遅いときはキャッシュで先に表示する。キャッシュが無ければネットワークを待つ
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS)).then(() => cachedPage(url));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
    return await network;
  } catch (e) {
    const cached = await cachedPage(url);
    if (cached) return cached;
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(networkFirst(request));
  event.stopImmediatePropagation();
});

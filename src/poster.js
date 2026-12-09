const DEFAULT_BASE = 'https://dou-img.imnerd.org';
const DEFAULT_FETCH = 'https://fetch-dou-img.imnerd.org';
const TYPES = new Set(['movie', 'book', 'music', 'game']);

function endpoint(base, key) {
  const url = new URL(base);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new TypeError('Poster endpoints must be HTTP(S) URLs without credentials, query or fragment');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/' + key;
  return url;
}

function posterKey(type, subject) {
  if (!TYPES.has(type)) throw new TypeError('Unsupported poster type');
  if (subject.url) {
    try {
      const u = new URL(subject.url);
      const isSubjectHost = u.hostname === `${type}.douban.com`;
      const isGame = type === 'game' && u.hostname === 'www.douban.com';
      const match = (isGame ? /^\/game\/([0-9]{1,20})\/?$/ : /^\/subject\/([0-9]{1,20})\/?$/).exec(u.pathname);
      if ((isSubjectHost || isGame) && match && /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port) {
        return `${type}/${match[1]}.jpg`;
      }
    } catch {}
  }
  const id = String(subject.id ?? '');
  if (!/^[0-9]{1,20}$/.test(id)) throw new TypeError('Invalid Douban subject ID');
  return `${type}/${id}.jpg`;
}

async function check(method, url) {
  const response = await fetch(url, {
    method,
    signal: AbortSignal.timeout(20000),
    redirect: 'manual',
  });
  // The fill API publishes before replying; the response body isn't needed.
  await response.body?.cancel();
  return {
    status: response.status,
    image: response.status === 200 && /^image\//i.test(response.headers.get('content-type') || ''),
  };
}

module.exports = { DEFAULT_BASE, DEFAULT_FETCH, posterKey, createPosterResolver };

function createPosterResolver({ posterBaseUrl = DEFAULT_BASE, posterFetchAPI = DEFAULT_FETCH } = {}) {
  const memo = new Map();
  async function resolve(key) {
    const fallback = endpoint(DEFAULT_BASE, key).href;
    try {
      const direct = endpoint(posterBaseUrl, key);
      const probe = () => {
        const url = new URL(direct);
        // Never put a negative response into the cache key used by readers.
        url.searchParams.set('doumark-check', String(Math.random()));
        return check('HEAD', url);
      };
      const first = await probe();
      if (first.image) return direct.href;
      if (first.status === 404 && posterFetchAPI) {
        const fill = await check('GET', endpoint(posterFetchAPI, key));
        if (fill.status >= 200 && fill.status < 300 && (await probe()).image) return direct.href;
      }
    } catch {
      // Unreachable or invalid endpoints should not interrupt syncing marks.
    }
    console.warn(`[doumark] Poster unavailable at direct host: ${key}; using default URL`);
    return fallback;
  }
  return (type, subject) => {
    let key;
    try {
      key = posterKey(type, subject);
    } catch {
      console.warn('[doumark] No valid subject ID for poster');
      return Promise.resolve(undefined);
    }
    if (!memo.has(key)) memo.set(key, resolve(key));
    return memo.get(key);
  };
}

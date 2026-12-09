const assert = require('node:assert/strict');
const { once } = require('events');
const { createServer } = require('http');
const { mkdtemp, readFile, rm, writeFile } = require('fs/promises');
const { tmpdir } = require('os');
const { join } = require('path');
const test = require('node:test');
const { createPosterResolver, posterKey, DEFAULT_BASE, DEFAULT_FETCH } = require('../src/poster');
const CsvStore = require('../src/store/csv');
const JsonStore = require('../src/store/json');
const NotionStore = require('../src/store/notion');
const NeoDBStore = require('../src/store/neodb');
const fetchDouban = require('../src/douban');
const mark = { subject: { id: '3846824078', url: 'https://movie.douban.com/subject/35337634/', title: 'Movie', pubdate: [] }, create_time: '2026-01-01 01:00:00' };
const { subject } = mark;
const path = '/movie/35337634.jpg';

async function endpoints(initial, fn) {
  let ready = initial === 'hit';
  const calls = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    calls.push([req.method, url.pathname, url.search]);
    if (url.pathname.startsWith('/fill')) {
      if (initial === 'miss') ready = true;
      res.writeHead(initial === 'api-fails' ? 503 : 200, { 'content-type': 'image/jpeg' }).end('jpeg');
      return;
    }
    res.writeHead(ready ? 200 : initial === 'direct-error' ? 503 : 404, {
      'content-type': ready ? 'image/jpeg' : 'text/plain',
    }).end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ posterBaseUrl: base + '/public/', posterFetchAPI: base + '/fill/', calls });
  } finally {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  }
}

test('defaults match the production host names; keys use the Douban subject URL', () => {
  assert.equal(DEFAULT_BASE, 'https://dou-img.imnerd.org');
  assert.equal(DEFAULT_FETCH, 'https://fetch-dou-img.imnerd.org');
  assert.equal(posterKey('movie', subject), path.slice(1));
  assert.equal(posterKey('game', { url: 'https://www.douban.com/game/26815212/' }), 'game/26815212.jpg');
  assert.equal(posterKey('book', { id: 9, url: 'https://evil.example/subject/123/' }), 'book/9.jpg');
});

test('public hit returns the canonical direct URL without calling the API', () => endpoints('hit', async (opts) => {
  const resolve = createPosterResolver(opts);
  assert.equal(await resolve('movie', subject), opts.posterBaseUrl + path.slice(1));
  assert.equal(await resolve('movie', subject), opts.posterBaseUrl + path.slice(1));
  assert.equal(opts.calls.length, 1);
  assert.equal(opts.calls[0][0], 'HEAD');
}));

test('404 fills the same key, checks public image again and leaves CSV id intact', () => endpoints('miss', async (opts) => {
  const dir = await mkdtemp(join(tmpdir(), 'doumark-poster-'));
  try {
    const store = new CsvStore({ ...opts, type: 'movie', dir });
    await writeFile(join(dir, 'movie.csv'), 'id,poster,star_time\n1,https://legacy.example/image,2020-01-01 01:00:00');
    await store.get();
    const row = await store.format({ subject: { ...subject, title: 'Movie', pubdate: [] }, create_time: '2026-01-01 01:00:00' });
    await store.set([row]);
    const rows = await store.parse(await readFile(join(dir, 'movie.csv'), 'utf8'));
    assert.equal(rows[0].id, subject.id);
    assert.equal(rows[0].poster, opts.posterBaseUrl + path.slice(1));
    assert.equal(rows[1].poster, 'https://legacy.example/image');
    assert.deepEqual(opts.calls.map(([method, path]) => [method, path]), [
      ['HEAD', '/public' + path], ['GET', '/fill' + path], ['HEAD', '/public' + path],
    ]);
    assert.match(opts.calls[0][2], /^\?doumark-check=/);
    assert.notEqual(opts.calls[0][2], opts.calls[2][2]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}));

test('an unsuccessful fill uses the default host instead of an unverified custom host', () => endpoints('still-missing', async (opts) => {
  assert.equal(await createPosterResolver(opts)('movie', subject), DEFAULT_BASE + path);
  assert.equal(opts.calls.length, 3);
}));

test('a non-404 response does not start a fill; explicit empty API disables filling', async () => {
  await endpoints('direct-error', async (opts) => {
    assert.equal(await createPosterResolver(opts)('movie', subject), DEFAULT_BASE + path);
    assert.equal(opts.calls.length, 1);
  });
  await endpoints('miss', async (opts) => {
    assert.equal(await createPosterResolver({ ...opts, posterFetchAPI: '' })('movie', subject), DEFAULT_BASE + path);
    assert.equal(opts.calls.length, 1);
  });
});

test('JSON adds canonical covers only to new records and reads their timestamp on the next sync', () => endpoints('miss', async (opts) => {
  const dir = await mkdtemp(join(tmpdir(), 'doumark-poster-'));
  try {
    const filename = join(dir, 'movie.json');
    const old = { subject: { id: '1', cover_url: 'https://archive.example/1.jpg' }, create_time: '2020-01-01 01:00:00' };
    await writeFile(filename, JSON.stringify([old]));
    const store = new JsonStore({ ...opts, type: 'movie', dir });
    await store.get();
    const row = await store.format(mark);
    await store.set([row]);
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), [
      { ...mark, subject: { ...subject, cover_url: opts.posterBaseUrl + path.slice(1) } },
      old,
    ]);
    assert.equal((await store.get())[0].star_time, new Date('2026-01-01T01:00:00').valueOf());
    assert.equal(subject.cover_url, undefined);
    assert.deepEqual(opts.calls.map(([method]) => method), ['HEAD', 'GET', 'HEAD']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}));

test('Notion writes the verified URL as an external file via its native-fetch transport', t => endpoints('miss', async (opts) => {
  const native = globalThis.fetch;
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (new URL(url).hostname !== 'api.notion.com') return native(url, init);
    writes.push([new URL(url).pathname, JSON.parse(init.body)]);
    return Response.json({ object: 'page' });
  });
  const store = new NotionStore({ ...opts, type: 'movie', dir: 'database-id', notion_token: 'fixture' });
  await store.set([await store.format(mark)]);
  const url = opts.posterBaseUrl + path.slice(1);
  assert.deepEqual(writes, [['/v1/pages', {
    parent: { database_id: 'database-id' },
    properties: {
      title: { title: [{ text: { content: 'Movie' } }] },
      url: { url: subject.url },
      poster: { files: [{ name: '35337634.jpg', type: 'external', external: { url } }] },
      star_time: { rich_text: [{ text: { content: mark.create_time } }] },
      id: { number: Number(subject.id) },
    },
  }]]);
  assert.deepEqual(opts.calls.map(([method]) => method), ['HEAD', 'GET', 'HEAD']);
}));

test('Douban and NeoDB use fetch; NeoDB mark does not try to overwrite the catalog cover', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    calls.push([new URL(url), options]);
    return Promise.resolve(Response.json(url.includes('/interests?') ? { interests: [mark] } : { uuid: 'catalog-id' }));
  });
  assert.deepEqual((await fetchDouban({user: 'fixture', type: 'movie', offset: 0})).interests, [mark]);
  const store = new NeoDBStore({ type: 'movie', status: 'done', neodb_token: 'fixture' });
  await store.set([store.format(mark)]);
  assert.deepEqual(calls.map(([url]) => url.pathname), [
    '/api/v2/user/fixture/interests', '/api/catalog/fetch', '/api/me/shelf/item/catalog-id',
  ]);
  assert.equal(calls[1][0].searchParams.get('url'), subject.url);
  assert.equal('content-type' in calls[1][1].headers, false);
  assert.equal(calls[2][1].method, 'POST');
  const payload = JSON.parse(calls[2][1].body);
  assert.equal(payload.shelf_type, 'complete');
  assert.equal('poster' in payload || 'cover_url' in payload, false);
});

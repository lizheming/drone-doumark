const assert = require('node:assert/strict');
const { once } = require('events');
const { createServer } = require('http');
const { mkdtemp, readFile, rm, writeFile } = require('fs/promises');
const { tmpdir } = require('os');
const { join } = require('path');
const test = require('node:test');
const { createPosterResolver, posterKey, DEFAULT_BASE, DEFAULT_FETCH } = require('../src/poster');
const CsvStore = require('../src/store/csv');
const subject = { id: '3846824078', url: 'https://movie.douban.com/subject/35337634/' };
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

test('a completed API call alone does not publish an unverified direct URL', () => endpoints('still-missing', async (opts) => {
  assert.equal(await createPosterResolver(opts)('movie', subject), 'https://dou.img.lithub.cc' + path);
  assert.equal(opts.calls.length, 3);
}));

test('a non-404 response does not start a fill; explicit empty API disables filling', async () => {
  await endpoints('direct-error', async (opts) => {
    assert.equal(await createPosterResolver(opts)('movie', subject), 'https://dou.img.lithub.cc' + path);
    assert.equal(opts.calls.length, 1);
  });
  await endpoints('miss', async (opts) => {
    assert.equal(await createPosterResolver({ ...opts, posterFetchAPI: '' })('movie', subject), 'https://dou.img.lithub.cc' + path);
    assert.equal(opts.calls.length, 1);
  });
});

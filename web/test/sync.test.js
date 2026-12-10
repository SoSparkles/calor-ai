import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateMealText, nextId } from '../src/api.js';
import { syncWithGitHub } from '../src/sync.js';

class MemoryStorage {
  values = new Map();
  setItem(key, value) { this.values.set(key, String(value)); }
  getItem(key) { return this.values.get(key) ?? null; }
}

function state(overrides = {}) {
  return {
    cfg: {
      ghToken: 'test-token',
      gistId: 'gist-id',
      profileUpdatedAt: 0,
      male: false,
      age: 30,
      h: 170,
      w: 70,
      act: 1.375,
      def: 500,
      ...overrides.cfg
    },
    log: {},
    weights: {},
    deletedIds: new Set()
  };
}

function gistResponse(content, etag, { truncated = false, rawUrl = '' } = {}) {
  return new Response(JSON.stringify({
    files: {
      'calorai_sync.json': {
        content: truncated ? 'truncated' : content,
        truncated,
        raw_url: rawUrl
      }
    }
  }), { status: 200, headers: { ETag: etag } });
}

test('sync loads truncated raw content and chooses profile/weight values by timestamps', async t => {
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = new MemoryStorage();
  let gistGets = 0;
  let patchBody;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).startsWith('https://gist.githubusercontent.com/')) {
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      return new Response(JSON.stringify({
        version: 2,
        profileUpdatedAt: 100,
        profile: { male: true, age: 42, h: 180, w: 80, act: 1.55, def: 300 },
        log: { '2026-06-01': [{ id: 11, name: 'remote', kcal: 400, p: 20, c: 30, f: 10, fiber: 6 }] },
        weights: {
          '2026-06-01': { value: 80, updatedAt: 100 },
          '2026-06-02': { value: 81, updatedAt: 110 }
        },
        deletedIds: []
      }), { status: 200 });
    }
    if (options.method === 'PATCH') {
      patchBody = JSON.parse(options.body);
      assert.equal(options.headers['If-Match'], undefined);
      return new Response('{}', { status: 200 });
    }
    gistGets += 1;
    if (gistGets === 1) return new Response('{}', { status: 200 });
    return gistResponse('', '"etag-1"', {
      truncated: true,
      rawUrl: 'https://gist.githubusercontent.com/gist-id/raw/calorai_sync.json'
    });
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    globalThis.localStorage = previousStorage;
  });

  const local = state();
  local.weights['2026-06-01'] = { value: 70, updatedAt: 50 };
  local.weights['2026-06-03'] = { value: 72, updatedAt: 150 };
  const result = await syncWithGitHub(local, () => {});

  assert.equal(result.cfg.age, 42);
  assert.equal(result.weights['2026-06-01'].value, 80);
  assert.equal(result.weights['2026-06-03'].value, 72);
  assert.equal(result.log['2026-06-01'][0].id, 11);
  const saved = JSON.parse(patchBody.files['calorai_sync.json'].content);
  assert.equal(saved.weights['2026-06-01'].updatedAt, 100);
  assert.equal(result.log['2026-06-01'][0].fiber, 6);
  assert.equal(saved.log['2026-06-01'][0].fiber, 6);
});

test('Gist PATCH avoids unsupported preconditions and reports GitHub error details', async t => {
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = new MemoryStorage();
  let gistGets = 0;
  let patches = 0;
  globalThis.fetch = async (_url, options = {}) => {
    if (options.method === 'PATCH') {
      patches += 1;
      assert.equal(options.headers['If-Match'], undefined);
      return new Response(JSON.stringify({ message: 'Validation Failed' }), { status: 400 });
    }
    gistGets += 1;
    if (gistGets === 1) return new Response('{}', { status: 200 });
    return gistResponse('{"version":2,"log":{},"weights":{},"deletedIds":[]}', '"etag-1"');
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    globalThis.localStorage = previousStorage;
  });

  await assert.rejects(syncWithGitHub(state(), () => {}), /Aggiornamento Gist fallito \(400\): Validation Failed/);
  assert.equal(patches, 1);
});

test('invalid remote JSON aborts sync without patching the Gist', async t => {
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = new MemoryStorage();
  let patched = false;
  let gistGets = 0;
  globalThis.fetch = async (_url, options = {}) => {
    if (options.method === 'PATCH') {
      patched = true;
      return new Response('{}', { status: 200 });
    }
    gistGets += 1;
    if (gistGets === 1) return new Response('{}', { status: 200 });
    return gistResponse('{"log":', '"etag"');
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    globalThis.localStorage = previousStorage;
  });

  await assert.rejects(syncWithGitHub(state(), () => {}), /JSON remoto/);
  assert.equal(patched, false);
});

test('sync merges newer macro targets and saved-food deletions', async t => {
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  const storage = new MemoryStorage();
  globalThis.localStorage = storage;
  let gistGets = 0;
  let uploaded;
  const remote = JSON.stringify({
    version: 2,
    macroTargetsUpdatedAt: 100,
    macroTargets: { p: 100, c: 200, f: 60 },
    savedFoods: {
      'meal|100|10|20|5': { name: 'Meal', kcal: 100, p: 10, c: 20, f: 5, updatedAt: 100, deleted: false },
      'fruit|80|1|18|0|4.5': { name: 'Fruit', kcal: 80, p: 1, c: 18, f: 0, fiber: 4.5, updatedAt: 100, deleted: false }
    },
    log: {},
    weights: {},
    deletedIds: []
  });
  globalThis.fetch = async (_url, options = {}) => {
    if (options.method === 'PATCH') {
      uploaded = JSON.parse(options.body);
      return new Response('{}', { status: 200 });
    }
    gistGets += 1;
    if (gistGets === 1) return new Response('{}', { status: 200 });
    return gistResponse(remote, '"etag"');
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    globalThis.localStorage = previousStorage;
  });

  const local = state();
  local.cfg.macroTargets = { p: 140, c: 240, f: 80 };
  local.cfg.macroTargetsUpdatedAt = 150;
  local.savedFoods = {
    'meal|100|10|20|5': { name: 'Meal', kcal: 100, p: 10, c: 20, f: 5, updatedAt: 200, deleted: true },
    'fruit|80|1|18|0|4.5': { name: 'Fruit', kcal: 80, p: 1, c: 18, f: 0, fiber: 4.5, updatedAt: 200, deleted: true }
  };
  const result = await syncWithGitHub(local, () => {});
  const uploadedPayload = JSON.parse(uploaded.files['calorai_sync.json'].content);

  assert.deepEqual(result.cfg.macroTargets, local.cfg.macroTargets);
  assert.equal(result.savedFoods['meal|100|10|20|5'].deleted, true);
  assert.equal(result.savedFoods['fruit|80|1|18|0|4.5'].fiber, 4.5);
  assert.equal(result.savedFoods['fruit|80|1|18|0|4.5'].deleted, true);
  assert.deepEqual(uploadedPayload.macroTargets, local.cfg.macroTargets);
  assert.equal(uploadedPayload.savedFoods['meal|100|10|20|5'].deleted, true);
  assert.equal(uploadedPayload.savedFoods['fruit|80|1|18|0|4.5'].fiber, 4.5);
  assert.equal(JSON.parse(storage.getItem('calorai_saved_foods'))['meal|100|10|20|5'].deleted, true);
});

test('AI endpoints require HTTPS and response parsing bounds finite nutrition values', async t => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      choices: [{ message: { content: '```json\n{"items":[{"name":"pera { rossa }","kcal":30000,"p":2500,"c":-1,"f":"4","fiber":2.5}]}\n``` nota }' } }]
    }), { status: 200 });
  };
  t.after(() => { globalThis.fetch = previousFetch; });
  const cfg = { key: 'secret', url: 'http://example.com/v1', model: 'test' };
  await assert.rejects(estimateMealText(cfg, 'pera', 'Pranzo'), /HTTPS/);
  assert.equal(calls, 0);

  const entries = await estimateMealText({ ...cfg, url: 'https://api.example.com/v1' }, 'pera', 'Pranzo');
  assert.equal(entries[0].name, 'pera { rossa }');
  assert.equal(entries[0].kcal, 20000);
  assert.equal(entries[0].p, 2000);
  assert.equal(entries[0].c, 0);
  assert.equal(entries[0].f, 4);
  assert.equal(entries[0].fiber, 2.5);
});

test('new entry IDs are safe integers and do not depend on millisecond offsets', () => {
  const ids = Array.from({ length: 500 }, (_, index) => nextId(index));
  assert.ok(ids.every(Number.isSafeInteger));
  assert.equal(new Set(ids).size, ids.length);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackup,
  createCsvRows,
  createFoodEntry,
  foodKey,
  lookupFoodByBarcode,
  parseBackup,
  validateBarcode
} from '../src/data-tools.js';

test('barcode validation checks supported lengths and check digits before lookup', async () => {
  assert.equal(validateBarcode('4006381333931'), '4006381333931');
  assert.throws(() => validateBarcode('4006381333932'), /controllo di validità/);
  assert.throws(() => validateBarcode('https://example.com'), /codice EAN\/UPC valido/);

  let called = false;
  await assert.rejects(lookupFoodByBarcode('4006381333932', 100, async () => {
    called = true;
  }), /controllo di validità/);
  assert.equal(called, false);
});

test('Open Food Facts mapping scales per-100g nutrients and uses HTTPS', async () => {
  let requestedUrl;
  const product = await lookupFoodByBarcode('4006381333931', 150, async url => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({
      status: 1,
      product: {
        product_name: 'Test',
        nutriments: {
          'energy-kcal_100g': 200,
          proteins_100g: 10,
          carbohydrates_100g: 20,
          fat_100g: 5,
          fiber_100g: 2
        }
      }
    }), { status: 200 });
  });
  assert.match(requestedUrl, /^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\//);
  assert.deepEqual(product, {
    name: 'Test',
    kcal: 300,
    p: 15,
    c: 30,
    f: 7.5,
    fiber: 3,
    grams: 150,
    barcode: '4006381333931'
  });
});

test('backup strips secrets, validates before restore, and CSV escapes data', () => {
  const state = {
    cfg: {
      key: 'api-secret',
      ghToken: 'github-secret',
      gistId: 'private-gist',
      male: false,
      age: 30,
      h: 170,
      w: 70,
      act: 1.375,
      def: 500,
      macroTargets: { p: 120, c: 250, f: 70 },
      macroTargetsUpdatedAt: 12
    },
    log: {
      '2026-12-01': [{ id: 1, meal: 'Pranzo', name: 'Cibo, "buono"', kcal: 20, p: 1, c: 2, f: 3, fiber: 4 }]
    },
    weights: { '2026-12-01': { value: 70, updatedAt: 10 } },
    savedFoods: {},
    deletedIds: new Set()
  };
  const backup = createBackup(state);
  const json = JSON.stringify(backup);
  assert.equal(json.includes('api-secret'), false);
  assert.equal(json.includes('github-secret'), false);
  assert.equal(json.includes('private-gist'), false);
  assert.deepEqual(parseBackup(json).log, state.log);
  assert.match(createCsvRows(state, 'entries'), /"fibre_g"/);
  assert.match(createCsvRows(state, 'entries'), /"Cibo, ""buono""".*"4"/);
  assert.match(createCsvRows(state, 'weights'), /"2026-12-01","70"/);
  const legacyBackup = {
    ...backup,
    log: {
      '2026-12-01': [{ id: 1, meal: 'Pranzo', name: 'Cibo', kcal: 20, p: 1, c: 2, f: 3 }]
    },
    savedFoods: {
      'cibo|20|1|2|3': {
        name: 'Cibo', kcal: 20, p: 1, c: 2, f: 3, updatedAt: 1, deleted: false
      }
    }
  };
  assert.equal(parseBackup(legacyBackup).log['2026-12-01'][0].fiber, 0);
  assert.equal(parseBackup(legacyBackup).savedFoods['cibo|20|1|2|3'].fiber, 0);
  const entry = createFoodEntry({ name: 'Mela', kcal: 60, p: 0.3, c: 14, f: 0.2, fiber: 2.4 }, 'Colazione');
  assert.equal(entry.fiber, 2.4);
  assert.notEqual(foodKey({ ...entry, fiber: 1 }), foodKey({ ...entry, fiber: 2 }));
  assert.equal(foodKey({ ...entry, fiber: 0 }), foodKey({ ...entry, fiber: undefined }));
  state.log['2026-12-02'] = [{
    id: 2, meal: 'Pranzo', name: '=HYPERLINK("https://example.com")',
    kcal: 0, p: 0, c: 0, f: 0
  }];
  assert.match(createCsvRows(state, 'entries'), /"'=HYPERLINK/);

  const invalid = { ...backup, log: { '2026-02-30': [] } };
  assert.throws(() => parseBackup(invalid), /data o un elenco non valido/);
});

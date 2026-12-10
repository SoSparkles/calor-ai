import { MEALS, nextId } from './api.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 20000;
const MAX_ENTRIES_PER_DAY = 1000;
const MAX_SAVED_FOODS = 500;
const MAX_NUTRITION = 20000;
const BACKUP_CFG_KEYS = new Set([
  'male', 'age', 'h', 'w', 'act', 'def', 'profileUpdatedAt',
  'macroTargets', 'macroTargetsUpdatedAt'
]);

export function foodKey(food) {
  const values = [food.name, food.kcal, food.p, food.c, food.f];
  if (Number(food.fiber) > 0) values.push(food.fiber);
  return values
    .map(value => String(value).trim().toLowerCase())
    .join('|');
}

export function validateBarcode(value) {
  const code = String(value || '').trim();
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) {
    throw new Error('Inserisci un codice EAN/UPC valido (8, 12, 13 o 14 cifre).');
  }
  const digits = [...code].map(Number);
  const checkDigit = digits.pop();
  const checksum = digits.reverse().reduce((sum, digit, index) => sum + digit * (index % 2 === 0 ? 3 : 1), 0);
  if ((10 - (checksum % 10)) % 10 !== checkDigit) {
    throw new Error('Il codice a barre non supera il controllo di validità.');
  }
  return code;
}

export async function lookupFoodByBarcode(value, grams = 100, fetcher = fetch) {
  const code = validateBarcode(value);
  const quantity = Number(grams);
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 5000) {
    throw new Error('La quantità deve essere compresa tra 0 e 5000 grammi.');
  }

  const response = await fetcher(
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=code,product_name,product_name_it,quantity,nutriments`,
    { headers: { Accept: 'application/json' } }
  );
  if (!response.ok) throw new Error(`Open Food Facts non disponibile (${response.status}).`);
  const data = await response.json();
  const product = data?.status === 1 && data.product && typeof data.product === 'object'
    ? data.product
    : null;
  if (!product) throw new Error('Prodotto non trovato nel catalogo Open Food Facts.');

  const nutriments = product.nutriments || {};
  const kcalPer100g = firstFinite(nutriments['energy-kcal_100g']);
  const energyKj = firstFinite(nutriments['energy_100g']);
  const ratio = quantity / 100;
  const name = String(product.product_name_it || product.product_name || '').trim().slice(0, 80);
  if (!name) throw new Error('Il prodotto non ha un nome utilizzabile.');
  if (kcalPer100g === null && energyKj === null) {
    throw new Error('Il prodotto non contiene dati energetici utilizzabili.');
  }

  return {
    name,
    kcal: roundNutrition((kcalPer100g ?? energyKj / 4.184) * ratio),
    p: roundNutrition(requiredNutrient(nutriments, ['proteins_100g', 'proteins_value']) * ratio),
    c: roundNutrition(requiredNutrient(nutriments, ['carbohydrates_100g', 'carbohydrates_value']) * ratio),
    f: roundNutrition(requiredNutrient(nutriments, ['fat_100g', 'fat_value']) * ratio),
    fiber: roundNutrition((firstFinite(nutriments.fiber_100g, nutriments.fiber_value) ?? 0) * ratio),
    grams: quantity,
    barcode: code
  };
}

function firstFinite(...values) {
  for (const value of values) {
    const number = Number(value);
    if (value !== '' && value !== null && value !== undefined && Number.isFinite(number) && number >= 0 && number <= MAX_NUTRITION) {
      return number;
    }
  }
  return null;
}

function requiredNutrient(nutriments, keys) {
  const value = firstFinite(...keys.map(key => nutriments[key]));
  if (value === null) throw new Error('Il prodotto non contiene dati nutrizionali completi.');
  return value;
}

function roundNutrition(value) {
  if (!Number.isFinite(value) || value < 0 || value > MAX_NUTRITION) {
    throw new Error('I dati nutrizionali del prodotto non sono validi per questa quantità.');
  }
  return Math.round(value * 10) / 10;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validateEntry(entry) {
  if (!isObject(entry) || !['string', 'number'].includes(typeof entry.id) ||
      !String(entry.id).length || String(entry.id).length > 100 ||
      typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 80 ||
      !MEALS.includes(entry.meal) ||
      !Number.isFinite(entry.kcal) || entry.kcal < 0 || entry.kcal > MAX_NUTRITION ||
      !['p', 'c', 'f'].every(key => Number.isFinite(entry[key]) && entry[key] >= 0 && entry[key] <= 2000) ||
      (entry.fiber !== undefined && (!Number.isFinite(entry.fiber) || entry.fiber < 0 || entry.fiber > 2000)) ||
      (entry.updatedAt !== undefined && (!Number.isFinite(entry.updatedAt) || entry.updatedAt < 0))) {
    throw new Error('Il backup contiene un alimento non valido.');
  }
  return { ...entry, fiber: entry.fiber ?? 0, name: entry.name.trim() };
}

function validateLog(log) {
  if (!isObject(log) || Object.keys(log).length > MAX_DAYS) {
    throw new Error('Lo storico nel backup non è valido.');
  }
  const result = {};
  for (const [day, entries] of Object.entries(log)) {
    if (!validDate(day) || !Array.isArray(entries) || entries.length > MAX_ENTRIES_PER_DAY) {
      throw new Error('Lo storico nel backup contiene una data o un elenco non valido.');
    }
    result[day] = entries.map(validateEntry);
  }
  return result;
}

function validateWeights(weights) {
  if (!isObject(weights) || Object.keys(weights).length > MAX_DAYS) {
    throw new Error('Le pesate nel backup non sono valide.');
  }
  const result = {};
  for (const [day, raw] of Object.entries(weights)) {
    const value = typeof raw === 'number' ? raw : Number(raw?.value);
    const updatedAt = typeof raw === 'number' ? 0 : Number(raw?.updatedAt || 0);
    if (!validDate(day) || !Number.isFinite(value) || value < 30 || value > 350 ||
        !Number.isFinite(updatedAt) || updatedAt < 0) {
      throw new Error('Il backup contiene una pesata non valida.');
    }
    result[day] = { value, updatedAt };
  }
  return result;
}

function validateSavedFoods(savedFoods) {
  if (!isObject(savedFoods) || Object.keys(savedFoods).length > MAX_SAVED_FOODS) {
    throw new Error('Gli alimenti salvati nel backup non sono validi.');
  }
  const result = {};
  for (const [key, food] of Object.entries(savedFoods)) {
    if (!isObject(food) || typeof food.name !== 'string' || !food.name.trim() || food.name.length > 80 ||
        !Number.isFinite(food.kcal) || food.kcal < 0 || food.kcal > MAX_NUTRITION ||
        !['p', 'c', 'f'].every(field => Number.isFinite(food[field]) && food[field] >= 0 && food[field] <= 2000) ||
        (food.fiber !== undefined && (!Number.isFinite(food.fiber) || food.fiber < 0 || food.fiber > 2000)) ||
        !Number.isFinite(food.updatedAt) || food.updatedAt < 0 ||
        typeof food.deleted !== 'boolean' || key !== foodKey(food)) {
      throw new Error('Il backup contiene un alimento salvato non valido.');
    }
    result[key] = { ...food, fiber: food.fiber ?? 0, name: food.name.trim() };
  }
  if (Object.values(result).filter(food => !food.deleted).length > 200) {
    throw new Error('Il backup supera il limite di 200 alimenti frequenti.');
  }
  return result;
}

export function createBackup(state) {
  const cfg = {};
  for (const [key, value] of Object.entries(state.cfg || {})) {
    if (BACKUP_CFG_KEYS.has(key)) cfg[key] = value;
  }
  return {
    format: 'calorai-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    cfg,
    log: state.log || {},
    weights: state.weights || {},
    savedFoods: state.savedFoods || {},
    deletedIds: [...(state.deletedIds || [])].slice(-500)
  };
}

export function parseBackup(value) {
  let backup = value;
  if (typeof value === 'string') {
    try {
      backup = JSON.parse(value);
    } catch {
      throw new Error('Il file di backup non è un JSON valido.');
    }
  }
  if (!isObject(backup) || backup.format !== 'calorai-backup' || backup.version !== 1 ||
      !isObject(backup.cfg) || !Array.isArray(backup.deletedIds) ||
      backup.deletedIds.length > 500 ||
      !backup.deletedIds.every(id => ['string', 'number'].includes(typeof id) && String(id).length <= 100)) {
    throw new Error('Formato del backup CalorAI non riconosciuto.');
  }
  const cfg = {};
  for (const [key, value] of Object.entries(backup.cfg)) {
    if (BACKUP_CFG_KEYS.has(key)) cfg[key] = value;
  }
  if (cfg.male !== undefined && typeof cfg.male !== 'boolean') throw new Error('Il profilo nel backup non è valido.');
  for (const [key, min, max] of [['age', 10, 120], ['h', 100, 250], ['w', 30, 350], ['act', 1, 3], ['def', 0, 2500]]) {
    if (cfg[key] !== undefined && (!Number.isFinite(cfg[key]) || cfg[key] < min || cfg[key] > max)) {
      throw new Error('Il profilo nel backup non è valido.');
    }
  }
  if (cfg.macroTargets !== undefined) {
    if (!isObject(cfg.macroTargets) || !['p', 'c', 'f'].every(key =>
      Number.isFinite(cfg.macroTargets[key]) && cfg.macroTargets[key] >= 0 && cfg.macroTargets[key] <= 2000
    )) throw new Error('Gli obiettivi macro nel backup non sono validi.');
  }
  for (const key of ['profileUpdatedAt', 'macroTargetsUpdatedAt']) {
    if (cfg[key] !== undefined && (!Number.isFinite(cfg[key]) || cfg[key] < 0)) {
      throw new Error('Il timestamp delle impostazioni nel backup non è valido.');
    }
  }
  return {
    cfg,
    log: validateLog(backup.log),
    weights: validateWeights(backup.weights),
    savedFoods: validateSavedFoods(backup.savedFoods),
    deletedIds: new Set(backup.deletedIds)
  };
}

export function createCsvRows(state, type) {
  const escape = value => {
    let text = String(value ?? '');
    if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  if (type === 'entries') {
    const rows = [['data', 'pasto', 'alimento', 'kcal', 'proteine_g', 'carboidrati_g', 'grassi_g', 'fibre_g']];
    for (const day of Object.keys(state.log || {}).sort()) {
      for (const entry of state.log[day] || []) {
        rows.push([day, entry.meal, entry.name, entry.kcal, entry.p, entry.c, entry.f, entry.fiber ?? 0]);
      }
    }
    return rows.map(row => row.map(escape).join(',')).join('\r\n');
  }
  if (type === 'weights') {
    const rows = [['data', 'peso_kg']];
    for (const [day, raw] of Object.entries(state.weights || {}).sort(([a], [b]) => a.localeCompare(b))) {
      rows.push([day, typeof raw === 'number' ? raw : raw.value]);
    }
    return rows.map(row => row.map(escape).join(',')).join('\r\n');
  }
  throw new Error('Tipo di esportazione CSV sconosciuto.');
}

export function createFoodEntry(food, meal) {
  return {
    id: nextId(),
    meal: MEALS.includes(meal) ? meal : 'Pranzo',
    name: food.name,
    kcal: food.kcal,
    p: food.p,
    c: food.c,
    f: food.f,
    fiber: food.fiber ?? 0,
    updatedAt: Date.now()
  };
}

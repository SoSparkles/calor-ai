import { DEFAULT_CFG, SYNC_FILENAME, MEALS } from './api.js';

export function loadLocalState() {
  let cfg = { ...DEFAULT_CFG };
  let rawLog = {};
  let weights = {};
  let deletedIds = new Set();
  let savedFoods = {};

  try {
    cfg = { ...DEFAULT_CFG, ...JSON.parse(localStorage.getItem('calorai_cfg') || '{}') };
    cfg.macroTargets = normalizeMacroTargets(cfg.macroTargets);
  } catch {
    cfg = { ...DEFAULT_CFG };
  }

  try {
    rawLog = JSON.parse(localStorage.getItem('calorai_log') || '{}');
  } catch {
    rawLog = {};
  }

  const log = {};
  Object.entries(rawLog || {}).forEach(([day, items]) => {
    if (Array.isArray(items)) {
      log[day] = items.map(e => ({
        ...e,
        fiber: Number.isFinite(e.fiber) ? e.fiber : 0,
        meal: MEALS.includes(e.meal) ? e.meal : 'Pranzo',
        updatedAt: Number(e.updatedAt) || 0
      }));
    }
  });

  try {
    const rawWeights = JSON.parse(localStorage.getItem('calorai_weights') || '{}') || {};
    weights = Object.fromEntries(
      Object.entries(rawWeights).map(([day, raw]) => [
        day,
        typeof raw === 'number'
          ? { value: raw, updatedAt: 0 }
          : { value: Number(raw?.value), updatedAt: Number(raw?.updatedAt) || 0 }
      ]).filter(([, weight]) => Number.isFinite(weight.value))
    );
  } catch {
    weights = {};
  }

  try {
    deletedIds = new Set(JSON.parse(localStorage.getItem('calorai_del') || '[]') || []);
  } catch {
    deletedIds = new Set();
  }

  try {
    savedFoods = normalizeSavedFoods(JSON.parse(localStorage.getItem('calorai_saved_foods') || '{}') || {});
  } catch {
    savedFoods = {};
  }

  return { cfg, log, weights, deletedIds, savedFoods };
}

export function saveLocalState({ cfg, log, weights, deletedIds, savedFoods = {} }) {
  const storedCfg = { ...cfg, key: '', ghToken: '' };
  try {
    localStorage.setItem('calorai_cfg', JSON.stringify(storedCfg));
    localStorage.setItem('calorai_log', JSON.stringify(log));
    localStorage.setItem('calorai_weights', JSON.stringify(weights));
    localStorage.setItem('calorai_del', JSON.stringify([...deletedIds].slice(-500)));
    localStorage.setItem('calorai_saved_foods', JSON.stringify(savedFoods || {}));
  } catch (error) {
    if (error?.name === 'QuotaExceededError' || error?.code === 22 || error?.code === 1014) {
      throw new Error('Spazio locale esaurito: esporta o elimina parte dello storico prima di continuare.');
    }
    throw error;
  }
}

function buildSyncPayload({ cfg, log, weights, deletedIds, savedFoods }) {
  const cleanLog = {};
  Object.entries(log || {}).forEach(([k, v]) => {
    if (Array.isArray(v) && v.length > 0) cleanLog[k] = v;
  });
  return JSON.stringify(
    {
      version: 2,
      updatedAt: Date.now(),
      profileUpdatedAt: cfg.profileUpdatedAt || 0,
      macroTargetsUpdatedAt: cfg.macroTargetsUpdatedAt || 0,
      macroTargets: normalizeMacroTargets(cfg.macroTargets),
      savedFoods: normalizeSavedFoods(savedFoods || {}),
      profile: {
        male: cfg.male,
        age: cfg.age,
        h: cfg.h,
        w: cfg.w,
        act: cfg.act,
        def: cfg.def
      },
      log: cleanLog,
      weights: weights || {},
      deletedIds: [...deletedIds].slice(-500)
    },
    null,
    2
  );
}

export async function syncWithGitHub(currentState, onStatus) {
  const token = (currentState.cfg.ghToken || '').trim();
  if (!token) {
    onStatus('', 'Sync non configurato');
    return currentState;
  }

  onStatus('warn', 'Sincronizzazione...');
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json'
  };

  let gistId = (currentState.cfg.gistId || '').trim();

  if (gistId) {
    const res = await fetch(`https://api.github.com/gists/${gistId}`, { headers });
    if (res.ok) {
      await res.json();
    } else if (res.status === 404) {
      gistId = '';
    } else {
      throw new Error(`Errore Gist (${res.status})`);
    }
  }

  if (!gistId) {
    const listRes = await fetch('https://api.github.com/gists?per_page=50', { headers });
    if (!listRes.ok) throw new Error(`Token GitHub non valido (${listRes.status})`);
    const gists = await listRes.json();
    const found = Array.isArray(gists) ? gists.find(g => g.files && g.files[SYNC_FILENAME]) : null;
    if (found) {
      gistId = found.id;
    }
  }

  if (!gistId) {
    const nextState = {
      ...currentState,
      cfg: { ...currentState.cfg }
    };
    const createRes = await fetch('https://api.github.com/gists', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        description: 'CalorAI Sync Data',
        public: false,
        files: { [SYNC_FILENAME]: { content: buildSyncPayload(nextState) } }
      })
    });
    if (!createRes.ok) throw new Error(`Creazione Gist fallita (${createRes.status})`);
    const created = await createRes.json();
    nextState.cfg.gistId = created.id;
    saveLocalState(nextState);
    onStatus('ok', 'Gist creato & sincronizzato');
    return nextState;
  }

  const remoteRes = await fetch(`https://api.github.com/gists/${gistId}`, { headers });
  if (!remoteRes.ok) throw new Error(`Lettura Gist fallita (${remoteRes.status})`);
  const remoteContent = await readGistContent(remoteRes, headers);
  const remote = parseRemoteContent(remoteContent);
  const merged = mergeSyncState(currentState, gistId, remote);
  const patchRes = await fetch(`https://api.github.com/gists/${gistId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      files: { [SYNC_FILENAME]: { content: buildSyncPayload(merged) } }
    })
  });
  if (!patchRes.ok) throw new Error(await formatGitHubError('Aggiornamento Gist fallito', patchRes));
  saveLocalState(merged);
  const nowTime = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  onStatus('ok', `Sincronizzato alle ${nowTime}`);
  return merged;
}

async function formatGitHubError(operation, response) {
  const body = await response.text();
  let detail = body.trim();
  try {
    const payload = JSON.parse(body);
    const errors = Array.isArray(payload.errors)
      ? payload.errors.map(error => {
        if (typeof error === 'string') return error;
        if (!error || typeof error !== 'object') return '';
        return [error.resource, error.field, error.code, error.message].filter(Boolean).join(' ');
      }).filter(Boolean)
      : [];
    detail = [typeof payload.message === 'string' ? payload.message : '', ...errors].filter(Boolean).join('; ') || detail;
  } catch {
    // Keep the response text when GitHub returns a non-JSON error.
  }
  detail = detail.replace(/\s+/g, ' ').slice(0, 240);
  return `${operation} (${response.status})${detail ? `: ${detail}` : ''}`;
}

async function readGistContent(response, headers) {
  const data = await response.json();
  const file = data.files?.[SYNC_FILENAME];
  if (!file) throw new Error('Il Gist non contiene il file di sincronizzazione: nessun dato è stato modificato.');
  if (file.truncated === true) {
    let rawUrl;
    try {
      rawUrl = new URL(file.raw_url);
    } catch {
      throw new Error('URL del Gist raw non valido; sincronizzazione interrotta per proteggere i dati.');
    }
    if (rawUrl.protocol !== 'https:' || rawUrl.hostname !== 'gist.githubusercontent.com') {
      throw new Error('Origine del Gist raw non attendibile; sincronizzazione interrotta.');
    }
    const rawResponse = await fetch(rawUrl, { headers: { Authorization: headers.Authorization } });
    if (!rawResponse.ok) throw new Error(`Download del Gist completo fallito (${rawResponse.status})`);
    return rawResponse.text();
  }
  if (typeof file.content !== 'string') throw new Error('Il Gist non contiene contenuto leggibile.');
  return file.content;
}

function parseRemoteContent(content) {
  let remote;
  try {
    remote = JSON.parse(content);
  } catch {
    throw new Error('Il JSON remoto del Gist non è valido: sync interrotto per evitare la perdita dello storico.');
  }
  if (!remote || typeof remote !== 'object' || Array.isArray(remote) ||
      (remote.log !== undefined && (!remote.log || typeof remote.log !== 'object' || Array.isArray(remote.log))) ||
      (remote.weights !== undefined && (!remote.weights || typeof remote.weights !== 'object' || Array.isArray(remote.weights))) ||
      (remote.savedFoods !== undefined && (!remote.savedFoods || typeof remote.savedFoods !== 'object' || Array.isArray(remote.savedFoods))) ||
      (remote.macroTargets !== undefined && (!remote.macroTargets || typeof remote.macroTargets !== 'object' || Array.isArray(remote.macroTargets)))) {
    throw new Error('Formato del Gist non riconosciuto: sync interrotto per proteggere lo storico.');
  }
  return remote;
}

function mergeSyncState(currentState, gistId, remote) {
  let cfg = { ...currentState.cfg, gistId };
  if (remote.macroTargets !== undefined) {
    const macroTargets = validateMacroTargets(remote.macroTargets);
    const updatedAt = remote.macroTargetsUpdatedAt;
    if (!Number.isFinite(updatedAt) || updatedAt < 0) {
      throw new Error('Timestamp degli obiettivi macro remoto non valido; sync interrotto per proteggere i dati.');
    }
    if (updatedAt > (cfg.macroTargetsUpdatedAt || 0)) {
      cfg = { ...cfg, macroTargets, macroTargetsUpdatedAt: updatedAt };
    }
  }
  const deletedIds = new Set(currentState.deletedIds);
  if (remote.deletedIds !== undefined && (!Array.isArray(remote.deletedIds) || remote.deletedIds.length > 500)) {
    throw new Error('Elenco eliminazioni remoto non valido; sync interrotto per proteggere i dati.');
  }
  (remote.deletedIds || []).forEach(id => deletedIds.add(id));
  if (remote.profile) {
    const profile = validateProfile(remote.profile);
    const profileUpdatedAt = Number(remote.profileUpdatedAt);
    if (!Number.isFinite(profileUpdatedAt) || profileUpdatedAt < 0) {
      throw new Error('Timestamp del profilo remoto non valido; sync interrotto per proteggere i dati.');
    }
    if (profileUpdatedAt > (cfg.profileUpdatedAt || 0)) {
      cfg = { ...cfg, ...profile, profileUpdatedAt };
    }
  }

  const remoteLog = remote.log || {};
  const allDays = new Set([...Object.keys(currentState.log), ...Object.keys(remoteLog)]);
  const log = {};
  allDays.forEach(day => {
    const byId = new Map();
    (remoteLog[day] || []).forEach(entry => {
      if (!deletedIds.has(entry.id)) {
        byId.set(entry.id, {
          ...entry,
          fiber: normalizeFiber(entry.fiber),
          meal: MEALS.includes(entry.meal) ? entry.meal : 'Pranzo',
          updatedAt: Number(entry.updatedAt) || 0
        });
      }
    });
    (currentState.log[day] || []).forEach(entry => {
      if (!deletedIds.has(entry.id)) {
        const local = {
          ...entry,
          fiber: normalizeFiber(entry.fiber),
          meal: MEALS.includes(entry.meal) ? entry.meal : 'Pranzo',
          updatedAt: Number(entry.updatedAt) || 0
        };
        const existing = byId.get(entry.id);
        if (!existing || local.updatedAt >= existing.updatedAt) byId.set(entry.id, local);
      }
    });
    if (byId.size) log[day] = [...byId.values()];
  });

  const weights = {};
  for (const [day, value] of Object.entries(remote.weights || {})) {
    weights[day] = normalizeWeight(value);
  }
  for (const [day, value] of Object.entries(currentState.weights || {})) {
    const local = normalizeWeight(value);
    const existing = weights[day];
    if (!existing || local.updatedAt >= existing.updatedAt) weights[day] = local;
  }

  const savedFoods = mergeSavedFoods(currentState.savedFoods || {}, remote.savedFoods || {});
  return { cfg, log, weights, deletedIds: new Set([...deletedIds].slice(-500)), savedFoods };
}

function normalizeMacroTargets(value) {
  const targets = value && typeof value === 'object' && !Array.isArray(value) ? value : DEFAULT_CFG.macroTargets;
  const normalized = {};
  for (const key of ['p', 'c', 'f']) {
    const number = Number(targets[key]);
    normalized[key] = Number.isFinite(number) && number >= 0 && number <= 2000
      ? number
      : DEFAULT_CFG.macroTargets[key];
  }
  return normalized;
}

function normalizeSavedFoods(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 500) {
    throw new Error('Elenco alimenti salvati non valido; sync interrotto per proteggere i dati.');
  }
  const foods = {};
  for (const [key, food] of Object.entries(value)) {
    if (!food || typeof food !== 'object' || Array.isArray(food) ||
        typeof food.name !== 'string' || !food.name.trim() || food.name.length > 80 ||
        !['kcal', 'p', 'c', 'f', 'updatedAt'].every(field => Number.isFinite(food[field])) ||
        food.kcal < 0 || food.kcal > 20000 ||
        ['p', 'c', 'f'].some(field => food[field] < 0 || food[field] > 2000) ||
        (food.fiber !== undefined && (!Number.isFinite(food.fiber) || food.fiber < 0 || food.fiber > 2000)) ||
        food.updatedAt < 0 || typeof food.deleted !== 'boolean' || key !== savedFoodKey(food)) {
      throw new Error('Un alimento salvato remoto non è valido; sync interrotto per proteggere i dati.');
    }
    foods[key] = { ...food, fiber: food.fiber ?? 0 };
  }
  if (Object.values(foods).filter(food => !food.deleted).length > 200) {
    throw new Error('Troppi alimenti salvati; sync interrotto per proteggere i dati.');
  }
  return foods;
}

function mergeSavedFoods(local, remote) {
  const result = normalizeSavedFoods(remote);
  for (const [key, food] of Object.entries(normalizeSavedFoods(local))) {
    if (!result[key] || food.updatedAt >= result[key].updatedAt) result[key] = food;
  }
  if (Object.keys(result).length > 500) {
    return Object.fromEntries(Object.entries(result)
      .sort((a, b) => Number(a[1].deleted) - Number(b[1].deleted) || b[1].updatedAt - a[1].updatedAt)
      .slice(0, 500));
  }
  return result;
}

function validateMacroTargets(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !['p', 'c', 'f'].every(key => Number.isFinite(value[key]) && value[key] >= 0 && value[key] <= 2000)) {
    throw new Error('Obiettivi macro remoti non validi; sync interrotto per proteggere i dati.');
  }
  return { p: value.p, c: value.c, f: value.f };
}

function savedFoodKey(food) {
  const values = [food.name, food.kcal, food.p, food.c, food.f];
  if (Number(food.fiber) > 0) values.push(food.fiber);
  return values
    .map(value => String(value).trim().toLowerCase())
    .join('|');
}

function normalizeFiber(value) {
  if (value === undefined) return 0;
  if (!Number.isFinite(value) || value < 0 || value > 2000) {
    throw new Error('Valore delle fibre remoto non valido; sync interrotto per proteggere i dati.');
  }
  return value;
}

function normalizeWeight(value) {
  const weight = typeof value === 'number'
    ? { value, updatedAt: 0 }
    : { value: Number(value?.value), updatedAt: Number(value?.updatedAt) || 0 };
  if (!Number.isFinite(weight.value) || weight.value < 30 || weight.value > 350) {
    throw new Error('Il Gist contiene una pesata non valida; sync interrotto per proteggere lo storico.');
  }
  return weight;
}

function validateProfile(profile) {
  const normalized = {
    male: profile.male,
    age: Number(profile.age),
    h: Number(profile.h),
    w: Number(profile.w),
    act: Number(profile.act),
    def: Number(profile.def)
  };
  if (typeof normalized.male !== 'boolean' ||
      !Number.isInteger(normalized.age) || normalized.age < 10 || normalized.age > 120 ||
      !Number.isInteger(normalized.h) || normalized.h < 100 || normalized.h > 250 ||
      !Number.isFinite(normalized.w) || normalized.w < 30 || normalized.w > 350 ||
      !Number.isFinite(normalized.act) || normalized.act < 1 || normalized.act > 3 ||
      !Number.isInteger(normalized.def) || normalized.def < 0 || normalized.def > 2500) {
    throw new Error('Il profilo remoto non è valido; sync interrotto per proteggere i dati.');
  }
  return normalized;
}
import { DEFAULT_CFG, SYNC_FILENAME, MEALS } from './api.js';

export function loadLocalState() {
  let cfg = { ...DEFAULT_CFG };
  let rawLog = {};
  let weights = {};
  let deletedIds = new Set();

  try {
    cfg = { ...DEFAULT_CFG, ...JSON.parse(localStorage.getItem('calorai_cfg') || '{}') };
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
        meal: MEALS.includes(e.meal) ? e.meal : 'Pranzo',
        updatedAt: Number(e.updatedAt) || 0
      }));
    }
  });

  try {
    weights = JSON.parse(localStorage.getItem('calorai_weights') || '{}') || {};
  } catch {
    weights = {};
  }

  try {
    deletedIds = new Set(JSON.parse(localStorage.getItem('calorai_del') || '[]') || []);
  } catch {
    deletedIds = new Set();
  }

  return { cfg, log, weights, deletedIds };
}

export function saveLocalState({ cfg, log, weights, deletedIds }) {
  const storedCfg = { ...cfg, key: '', ghToken: '' };
  localStorage.setItem('calorai_cfg', JSON.stringify(storedCfg));
  localStorage.setItem('calorai_log', JSON.stringify(log));
  localStorage.setItem('calorai_weights', JSON.stringify(weights));
  localStorage.setItem('calorai_del', JSON.stringify([...deletedIds].slice(-500)));
}

function buildSyncPayload({ cfg, log, weights, deletedIds }) {
  const cleanLog = {};
  Object.entries(log || {}).forEach(([k, v]) => {
    if (Array.isArray(v) && v.length > 0) cleanLog[k] = v;
  });
  return JSON.stringify(
    {
      version: 2,
      updatedAt: Date.now(),
      profileUpdatedAt: cfg.profileUpdatedAt || 0,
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
  let remoteContent = null;

  if (gistId) {
    const res = await fetch(`https://api.github.com/gists/${gistId}`, { headers });
    if (res.ok) {
      const data = await res.json();
      remoteContent = data.files?.[SYNC_FILENAME]?.content || null;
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
      const gRes = await fetch(`https://api.github.com/gists/${gistId}`, { headers });
      if (gRes.ok) {
        const gData = await gRes.json();
        remoteContent = gData.files?.[SYNC_FILENAME]?.content || null;
      }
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

  let mergedCfg = { ...currentState.cfg, gistId };
  const mergedDeleted = new Set(currentState.deletedIds);
  let mergedLog = { ...currentState.log };
  let mergedWeights = { ...currentState.weights };

  if (remoteContent) {
    try {
      const rJson = JSON.parse(remoteContent);
      (rJson.deletedIds || []).forEach(id => mergedDeleted.add(id));

      if (rJson.profile && (rJson.profileUpdatedAt || 0) > (mergedCfg.profileUpdatedAt || 0)) {
        mergedCfg = {
          ...mergedCfg,
          ...rJson.profile,
          profileUpdatedAt: rJson.profileUpdatedAt
        };
      }

      const rLog = rJson.log || {};
      const allDays = new Set([...Object.keys(currentState.log), ...Object.keys(rLog)]);
      const nextLog = {};
      allDays.forEach(day => {
        const byId = new Map();
        (rLog[day] || []).forEach(e => {
          if (!mergedDeleted.has(e.id)) {
            byId.set(e.id, { ...e, meal: MEALS.includes(e.meal) ? e.meal : 'Pranzo', updatedAt: Number(e.updatedAt) || 0 });
          }
        });
        (currentState.log[day] || []).forEach(e => {
          if (!mergedDeleted.has(e.id)) {
            const local = { ...e, meal: MEALS.includes(e.meal) ? e.meal : 'Pranzo', updatedAt: Number(e.updatedAt) || 0 };
            const existing = byId.get(e.id);
            if (!existing || local.updatedAt >= existing.updatedAt) byId.set(e.id, local);
          }
        });
        if (byId.size > 0) nextLog[day] = Array.from(byId.values());
      });
      mergedLog = nextLog;
      mergedWeights = { ...(rJson.weights || {}), ...(currentState.weights || {}) };
    } catch {
      // Se il contenuto remoto non e' un JSON valido, prosegue preservando i dati locali
    }
  }

  const mergedState = {
    cfg: mergedCfg,
    log: mergedLog,
    weights: mergedWeights,
    deletedIds: new Set([...mergedDeleted].slice(-500))
  };

  saveLocalState(mergedState);

  const patchRes = await fetch(`https://api.github.com/gists/${gistId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      files: { [SYNC_FILENAME]: { content: buildSyncPayload(mergedState) } }
    })
  });
  if (!patchRes.ok) throw new Error(`Aggiornamento Gist fallito (${patchRes.status})`);

  const nowTime = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  onStatus('ok', `Sincronizzato alle ${nowTime}`);
  return mergedState;
}
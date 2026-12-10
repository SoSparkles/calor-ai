export const MEALS = ['Colazione', 'Pranzo', 'Cena', 'Spuntino'];
export const SYNC_FILENAME = 'calorai_sync.json';

export const PROMPT_TEXT =
  'Sei un nutrizionista. Stima calorie e nutrienti di ciò che descrive l’utente: usa i grammi indicati, altrimenti una porzione tipica. Rispondi SOLO con JSON nel formato {"items":[{"name":"...","kcal":0,"p":0,"c":0,"f":0,"fiber":0}]}, con p, c, f e fiber (fibre alimentari) in grammi e un elemento per ogni alimento. Le fibre sono già incluse nei carboidrati: non sommarle una seconda volta.';

export const PROMPT_VISION =
  'Sei un nutrizionista. Analizza questa foto (piatto di cibo oppure tabella/etichetta nutrizionale). Se è un’etichetta nutrizionale, calcola i valori considerando eventuali grammi o porzioni indicati dall’utente (altrimenti per 100g o 1 porzione). Se è un piatto, stima alimenti, porzioni, calorie e nutrienti. Rispondi SOLO con JSON nel formato {"items":[{"name":"...","kcal":0,"p":0,"c":0,"f":0,"fiber":0}]}, con p, c, f e fiber (fibre alimentari) in grammi. Le fibre sono già incluse nei carboidrati: non sommarle una seconda volta.';

export const DEFAULT_CFG = {
  key: '',
  model: 'llama-3.3-70b-versatile',
  visionModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
  url: 'https://api.groq.com/openai/v1/chat/completions',
  male: false,
  age: 30,
  h: 170,
  w: 70.0,
  act: 1.375,
  def: 500,
  macroTargets: { p: 120, c: 250, f: 70 },
  macroTargetsUpdatedAt: 0,
  ghToken: '',
  gistId: '',
  profileUpdatedAt: 0
};

export function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function shiftDate(str, days) {
  const d = parseLocalDate(str);
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}

export function nextId(offset = 0) {
  const bytes = crypto.getRandomValues(new Uint8Array(7));
  bytes[0] &= 0x1f;
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return Number(value || BigInt(offset + 1));
}

export function fmtNum(v) {
  return Math.round(v).toLocaleString('it-IT');
}

export function fmtFiber(v) {
  return Number(v).toLocaleString('it-IT', { maximumFractionDigits: 1 });
}

export function calcTarget(c) {
  const bmr = 10 * c.w + 6.25 * c.h - 5 * c.age + (c.male ? 5 : -161);
  const tdee = bmr * c.act;
  const floor = c.male ? 1500 : 1200;
  const raw = tdee - c.def;
  return {
    tdee,
    t: Math.round(Math.max(raw, floor)),
    clamped: raw < floor
  };
}

export function compressImageToDataUrl(file, maxDim = 1024, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossibile leggere l’immagine.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato immagine non valido.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function callOpenAiCompatible(cfg, model, messages, meal) {
  if (!cfg.key.trim()) throw new Error('Inserisci il Token API IA nelle Impostazioni.');
  let endpoint = cfg.url.trim().replace(/\/+$/, '');
  if (!endpoint.endsWith('/chat/completions')) endpoint += '/chat/completions';
  let endpointUrl;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    throw new Error('Endpoint IA non valido.');
  }
  const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  if (
    endpointUrl.username ||
    endpointUrl.password ||
    (endpointUrl.protocol !== 'https:' &&
      !(endpointUrl.protocol === 'http:' && localHosts.has(endpointUrl.hostname)))
  ) {
    throw new Error('L’endpoint IA deve usare HTTPS (HTTP è consentito solo su localhost).');
  }

  const makeReq = async (useJsonFormat) => {
    const body = {
      model: model.trim(),
      temperature: 0.2,
      messages
    };
    if (useJsonFormat) body.response_format = { type: 'json_object' };
    return fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.key.trim()}`
      },
      body: JSON.stringify(body)
    });
  };

  let res = await makeReq(true);
  if (res.status === 400) {
    const errTxt = await res.text();
    if (errTxt.toLowerCase().includes('response_format')) {
      res = await makeReq(false);
    } else {
      throw new Error(`Errore API (400): ${errTxt.slice(0, 140)}`);
    }
  }
  if (!res.ok) {
    const errTxt = await res.text();
    throw new Error(`Errore API (${res.status}): ${errTxt.slice(0, 140)}`);
  }

  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content || '';
  const parsed = parseFirstJsonObject(raw);
  const items = Array.isArray(parsed.items) ? parsed.items : (parsed.kcal !== undefined ? [parsed] : []);
  if (items.length === 0) throw new Error('Nessun alimento riconosciuto. Riprova.');

  return items.map((o, i) => ({
    id: nextId(i),
    name: String(o.name || 'Alimento').trim().slice(0, 80) || 'Alimento',
    kcal: boundedNutrition(o.kcal, 20000),
    p: boundedNutrition(o.p, 2000),
    c: boundedNutrition(o.c, 2000),
    f: boundedNutrition(o.f, 2000),
    fiber: boundedNutrition(o.fiber, 2000),
    meal: MEALS.includes(meal) ? meal : 'Pranzo',
    updatedAt: Date.now()
  }));
}

function parseFirstJsonObject(raw) {
  const start = raw.indexOf('{');
  if (start < 0) throw new Error('Risposta IA non valida. Riprova.');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i += 1) {
    const char = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return JSON.parse(raw.slice(start, i + 1));
  }
  throw new Error('Risposta IA non valida. Riprova.');
}

function boundedNutrition(value, maximum) {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number)) throw new Error('La risposta IA contiene valori nutrizionali non validi.');
  return Math.min(maximum, Math.max(0, number));
}

export async function estimateMealText(cfg, text, meal) {
  const messages = [
    { role: 'system', content: PROMPT_TEXT },
    { role: 'user', content: text }
  ];
  return callOpenAiCompatible(cfg, cfg.model || DEFAULT_CFG.model, messages, meal);
}

export async function estimateMealImage(cfg, file, note, meal) {
  const dataUrl = await compressImageToDataUrl(file);
  const userText = note.trim()
    ? `Analizza questa foto. Note utente: ${note.trim()}`
    : 'Analizza questo piatto o questa etichetta nutrizionale.';
  const visionModel = (cfg.visionModel || '').trim() || cfg.model || DEFAULT_CFG.visionModel;

  const messages = [
    { role: 'system', content: PROMPT_VISION },
    {
      role: 'user',
      content: [
        { type: 'text', text: userText },
        { type: 'image_url', image_url: { url: dataUrl } }
      ]
    }
  ];
  return callOpenAiCompatible(cfg, visionModel, messages, meal);
}
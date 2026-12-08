import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  MEALS,
  localDateStr,
  parseLocalDate,
  shiftDate,
  calcTarget,
  estimateMealText,
  estimateMealImage
} from './api.js';
import { loadLocalState, saveLocalState, syncWithGitHub } from './sync.js';
import { CalorieRing, HistoryCharts } from './components/SummaryCharts.jsx';
import { MealGroupCard } from './components/MealGroupCard.jsx';
import { SettingsModal, EntryModal, WeightModal } from './components/Modals.jsx';
import { BarcodeLookupModal } from './components/BarcodeLookupModal.jsx';
import { loadSecrets, saveSecrets } from './secret-store.js';
import {
  createBackup,
  createCsvRows,
  createFoodEntry,
  foodKey,
  lookupFoodByBarcode,
  parseBackup
} from './data-tools.js';

function activeSavedFoodCount(savedFoods = {}) {
  return Object.values(savedFoods).filter(food => !food.deleted).length;
}

function boundSavedFoodHistory(savedFoods) {
  const entries = Object.entries(savedFoods);
  if (entries.length <= 500) return savedFoods;
  return Object.fromEntries(entries
    .sort((a, b) => Number(a[1].deleted) - Number(b[1].deleted) || b[1].updatedAt - a[1].updatedAt)
    .slice(0, 500));
}

export default function App() {
  const [store, setStore] = useState(() => loadLocalState());
  const storeRef = useRef(store);
  storeRef.current = store;

  const [currentDate, setCurrentDate] = useState(() => localDateStr(new Date()));
  const [selectedMeal, setSelectedMeal] = useState('Pranzo');
  const [chartRange, setChartRange] = useState(7);
  const [foodQuery, setFoodQuery] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [statusIsInfo, setStatusIsInfo] = useState(false);
  const [busy, setBusy] = useState(false);

  const [isSyncing, setIsSyncing] = useState(false);
  const syncLockRef = useRef(false);
  const pendingSyncRef = useRef(false);
  const pendingManualSyncRef = useRef(false);
  const pendingSyncStoreRef = useRef(null);
  const syncRunnerRef = useRef(null);
  const syncTimerRef = useRef(null);
  const [syncState, setSyncState] = useState('');
  const [syncText, setSyncText] = useState('Sync non configurato');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const restoreInputRef = useRef(null);
  const photoInputRef = useRef(null);

  const setMsg = useCallback((text, isInfo = false) => {
    setStatusMsg(text);
    setStatusIsInfo(isInfo);
  }, []);

  const persistLocalState = useCallback(nextStore => {
    try {
      saveLocalState(nextStore);
      return true;
    } catch (err) {
      setMsg(err.message || 'Impossibile salvare i dati localmente.');
      return false;
    }
  }, [setMsg]);

  const handleSyncStatus = useCallback((state, text) => {
    setSyncState(state);
    setSyncText(text);
  }, []);

  const runSyncNow = useCallback(async (manual, explicitStore = null) => {
    if (syncLockRef.current) {
      pendingSyncRef.current = true;
      pendingManualSyncRef.current = pendingManualSyncRef.current || manual;
      pendingSyncStoreRef.current = explicitStore || storeRef.current;
      return;
    }
    syncLockRef.current = true;
    setIsSyncing(true);
    try {
      const snapshot = explicitStore || storeRef.current;
      const updated = await syncWithGitHub(snapshot, handleSyncStatus);
      setStore(updated);
      if (manual) setMsg('Sincronizzazione completata!', true);
    } catch (err) {
      handleSyncStatus('warn', err.message || 'Errore sync');
      if (manual) setMsg(`Sync: ${err.message}`, false);
    } finally {
      syncLockRef.current = false;
      setIsSyncing(false);
      if (pendingSyncRef.current) {
        const nextManual = pendingManualSyncRef.current;
        const nextStore = pendingSyncStoreRef.current;
        pendingSyncRef.current = false;
        pendingManualSyncRef.current = false;
        pendingSyncStoreRef.current = null;
        setTimeout(() => syncRunnerRef.current?.(nextManual, nextStore), 0);
      }
    }
  }, [handleSyncStatus, setMsg]);
  syncRunnerRef.current = runSyncNow;

  const triggerSync = useCallback(
    (manual = false, explicitStore = null) => {
      if (!manual) {
        if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
        syncTimerRef.current = setTimeout(() => {
          syncTimerRef.current = null;
          runSyncNow(false, explicitStore);
        }, 4000);
        return;
      }
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      runSyncNow(true, explicitStore);
    },
    [runSyncNow]
  );

  useEffect(() => {
    let cancelled = false;
    loadSecrets().then(async secrets => {
      if (cancelled) return;
      const legacyKey = storeRef.current.cfg.key || '';
      const legacyToken = storeRef.current.cfg.ghToken || '';
      const key = secrets.key || legacyKey;
      const ghToken = secrets.ghToken || legacyToken;
      if (legacyKey || legacyToken) {
        await saveSecrets({ key, ghToken });
      }
      const nextCfg = { ...storeRef.current.cfg, key, ghToken };
      const nextStore = { ...storeRef.current, cfg: nextCfg };
      if (!persistLocalState(nextStore) && (legacyKey || legacyToken)) return;
      setStore(nextStore);
      if (ghToken) triggerSync(false, nextStore);
    }).catch(err => {
      if (cancelled) return;
      handleSyncStatus('warn', 'Credenziali sicure non disponibili');
      setMsg(`Impossibile caricare o salvare le credenziali: ${err.message}`);
    });
    return () => { cancelled = true; };
  }, [handleSyncStatus, persistLocalState, setMsg, triggerSync]);

  const formattedDateLabel = useMemo(() => {
    const today = localDateStr(new Date());
    if (currentDate === today) return 'Oggi';
    const d = parseLocalDate(currentDate);
    const fmt = d.toLocaleDateString('it-IT', {
      weekday: 'short',
      day: 'numeric',
      month: 'short'
    });
    return fmt.charAt(0).toUpperCase() + fmt.slice(1);
  }, [currentDate]);

  const targetInfo = useMemo(() => calcTarget(store.cfg), [store.cfg]);

  const dayEntries = useMemo(
    () => store.log[currentDate] || [],
    [store.log, currentDate]
  );

  const dayTotals = useMemo(
    () => ({
      kcal: dayEntries.reduce((s, e) => s + e.kcal, 0),
      p: dayEntries.reduce((s, e) => s + e.p, 0),
      c: dayEntries.reduce((s, e) => s + e.c, 0),
      f: dayEntries.reduce((s, e) => s + e.f, 0)
    }),
    [dayEntries]
  );

  const groupedMeals = useMemo(
    () =>
      MEALS.map(meal => ({
        meal,
        items: dayEntries.filter(item => (item.meal || 'Pranzo') === meal)
      })).filter(g => g.items.length > 0),
    [dayEntries]
  );

  function shiftCurrentDate(days) {
    setCurrentDate(prev => shiftDate(prev, days));
    setMsg('');
  }

  function goToday() {
    setCurrentDate(localDateStr(new Date()));
    setMsg('');
  }

  function selectDate(dateStr) {
    setCurrentDate(dateStr);
    setMsg('');
  }

  async function handleTextSubmit(e) {
    e.preventDefault();
    const q = foodQuery.trim();
    if (!q || busy) return;
    setBusy(true);
    const targetDay = currentDate;
    const meal = selectedMeal;
    setMsg(`Sto stimando (${meal})…`, true);
    try {
      const items = await estimateMealText(store.cfg, q, meal);
      const nextStore = {
        ...storeRef.current,
        log: {
          ...storeRef.current.log,
          [targetDay]: [...(storeRef.current.log[targetDay] || []), ...items]
        }
      };
      if (!persistLocalState(nextStore)) return;
      setStore(nextStore);
      setFoodQuery('');
      setMsg('');
      triggerSync(false, nextStore);
    } catch (err) {
      setMsg(err.message || 'Errore di connessione.');
    } finally {
      setBusy(false);
    }
  }

  function openPhotoPicker() {
    if (!photoInputRef.current) return;
    photoInputRef.current.value = '';
    photoInputRef.current.click();
  }

  async function handlePhotoSelected(e) {
    const file = e.target.files?.[0];
    if (!file || busy) return;
    setBusy(true);
    const targetDay = currentDate;
    const meal = selectedMeal;
    setMsg(`Analisi foto con IA (${meal})…`, true);
    try {
      const items = await estimateMealImage(store.cfg, file, foodQuery, meal);
      const nextStore = {
        ...storeRef.current,
        log: {
          ...storeRef.current.log,
          [targetDay]: [...(storeRef.current.log[targetDay] || []), ...items]
        }
      };
      if (!persistLocalState(nextStore)) return;
      setStore(nextStore);
      setFoodQuery('');
      setMsg('');
      triggerSync(false, nextStore);
    } catch (err) {
      setMsg(err.message || 'Errore analisi foto.');
    } finally {
      setBusy(false);
    }
  }

  function openEntryModal(item) {
    setEditingEntry(item);
    setEntryModalOpen(true);
  }

  function handleSaveEntry(entry, saveAsFavorite = false) {
    const day = currentDate;
    const list = storeRef.current.log[day] || [];
    const isExisting = list.some(item => item.id === entry.id);
    const updatedDayList = isExisting
      ? list.map(i => (i.id === entry.id ? entry : i))
      : [...list, entry];

    let savedFoods = storeRef.current.savedFoods || {};
    const key = foodKey(entry);
    const favorite = savedFoods[key];
    if (Boolean(saveAsFavorite) !== Boolean(favorite && !favorite.deleted)) {
      if (saveAsFavorite && (!favorite || favorite.deleted) && activeSavedFoodCount(savedFoods) >= 200) {
        setMsg('Puoi salvare al massimo 200 alimenti frequenti.');
      } else {
        savedFoods = boundSavedFoodHistory({
          ...savedFoods,
          [key]: { name: entry.name, kcal: entry.kcal, p: entry.p, c: entry.c, f: entry.f, updatedAt: Date.now(), deleted: !saveAsFavorite }
        });
      }
    }
    const nextStore = {
      ...storeRef.current,
      savedFoods,
      log: {
        ...storeRef.current.log,
        [day]: updatedDayList
      }
    };
    if (!persistLocalState(nextStore)) return;
    setStore(nextStore);
    setEntryModalOpen(false);
    triggerSync(false, nextStore);
  }

  function handleDeleteEntry(id) {
    const day = currentDate;
    const filtered = (storeRef.current.log[day] || []).filter(item => item.id !== id);
    const nextLog = { ...storeRef.current.log };
    if (filtered.length === 0) {
      delete nextLog[day];
    } else {
      nextLog[day] = filtered;
    }

    const nextDeleted = new Set(storeRef.current.deletedIds);
    nextDeleted.add(id);

    const nextStore = {
      ...storeRef.current,
      log: nextLog,
      deletedIds: nextDeleted
    };
    if (!persistLocalState(nextStore)) return;
    setStore(nextStore);
    triggerSync(false, nextStore);
  }

  function isSavedFood(food) {
    return Boolean(storeRef.current.savedFoods?.[foodKey(food)] && !storeRef.current.savedFoods[foodKey(food)].deleted);
  }

  function handleToggleSavedFood(food) {
    const key = foodKey(food);
    const existing = storeRef.current.savedFoods?.[key];
    if ((!existing || existing.deleted) && activeSavedFoodCount(storeRef.current.savedFoods) >= 200) {
      setMsg('Puoi salvare al massimo 200 alimenti frequenti.');
      return;
    }
    const savedFoods = boundSavedFoodHistory({
      ...(storeRef.current.savedFoods || {}),
      [key]: {
        name: food.name,
        kcal: food.kcal,
        p: food.p,
        c: food.c,
        f: food.f,
        updatedAt: Date.now(),
        deleted: Boolean(existing && !existing.deleted)
      }
    });
    const nextStore = { ...storeRef.current, savedFoods };
    if (!persistLocalState(nextStore)) return;
    setStore(nextStore);
    triggerSync(false, nextStore);
  }

  function handleQuickAdd(food) {
    const entry = createFoodEntry(food, selectedMeal);
    const day = currentDate;
    const nextStore = {
      ...storeRef.current,
      log: {
        ...storeRef.current.log,
        [day]: [...(storeRef.current.log[day] || []), entry]
      }
    };
    if (!persistLocalState(nextStore)) return;
    setStore(nextStore);
    triggerSync(false, nextStore);
  }

  async function handleBarcodeLookup(code, grams) {
    setBarcodeBusy(true);
    setMsg('Ricerca Open Food Facts…', true);
    try {
      const product = await lookupFoodByBarcode(code, grams);
      setBarcodeModalOpen(false);
      setEditingEntry({
        id: null,
        meal: selectedMeal,
        name: `${product.name} (${product.grams} g)`,
        kcal: product.kcal,
        p: product.p,
        c: product.c,
        f: product.f
      });
      setEntryModalOpen(true);
      setMsg('Prodotto trovato: verifica i valori e salva.', true);
    } catch (error) {
      setMsg(error.message || 'Ricerca del prodotto non riuscita.');
      throw error;
    } finally {
      setBarcodeBusy(false);
    }
  }

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportBackup() {
    downloadFile(
      `calorai-backup-${localDateStr(new Date())}.json`,
      JSON.stringify(createBackup(storeRef.current), null, 2),
      'application/json;charset=utf-8'
    );
  }

  function handleExportCsv(type) {
    const suffix = type === 'entries' ? 'alimenti' : 'pesi';
    downloadFile(`calorai-${suffix}-${localDateStr(new Date())}.csv`, `\uFEFF${createCsvRows(storeRef.current, type)}`, 'text/csv;charset=utf-8');
  }

  async function handleRestoreBackup(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setMsg('Il file di backup supera il limite di 20 MB.');
      return;
    }
    try {
      if (!window.confirm('Il ripristino sostituirà storico, pesate e alimenti salvati sul dispositivo. Continuare?')) return;
      const restored = parseBackup(await file.text());
      const current = storeRef.current;
      const nextStore = {
        ...current,
        ...restored,
        cfg: {
          ...current.cfg,
          ...restored.cfg,
          key: current.cfg.key || '',
          ghToken: current.cfg.ghToken || '',
          gistId: current.cfg.gistId || '',
          profileUpdatedAt: restored.cfg.profileUpdatedAt !== undefined ? Date.now() : current.cfg.profileUpdatedAt,
          macroTargetsUpdatedAt: restored.cfg.macroTargets !== undefined ? Date.now() : current.cfg.macroTargetsUpdatedAt
        }
      };
      if (!persistLocalState(nextStore)) return;
      setStore(nextStore);
      setMsg('Backup ripristinato localmente. Usa Sync per aggiornare il Gist.', true);
    } catch (error) {
      setMsg(error.message || 'Backup non valido: nessun dato è stato modificato.');
    }
  }

  async function handleSaveSettings(newCfg) {
    try {
      await saveSecrets({ key: newCfg.key || '', ghToken: newCfg.ghToken || '' });
    } catch (err) {
      setMsg(`Impossibile salvare le credenziali in modo sicuro: ${err.message}`);
      return;
    }
    const nextStore = {
      ...storeRef.current,
      cfg: newCfg
    };
    if (!persistLocalState(nextStore)) return;
    setStore(nextStore);
    setSettingsOpen(false);
    triggerSync(true, nextStore);
  }

  function handleSaveWeight(val) {
    const day = currentDate;
    const isToday = day === localDateStr(new Date());
    const nextStore = {
      ...storeRef.current,
      weights: {
        ...storeRef.current.weights,
        [day]: { value: val, updatedAt: Date.now() }
      },
      cfg: isToday
        ? {
          ...storeRef.current.cfg,
          w: val,
          profileUpdatedAt: storeRef.current.cfg.w === val
            ? storeRef.current.cfg.profileUpdatedAt
            : Date.now()
        }
        : storeRef.current.cfg
    };
    if (!persistLocalState(nextStore)) return;
    setStore(nextStore);
    setWeightModalOpen(false);
    triggerSync(false, nextStore);
  }

  return (
    <div className="max-w-5xl mx-auto px-4 pt-5 pb-16">
      <header className="flex items-center justify-between pb-4 mb-6 border-b border-ln gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <svg width="36" height="36" viewBox="0 0 108 108" aria-hidden="true">
            <rect
              width="108"
              height="108"
              rx="24"
              fill="#1D2326"
              stroke="#2B3338"
              strokeWidth="2"
            />
            <path
              d="M73.8,34.2 A28,28 0 1,0 73.8,73.8"
              fill="none"
              stroke="#7FB7A4"
              strokeWidth="5.2"
              strokeLinecap="round"
            />
            <path
              d="M68.14,39.86 A20,20 0 1,0 68.14,68.14"
              fill="none"
              stroke="#7FB7A4"
              strokeWidth="5.2"
              strokeLinecap="round"
            />
            <path
              d="M62.49,45.51 A12,12 0 1,0 62.49,62.49"
              fill="none"
              stroke="#7FB7A4"
              strokeWidth="5.2"
              strokeLinecap="round"
            />
            <circle cx="69.5" cy="62.5" r="3.2" fill="#D9A35F" />
          </svg>
          <div>
            <h1 className="text-xl font-bold tracking-tight">CalorAI</h1>
            <div className="inline-flex items-center gap-1.5 text-xs text-mt bg-sf border border-ln px-2.5 py-0.5 rounded-full">
              <span
                className={`w-2 h-2 rounded-full ${
                  syncState === 'ok'
                    ? 'bg-ac'
                    : syncState === 'warn'
                      ? 'bg-wa'
                      : 'bg-mt'
                }`}
              />
              <span>{syncText}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => triggerSync(true)}
            disabled={isSyncing}
            className="bg-sf text-tx border border-ln hover:border-ac disabled:opacity-50 rounded-xl px-3.5 py-2 text-sm font-medium transition"
          >
            ↻ Sync
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="bg-sf text-tx border border-ln hover:border-ac rounded-xl px-3.5 py-2 text-sm font-medium transition"
          >
            Impostazioni
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-[350px_1fr] gap-5 items-start">
        <div className="space-y-4">
          <div className="bg-sf border border-ln rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={() => shiftCurrentDate(-1)}
                className="bg-bg border border-ln hover:border-ac rounded-xl px-3 py-1 text-lg transition"
                aria-label="Giorno precedente"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={goToday}
                className="font-semibold text-base hover:text-ac transition"
                title="Torna a oggi"
              >
                {formattedDateLabel}
              </button>
              <button
                type="button"
                onClick={() => shiftCurrentDate(1)}
                className="bg-bg border border-ln hover:border-ac rounded-xl px-3 py-1 text-lg transition"
                aria-label="Giorno successivo"
              >
                ›
              </button>
            </div>

            <CalorieRing
              kcal={dayTotals.kcal}
              target={targetInfo}
              p={dayTotals.p}
              c={dayTotals.c}
              f={dayTotals.f}
              macroTargets={store.cfg.macroTargets}
            />
          </div>

          <HistoryCharts
            log={store.log}
            weights={store.weights}
            currentDate={currentDate}
            targetKcal={targetInfo.t}
            fallbackWeight={store.cfg.w}
            range={chartRange}
            onRangeChange={setChartRange}
            onSelectDate={selectDate}
            onOpenWeight={() => setWeightModalOpen(true)}
          />
          <section className="bg-sf border border-ln rounded-2xl p-4">
            <h2 className="text-sm font-semibold mb-3">Backup ed esportazione</h2>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={handleExportBackup} className="bg-bg border border-ln hover:border-ac rounded-xl px-2 py-2 text-xs">
                Scarica backup JSON
              </button>
              <button type="button" onClick={() => handleExportCsv('entries')} className="bg-bg border border-ln hover:border-ac rounded-xl px-2 py-2 text-xs">
                Esporta alimenti CSV
              </button>
              <button type="button" onClick={() => handleExportCsv('weights')} className="bg-bg border border-ln hover:border-ac rounded-xl px-2 py-2 text-xs">
                Esporta pesi CSV
              </button>
              <button type="button" onClick={() => restoreInputRef.current?.click()} className="bg-bg border border-ln hover:border-ac rounded-xl px-2 py-2 text-xs">
                Ripristina backup
              </button>
              <input ref={restoreInputRef} type="file" accept="application/json,.json" onChange={handleRestoreBackup} className="hidden" />
            </div>
            <p className="text-[11px] text-mt mt-2">Il backup non include token API o GitHub; il ripristino li conserva sul dispositivo.</p>
          </section>
        </div>

        <div className="bg-sf border border-ln rounded-2xl p-5">
          <div className="flex flex-wrap gap-1.5 mb-3">
            {MEALS.map(meal => (
              <button
                key={meal}
                type="button"
                onClick={() => setSelectedMeal(meal)}
                className={`px-3 py-1.5 rounded-full text-xs border transition ${
                  selectedMeal === meal
                    ? 'bg-ac/15 border-ac text-ac font-semibold'
                    : 'bg-bg border-ln text-mt hover:border-ac/50'
                }`}
              >
                {meal}
              </button>
            ))}
          </div>

          <form onSubmit={handleTextSubmit} className="flex gap-2 mb-2">
            <input
              value={foodQuery}
              onChange={e => setFoodQuery(e.target.value)}
              type="text"
              placeholder="Descrivi il pasto o aggiungi nota per la foto..."
              autoComplete="off"
              className="flex-1 bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2.5 text-sm outline-none transition"
            />
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePhotoSelected}
            />
            <button
              type="button"
              onClick={() => setBarcodeModalOpen(true)}
              disabled={busy}
              title="Cerca un prodotto con codice a barre"
              className="bg-bg text-tx border border-ln hover:border-ac disabled:opacity-50 rounded-xl px-3 py-2 text-base transition"
            >
              ▦
            </button>
            <button
              type="button"
              onClick={openPhotoPicker}
              disabled={busy}
              title="Analizza foto piatto o etichetta"
              className="bg-bg text-tx border border-ln hover:border-ac disabled:opacity-50 rounded-xl px-3 py-2 text-base transition"
            >
              📷
            </button>
            <button
              type="submit"
              disabled={busy}
              className="bg-ac text-acdark font-semibold hover:brightness-105 disabled:opacity-50 rounded-xl px-4 py-2 text-sm transition"
            >
              Stima
            </button>
            <button
              type="button"
              onClick={() => openEntryModal(null)}
              disabled={busy}
              title="Aggiungi manualmente"
              className="bg-bg text-tx border border-ln hover:border-ac disabled:opacity-50 rounded-xl px-3.5 py-2 text-sm font-semibold transition"
            >
              +
            </button>
          </form>

          {Object.entries(store.savedFoods || {}).some(([, food]) => !food.deleted) && (
            <div className="mb-3 rounded-xl bg-bg border border-ln p-3">
              <div className="text-[11px] text-mt mb-2">Alimenti frequenti · aggiungi a {selectedMeal}</div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(store.savedFoods)
                  .filter(([, food]) => !food.deleted)
                  .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'it'))
                  .map(([key, food]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleQuickAdd(food)}
                      title={`${food.name}: ${food.kcal} kcal`}
                      className="bg-sf border border-ln hover:border-ac rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      + {food.name}
                    </button>
                  ))}
              </div>
            </div>
          )}

          <div
            className={`text-xs min-h-[20px] mb-2 ${
              statusIsInfo ? 'text-ac' : 'text-wa'
            }`}
          >
            {statusMsg}
          </div>

          {groupedMeals.length === 0 ? (
            <div className="text-center text-mt py-10 px-4 text-sm leading-relaxed">
              Ancora niente per questa giornata.
              <br />
              Seleziona il pasto, descrivi cosa hai mangiato, scatta una foto{' '}
              <strong className="text-tx">📷</strong> oppure premi{' '}
              <strong className="text-tx">+</strong>.
            </div>
          ) : (
            <div className="space-y-3.5">
              {groupedMeals.map(group => (
                <MealGroupCard
                  key={group.meal}
                  mealName={group.meal}
                  items={group.items}
                  onEdit={openEntryModal}
                  onDelete={handleDeleteEntry}
                  isSaved={isSavedFood}
                  onToggleSaved={handleToggleSavedFood}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <footer className="mt-8 pt-5 border-t border-ln flex items-center justify-between gap-3 text-xs text-mt">
        <span>© 2026 SoSparkles — Progetto open source</span>
        <a
          href="https://github.com/SoSparkles/calor-ai"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Apri la repository GitHub CalorAI"
          title="Repository GitHub"
          className="inline-flex items-center gap-2 rounded-lg px-2 py-1 hover:text-ac hover:bg-sf transition"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M12 .7a11.3 11.3 0 0 0-3.57 22c.57.1.78-.24.78-.54v-2.1c-3.18.69-3.85-1.35-3.85-1.35-.52-1.32-1.27-1.67-1.27-1.67-1.04-.71.08-.7.08-.7 1.15.08 1.75 1.18 1.75 1.18 1.02 1.75 2.68 1.24 3.34.95.1-.74.4-1.24.72-1.53-2.54-.29-5.21-1.27-5.21-5.64 0-1.25.44-2.27 1.18-3.07-.12-.29-.51-1.45.11-3.03 0 0 .96-.31 3.14 1.17A10.9 10.9 0 0 1 12 6.32c.97 0 1.93.13 2.84.38 2.18-1.48 3.14-1.17 3.14-1.17.62 1.58.23 2.74.11 3.03.74.8 1.18 1.82 1.18 3.07 0 4.38-2.67 5.34-5.22 5.63.41.35.77 1.04.77 2.1v3.12c0 .3.21.65.79.54A11.3 11.3 0 0 0 12 .7Z" />
          </svg>
          <span>GitHub</span>
        </a>
      </footer>

      <SettingsModal
        open={settingsOpen}
        cfg={store.cfg}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />

      <EntryModal
        open={entryModalOpen}
        entry={editingEntry}
        defaultMeal={selectedMeal}
        isSaved={editingEntry ? isSavedFood(editingEntry) : false}
        onClose={() => setEntryModalOpen(false)}
        onSave={handleSaveEntry}
      />

      <WeightModal
        open={weightModalOpen}
        date={currentDate}
        initialWeight={store.weights[currentDate]?.value ?? store.weights[currentDate] ?? store.cfg.w}
        onClose={() => setWeightModalOpen(false)}
        onSave={handleSaveWeight}
      />

      <BarcodeLookupModal
        open={barcodeModalOpen}
        busy={barcodeBusy}
        onClose={() => setBarcodeModalOpen(false)}
        onLookup={handleBarcodeLookup}
      />
    </div>
  );
}
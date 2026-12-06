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
  const [syncState, setSyncState] = useState('');
  const [syncText, setSyncText] = useState('Sync non configurato');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const photoInputRef = useRef(null);

  const setMsg = useCallback((text, isInfo = false) => {
    setStatusMsg(text);
    setStatusIsInfo(isInfo);
  }, []);

  const handleSyncStatus = useCallback((state, text) => {
    setSyncState(state);
    setSyncText(text);
  }, []);

  const triggerSync = useCallback(
    async (manual = false, explicitStore = null) => {
      if (syncLockRef.current) return;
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
      }
    },
    [handleSyncStatus, setMsg]
  );

  useEffect(() => {
    if (storeRef.current.cfg.ghToken) {
      triggerSync(false);
    }
  }, [triggerSync]);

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
      saveLocalState(nextStore);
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
      saveLocalState(nextStore);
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

  function handleSaveEntry(entry) {
    const day = currentDate;
    const list = storeRef.current.log[day] || [];
    const updatedDayList = editingEntry
      ? list.map(i => (i.id === entry.id ? entry : i))
      : [...list, entry];

    const nextStore = {
      ...storeRef.current,
      log: {
        ...storeRef.current.log,
        [day]: updatedDayList
      }
    };
    saveLocalState(nextStore);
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
    saveLocalState(nextStore);
    setStore(nextStore);
    triggerSync(false, nextStore);
  }

  function handleSaveSettings(newCfg) {
    const nextStore = {
      ...storeRef.current,
      cfg: newCfg
    };
    saveLocalState(nextStore);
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
        [day]: val
      },
      cfg: isToday
        ? { ...storeRef.current.cfg, w: val, profileUpdatedAt: Date.now() }
        : storeRef.current.cfg
    };
    saveLocalState(nextStore);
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
                />
              ))}
            </div>
          )}
        </div>
      </div>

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
        onClose={() => setEntryModalOpen(false)}
        onSave={handleSaveEntry}
      />

      <WeightModal
        open={weightModalOpen}
        date={currentDate}
        initialWeight={store.weights[currentDate] ?? store.cfg.w}
        onClose={() => setWeightModalOpen(false)}
        onSave={handleSaveWeight}
      />
    </div>
  );
}
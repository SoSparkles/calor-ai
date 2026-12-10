import { useEffect, useRef, useState } from 'react';
import { MEALS, DEFAULT_CFG, nextId } from '../api.js';

export function SettingsModal({
  open,
  cfg,
  onClose,
  onSave,
  onExportBackup,
  onExportCsv,
  onRestoreBackup
}) {
  const dlgRef = useRef(null);
  const restoreInputRef = useRef(null);
  const [form, setForm] = useState({ ...DEFAULT_CFG });

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open) {
      setForm({ ...DEFAULT_CFG, ...cfg });
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, cfg]);

  function updateField(key, value) {
    setForm(prev => ({ ...prev, [key]: value }));
  }

  function handleSubmit(e) {
    e.preventDefault();
    const profile = {
      male: Boolean(form.male),
      age: Math.min(120, Math.max(10, Number(form.age) || 30)),
      h: Math.min(250, Math.max(100, Number(form.h) || 170)),
      w: Math.min(350, Math.max(30, Number(form.w) || 70)),
      act: Number(form.act) || 1.375,
      def: Math.min(2500, Math.max(0, Number(form.def) || 500))
    };
    const profileChanged = Object.keys(profile).some(key => profile[key] !== cfg[key]);
    const macroTargets = Object.fromEntries(['p', 'c', 'f'].map(key => [
      key,
      Math.min(2000, Math.max(0, Number(form.macroTargets?.[key]) || 0))
    ]));
    const macroTargetsChanged = ['p', 'c', 'f'].some(key =>
      macroTargets[key] !== Number(cfg.macroTargets?.[key] ?? DEFAULT_CFG.macroTargets[key])
    );
    onSave({
      ...form,
      ghToken: (form.ghToken || '').trim(),
      gistId: (form.gistId || '').trim(),
      key: (form.key || '').trim(),
      model: (form.model || '').trim() || DEFAULT_CFG.model,
      visionModel: (form.visionModel || '').trim() || DEFAULT_CFG.visionModel,
      url: (form.url || '').trim() || DEFAULT_CFG.url,
      macroTargets,
      macroTargetsUpdatedAt: macroTargetsChanged ? Date.now() : (cfg.macroTargetsUpdatedAt || 0),
      ...profile,
      profileUpdatedAt: profileChanged ? Date.now() : (cfg.profileUpdatedAt || 0)
    });
  }

  return (
    <dialog
      ref={dlgRef}
      onClose={onClose}
      className="bg-sf text-tx border border-ln rounded-2xl p-6 max-w-md w-[calc(100%-28px)] max-h-[90vh] overflow-y-auto m-auto"
    >
      <h2 className="text-lg font-bold mb-3">Impostazioni CalorAI</h2>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="text-xs font-bold text-ac uppercase tracking-wider pt-1">
          Sync Automatico (GitHub Gist Privato)
        </div>
        <div>
          <label className="block text-xs text-mt mb-1">
            Token GitHub (permesso <code>gist</code>)
          </label>
          <input
            type="password"
            value={form.ghToken}
            onChange={e => updateField('ghToken', e.target.value)}
            placeholder="ghp_... oppure github_pat_..."
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs text-mt mb-1">
            Gist ID (lascia vuoto per trovarlo o crearlo in automatico)
          </label>
          <input
            type="text"
            value={form.gistId}
            onChange={e => updateField('gistId', e.target.value)}
            placeholder="Auto-rilevato"
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>

        <div className="text-xs font-bold text-ac uppercase tracking-wider pt-2">
          Intelligenza Artificiale
        </div>
        <div>
          <label className="block text-xs text-mt mb-1">
            Token API IA (Groq / OpenAI)
          </label>
          <input
            type="password"
            value={form.key}
            onChange={e => updateField('key', e.target.value)}
            placeholder="gsk_..."
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-mt mb-1">Modello testo</label>
            <input
              type="text"
              value={form.model}
              onChange={e => updateField('model', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-mt mb-1">Modello Vision (foto)</label>
            <input
              type="text"
              value={form.visionModel}
              onChange={e => updateField('visionModel', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
        </div>
        <div className="text-xs font-bold text-ac uppercase tracking-wider pt-2">
          Obiettivi giornalieri macro
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {[
            ['p', 'Proteine (g)'],
            ['c', 'Carboidrati (g)'],
            ['f', 'Grassi (g)']
          ].map(([key, label]) => (
            <div key={key}>
              <label className="block text-xs text-mt mb-1">{label}</label>
              <input
                type="number"
                min="0"
                max="2000"
                step="1"
                value={form.macroTargets?.[key] ?? DEFAULT_CFG.macroTargets[key]}
                onChange={e => updateField('macroTargets', {
                  ...form.macroTargets,
                  [key]: e.target.value
                })}
                className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
              />
            </div>
          ))}
        </div>
        <div>
          <label className="block text-xs text-mt mb-1">
            Endpoint (compatibile OpenAI)
          </label>
          <input
            type="text"
            value={form.url}
            onChange={e => updateField('url', e.target.value)}
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>

        <div className="text-xs font-bold text-ac uppercase tracking-wider pt-2">
          Profilo & Fabbisogno
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-mt mb-1">Sesso</label>
            <select
              value={String(form.male)}
              onChange={e => updateField('male', e.target.value === 'true')}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            >
              <option value="false">Donna</option>
              <option value="true">Uomo</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-mt mb-1">Età</label>
            <input
              type="number"
              min="10"
              max="120"
              value={form.age}
              onChange={e => updateField('age', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-mt mb-1">Altezza (cm)</label>
            <input
              type="number"
              min="100"
              max="250"
              value={form.h}
              onChange={e => updateField('h', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-mt mb-1">Peso attuale (kg)</label>
            <input
              type="number"
              step="0.1"
              min="30"
              max="350"
              value={form.w}
              onChange={e => updateField('w', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-mt mb-1">Attività fisica</label>
            <select
              value={form.act}
              onChange={e => updateField('act', Number(e.target.value))}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            >
              <option value={1.2}>Sedentaria</option>
              <option value={1.375}>Leggera (1–3/sett)</option>
              <option value={1.55}>Moderata (3–5/sett)</option>
              <option value={1.725}>Alta (6–7/sett)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-mt mb-1">Deficit (kcal)</label>
            <input
              type="number"
              min="0"
              max="2500"
              value={form.def}
              onChange={e => updateField('def', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
        </div>

        <div className="text-xs font-bold text-ac uppercase tracking-wider pt-2">
          Backup ed esportazione
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onExportBackup}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-2 py-2 text-xs"
          >
            Scarica backup JSON
          </button>
          <button
            type="button"
            onClick={() => onExportCsv('entries')}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-2 py-2 text-xs"
          >
            Esporta alimenti CSV
          </button>
          <button
            type="button"
            onClick={() => onExportCsv('weights')}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-2 py-2 text-xs"
          >
            Esporta pesi CSV
          </button>
          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-2 py-2 text-xs"
          >
            Ripristina backup
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept="application/json,.json"
            onChange={onRestoreBackup}
            className="hidden"
          />
        </div>
        <p className="text-xs text-mt">
          Il backup non include token API o GitHub; il ripristino li conserva sul dispositivo.
        </p>

        <p className="text-xs text-mt pt-1">
          I token sono salvati solo nel browser locale e non vengono mai caricati sul Gist.
        </p>
        <div className="flex justify-end gap-2 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-4 py-2 text-sm transition"
          >
            Annulla
          </button>
          <button
            type="submit"
            className="bg-ac text-acdark font-semibold rounded-xl px-4 py-2 text-sm hover:brightness-105 transition"
          >
            Salva e Sincronizza
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function EntryModal({ open, entry, defaultMeal, isSaved = false, onClose, onSave }) {
  const dlgRef = useRef(null);
  const [form, setForm] = useState({
    id: null,
    meal: 'Pranzo',
    name: '',
    kcal: '',
    p: 0,
    c: 0,
    f: 0,
    fiber: 0
  });

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open) {
      if (entry) {
        setForm({ ...entry });
      } else {
        setForm({
          id: null,
          meal: defaultMeal || 'Pranzo',
          name: '',
          kcal: '',
          p: 0,
          c: 0,
          f: 0,
          fiber: 0,
          saveAsFavorite: false
        });
      }
      if (entry) setForm(prev => ({ ...prev, saveAsFavorite: isSaved }));
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, entry, defaultMeal, isSaved]);

  function updateField(key, value) {
    setForm(prev => ({ ...prev, [key]: value }));
  }

  function handleSubmit(e) {
    e.preventDefault();
    onSave({
      id: form.id || nextId(),
      meal: form.meal,
      name: String(form.name || '').trim().slice(0, 80) || 'Alimento',
      kcal: Math.max(0, Number(form.kcal) || 0),
      p: Math.max(0, Number(form.p) || 0),
      c: Math.max(0, Number(form.c) || 0),
      f: Math.max(0, Number(form.f) || 0),
      fiber: Math.max(0, Number(form.fiber) || 0),
      updatedAt: Date.now()
    }, Boolean(form.saveAsFavorite));
  }

  return (
    <dialog
      ref={dlgRef}
      onClose={onClose}
      className="bg-sf text-tx border border-ln rounded-2xl p-6 max-w-md w-[calc(100%-28px)] m-auto"
    >
      <h2 className="text-lg font-bold mb-3">
        {form.id ? 'Modifica alimento' : 'Aggiungi alimento'}
      </h2>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-xs text-mt mb-1">Pasto</label>
          <select
            value={form.meal}
            onChange={e => updateField('meal', e.target.value)}
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          >
            {MEALS.map(m => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-mt mb-1">Nome alimento</label>
          <input
            type="text"
            required
            value={form.name}
            onChange={e => updateField('name', e.target.value)}
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-mt mb-1">Calorie (kcal)</label>
            <input
              type="number"
              step="0.1"
              required
              value={form.kcal}
              onChange={e => updateField('kcal', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-mt mb-1">Proteine (g)</label>
            <input
              type="number"
              step="0.1"
              value={form.p}
              onChange={e => updateField('p', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs text-mt mb-1">Fibre (g)</label>
          <input
            type="number"
            min="0"
            max="2000"
            step="0.1"
            value={form.fiber ?? 0}
            onChange={e => updateField('fiber', e.target.value)}
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-mt mb-1">Carboidrati (g)</label>
            <input
              type="number"
              step="0.1"
              value={form.c}
              onChange={e => updateField('c', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-mt mb-1">Grassi (g)</label>
            <input
              type="number"
              step="0.1"
              value={form.f}
              onChange={e => updateField('f', e.target.value)}
              className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-mt">
          <input
            type="checkbox"
            checked={Boolean(form.saveAsFavorite)}
            onChange={e => updateField('saveAsFavorite', e.target.checked)}
            className="accent-ac"
          />
          Salva tra gli alimenti frequenti
        </label>
        <div className="flex justify-end gap-2 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-4 py-2 text-sm transition"
          >
            Annulla
          </button>
          <button
            type="submit"
            className="bg-ac text-acdark font-semibold rounded-xl px-4 py-2 text-sm hover:brightness-105 transition"
          >
            Salva
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function WeightModal({ open, date, initialWeight, onClose, onSave }) {
  const dlgRef = useRef(null);
  const [val, setVal] = useState(initialWeight);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open) {
      setVal(initialWeight);
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, initialWeight]);

  function handleSubmit(e) {
    e.preventDefault();
    const clamped = Math.min(350, Math.max(30, Number(val) || initialWeight));
    onSave(clamped);
  }

  return (
    <dialog
      ref={dlgRef}
      onClose={onClose}
      className="bg-sf text-tx border border-ln rounded-2xl p-6 max-w-sm w-[calc(100%-28px)] m-auto"
    >
      <h2 className="text-lg font-bold mb-3">Registra peso</h2>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-xs text-mt mb-1">
            Peso del {date} (kg)
          </label>
          <input
            type="number"
            step="0.1"
            min="30"
            max="350"
            required
            value={val}
            onChange={e => setVal(e.target.value)}
            className="w-full bg-bg text-tx border border-ln focus:border-ac rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div className="flex justify-end gap-2 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="bg-bg border border-ln hover:border-ac rounded-xl px-4 py-2 text-sm transition"
          >
            Annulla
          </button>
          <button
            type="submit"
            className="bg-ac text-acdark font-semibold rounded-xl px-4 py-2 text-sm hover:brightness-105 transition"
          >
            Salva peso
          </button>
        </div>
      </form>
    </dialog>
  );
}
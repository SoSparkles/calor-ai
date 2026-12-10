import { fmtFiber, fmtNum } from '../api.js';

export function MealGroupCard({ mealName, items, onEdit, onDelete, isSaved, onToggleSaved }) {
  const subtotal = items.reduce((s, e) => s + e.kcal, 0);

  return (
    <div className="bg-bg border border-ln rounded-2xl px-3.5 py-2.5">
      <div className="flex items-center justify-between pb-1.5 mb-1 border-b border-ln text-xs font-semibold text-ac">
        <span>{mealName}</span>
        <span className="text-mt font-medium">{fmtNum(subtotal)} kcal</span>
      </div>

      <div className="divide-y divide-ln/60">
        {items.map(item => (
          <div
            key={item.id}
            className="flex items-center justify-between py-2 px-1 gap-2.5 hover:bg-white/[0.02] rounded-md transition"
          >
            <div
              onClick={() => onEdit(item)}
              className="flex-1 cursor-pointer min-w-0"
            >
              <div className="font-medium text-sm truncate">{item.name}</div>
              <div className="text-mt text-xs">
                P {fmtNum(item.p)} · C {fmtNum(item.c)} · G {fmtNum(item.f)} · Fibre {fmtFiber(item.fiber ?? 0)} g
              </div>
            </div>
            <div className="font-bold text-sm whitespace-nowrap">
              {fmtNum(item.kcal)} kcal
            </div>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onToggleSaved(item);
              }}
              aria-label={isSaved(item) ? `Rimuovi ${item.name} dagli alimenti frequenti` : `Salva ${item.name} tra gli alimenti frequenti`}
              title={isSaved(item) ? 'Rimuovi dai frequenti' : 'Salva tra i frequenti'}
              className={`px-1.5 py-1 text-base transition ${isSaved(item) ? 'text-wa' : 'text-mt hover:text-ac'}`}
            >
              {isSaved(item) ? '★' : '☆'}
            </button>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onDelete(item.id);
              }}
              className="text-mt hover:text-tx px-2 py-1 text-xs transition"
            >
              Elimina
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
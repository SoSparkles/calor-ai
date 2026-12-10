import { useMemo } from 'react';
import { fmtNum, fmtFiber, shiftDate, parseLocalDate, localDateStr } from '../api.js';

export function CalorieRing({ kcal, target, p, c, f, fiber = 0, macroTargets = { p: 0, c: 0, f: 0 } }) {
  const circumference = 2 * Math.PI * 92;
  const rem = target.t - Math.round(kcal);
  const over = rem < 0;
  const progress = target.t > 0 ? Math.min(kcal / target.t, 1) : 0;
  const dashOffset = circumference * (1 - progress);

  return (
    <div>
      <div className="relative w-[206px] h-[206px] mx-auto my-2 flex items-center justify-center">
        <svg viewBox="0 0 210 210" className="-rotate-90 w-[206px] h-[206px]">
          <circle cx="105" cy="105" r="92" fill="none" stroke="#14181A" strokeWidth="14" />
          <circle
            cx="105"
            cy="105"
            r="92"
            fill="none"
            stroke={over ? '#D9A35F' : '#7FB7A4'}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-500 ease-out"
          />
        </svg>
        <div className="absolute text-center">
          <div className="font-serif text-4xl font-bold leading-tight">
            {fmtNum(Math.abs(rem))}
          </div>
          <div className="text-mt text-xs mt-0.5">
            {over ? 'kcal oltre l’obiettivo' : 'kcal rimaste'}
          </div>
        </div>
      </div>

      <div className="text-center text-mt text-xs mb-3.5">
        Obiettivo {fmtNum(target.t)} kcal · mantenimento {fmtNum(target.tdee)}
        {target.clamped ? ' · min' : ''}
      </div>

      <div className="space-y-2">
        {[
          ['p', 'Proteine', p],
          ['c', 'Carboidrati', c],
          ['f', 'Grassi', f],
          ['fiber', 'Fibre', fiber]
        ].map(([key, label, amount]) => {
          const goal = key === 'fiber' ? 0 : Number(macroTargets?.[key]) || 0;
          const progress = goal > 0 ? Math.min((amount / goal) * 100, 100) : 0;
          return (
            <div key={key} className="bg-bg border border-ln rounded-xl px-3 py-2">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="text-mt">{label}</span>
                <span className="font-semibold">
                  {key === 'fiber' ? fmtFiber(amount) : fmtNum(amount)} g
                  {key !== 'fiber' && <span className="text-mt font-normal"> / {goal ? `${fmtNum(goal)} g` : 'nessun obiettivo'}</span>}
                </span>
              </div>
              {goal > 0 && (
                <div
                  className="h-1.5 bg-sf2 rounded-full mt-1.5 overflow-hidden"
                  role="progressbar"
                  aria-label={`${label}: ${fmtNum(amount)} di ${fmtNum(goal)} grammi`}
                  aria-valuemin="0"
                  aria-valuemax={goal}
                  aria-valuenow={Math.min(amount, goal)}
                >
                  <div
                    className={`h-full rounded-full transition-all ${amount > goal ? 'bg-wa' : 'bg-ac'}`}
                    style={{ width: `${progress}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HistoryCharts({
  log,
  weights,
  currentDate,
  targetKcal,
  fallbackWeight,
  range,
  onRangeChange,
  onSelectDate,
  onOpenWeight
}) {
  const calorieStats = useMemo(() => {
    const today = localDateStr(new Date());
    const bars = [];
    let sum = 0;
    let daysWithData = 0;

    for (let i = range - 1; i >= 0; i--) {
      const dStr = shiftDate(today, -i);
      const dKcal = (log[dStr] || []).reduce((s, e) => s + e.kcal, 0);
      if (dKcal > 0) {
        sum += dKcal;
        daysWithData++;
      }
      const pct = targetKcal > 0 ? Math.min((dKcal / targetKcal) * 100, 100) : 0;
      const dObj = parseLocalDate(dStr);
      const label =
        range === 7
          ? dObj.toLocaleDateString('it-IT', { weekday: 'narrow' }).toUpperCase()
          : i % 5 === 0
            ? String(dObj.getDate())
            : '';

      bars.push({
        date: dStr,
        kcal: dKcal,
        pct,
        over: dKcal > targetKcal,
        label,
        active: dStr === currentDate
      });
    }

    return {
      bars,
      avg: daysWithData ? sum / daysWithData : 0
    };
  }, [log, currentDate, targetKcal, range]);

  const weightStats = useMemo(() => {
    const today = localDateStr(new Date());
    const points = [];
    for (let i = range - 1; i >= 0; i--) {
      const dStr = shiftDate(today, -i);
      if (weights[dStr] !== undefined) {
        const weight = weights[dStr];
        points.push({ date: dStr, w: Number(typeof weight === 'object' ? weight.value : weight), idx: range - 1 - i });
      }
    }

    const currentRecord = weights[currentDate];
    const currentW = (typeof currentRecord === 'object' ? currentRecord.value : currentRecord) ?? fallbackWeight;
    if (points.length === 0) {
      return {
        points,
        summary: `Peso attuale: ${Number(currentW).toFixed(1)} kg`,
        polyPoints: '',
        circles: []
      };
    }

    const first = points[0].w;
    const last = points[points.length - 1].w;
    const delta = last - first;
    const deltaStr =
      points.length > 1 ? ` (${delta >= 0 ? '+' : ''}${delta.toFixed(1)} kg)` : '';
    const summary = `Ultimo: ${last.toFixed(1)} kg${deltaStr}`;

    if (points.length === 1) {
      return { points, summary, polyPoints: '', circles: [] };
    }

    const minW = Math.min(...points.map(p => p.w)) - 0.5;
    const maxW = Math.max(...points.map(p => p.w)) + 0.5;
    const spanW = Math.max(0.5, maxW - minW);
    const width = 300;
    const height = 74;
    const padX = 10;
    const padY = 12;

    const circles = points.map(pt => ({
      x: Number((padX + (pt.idx / Math.max(1, range - 1)) * (width - padX * 2)).toFixed(1)),
      y: Number((height - padY - ((pt.w - minW) / spanW) * (height - padY * 2)).toFixed(1)),
      date: pt.date,
      w: pt.w
    }));

    return {
      points,
      summary,
      polyPoints: circles.map(c => `${c.x},${c.y}`).join(' '),
      circles
    };
  }, [weights, currentDate, fallbackWeight, range]);

  return (
    <div className="bg-sf border border-ln rounded-2xl p-5">
      <div className="flex items-center justify-between mb-3 gap-2">
        <div className="inline-flex bg-bg border border-ln rounded-lg p-0.5">
          <button
            type="button"
            onClick={() => onRangeChange(7)}
            className={`px-2.5 py-1 text-xs rounded-md transition ${
              range === 7 ? 'bg-sf2 text-ac font-semibold' : 'text-mt hover:text-tx'
            }`}
          >
            7 giorni
          </button>
          <button
            type="button"
            onClick={() => onRangeChange(30)}
            className={`px-2.5 py-1 text-xs rounded-md transition ${
              range === 30 ? 'bg-sf2 text-ac font-semibold' : 'text-mt hover:text-tx'
            }`}
          >
            30 giorni
          </button>
        </div>
        <span className="text-xs text-mt">Media: {fmtNum(calorieStats.avg)} kcal</span>
      </div>

      <div
        className={`grid items-end ${
          range === 30
            ? 'grid-cols-[repeat(30,minmax(0,1fr))] gap-[3px] h-24'
            : 'grid-cols-7 gap-1.5 h-28'
        }`}
      >
        {calorieStats.bars.map(bar => (
          <div
            key={bar.date}
            onClick={() => onSelectDate(bar.date)}
            title={`${bar.date}: ${fmtNum(bar.kcal)} kcal`}
            className="flex flex-col items-center justify-end h-full gap-1 cursor-pointer group"
          >
            <div
              className={`w-full max-w-[28px] h-20 bg-bg flex items-end overflow-hidden transition ${
                range === 30 ? 'rounded-[3px]' : 'rounded-lg border'
              } ${bar.active ? 'border-ac' : 'border-ln group-hover:border-ac/50'}`}
            >
              <div
                className={`w-full transition-all duration-300 ${
                  range === 30 ? 'rounded-[2px]' : 'rounded-md'
                } ${bar.over ? 'bg-wa' : 'bg-ac'}`}
                style={{ height: `${bar.pct}%` }}
              />
            </div>
            {bar.label && (
              <div
                className={`text-[11px] ${
                  bar.active ? 'text-ac font-bold' : 'text-mt'
                }`}
              >
                {bar.label}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-4 pt-3.5 border-t border-ln">
        <div className="flex items-center justify-between text-xs text-mt mb-2">
          <span>{weightStats.summary}</span>
          <button
            type="button"
            onClick={onOpenWeight}
            className="bg-bg border border-ln hover:border-ac text-tx px-2.5 py-1 rounded-lg text-xs transition"
          >
            + Peso
          </button>
        </div>

        {weightStats.points.length === 0 ? (
          <div className="text-xs text-mt text-center py-3">
            Premi <strong className="text-tx">+ Peso</strong> per tracciare l’andamento nel tempo.
          </div>
        ) : weightStats.points.length === 1 ? (
          <div className="text-xs text-mt text-center py-3">
            1 pesata registrata ({weightStats.points[0].date}: {weightStats.points[0].w.toFixed(1)} kg). Aggiungine un&apos;altra per il grafico.
          </div>
        ) : (
          <svg viewBox="0 0 300 74" preserveAspectRatio="none" className="w-full h-[74px] block">
            <polyline
              fill="none"
              stroke="#7FB7A4"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={weightStats.polyPoints}
            />
            {weightStats.circles.map(pt => (
              <circle key={pt.date} cx={pt.x} cy={pt.y} r="3.5" fill="#7FB7A4">
                <title>{`${pt.date}: ${pt.w.toFixed(1)} kg`}</title>
              </circle>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}
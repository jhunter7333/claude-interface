import type { Forecast } from '../../shared/types';
import { forecastLine } from '../../shared/names';
/** Weekly plan usage as a ring that fills, always in the top bar (owner 7 Dec). Teal, then amber past 70%, red past
 *  90%, with a slow glow when high. The five-hour window is a thin bar beside it. The forecast line follows (8 Dec):
 *  grey when the week lasts, orange when it runs out before the reset. */
export function UsageRing({ week, fiveHour, forecast }: { week: number | null; fiveHour: number | null; forecast?: Forecast | null }) {
  const pct = week == null ? 0 : Math.max(0, Math.min(100, week));
  const tone = week == null ? 'none' : pct >= 90 ? 'hot' : pct >= 70 ? 'warm' : 'ok';
  const R = 15, C = 2 * Math.PI * R;
  return (
    <span class={`usage ${tone}`} title={week == null ? 'Weekly usage appears once the status line reports it' : `This week: ${Math.round(pct)}% of your plan used`}>
      <svg class="ring" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
        <circle class="track" cx="20" cy="20" r={R} />
        <circle class="fill" cx="20" cy="20" r={R} style={{ strokeDasharray: `${C}`, strokeDashoffset: `${C * (1 - pct / 100)}` }} />
      </svg>
      <span class="ul">
        <b>{week == null ? '—' : `${Math.round(pct)}%`}</b><small>this week</small>
        {fiveHour != null && <i class="five" title={`Five-hour window: ${Math.round(fiveHour)}%`}><i style={{ width: `${Math.max(0, Math.min(100, fiveHour))}%` }} /></i>}
      </span>
      {forecast && (() => {
        const [main, reset] = forecastLine(forecast, Date.now()).split(' · ');
        return <span class={`fc${forecast.lasts ? '' : ' late'}`}><b>{main}</b><small>{reset.startsWith('resets') ? reset : `resets ${reset}`}</small></span>;
      })()}
    </span>
  );
}

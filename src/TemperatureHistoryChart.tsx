import { useEffect, useRef, useState } from 'react';
import { forecastSeries } from './data/temperatureForecasts';
import { seaSeries, temperatureColor } from './data/seaTemperatures';

const HEIGHT = 232;
const MARGIN = { top: 30, right: 10, bottom: 30, left: 46 };
const DEFAULT_WIDTH = 344;

function niceStep(range: number) {
  const steps = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10];
  return steps.find((step) => range / step <= 5) ?? 10;
}

export function TemperatureHistoryChart({
  areaId,
  selectedYear
}: {
  areaId: string;
  selectedYear: number;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [hoverYear, setHoverYear] = useState<number>();

  useEffect(() => {
    const element = frame.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(240, Math.round(entry.contentRect.width)))
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const history = seaSeries(areaId);
  const future = forecastSeries(areaId);
  const derived = future[0]?.forecastBasis === 'estimated-history';
  const all = [...history, ...future];
  const firstYear = history[0].year;
  const lastHistoryYear = history.at(-1)!.year;
  const lastYear = all.at(-1)!.year;

  const rawLow = Math.min(...all.map((row) => row.lower ?? row.celsius));
  const rawHigh = Math.max(...all.map((row) => row.upper ?? row.celsius));
  const step = niceStep(Math.max(0.2, rawHigh - rawLow));
  const low = Math.floor(rawLow / step) * step;
  const high = Math.ceil(rawHigh / step) * step;
  const ticks = Array.from(
    { length: Math.round((high - low) / step) + 1 },
    (_, index) => low + index * step
  );
  const decimals = step >= 1 ? 0 : step === 0.25 ? 2 : 1;
  const tickLabel = (value: number) => value.toFixed(decimals);

  const plotRight = width - MARGIN.right;
  const plotBottom = HEIGHT - MARGIN.bottom;
  const x = (year: number) =>
    MARGIN.left +
    ((year - firstYear) / (lastYear - firstYear)) * (plotRight - MARGIN.left);
  const y = (value: number) =>
    plotBottom - ((value - low) / (high - low)) * (plotBottom - MARGIN.top);
  const point = (year: number, value: number) =>
    `${x(year).toFixed(1)},${y(value).toFixed(1)}`;

  const bridge = history.at(-1)!;
  const historicalPath = history.map((row) => point(row.year, row.celsius)).join(' ');
  const forecastPath = [bridge, ...future]
    .map((row) => point(row.year, row.celsius))
    .join(' ');
  const band = [
    point(bridge.year, bridge.celsius),
    ...future.map((row) => point(row.year, row.upper!)),
    ...[...future].reverse().map((row) => point(row.year, row.lower!))
  ].join(' ');
  const forecastStart = x(lastHistoryYear + 0.5);
  const bandLabel = derived ? 'Donor-derived range' : '90% interval';

  const selected = all.find((row) => row.year === selectedYear);
  const hovered = all.find((row) => row.year === hoverYear);
  // Keep only year labels with room between them (2025 and 2030 sit close).
  const xTicks = [firstYear, 2000, lastYear].filter(
    (year, index, list) => list.indexOf(year) === index
  );

  return (
    <figure className="history-figure">
      <figcaption className="history-caption">
        Annual temperature, {firstYear}–{lastYear}
      </figcaption>
      <div className="history-chart-frame" ref={frame}>
        <svg
          className="temperature-chart"
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label={
            derived
              ? `Estimated history ${firstYear}–${lastHistoryYear} and forecasts ${lastHistoryYear + 1}–${lastYear}, with a donor-derived range without validated local coverage. Values are in the annual table below.`
              : `NOAA history ${firstYear}–${lastHistoryYear} and forecasts ${lastHistoryYear + 1}–${lastYear}, with a nominal 90% interval whose coverage is not guaranteed. Values are in the annual table below.`
          }
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const ratio = (event.clientX - box.left - MARGIN.left) / (plotRight - MARGIN.left);
            const year = Math.round(firstYear + ratio * (lastYear - firstYear));
            setHoverYear(Math.max(firstYear, Math.min(lastYear, year)));
          }}
          onPointerLeave={() => setHoverYear(undefined)}
        >
          {ticks.map((value) => (
            <g key={value}>
              <line
                x1={MARGIN.left}
                x2={plotRight}
                y1={y(value)}
                y2={y(value)}
                className="chart-grid"
              />
              <text x={MARGIN.left - 8} y={y(value) + 5} textAnchor="end" className="chart-label">
                {tickLabel(value)}
              </text>
            </g>
          ))}
          <text x={MARGIN.left - 8} y={MARGIN.top - 14} textAnchor="end" className="chart-label">
            °C
          </text>
          {xTicks.map((year) => (
            <text
              key={year}
              x={x(year)}
              y={HEIGHT - 8}
              textAnchor={year === firstYear ? 'start' : year === lastYear ? 'end' : 'middle'}
              className="chart-label"
            >
              {year}
            </text>
          ))}
          {future.length > 0 && (
            <>
              <line
                x1={forecastStart}
                x2={forecastStart}
                y1={MARGIN.top - 20}
                y2={plotBottom}
                className="chart-forecast-start"
              />
              <text x={plotRight} y={MARGIN.top - 14} textAnchor="end" className="chart-label">
                Forecast
              </text>
              <polygon points={band} className="chart-band" />
            </>
          )}
          <polyline points={historicalPath} className="chart-line" />
          {future.length > 0 && (
            <polyline points={forecastPath} className="chart-line" strokeDasharray="5 4" />
          )}
          {hovered && (
            <line
              x1={x(hovered.year)}
              x2={x(hovered.year)}
              y1={MARGIN.top}
              y2={plotBottom}
              className="chart-crosshair"
            />
          )}
          {selected && (
            <circle
              cx={x(selected.year)}
              cy={y(selected.celsius)}
              r="5"
              fill={`rgb(${temperatureColor(selected.celsius).slice(0, 3).join(',')})`}
              className="chart-selected"
            >
              <title>{`Selected year: ${selected.year}`}</title>
            </circle>
          )}
          {hovered && hovered.year !== selected?.year && (
            <circle cx={x(hovered.year)} cy={y(hovered.celsius)} r="4" className="chart-hover-dot" />
          )}
        </svg>
        {hovered && (
          <div
            className="chart-tooltip"
            style={{
              left: Math.min(width - 170, Math.max(0, x(hovered.year) - 85)),
              top: 0
            }}
          >
            <strong>
              {hovered.year}
              {hovered.method === 'forecast' ? ', forecast' : ''}
            </strong>
            <span>{hovered.celsius.toFixed(hovered.method === 'forecast' ? 1 : 2)} °C</span>
            {hovered.method === 'forecast' && (
              <span>
                {bandLabel}: {hovered.lower?.toFixed(1)}–{hovered.upper?.toFixed(1)} °C
              </span>
            )}
          </div>
        )}
      </div>
      <div className="chart-key">
        <span>
          <svg width="24" height="4" aria-hidden="true">
            <line x1="0" x2="24" y1="2" y2="2" className="chart-line" />
          </svg>
          {derived ? 'Estimated history' : 'NOAA history'}
        </span>
        {future.length > 0 && (
          <>
            <span>
              <svg width="24" height="4" aria-hidden="true">
                <line x1="0" x2="24" y1="2" y2="2" className="chart-line" strokeDasharray="5 4" />
              </svg>
              Forecast
            </span>
            <span>
              <i className="chart-key-band" aria-hidden="true" />
              {bandLabel}
            </span>
          </>
        )}
      </div>
      {future.length > 0 && (
        <p className="chart-note">
          {derived
            ? 'Donor-derived range: no validated local coverage.'
            : 'Nominal 90% interval: future coverage is not guaranteed.'}
        </p>
      )}
    </figure>
  );
}

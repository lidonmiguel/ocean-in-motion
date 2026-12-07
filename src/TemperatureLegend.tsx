import {
  TEMPERATURE_SCALE,
  temperatureGradient,
  temperatureScalePosition
} from './data/seaTemperatures';

const ticks = [0, 10, 20, 30];

export function TemperatureLegend({
  year,
  forecastMode,
  showRoute = false,
  selected
}: {
  year: number;
  forecastMode: boolean;
  showRoute?: boolean;
  selected?: { name: string; celsius: number };
}) {
  const percent = (value: number) => `${(100 * temperatureScalePosition(value)).toFixed(2)}%`;
  return (
    <div className="temperature-legend" role="group" aria-labelledby="legend-title">
      <p id="legend-title" className="legend-title">
        Surface temperature, {year}
        {forecastMode ? ' (forecast)' : ''}
      </p>
      <div
        className="legend-ramp"
        style={{ background: temperatureGradient }}
        role="img"
        aria-label={`Continuous colour scale from ${TEMPERATURE_SCALE.min} °C, dark blue, to ${TEMPERATURE_SCALE.max} °C, pale yellow${
          selected ? `. ${selected.name}: ${selected.celsius.toFixed(1)} °C` : ''
        }`}
      >
        {selected && (
          <span
            className="legend-marker"
            style={{ left: percent(selected.celsius) }}
            aria-hidden="true"
          />
        )}
      </div>
      <div className="legend-ticks" aria-hidden="true">
        {ticks.map((value) => (
          <span key={value} style={{ left: percent(value) }}>
            {value === ticks.at(-1) ? `${value} °C` : value}
          </span>
        ))}
      </div>
      <ul className="legend-keys">
        <li>
          <i className="legend-swatch legend-land" aria-hidden="true" />
          Land
        </li>
        <li>
          <i className="legend-swatch legend-estimated" aria-hidden="true" />
          {forecastMode ? 'Based on estimated history' : 'Estimated'}
        </li>
        {selected && (
          <li>
            <i className="legend-swatch legend-selected" aria-hidden="true" />
            Selected
          </li>
        )}
        {showRoute && (
          <li>
            <svg className="legend-route" width="28" height="12" aria-hidden="true">
              <path d="M2,6H26" className="route-casing" />
              <path d="M2,6H26" className="route-line" />
            </svg>
            Route to cooler water
          </li>
        )}
      </ul>
    </div>
  );
}

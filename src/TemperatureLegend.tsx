import { useId } from 'react';
import type { VelocityWindow } from './data/climateVelocity';
import { ZonePatterns } from './FlowLayer';
import { FLOW_COLORS } from './flowStyle';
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
  flow = 'off',
  showZones = false,
  flowWindow = null,
  selected
}: {
  year: number;
  forecastMode: boolean;
  showRoute?: boolean;
  flow?: 'off' | 'dim' | 'full';
  showZones?: boolean;
  flowWindow?: VelocityWindow | null;
  selected?: { name: string; celsius: number };
}) {
  const prefix = useId().replace(/:/g, '');
  const percent = (value: number) => `${(100 * temperatureScalePosition(value)).toFixed(2)}%`;
  // Shown alone, the flow replaces the temperature colours: no scale to read.
  const flowAlone = flow === 'full';
  return (
    <div className="temperature-legend" role="group" aria-labelledby="legend-title">
      <p id="legend-title" className="legend-title">
        {flowAlone && flowWindow
          ? `Where temperatures are moving, ${flowWindow.start}–${flowWindow.end}`
          : `Surface temperature, ${year}${forecastMode ? ' (forecast)' : ''}`}
      </p>
      {!flowAlone && (
        <>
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
        </>
      )}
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
      {flow !== 'off' && (
        <ul className="legend-keys legend-flow">
          <li>
            <svg width="28" height="12" aria-hidden="true">
              <path d="M2,6H20M16,3L21,6L16,9" stroke={FLOW_COLORS.warming} className="legend-particle" />
            </svg>
            Toward cooler water
          </li>
          <li>
            <svg width="28" height="12" aria-hidden="true">
              <path d="M2,6H20M16,3L21,6L16,9" stroke={FLOW_COLORS.cooling} className="legend-particle" />
            </svg>
            Toward warmer water
          </li>
          <li className="legend-note">
            Blue: the sea is cooling, so the same temperature lies toward
            warmer water.
          </li>
        </ul>
      )}
      {showZones && (
        <ul className="legend-keys legend-zones">
          <li>
            <svg width="22" height="14" aria-hidden="true">
              <ZonePatterns prefix={prefix} />
              <rect width="22" height="14" rx="2" fill={`url(#${prefix}-losing)`} />
            </svg>
            Losing thermal conditions
          </li>
          <li>
            <svg width="22" height="14" aria-hidden="true">
              <rect width="22" height="14" rx="2" fill={`url(#${prefix}-receiving)`} />
            </svg>
            Receiving thermal conditions
          </li>
        </ul>
      )}
    </div>
  );
}

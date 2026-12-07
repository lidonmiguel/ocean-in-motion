import { lazy, useState } from 'react';
import { DeferredContent } from './DeferredContent';
import { RegionCombobox } from './RegionCombobox';
import { TemperatureHistoryChart } from './TemperatureHistoryChart';
import { TemperatureLegend } from './TemperatureLegend';
import {
  coolestNeighborRoute,
  summariseRoute
} from './data/coolingRoute';
import { velocityWindow } from './data/climateVelocity';
import {
  comparisonPeriods,
  comparisonSummary
} from './data/temperatureComparison';
import {
  buildTemperatureCsv,
  forecastMetadata,
  forecastModelLabel,
  timelineByYear,
  timelineSeries,
  timelineYears
} from './data/temperatureForecasts';

import {
  availableYears,
  formatTemperature,
  seaRegions,
  temperatureColor,
  type TemperatureRecord
} from './data/seaTemperatures';

const DeferredMap = lazy(() =>
  import('./SeaTemperatureMap').then((module) => ({
    default: module.SeaTemperatureMap
  }))
);
const DeferredComparison = lazy(() =>
  import('./TemperatureComparison').then((module) => ({
    default: module.TemperatureComparison
  }))
);

const firstYear = availableYears[0];
const lastYear = availableYears[availableYears.length - 1];

function downloadCsv() {
  const url = URL.createObjectURL(
    new Blob(['\ufeff', buildTemperatureCsv()], {
      type: 'text/csv;charset=utf-8'
    })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `sea-temperatures-${firstYear}-${timelineYears.at(-1)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TemperaturePage({
  initialYear = lastYear,
  // Default: a well-known sea whose route is long and changes with the year
  // (to the Arctic via the Bering Sea in some years, to the Sea of Okhotsk in others).
  initialAreaId = 'iho-gulf-of-california'
}: { initialYear?: number; initialAreaId?: string } = {}) {
  const [year, setYear] = useState(initialYear);
  const [areaId, setAreaId] = useState(initialAreaId);
  const forecastMode = year > lastYear;
  const [worldViewKey, setWorldViewKey] = useState(0);
  const [showRoute, setShowRoute] = useState(true);
  const [flowOnly, setFlowOnly] = useState(false);
  const [showZones, setShowZones] = useState(false);
  const flow = !showRoute ? 'off' : flowOnly ? 'full' : 'dim';
  const flowWindow = velocityWindow(year, availableYears[0], lastYear);
  const flowNote = !flowWindow
    ? `The flow needs 20 years of NOAA data, so it starts in ${availableYears[0] + 19}.`
    : flowWindow.held
      ? `Flow from the ${flowWindow.start}–${flowWindow.end} warming trend; forecast years have no grid to extend it.`
      : `Flow from the ${flowWindow.start}–${flowWindow.end} warming trend.`;
  const values =
    timelineByYear.get(year) ?? new Map<string, TemperatureRecord>();
  const areas = seaRegions
    .filter((item) => values.has(item.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const selected = seaRegions.find((item) => item.id === areaId);
  const record = values.get(areaId);
  const estimated = record?.method === 'estimated';
  const derivedForecast = record?.forecastBasis === 'estimated-history';
  const areaNames = new Map(seaRegions.map((item) => [item.id, item.name]));
  const donorNames = record?.estimatedFrom
    ?.map((id) => areaNames.get(id))
    .filter(Boolean)
    .join(' and ');
  const series = timelineSeries(areaId);
  const routeIds = coolestNeighborRoute(areaId, values);
  const routeStops = routeIds.map((id) => ({
    id,
    name: areaNames.get(id) ?? id,
    celsius: values.get(id)!.celsius
  }));
  const routeSummary = summariseRoute(routeIds, values);
  const { change } = comparisonSummary(areaId);
  const [[earlyStart, earlyEnd], [recentStart, recentEnd]] = comparisonPeriods;
  const basisLabel = forecastMode
    ? `Forecast for ${year}, ${derivedForecast ? 'from estimated history' : 'from NOAA history'}`
    : estimated
      ? `Estimate from neighboring regions, ${year}`
      : `NOAA annual mean, ${year}`;
  const rangeEnd = timelineYears.at(-1)!;
  type Quality = { mae: number; coverage: number; n: number };
  const quality = (forecastMetadata.testByHorizon as Record<string, Quality>)[
    String(year - lastYear)
  ];
  const areaQuality = (forecastMetadata.testByArea as Record<string, Quality>)[
    areaId
  ];

  return (
    <div className="app-shell">
      <header className="site-header">
        <h1>Ocean in Motion</h1>
        <p>
          Sea-surface temperature of {areas.length} seas and oceans,{' '}
          {firstYear}–{rangeEnd}
        </p>
      </header>
      <main className="workspace temperature-workspace">
        <aside className="selector-panel" aria-label="Temperature controls">
          <div className="year-control">
            <label className="field-label" htmlFor="temperature-year">
              Year
            </label>
            <p className="year-readout">
              <output htmlFor="temperature-year">{year}</output>
              <span>{forecastMode ? 'Forecast' : 'History'}</span>
            </p>
            <input
              id="temperature-year"
              className="year-slider"
              type="range"
              min={firstYear}
              max={rangeEnd}
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
            />
            <div className="year-ends">
              <span>{firstYear}</span>
              <span>{rangeEnd}</span>
            </div>
            <p className="timeline-note">
              History through {lastYear}; experimental forecasts for{' '}
              {lastYear + 1}–{rangeEnd}. ≈ marks estimated history and ↗ marks
              forecasts.
            </p>
          </div>
          <RegionCombobox
            label="Sea or ocean"
            regions={areas}
            values={values}
            selectedId={areaId}
            onSelect={setAreaId}
          />
          <div className="route-control">
            <div className="route-toggle">
              <input
                id="route-toggle"
                type="checkbox"
                checked={showRoute}
                onChange={(event) => setShowRoute(event.target.checked)}
                aria-describedby="route-explainer"
              />
              <label htmlFor="route-toggle">Where marine life would move</label>
            </div>
            <p id="route-explainer" className="route-explainer">
              Direction marine life would need to move to stay at the same
              temperature. Each step of the route goes to the coolest
              neighboring sea. Illustrative, not ocean currents.
            </p>
            {showRoute && (
              <div className="route-options">
                <div className="route-toggle route-option">
                  <input
                    id="flow-only"
                    type="checkbox"
                    checked={flowOnly}
                    onChange={(event) => setFlowOnly(event.target.checked)}
                  />
                  <label htmlFor="flow-only">Show flow only</label>
                </div>
                <div className="route-toggle route-option">
                  <input
                    id="zones-toggle"
                    type="checkbox"
                    checked={showZones}
                    onChange={(event) => setShowZones(event.target.checked)}
                    aria-describedby="zones-explainer"
                  />
                  <label htmlFor="zones-toggle">
                    Areas losing / receiving thermal conditions
                  </label>
                </div>
                <p id="zones-explainer" className="route-explainer">
                  Losing: the temperatures found here move away and none arrive
                  from elsewhere. Receiving: temperatures from elsewhere arrive
                  and build up, often against a coast. About temperature, not
                  species.
                </p>
                <p className="route-explainer flow-note">{flowNote}</p>
              </div>
            )}
          </div>
          <p className="sidebar-note">
            One series, two periods: NOAA-derived or estimated history through{' '}
            {lastYear}, experimental forecasts from {lastYear + 1}. Estimated
            regions keep their donor regions.
          </p>
        </aside>
        <section className="map-panel" aria-labelledby="map-title">
          <div className="map-header">
            <h2 id="map-title">
              Surface temperature, {year}
              {forecastMode ? ' (forecast)' : ''}
            </h2>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setWorldViewKey((key) => key + 1)}
            >
              View world map
            </button>
          </div>
          <div className="map-stage">
            {/* On phones the map sits below the controls: load it as it nears the screen. */}
            <DeferredContent
              component={DeferredMap}
              whenVisible
              label="Loading interactive map…"
              componentProps={{
                year,
                selectedAreaId: areaId,
                onSelectArea: setAreaId,
                worldViewKey,
                values,
                forecastMode,
                route: routeStops,
                showRoute,
                flow,
                showZones: showRoute && showZones
              }}
            />
            <TemperatureLegend
              year={year}
              forecastMode={forecastMode}
              showRoute={showRoute && !flowOnly}
              flow={flowWindow ? flow : 'off'}
              showZones={showRoute && showZones && !!flowWindow}
              flowWindow={flowWindow}
              selected={
                record && selected
                  ? { name: selected.name, celsius: record.celsius }
                  : undefined
              }
            />
          </div>
          <div className="map-bottom">
            <p className="map-credit">
              {forecastMode
                ? 'Statistical forecast based on NOAA ERSSTv6 history.'
                : 'NOAA ERSSTv6 and neighboring-region estimates.'}{' '}
              Marine boundaries: IHO / VLIZ (CC BY 4.0). Caspian and coastline:
              Natural Earth.
            </p>
            <p className="map-hint">Click a region; drag to pan.</p>
          </div>
        </section>
        <aside
          className="info-panel temperature-info"
          aria-label="Marine region details"
        >
          <h2>{selected?.name ?? 'Select a region'}</h2>
          <p className="basis-label">{basisLabel}</p>
          <p className="temperature-value">
            {record ? formatTemperature(record) : 'No data'}
          </p>
          {change !== undefined && (
            <p className="temperature-change">
              <strong>
                {change >= 0 ? '+' : '−'}
                {Math.abs(change).toFixed(1)} °C
              </strong>{' '}
              <span>
                mean {recentStart}–{recentEnd} vs. mean {earlyStart}–{earlyEnd}
                {estimated || derivedForecast ? '; estimated history' : ''}
              </span>
            </p>
          )}
          {forecastMode && record && (
            <section
              className="forecast-evidence"
              aria-label="Forecast quality"
            >
              <p>
                <strong>{forecastModelLabel}</strong>
              </p>
              <p>
                History through {lastYear}; horizon {year - lastYear}{' '}
                {year - lastYear === 1 ? 'year' : 'years'}.
              </p>
              {forecastMetadata.model === 'persistence' && (
                <p>
                  Preserves the {lastYear} value: this baseline had the lowest
                  development error across the{' '}
                  {Object.keys(forecastMetadata.testByArea).length} evaluated
                  NOAA regions.
                </p>
              )}
              {derivedForecast ? (
                <>
                  <p>
                    Starts from this region’s estimated history and applies the
                    forecast change from {donorNames}.
                  </p>
                  <p>
                    Donor-derived range:{' '}
                    <strong>
                      {record.lower?.toFixed(1)} to {record.upper?.toFixed(1)}{' '}
                      °C
                    </strong>
                    . No validated local coverage; the range does not capture
                    all historical estimation uncertainty.
                  </p>
                  <p>
                    No evaluation against local measurements: no MAE or
                    calibrated 90% interval is assigned to this region.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Nominal 90% interval:{' '}
                    <strong>
                      {record.lower?.toFixed(1)} to {record.upper?.toFixed(1)}{' '}
                      °C
                    </strong>
                    . Future coverage is not guaranteed.
                  </p>
                  <p>
                    Test 2021–2025, horizon {year - lastYear}: MAE{' '}
                    {quality?.mae.toFixed(2)} °C, coverage{' '}
                    {(100 * (quality?.coverage ?? 0)).toFixed(0)}% across{' '}
                    {quality?.n} NOAA regions.
                  </p>
                  <p>
                    Error for this region over the five test years:{' '}
                    {areaQuality?.mae.toFixed(2)} °C MAE.
                  </p>
                </>
              )}
              <a
                href="https://github.com/lidonmiguel/ocean-in-motion/blob/main/reports/temperature/REPORT.md"
                target="_blank"
                rel="noreferrer"
              >
                Evaluation and limitations (opens in a new tab)
              </a>
            </section>
          )}
          {!forecastMode && (
            <p className="body-copy">
              {estimated
                ? `Approximate estimate based on ${donorNames}. Their NOAA means are averaged and adjusted for latitude. The published dataset has no local measurement for this region; do not treat it as an observation.`
                : `Area-weighted mean of ${record?.cells ?? 0} NOAA ocean cells at 2° resolution with all twelve months present. Each month is weighted by its number of days.`}
            </p>
          )}
          <TemperatureHistoryChart areaId={areaId} selectedYear={year} />
          {showRoute && (
            <section className="route-summary" aria-labelledby="route-summary-title">
              <h3 id="route-summary-title">Route toward cooler water, {year}</h3>
              {routeSummary.kind === 'isolated' && (
                <p className="route-message">
                  This sea has no neighboring seas on the map, so there is no
                  route.
                </p>
              )}
              {routeSummary.kind === 'coolest' && (
                <p className="route-message">
                  Already the coolest sea among its neighbors.
                </p>
              )}
              {routeSummary.kind === 'one' && (
                <>
                  <p className="route-message">
                    Cooler water is just one step away, in{' '}
                    {areaNames.get(routeSummary.end)}.
                  </p>
                  <p className="route-delta">
                    {routeSummary.coolerBy.toFixed(1)} °C cooler
                  </p>
                </>
              )}
              {routeSummary.kind === 'many' && (
                <dl className="route-stats">
                  <div>
                    <dt>Steps</dt>
                    <dd>{routeSummary.steps}</dd>
                  </div>
                  <div>
                    <dt>Cooler by</dt>
                    <dd>{routeSummary.coolerBy.toFixed(1)} °C</dd>
                  </div>
                  <div>
                    <dt>Ends in</dt>
                    <dd>{areaNames.get(routeSummary.end)}</dd>
                  </div>
                </dl>
              )}
              {routeStops.length > 1 && (
                <ol className="route-steps">
                  {routeStops.map((stop) => (
                    <li key={stop.id}>
                      <span
                        className="route-step-dot"
                        style={{
                          background: `rgb(${temperatureColor(stop.celsius).slice(0, 3).join(',')})`
                        }}
                        aria-hidden="true"
                      />
                      <span>{stop.name}</span>
                      <span className="route-step-value">
                        {stop.celsius.toFixed(1).replace('-', '−')} °C
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <aside
                className="route-context"
                aria-labelledby="route-context-title"
              >
                <h4 id="route-context-title">
                  What this could mean for marine life
                </h4>
                <p>
                  Studies that follow warming through climate velocity find
                  that many marine species shift toward cooler water. The
                  tropics tend to lose species, while mid and high latitudes
                  tend to gain new ones. Biodiversity is redistributed more than
                  it disappears, but communities become more alike from place
                  to place.
                </p>
                <p className="route-context-limit">
                  This site measures sea-surface temperature only. It does not
                  predict where any species will go, and the start or end of a
                  route does not mark a loss or gain of species.
                </p>
                <p className="route-context-sources">
                  Sources:{' '}
                  <a
                    href="https://doi.org/10.1038/nature12976"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Burrows et al. 2014, Nature
                  </a>
                  ;{' '}
                  <a
                    href="https://doi.org/10.1038/nclimate2769"
                    target="_blank"
                    rel="noreferrer"
                  >
                    García Molinos et al. 2016, Nature Climate Change
                  </a>
                </p>
              </aside>
            </section>
          )}
          <details className="temperature-history">
            <summary>
              Annual values, {firstYear}–{rangeEnd}
            </summary>
            <div
              className="temperature-history-scroll"
              role="region"
              aria-label="Annual temperature table for the selected region"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Year</th>
                    <th scope="col">Temperature</th>
                  </tr>
                </thead>
                <tbody>
                  {series.map((row) => (
                    <tr
                      key={row.year}
                      className={row.year === year ? 'selected' : ''}
                      aria-current={row.year === year ? 'true' : undefined}
                    >
                      <td>
                        {row.year}
                        {row.method === 'forecast' ? ', forecast' : ''}
                      </td>
                      <td>{formatTemperature(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <button
            type="button"
            className="secondary-button export-button"
            onClick={downloadCsv}
          >
            Download history and forecasts (CSV)
          </button>
          <p className="source-note">
            Reconstructed data:{' '}
            <a
              href="https://www.ncei.noaa.gov/products/extended-reconstructed-sst"
              target="_blank"
              rel="noreferrer"
            >
              NOAA ERSSTv6
            </a>
            . Regions:{' '}
            <a
              href="https://www.marineregions.org/"
              target="_blank"
              rel="noreferrer"
            >
              VLIZ / IHO Sea Areas v3
            </a>
            ; Caspian outline: Natural Earth. ≈ indicates an estimate based on
            neighboring regions and latitude, not a local measurement or a
            forecast.
          </p>
        </aside>
      </main>
      <DeferredContent
        component={DeferredComparison}
        whenVisible
        label="Regional comparison loads as you scroll."
        componentProps={{ areaId, year, onYearChange: setYear }}
      />
      <footer className="site-footer">
        <span>Ocean in Motion, a prototype</span>
        <span>
          History {firstYear}–{lastYear}; experimental forecast {lastYear + 1}–
          {rangeEnd}
        </span>
        <span>{areas.length} regions</span>
      </footer>
    </div>
  );
}

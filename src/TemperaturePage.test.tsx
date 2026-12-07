import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TemperaturePage } from './TemperaturePage';
import { buildTemperatureCsv, forecastsByYear, forecastMetadata, forecastModelLabel, forecastSeries, forecastYears, timelineByYear, timelineSeries, timelineYears } from './data/temperatureForecasts';
import { recordsByYear } from './data/seaTemperatures';

describe('reviewed temperature forecasts', () => {
  it('covers all historical regions at all five future horizons with their actual provenance', () => {
    expect(forecastYears).toEqual([2026, 2027, 2028, 2029, 2030]);
    expect(forecastMetadata.records).toHaveLength(510);
    for (const year of forecastYears) {
      const records = forecastsByYear.get(year)!;
      expect(records.size).toBe(102);
      expect([...records.keys()].sort()).toEqual([...recordsByYear.get(2025)!.keys()].sort());
      for (const [area, row] of records) {
        const history = recordsByYear.get(2025)!.get(area)!;
        expect(row.forecastBasis).toBe(history.method === 'estimated' ? 'estimated-history' : 'noaa-history');
        expect(row.intervalKind).toBe(history.method === 'estimated' ? 'donor-derived-range' : 'calibrated');
        expect(row.estimatedFrom).toEqual(history.estimatedFrom ?? []);
        expect(row.method).toBe('forecast');
        expect(row.lower).toBeLessThanOrEqual(row.celsius);
        expect(row.upper).toBeGreaterThanOrEqual(row.celsius);
        if (forecastMetadata.model === 'persistence') expect(row.celsius).toBe(history.celsius);
      }
    }
    expect(forecastSeries('caspian')).toHaveLength(5);
  });

  it('shows one continuous timeline and the full history and future without mode controls', () => {
    const html = renderToStaticMarkup(<TemperaturePage />);
    expect(html).toContain('Sea-surface temperature of 102 seas and oceans, 1982–2030');
    expect(html).toContain('102 regions');
    expect(html).toContain('min="1982" max="2030"');
    expect(html).toContain('<output for="temperature-year">2025</output><span>History</span>');
    expect(html).not.toContain('aria-label="Forecast quality"');
    expect(html).not.toContain('aria-label="Temperature type"');
    expect(html).toContain('stroke-dasharray="5 4"');
    expect(html).toContain('1982</td>');
    expect(html).toContain('2030, forecast');
    expect(html).toContain('<details class="temperature-history">');
    expect(html).not.toContain('<details class="temperature-history" open');
    // The route is on by default, explained in one visible sentence.
    expect(html).toContain('Where marine life would move');
    expect(html).toMatch(/id="route-toggle"[^>]*checked/);
    expect(html).toContain(
      'Direction marine life would need to move to stay at the same temperature. Each step of the route goes to the coolest neighboring sea. Illustrative, not ocean currents.'
    );
    expect(html).toContain('Each step of the route goes to the coolest');
    expect(html).toContain('Illustrative, not ocean currents.');
    expect(html).not.toMatch(/Show paths toward cooler seas|Pause paths|paths-tooltip/);
    // Default sea: the Gulf of California, four steps to the Arctic in 2025.
    expect(html).toContain('Gulf of California');
    expect(html).toContain('Route toward cooler water, 2025');
    expect(html).toContain('<dt>Steps</dt><dd>4</dd>');
    expect(html).toContain('<dt>Ends in</dt><dd>Arctic Ocean</dd>');
    expect(html).toContain('>Forecast</text>');
    expect(html).toContain('mean 2016–2025 vs. mean 1982–1991');
    expect(html).not.toMatch(/EXPLORE|EXPERIMENTAL ATLAS|section-index/);
    expect(timelineYears).toEqual(Array.from({ length: 49 }, (_, i) => 1982+i));
    expect(timelineSeries('iho-gulf-of-oman')).toHaveLength(49);
  });

  it('identifies the future as an experiment with measured evaluation and uncertainty', () => {
    const html = renderToStaticMarkup(<TemperaturePage initialYear={2030} />);
    expect(html).toContain('min="1982" max="2030"');
    expect(html).toContain('102 regions');
    expect(html).toContain('<output for="temperature-year">2030</output><span>Forecast</span>');
    expect(html).toContain('Forecast for 2030, from NOAA history');
    expect(html).toContain('90% interval');
    expect(html).toContain(forecastModelLabel);
    expect(html).toContain('Nominal 90% interval');
    expect(html).toContain('Future coverage is not guaranteed');
    expect(html).toContain('Test 2021–2025');
    expect(html).toContain('stroke-dasharray="5 4"');
    expect(html).toContain('<polygon');
    expect(html).toContain('2030, forecast');
    expect(html).toContain('Download history and forecasts');
    expect(html).not.toContain('NOAA · 2026');
  });

  it('keeps an estimated sea selected in the future without claiming local validation', () => {
    const html = renderToStaticMarkup(<TemperaturePage initialYear={2026} initialAreaId="iho-gulf-of-oman" />);
    expect(html).toContain('Gulf of Oman');
    expect(html).toContain('Forecast for 2026, from estimated history');
    expect(html).toContain('Donor-derived range');
    expect(html).toContain('Donor-derived range: no validated local coverage.');
    expect(html).not.toContain('90% interval</span>');
    expect(html).toContain('; estimated history');
    expect(html).toContain('No validated local coverage');
    expect(html).not.toContain('Nominal 90% interval:');
    expect(html).not.toContain('Error for this region over the five test years');
    expect(timelineByYear.get(2025)!.has('iho-gulf-of-oman')).toBe(true);
    expect(timelineByYear.get(2026)!.has('iho-gulf-of-oman')).toBe(true);
  });

  it('explains one-step routes, the coolest sea and seas without neighbors', () => {
    const page = (initialAreaId: string, initialYear = 2025) =>
      renderToStaticMarkup(<TemperaturePage initialAreaId={initialAreaId} initialYear={initialYear} />);
    expect(page('med-west')).toContain('Cooler water is just one step away, in Ligurian Sea.');
    expect(page('med-west')).toContain('2.6 °C cooler');
    expect(page('arctic')).toContain('Already the coolest sea among its neighbors.');
    expect(page('caspian')).toContain('This sea has no neighboring seas on the map, so there is no route.');
    const okhotsk = page('iho-gulf-of-california', 2020);
    expect(okhotsk).toContain('<dt>Steps</dt><dd>2</dd>');
    expect(okhotsk).toContain('<dt>Ends in</dt><dd>Sea of Okhotsk</dd>');
  });

  it('offers the flow alone and thermal zones, and says which years drive the flow', () => {
    const page = (initialYear: number) =>
      renderToStaticMarkup(<TemperaturePage initialYear={initialYear} />);
    const html = page(2025);
    expect(html).toMatch(/id="flow-only"[^>]*type="checkbox"/);
    expect(html).not.toMatch(/id="flow-only"[^>]*checked/);
    expect(html).toContain('Show flow only');
    expect(html).toContain('Areas losing / receiving thermal conditions');
    expect(html).toContain('About temperature, not species.');
    expect(html).toContain('Flow from the 2001–2025 warming trend.');
    expect(html).toContain('Toward cooler water');
    expect(html).toContain('Toward warmer water');
    expect(page(2000)).toContain('The flow needs 20 years of NOAA data, so it starts in 2001.');
    expect(page(2030)).toContain('forecast years have no grid to extend it.');
  });

  it('adds published context on marine life without predicting species', () => {
    const html = renderToStaticMarkup(<TemperaturePage />);
    expect(html).toContain('What this could mean for marine life');
    expect(html).toContain('The tropics tend to lose species, while mid and high latitudes');
    expect(html).toContain('Biodiversity is redistributed more than it disappears');
    expect(html).toContain('This site measures sea-surface temperature only.');
    expect(html).toContain('the start or end of a route does not mark a loss or gain of species');
    expect(html).toContain('href="https://doi.org/10.1038/nature12976"');
    expect(html).toContain('href="https://doi.org/10.1038/nclimate2769"');
  });

  it('exports one table with origins and uncertainty kinds distinguished per row', () => {
    const lines = buildTemperatureCsv().split('\n');
    expect(lines).toHaveLength(1 + 102*49);
    expect(lines[0]).toContain('type,basis');
    expect(lines.some(line => line.startsWith('2025,"Gulf of Oman"') && line.includes(',history,estimated,'))).toBe(true);
    const derived = lines.find(line => line.startsWith('2030,"Gulf of Oman"'))!;
    expect(derived).toContain(',forecast,estimated,');
    expect(derived).toContain(`,donor-derived-range,,${forecastMetadata.model},2025,`);
    const direct = lines.find(line => line.startsWith('2030,"Caspian Sea"'))!;
    expect(direct).toContain(`,calibrated,0.9,${forecastMetadata.model},2025,`);
  });
});

import { describe, expect, it } from 'vitest';
import { availableYears, formatTemperature, recordsByYear, seaRegions, seaSeries, temperatureColor } from './seaTemperatures';

describe('annual sea surface temperature snapshot', () => {
  it('has complete annual values with observed and estimated origins identified', () => {
    expect(availableYears[0]).toBe(1982);
    expect(availableYears.at(-1)).toBe(2025);
    expect(seaRegions).toHaveLength(102);
    for (const year of availableYears) {
      let observed = 0;
      let estimated = 0;
      for (const area of seaRegions) {
        const row = recordsByYear.get(year)?.get(area.id);
        expect(row, `${year} ${area.name}`).toBeDefined();
        expect(row!.celsius).toBeGreaterThan(-5);
        expect(row!.celsius).toBeLessThan(45);
        if (row!.method === 'estimated') {
          estimated++;
          expect(row!.cells).toBe(0);
          expect(row!.estimatedFrom?.length).toBeGreaterThanOrEqual(1);
          for (const donor of row!.estimatedFrom!) {
            expect(recordsByYear.get(year)?.get(donor)?.cells).toBeGreaterThanOrEqual(2);
          }
        } else {
          observed++;
          expect(row!.cells).toBeGreaterThanOrEqual(2);
        }
      }
      expect(observed).toBe(82);
      expect(estimated).toBe(20);
    }
    expect(seaSeries('med-west').length).toBe(availableYears.length);
  });

  it('keeps temperatures beyond the legend at its ends', () => {
    expect(temperatureColor(34)).toEqual(temperatureColor(31));
    expect(temperatureColor(-5)).toEqual(temperatureColor(-2));
  });

  it('paints opaque colours that hit the scale stops and rise in lightness', () => {
    expect(temperatureColor(-2)).toEqual([0x11, 0x45, 0x8c, 255]);
    expect(temperatureColor(31)).toEqual([0xfe, 0xdf, 0x80, 255]);
    expect(temperatureColor(14.5)).toEqual([0xd8, 0x50, 0x8f, 255]);
    const luminance = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const ramp = Array.from({ length: 34 }, (_, i) => luminance(temperatureColor(i - 2)));
    ramp.slice(1).forEach((value, i) => expect(value).toBeGreaterThan(ramp[i]));
  });

  it('marks estimates and shows only their stored precision', () => {
    expect(formatTemperature({ year: 2025, areaId: 'x', celsius: 13.8, cells: 0, method: 'estimated' })).toBe('≈ 13.8 °C');
    expect(formatTemperature({ year: 2025, areaId: 'y', celsius: 20.36, cells: 12 })).toBe('20.36 °C');
  });
});

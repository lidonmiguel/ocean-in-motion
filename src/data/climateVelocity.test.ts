import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_SPEED_KM_YEAR,
  decodeSstGrid,
  sampleVelocity,
  streamlines,
  thermalZones,
  velocityField,
  velocityWindow,
  type RawSstGrid,
  type SstGrid
} from './climateVelocity';

/** A small synthetic grid: 2° cells, rows from lat0 northward, 25 years. */
function makeGrid(
  temperature: (year: number, row: number, column: number) => number,
  rows = 6,
  columns = 8,
  lat0 = -6
): SstGrid {
  const years = 25;
  const values = new Float32Array(years * rows * columns);
  for (let t = 0; t < years; t++)
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++)
        values[t * rows * columns + r * columns + c] = temperature(t, r, c);
  return { lat0, lon0: 0, rows, columns, step: 2, startYear: 2001, endYear: 2025, values };
}
const fullWindow = { start: 2001, end: 2025, held: false };
const cell = (grid: SstGrid, row: number, column: number) => row * grid.columns + column;
// 0.5 °C cooler per 2° row northward: 0.5 / 221.14 km.
const gradient = 0.5 / (2 * 110.57);

describe('climate velocity', () => {
  it('is the warming trend divided by the gradient, toward cooler water', () => {
    const grid = makeGrid((t, r) => 20 - 0.5 * r + 0.05 * t);
    const field = velocityField(grid, fullWindow);
    const middle = cell(grid, 3, 4);
    expect(field.v[middle]).toBeCloseTo(0.05 / gradient, 1); // ≈ 22 km/year north
    expect(Math.abs(field.u[middle])).toBeLessThan(1e-6);
    expect(sampleVelocity(field, 8, 0)?.cooling).toBe(false);
  });

  it('points toward warmer water where the sea cools, to keep the same temperature', () => {
    const grid = makeGrid((t, r) => 20 - 0.5 * r - 0.05 * t);
    const field = velocityField(grid, fullWindow);
    const middle = cell(grid, 3, 4);
    expect(field.v[middle]).toBeCloseTo(-0.05 / gradient, 1);
    expect(sampleVelocity(field, 8, 0)?.cooling).toBe(true);
  });

  it('caps the speed where the gradient is almost flat', () => {
    const field = velocityField(makeGrid((t, r) => 20 - 1e-5 * r + 0.05 * t), fullWindow);
    for (const value of field.v) expect(value).toBeCloseTo(MAX_SPEED_KM_YEAR, 3);
  });

  it('leaves land and ice out of the field and out of samples', () => {
    const grid = makeGrid((t, r, c) => (c === 5 ? NaN : 20 - 0.5 * r + 0.05 * t));
    const field = velocityField(grid, fullWindow);
    expect(field.u[cell(grid, 3, 5)]).toBeNaN();
    expect(sampleVelocity(field, 10, 0)).toBeNull();
    expect(sampleVelocity(field, 6, 0)).not.toBeNull();
  });

  it('uses 25 years ending at the selected year, at least 20, and holds after the grid', () => {
    expect(velocityWindow(2000, 1982, 2025)).toBeNull();
    expect(velocityWindow(2001, 1982, 2025)).toEqual({ start: 1982, end: 2001, held: false });
    expect(velocityWindow(2025, 1982, 2025)).toEqual({ start: 2001, end: 2025, held: false });
    expect(velocityWindow(2030, 1982, 2025)).toEqual({ start: 2001, end: 2025, held: true });
  });

  it('finds conditions lost where nothing flows in and received against a coast', () => {
    // Warming water flowing north into land on the top row.
    const grid = makeGrid((t, r) => (r === 7 ? NaN : 20 - 0.5 * r + 0.05 * t), 8, 8, -10);
    const zones = thermalZones(velocityField(grid, fullWindow));
    for (let c = 0; c < grid.columns; c++) {
      expect(zones[cell(grid, 0, c)], `south row, column ${c}`).toBe(-1);
      expect(zones[cell(grid, 6, c)], `coastal row, column ${c}`).toBe(1);
      expect(zones[cell(grid, 3, c)], `open water, column ${c}`).toBe(0);
      expect(zones[cell(grid, 7, c)], `land, column ${c}`).toBe(0);
    }
  });

  it('draws still lines only over water', () => {
    const grid = makeGrid((t, r, c) => (c === 5 ? NaN : 20 - 0.5 * r + 0.05 * t));
    const lines = streamlines(velocityField(grid, fullWindow), 2, 3);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.cooling).toBe(false);
  });
});

// Decoding and tracing the real grid is slower on shared CI machines.
describe('the NOAA grid', { timeout: 20_000 }, () => {
  const raw = JSON.parse(readFileSync('src/data/sstGrid.json', 'utf8')) as RawSstGrid;
  const grid = decodeSstGrid(raw);
  const size = grid.rows * grid.columns;
  const field = velocityField(grid, velocityWindow(2025, grid.startYear, grid.endYear)!);

  it('decodes 44 years of the 2° grid', () => {
    expect([grid.rows, grid.columns, grid.startYear, grid.endYear]).toEqual([89, 180, 1982, 2025]);
    const stored = new Set<number>();
    grid.values.forEach((value, index) => {
      if (!Number.isNaN(value)) stored.add(index % size);
    });
    expect(stored.size).toBe(11_074);
    let min = Infinity;
    let max = -Infinity;
    for (const value of grid.values)
      if (!Number.isNaN(value)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    expect(min).toBeGreaterThan(-2.5);
    expect(max).toBeLessThan(35);
  });

  it('mostly warms over 2001–2025, with capped and finite speeds', () => {
    let ocean = 0;
    let cooling = 0;
    for (let i = 0; i < size; i++) {
      if (Number.isNaN(field.u[i])) continue;
      ocean++;
      if (field.trend[i] < 0) cooling++;
      expect(Math.hypot(field.u[i], field.v[i])).toBeLessThanOrEqual(MAX_SPEED_KM_YEAR + 1e-3);
    }
    expect(ocean).toBe(11_074);
    expect(cooling / ocean).toBeLessThan(0.15);
  });

  it('marks a small share of the sea as losing or receiving thermal conditions', () => {
    const zones = thermalZones(field);
    const share = (kind: number) => zones.filter((zone) => zone === kind).length / 11_074;
    // Both occur, mostly beside coasts and ice edges: where the flow leaves a
    // boundary nothing enters, and where it runs into one, it builds up.
    expect(share(-1)).toBeGreaterThan(0.01);
    expect(share(-1)).toBeLessThan(0.1);
    expect(share(1)).toBeGreaterThan(0.01);
    expect(share(1)).toBeLessThan(0.1);
  });
});

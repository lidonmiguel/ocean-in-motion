/**
 * Climate velocity from the NOAA 2° grid: how fast, and in which direction, a
 * given surface temperature moves across the sea (Burrows et al. 2011, 2014).
 *
 * velocity = warming trend (°C/year) / spatial gradient (°C/km) → km/year,
 * pointing the way that keeps the same temperature: toward cooler water where
 * the sea warms, toward warmer water where it cools.
 */
import type { Position } from './routeNetwork';

export type RawSstGrid = {
  lat0: number;
  lon0: number;
  rows: number;
  columns: number;
  gridDegrees: number;
  startYear: number;
  endYear: number;
  scale: number;
  missing: number;
  cells: string;
  values: string;
};

export type SstGrid = {
  lat0: number;
  lon0: number;
  rows: number;
  columns: number;
  step: number;
  startYear: number;
  endYear: number;
  /** Annual means, year-major then row-major; NaN where a cell is incomplete. */
  values: Float32Array;
};

export type VelocityWindow = { start: number; end: number; held: boolean };

export type VelocityField = {
  lat0: number;
  lon0: number;
  rows: number;
  columns: number;
  step: number;
  window: VelocityWindow;
  /** Eastward and northward velocity, km/year; NaN on land and ice. */
  u: Float32Array;
  v: Float32Array;
  /** Smoothed warming trend, °C/year; negative where the sea cools. */
  trend: Float32Array;
};

/** Trend window: 25 years ending at the selected year, at least 20. */
export const WINDOW_YEARS = 25;
export const MIN_WINDOW_YEARS = 20;
/** Speed cap where the gradient is almost flat and the ratio explodes. */
export const MAX_SPEED_KM_YEAR = 100;
const KM_PER_DEGREE_LAT = 110.57;
const KM_PER_DEGREE_LON = 111.32;

function base64Bytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function decodeSstGrid(raw: RawSstGrid): SstGrid {
  const years = raw.endYear - raw.startYear + 1;
  const size = raw.rows * raw.columns;
  const mask = base64Bytes(raw.cells);
  const bytes = base64Bytes(raw.values);
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const values = new Float32Array(years * size).fill(NaN);
  let offset = 0;
  for (let cell = 0; cell < size; cell++) {
    if (!((mask[cell >> 3] >> (cell & 7)) & 1)) continue;
    for (let year = 0; year < years; year++, offset += 2) {
      const value = data.getInt16(offset, true);
      if (value !== raw.missing) values[year * size + cell] = value * raw.scale;
    }
  }
  return {
    lat0: raw.lat0,
    lon0: raw.lon0,
    rows: raw.rows,
    columns: raw.columns,
    step: raw.gridDegrees,
    startYear: raw.startYear,
    endYear: raw.endYear,
    values
  };
}

/**
 * The years behind the flow for a selected year. Years after the grid hold at
 * its last window; years with fewer than 20 years of history have no flow.
 */
export function velocityWindow(
  year: number,
  startYear: number,
  endYear: number
): VelocityWindow | null {
  const end = Math.min(year, endYear);
  const start = Math.max(startYear, end - WINDOW_YEARS + 1);
  if (end - start + 1 < MIN_WINDOW_YEARS) return null;
  return { start, end, held: year > endYear };
}

/** Mean of each valid cell and its valid neighbours (3×3, wrapping east-west). */
function smooth(field: Float32Array, rows: number, columns: number): Float32Array {
  const result = new Float32Array(field.length).fill(NaN);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      if (Number.isNaN(field[r * columns + c])) continue;
      let total = 0;
      let count = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const value = field[rr * columns + ((c + dc + columns) % columns)];
          if (!Number.isNaN(value)) {
            total += value;
            count++;
          }
        }
      }
      result[r * columns + c] = total / count;
    }
  return result;
}

export function velocityField(grid: SstGrid, window: VelocityWindow): VelocityField {
  const { rows, columns, step } = grid;
  const size = rows * columns;
  const length = window.end - window.start + 1;
  const trend = new Float32Array(size).fill(NaN);
  const mean = new Float32Array(size).fill(NaN);
  // A cell needs at least 80% of the window's years to have a trend.
  const needed = Math.ceil(length * 0.8);
  for (let cell = 0; cell < size; cell++) {
    let n = 0;
    let sumT = 0;
    let sumY = 0;
    for (let t = 0; t < length; t++) {
      const value = grid.values[(window.start - grid.startYear + t) * size + cell];
      if (Number.isNaN(value)) continue;
      n++;
      sumT += t;
      sumY += value;
    }
    if (n < needed) continue;
    const meanT = sumT / n;
    const meanY = sumY / n;
    let covariance = 0;
    let variance = 0;
    for (let t = 0; t < length; t++) {
      const value = grid.values[(window.start - grid.startYear + t) * size + cell];
      if (Number.isNaN(value)) continue;
      covariance += (t - meanT) * (value - meanY);
      variance += (t - meanT) ** 2;
    }
    trend[cell] = covariance / variance;
    mean[cell] = meanY;
  }
  const smoothTrend = smooth(trend, rows, columns);
  const smoothMean = smooth(mean, rows, columns);
  const u = new Float32Array(size).fill(NaN);
  const v = new Float32Array(size).fill(NaN);
  const at = (r: number, c: number) =>
    r < 0 || r >= rows ? NaN : smoothMean[r * columns + ((c + columns) % columns)];
  // Centred differences, one-sided beside land: °C per km.
  const slope = (before: number, centre: number, after: number, km: number) =>
    !Number.isNaN(before) && !Number.isNaN(after)
      ? (after - before) / (2 * km)
      : !Number.isNaN(after)
        ? (after - centre) / km
        : !Number.isNaN(before)
          ? (centre - before) / km
          : 0;
  for (let r = 0; r < rows; r++) {
    const lat = grid.lat0 + r * step;
    const dx = step * KM_PER_DEGREE_LON * Math.max(0.05, Math.cos((lat * Math.PI) / 180));
    const dy = step * KM_PER_DEGREE_LAT;
    for (let c = 0; c < columns; c++) {
      const cell = r * columns + c;
      const centre = smoothMean[cell];
      if (Number.isNaN(centre) || Number.isNaN(smoothTrend[cell])) continue;
      const gx = slope(at(r, c - 1), centre, at(r, c + 1), dx);
      const gy = slope(at(r - 1, c), centre, at(r + 1, c), dy);
      const gradient = Math.hypot(gx, gy);
      if (gradient === 0) {
        u[cell] = 0;
        v[cell] = 0;
        continue;
      }
      const speed = Math.min(MAX_SPEED_KM_YEAR, Math.abs(smoothTrend[cell]) / gradient);
      // Down the gradient when warming, up it when cooling: same temperature.
      const sign = smoothTrend[cell] >= 0 ? -1 : 1;
      u[cell] = (sign * speed * gx) / gradient;
      v[cell] = (sign * speed * gy) / gradient;
    }
  }
  return {
    lat0: grid.lat0,
    lon0: grid.lon0,
    rows,
    columns,
    step,
    window,
    u,
    v,
    trend: smoothTrend
  };
}

const wrap = (value: number, size: number) => ((value % size) + size) % size;

function cellOf(field: VelocityField, lon: number, lat: number): number {
  const r = Math.round((lat - field.lat0) / field.step);
  if (r < 0 || r >= field.rows) return -1;
  const c = wrap(Math.round((lon - field.lon0) / field.step), field.columns);
  return r * field.columns + c;
}

export type Sample = { u: number; v: number; cooling: boolean };

/**
 * Velocity at a point, interpolated from the four surrounding cells. Null over
 * land or ice: the nearest cell must have data.
 */
export function sampleVelocity(field: VelocityField, lon: number, lat: number): Sample | null {
  const nearest = cellOf(field, lon, lat);
  if (nearest < 0 || Number.isNaN(field.u[nearest])) return null;
  const y = (lat - field.lat0) / field.step;
  const x = wrap((lon - field.lon0) / field.step, field.columns);
  const r0 = Math.floor(y);
  const c0 = Math.floor(x);
  let u = 0;
  let v = 0;
  let weight = 0;
  for (const [dr, dc] of [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1]
  ]) {
    const r = r0 + dr;
    if (r < 0 || r >= field.rows) continue;
    const cell = r * field.columns + ((c0 + dc) % field.columns);
    if (Number.isNaN(field.u[cell])) continue;
    const w = (dr ? y - r0 : 1 - (y - r0)) * (dc ? x - c0 : 1 - (x - c0));
    u += w * field.u[cell];
    v += w * field.v[cell];
    weight += w;
  }
  if (weight <= 0) return null;
  return { u: u / weight, v: v / weight, cooling: field.trend[nearest] < 0 };
}

/** Move a point by a velocity (km/year) for a number of years. */
export function advance([lon, lat]: Position, sample: Sample, years: number): Position {
  const cos = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  return [
    lon + (sample.u * years) / (KM_PER_DEGREE_LON * cos),
    Math.max(-89, Math.min(89, lat + (sample.v * years) / KM_PER_DEGREE_LAT))
  ];
}

export type Streamline = { points: Position[]; cooling: boolean };

/**
 * Short static lines along the flow, one from every `spacing` degrees of open
 * water: the reduced-motion and no-WebGL view of the field.
 */
export function streamlines(field: VelocityField, spacing = 4, steps = 10): Streamline[] {
  const lines: Streamline[] = [];
  for (let lat = -76; lat <= 84; lat += spacing)
    for (let lon = -180 + spacing / 2; lon < 180; lon += spacing) {
      let point: Position = [lon, lat];
      const first = sampleVelocity(field, lon, lat);
      if (!first) continue;
      const points = [point];
      for (let i = 0; i < steps; i++) {
        const sample = sampleVelocity(field, point[0], point[1]);
        if (!sample) break;
        const speed = Math.hypot(sample.u, sample.v);
        if (speed < 0.01) break;
        // Fixed-length steps whose size grows with speed (square root).
        const km = 25 * Math.sqrt(Math.min(speed, MAX_SPEED_KM_YEAR) / MAX_SPEED_KM_YEAR) * 4;
        point = advance(point, sample, km / speed);
        points.push(point);
      }
      if (points.length > 2) lines.push({ points, cooling: first.cooling });
    }
  return lines;
}

/** -1: losing thermal conditions (source), 1: receiving them (sink), 0: neither. */
export type ThermalZones = Int8Array;
const SEEDS: [number, number][] = [
  [-0.5, -0.5],
  [-0.5, 0.5],
  [0.5, -0.5],
  [0.5, 0.5]
];

/**
 * Climate trajectories as in Burrows et al. 2014: four seeds per cell follow
 * the velocity for the length of the trend window, stopping at a coast or ice.
 * A cell loses thermal conditions when its own trajectories leave and none
 * from elsewhere enter it. A cell receives them when trajectories accumulate:
 * at least four more end in it than leave it, usually against a coast or
 * where flows from opposite sides meet.
 */
export function thermalZones(field: VelocityField): ThermalZones {
  const size = field.rows * field.columns;
  const years = field.window.end - field.window.start + 1;
  const entered = new Uint16Array(size);
  const arrived = new Uint16Array(size);
  const left = new Uint8Array(size);
  // Which trajectory last entered each cell, so each one counts a cell once.
  const seenBy = new Int32Array(size).fill(-1);
  const dt = 0.5;
  let trajectory = 0;
  for (let cell = 0; cell < size; cell++) {
    if (Number.isNaN(field.u[cell])) continue;
    const r = Math.floor(cell / field.columns);
    const c = cell % field.columns;
    for (const [dy, dx] of SEEDS) {
      trajectory++;
      let point: Position = [
        field.lon0 + (c + dx * 0.5) * field.step,
        field.lat0 + (r + dy * 0.5) * field.step
      ];
      for (let t = 0; t < years; t += dt) {
        const sample = sampleVelocity(field, point[0], point[1]);
        if (!sample) break;
        const next = advance(point, sample, dt);
        const nextCell = cellOf(field, next[0], next[1]);
        // A coast or ice edge ends the trajectory where it stands.
        if (nextCell < 0 || Number.isNaN(field.u[nextCell])) break;
        point = next;
        if (nextCell !== cell && seenBy[nextCell] !== trajectory) {
          seenBy[nextCell] = trajectory;
          entered[nextCell]++;
        }
      }
      const end = cellOf(field, point[0], point[1]);
      if (end !== cell) {
        left[cell]++;
        arrived[end]++;
      }
    }
  }
  const zones = new Int8Array(size);
  for (let cell = 0; cell < size; cell++) {
    if (Number.isNaN(field.u[cell])) continue;
    if (entered[cell] === 0 && left[cell] > 0) zones[cell] = -1;
    else if (arrived[cell] - left[cell] >= SEEDS.length) zones[cell] = 1;
  }
  return zones;
}

/** Corners of a grid cell, for drawing zones. */
export function cellBounds(field: VelocityField, cell: number): [Position, Position] {
  const r = Math.floor(cell / field.columns);
  const c = cell % field.columns;
  const lat = field.lat0 + r * field.step;
  const lon = wrapLon(field.lon0 + c * field.step);
  const half = field.step / 2;
  return [
    [lon - half, Math.max(-89, lat - half)],
    [lon + half, Math.min(89, lat + half)]
  ];
}

export const wrapLon = (lon: number) => wrap(lon + 180, 360) - 180;

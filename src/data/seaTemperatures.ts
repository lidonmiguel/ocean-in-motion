import regions from 'virtual:sea-region-catalog';
import temperatures from './seaTemperatures.json';
import caspianTemperatures from './caspianTemperatures.json';

export type SeaFeature = {
  type: 'Feature';
  properties: { id: string; name: string };
  geometry:
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] };
};
export type TemperatureRecord = {
  year: number;
  areaId: string;
  celsius: number;
  cells: number;
  method?: 'estimated' | 'forecast';
  estimatedFrom?: string[];
  lower?: number;
  upper?: number;
  horizon?: number;
  forecastBasis?: 'noaa-history' | 'estimated-history';
  intervalKind?: 'calibrated' | 'donor-derived-range';
};

export const seaRegions = regions;
export const temperatureMetadata = {
  ...temperatures,
  records: [
    ...temperatures.records,
    ...caspianTemperatures.records
  ] as TemperatureRecord[]
};
const temperatureRows = temperatureMetadata.records;
export const availableYears = Array.from(
  new Set(temperatureRows.map((row) => row.year))
).sort((a, b) => a - b);
export const recordsByYear = new Map<number, Map<string, TemperatureRecord>>(
  availableYears.map((year) => [
    year,
    new Map(
      temperatureRows
        .filter((row) => row.year === year)
        .map((row) => [row.areaId, row])
    )
  ])
);

export function seaSeries(areaId: string): TemperatureRecord[] {
  return temperatureRows.filter((row) => row.areaId === areaId);
}

export function formatTemperature(row: TemperatureRecord): string {
  if (row.method === 'forecast') return `↗ ${row.celsius.toFixed(1)} °C`;
  return `${row.method === 'estimated' ? '≈ ' : ''}${row.celsius.toFixed(row.method === 'estimated' ? 1 : 2)} °C`;
}

// Continuous cold-to-warm scale. Seven stops with steadily rising OKLab
// lightness (0.40 → 0.91), deliberately avoiding green so no sea reads as land.
// The domain is fixed for every year, so one colour always means one temperature.
export const TEMPERATURE_SCALE = {
  min: -2,
  max: 31,
  stops: [
    '#11458c',
    '#5346a7',
    '#994ab0',
    '#d8508f',
    '#f87962',
    '#fbae68',
    '#fedf80'
  ]
} as const;

type Lab = [number, number, number];
const toLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const toGamma = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

function hexToOklab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((i) =>
    toLinear(parseInt(hex.slice(i, i + 2), 16) / 255)
  );
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}

function oklabToRgb([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ].map((v) =>
    Math.round(Math.min(1, Math.max(0, toGamma(Math.max(0, v)))) * 255)
  ) as [number, number, number];
}

const scaleLab = TEMPERATURE_SCALE.stops.map(hexToOklab);

/** Position of a temperature along the legend, from 0 to 1 (clamped). */
export function temperatureScalePosition(value: number): number {
  const { min, max } = TEMPERATURE_SCALE;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/** Opaque RGBA colour for a temperature, interpolated in OKLab. */
export function temperatureColor(
  value: number
): [number, number, number, number] {
  const position = temperatureScalePosition(value) * (scaleLab.length - 1);
  const index = Math.min(scaleLab.length - 2, Math.floor(position));
  const ratio = position - index;
  const [from, to] = [scaleLab[index], scaleLab[index + 1]];
  const mixed = from.map((v, i) => v + (to[i] - v) * ratio) as Lab;
  return [...oklabToRgb(mixed), 255];
}

/** CSS gradient matching temperatureColor, for legends. */
export const temperatureGradient = `linear-gradient(in oklab 90deg, ${TEMPERATURE_SCALE.stops
  .map((hex, i, all) => `${hex} ${((100 * i) / (all.length - 1)).toFixed(2)}%`)
  .join(', ')})`;

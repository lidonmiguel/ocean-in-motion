// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapGeometry } from './data/mapAssets';
import { buildPolygonMesh, emptyPolygonMesh } from './data/polygonMesh';
import type { SstGrid } from './data/climateVelocity';
import { SeaTemperatureMap } from './SeaTemperatureMap';
import { readFileSync } from 'node:fs';

const appStyles = readFileSync('src/styles.css', 'utf8');
const mapLibreStyles = readFileSync(
  'node_modules/maplibre-gl/dist/maplibre-gl.css',
  'utf8'
);

const { geometryLoader, networkLoader, gridLoader } = vi.hoisted(() => ({
  geometryLoader: vi.fn(),
  networkLoader: vi.fn(),
  gridLoader: vi.fn()
}));
vi.mock('./data/mapAssets', () => ({
  loadMapGeometry: geometryLoader,
  loadTemperatureNetwork: networkLoader,
  loadSstGrid: gridLoader
}));
vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  Map: class {
    constructor({ container }: { container: HTMLElement }) {
      container.classList.add('maplibregl-map');
      throw new Error('No WebGL in test');
    }
  }
}));
vi.mock('@deck.gl/layers', () => ({
  GeoJsonLayer: class {},
  SolidPolygonLayer: class {},
  PathLayer: class {},
  TextLayer: class {}
}));
vi.mock('@deck.gl/maplibre', () => ({ MapLibreOverlay: class {} }));

const seaAreas: MapGeometry['seaAreas'] = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 'black', name: 'Black Sea' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [30, 40],
            [35, 40],
            [35, 45],
            [30, 40]
          ]
        ]
      }
    }
  ]
};
const geometry: MapGeometry = {
  seaAreas,
  seaMesh: buildPolygonMesh(seaAreas),
  land: emptyPolygonMesh
};
const route = [
  { id: 'black', name: 'Black Sea', celsius: 16.55 },
  { id: 'iho-sea-of-azov', name: 'Sea of Azov', celsius: 14.5 }
];
/** A global grid warming 0.03 °C a year, cooler toward the poles. */
function syntheticGrid(): SstGrid {
  const rows = 89;
  const columns = 180;
  const years = 25;
  const values = new Float32Array(years * rows * columns);
  for (let t = 0; t < years; t++)
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++)
        values[(t * rows + r) * columns + c] = 30 - 0.3 * Math.abs(-88 + 2 * r) + 0.03 * t;
  return { lat0: -88, lon0: 0, rows, columns, step: 2, startYear: 2001, endYear: 2025, values };
}
const props = {
  year: 2025,
  selectedAreaId: 'black',
  onSelectArea: vi.fn(),
  worldViewKey: 0
};

beforeEach(() => {
  geometryLoader.mockReset().mockResolvedValue(geometry);
  networkLoader.mockReset().mockResolvedValue({ nodes: [], links: [] });
  gridLoader.mockReset().mockResolvedValue(syntheticGrid());
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }));
});
afterEach(() => {
  cleanup();
  document.head.querySelectorAll('style').forEach((style) => style.remove());
  vi.unstubAllGlobals();
});

describe('asynchronous map data', () => {
  it.each([
    ['MapLibre CSS arrives last', [appStyles, mapLibreStyles]],
    ['application CSS arrives last', [mapLibreStyles, appStyles]]
  ] as const)('fills its wrapper when %s', async (_order, styles) => {
    for (const css of styles) {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.append(style);
    }
    render(<SeaTemperatureMap {...props} />);
    await screen.findByRole('img', {
      name: 'Map of surface temperatures by region in 2025'
    });
    const canvas = document.querySelector('.map-canvas')!;
    expect(canvas.classList.contains('maplibregl-map')).toBe(true);
    expect(getComputedStyle(canvas).position).toBe('absolute');
    expect(getComputedStyle(canvas).inset).toBe('0');
    expect(getComputedStyle(canvas.parentElement!).position).toBe('absolute');
  });

  it('keeps the SVG fallback selectable without requesting a hidden route', async () => {
    render(<SeaTemperatureMap {...props} showRoute={false} />);
    await screen.findByRole('img', {
      name: 'Map of surface temperatures by region in 2025'
    });
    expect(networkLoader).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/Black Sea:/).parentElement!);
    expect(props.onSelectArea).toHaveBeenCalledWith('black');
  });

  it('draws the selected route with numbered stops over the fallback map', async () => {
    networkLoader.mockResolvedValue({
      nodes: [],
      links: [
        {
          from: 'black:0',
          to: 'iho-sea-of-azov:0',
          proximityKm: 1,
          path: [
            [31, 43],
            [35, 45.5]
          ]
        }
      ]
    });
    render(<SeaTemperatureMap {...props} route={route} showRoute />);
    expect(await screen.findByText('1. Black Sea, 16.6 °C')).toBeDefined();
    expect(screen.getByText('2. Sea of Azov, 14.5 °C')).toBeDefined();
    expect(document.querySelectorAll('.route-line')).toHaveLength(1);
  });

  it('keeps the temperature map available if routes fail and retries on request', async () => {
    networkLoader.mockRejectedValueOnce(new Error('Network unavailable'));
    render(<SeaTemperatureMap {...props} route={route} showRoute />);
    const retry = await screen.findByRole('button', { name: 'Retry route' });
    expect(
      screen.getByRole('img', {
        name: 'Map of surface temperatures by region in 2025'
      })
    ).toBeDefined();
    fireEvent.click(retry);
    await waitFor(() => expect(networkLoader).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Retry route' })).toBeNull()
    );
  });

  it('draws the flow as still lines over the fallback map, without loading it when off', async () => {
    const { unmount } = render(<SeaTemperatureMap {...props} flow="off" />);
    await screen.findByRole('img', { name: 'Map of surface temperatures by region in 2025' });
    expect(gridLoader).not.toHaveBeenCalled();
    unmount();
    render(<SeaTemperatureMap {...props} flow="dim" />);
    await waitFor(() =>
      expect(document.querySelector('.static-flow-warming')?.getAttribute('d')).toMatch(/^M/)
    );
    expect(document.querySelector('.static-flow')!.classList.contains('flow-dimmed')).toBe(true);
    // Warming everywhere: nothing points toward warmer water.
    expect(document.querySelector('.static-flow-cooling')!.getAttribute('d')).toBe('');
  });

  it('shows the flow alone over dimmed seas and without the route', async () => {
    networkLoader.mockResolvedValue({
      nodes: [],
      links: [{ from: 'black:0', to: 'iho-sea-of-azov:0', proximityKm: 1, path: [[31, 43], [35, 45.5]] }]
    });
    render(<SeaTemperatureMap {...props} route={route} showRoute flow="full" />);
    await waitFor(() => expect(document.querySelector('.static-flow')).not.toBeNull());
    expect(document.querySelector('.static-flow')!.classList.contains('flow-dimmed')).toBe(false);
    expect(document.querySelector('.route-line')).toBeNull();
    const sea = screen.getByText(/Black Sea:/).parentElement!;
    expect(sea.getAttribute('fill')).toMatch(/^rgb\((2[4-9]|[34]\d|50),/);
  });

  it('marks areas losing and receiving thermal conditions on request', async () => {
    render(<SeaTemperatureMap {...props} flow="dim" showZones />);
    // Trajectories for a whole synthetic globe: allow slow CI machines.
    await waitFor(
      () => expect(document.querySelector('.zone-receiving')?.getAttribute('d')).toMatch(/^M/),
      { timeout: 10_000 }
    );
    expect(document.querySelector('.zone-losing')?.getAttribute('fill')).toMatch(/^url\(#/);
  }, 15_000);

  it('keeps the temperature map if the flow fails and retries on request', async () => {
    gridLoader.mockRejectedValueOnce(new Error('Network unavailable'));
    render(<SeaTemperatureMap {...props} flow="dim" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry flow' }));
    await waitFor(() => expect(gridLoader).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(document.querySelector('.static-flow')).not.toBeNull());
  });

  it('offers retry after a geometry failure and recovers the map', async () => {
    geometryLoader.mockRejectedValueOnce(new Error('Network unavailable'));
    render(<SeaTemperatureMap {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry map' }));
    await screen.findByRole('img', {
      name: 'Map of surface temperatures by region in 2025'
    });
    expect(geometryLoader).toHaveBeenCalledTimes(2);
  });
});

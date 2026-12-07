import areasUrl from './seaAreas.geojson?url';
import caspianUrl from './caspian.geojson?url';
import landUrl from './temperatureLand.geojson?url';
import routesUrl from './temperatureRoutes.json?url';
import sstGridUrl from './sstGrid.json?url';
import { decodeSstGrid, type RawSstGrid, type SstGrid } from './climateVelocity';
import {
  buildPolygonMesh,
  type PolygonCollection,
  type PolygonMesh
} from './polygonMesh';
import type { MeshRequest } from './polygonMesh.worker';
import type { SeaFeature } from './seaTemperatures';
import {
  prepareTemperatureNetwork,
  type CoolingNetwork
} from './routeNetwork';

export type MapGeometry = {
  seaAreas: { type: 'FeatureCollection'; features: SeaFeature[] };
  /** The seas above, triangulated off the main thread, in the same order. */
  seaMesh: PolygonMesh;
  /** Land, triangulated off the main thread. */
  land: PolygonMesh;
};

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`Could not load map data (${response.status})`);
  return response.json() as Promise<T>;
}

/**
 * Triangulates polygons in a worker, fetching them first when given a URL.
 * Without workers (tests, very old browsers) the same work runs here instead.
 */
function meshInWorker(request: MeshRequest): Promise<PolygonMesh> {
  if (typeof Worker === 'undefined')
    return 'url' in request
      ? fetchJson<PolygonCollection>(request.url).then(buildPolygonMesh)
      : Promise.resolve(buildPolygonMesh(request.collection));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./polygonMesh.worker.ts', import.meta.url), {
      type: 'module'
    });
    worker.onmessage = ({ data }: MessageEvent<{ mesh?: PolygonMesh; error?: string }>) => {
      worker.terminate();
      if (data.mesh) resolve(data.mesh);
      else reject(new Error(data.error ?? 'Could not load map data'));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'Could not load map data'));
    };
    worker.postMessage(
      'url' in request ? { url: new URL(request.url, location.href).href } : request
    );
  });
}

let geometryPromise: Promise<MapGeometry> | undefined;
let networkPromise: Promise<CoolingNetwork> | undefined;
let gridPromise: Promise<SstGrid> | undefined;

export function loadMapGeometry(): Promise<MapGeometry> {
  return (geometryPromise ??= Promise.all([
    Promise.all([
      fetchJson<MapGeometry['seaAreas']>(areasUrl),
      fetchJson<SeaFeature>(caspianUrl)
    ]).then(async ([areas, caspian]) => {
      const seaAreas = { ...areas, features: [...areas.features, caspian] };
      return { seaAreas, seaMesh: await meshInWorker({ collection: seaAreas }) };
    }),
    meshInWorker({ url: landUrl })
  ])
    .then(([seas, land]) => ({ ...seas, land }))
    .catch((error) => {
      geometryPromise = undefined;
      throw error;
    }));
}

export function loadTemperatureNetwork(): Promise<CoolingNetwork> {
  return (networkPromise ??= fetchJson<CoolingNetwork>(routesUrl)
    .then(prepareTemperatureNetwork)
    .catch((error) => {
      networkPromise = undefined;
      throw error;
    }));
}

/** NOAA annual means per 2° cell, for the climate-velocity flow. */
export function loadSstGrid(): Promise<SstGrid> {
  return (gridPromise ??= fetchJson<RawSstGrid>(sstGridUrl)
    .then(decodeSstGrid)
    .catch((error) => {
      gridPromise = undefined;
      throw error;
    }));
}

// Loads and triangulates polygons off the main thread, so the page stays
// responsive while the map is prepared. Takes a URL to fetch, or a parsed
// collection.
import {
  buildPolygonMesh,
  meshBuffers,
  type PolygonCollection
} from './polygonMesh';

export type MeshRequest = { url: string } | { collection: PolygonCollection };

self.onmessage = async ({ data }: MessageEvent<MeshRequest>) => {
  try {
    let collection: PolygonCollection;
    if ('url' in data) {
      const response = await fetch(data.url);
      if (!response.ok)
        throw new Error(`Could not load map data (${response.status})`);
      collection = (await response.json()) as PolygonCollection;
    } else collection = data.collection;
    const mesh = buildPolygonMesh(collection);
    postMessage({ mesh }, { transfer: meshBuffers(mesh) });
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};

import earcut from 'earcut';

/** Polygon features as GeoJSON, like the land and sea files. */
export type PolygonCollection = {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown };
  }[];
};

/**
 * Polygons as flat arrays, triangulated before drawing. Triangulating the
 * 200,000 coastline and sea vertices takes over a second on a phone, so it
 * runs in a worker and the map receives ready triangles.
 */
export type PolygonMesh = {
  /** Longitude, latitude pairs for every ring vertex. */
  positions: Float64Array;
  /** First vertex of each polygon, then the total vertex count. */
  polygonStarts: Uint32Array;
  /** The feature each polygon belongs to, by position in the collection. */
  polygonFeatures: Uint32Array;
  /** First vertex of each ring, then the total vertex count. */
  ringStarts: Uint32Array;
  /** The feature each ring belongs to, by position in the collection. */
  ringFeatures: Uint32Array;
  /** Triangles, as indices into the vertices of `positions`. */
  indices: Uint32Array;
};

export const emptyPolygonMesh: PolygonMesh = {
  positions: new Float64Array(0),
  polygonStarts: new Uint32Array([0]),
  polygonFeatures: new Uint32Array(0),
  ringStarts: new Uint32Array([0]),
  ringFeatures: new Uint32Array(0),
  indices: new Uint32Array(0)
};

// Mercator is undefined at the poles; Antarctica's land stops short of them.
const MAX_LATITUDE = 89;

/**
 * Triangulates in Web Mercator, the projection the map draws in, so the
 * triangles cover exactly the shapes on screen.
 */
export function mercator(lon: number, lat: number): [number, number] {
  const clamped = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
  return [
    (lon * Math.PI) / 180,
    Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360))
  ];
}

export function buildPolygonMesh(collection: PolygonCollection): PolygonMesh {
  const positions: number[] = [];
  const polygonStarts: number[] = [];
  const polygonFeatures: number[] = [];
  const ringStarts: number[] = [];
  const ringFeatures: number[] = [];
  const indices: number[] = [];
  collection.features.forEach(({ geometry }, feature) => {
    const polygons =
      geometry.type === 'Polygon'
        ? [geometry.coordinates as number[][][]]
        : (geometry.coordinates as number[][][][]);
    for (const polygon of polygons) {
      const start = positions.length / 2;
      polygonStarts.push(start);
      polygonFeatures.push(feature);
      const projected: number[] = [];
      const holes: number[] = [];
      polygon.forEach((ring, index) => {
        if (index > 0) holes.push(projected.length / 2);
        ringStarts.push(positions.length / 2);
        ringFeatures.push(feature);
        for (const [lon, lat] of ring) {
          positions.push(lon, lat);
          projected.push(...mercator(lon, lat));
        }
      });
      for (const vertex of earcut(projected, holes, 2)) indices.push(start + vertex);
    }
  });
  const total = positions.length / 2;
  return {
    positions: Float64Array.from(positions),
    polygonStarts: Uint32Array.from([...polygonStarts, total]),
    polygonFeatures: Uint32Array.from(polygonFeatures),
    ringStarts: Uint32Array.from([...ringStarts, total]),
    ringFeatures: Uint32Array.from(ringFeatures),
    indices: Uint32Array.from(indices)
  };
}

/** The mesh's typed arrays, to hand to another thread without copying. */
export function meshBuffers(mesh: PolygonMesh): ArrayBuffer[] {
  return [
    mesh.positions,
    mesh.polygonStarts,
    mesh.polygonFeatures,
    mesh.ringStarts,
    mesh.ringFeatures,
    mesh.indices
  ].map((array) => array.buffer as ArrayBuffer);
}

/** Every ring of the mesh, as longitude, latitude pairs. */
export function meshRings(mesh: PolygonMesh): [number, number][][] {
  const rings: [number, number][][] = [];
  for (let r = 0; r + 1 < mesh.ringStarts.length; r++) {
    const ring: [number, number][] = [];
    for (let v = mesh.ringStarts[r]; v < mesh.ringStarts[r + 1]; v++)
      ring.push([mesh.positions[2 * v], mesh.positions[2 * v + 1]]);
    rings.push(ring);
  }
  return rings;
}

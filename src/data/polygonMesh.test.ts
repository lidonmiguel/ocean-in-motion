import { describe, expect, it } from 'vitest';
import landRaw from './temperatureLand.geojson?raw';
import {
  buildPolygonMesh,
  meshRings,
  mercator,
  type PolygonCollection,
  type PolygonMesh
} from './polygonMesh';

const square = (x: number, y: number, size: number) => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y]
];

/** Area of the triangles and of the rings, in the given projection. */
function areas(mesh: PolygonMesh, project = (lon: number, lat: number) => [lon, lat]) {
  const p = new Float64Array(mesh.positions.length);
  for (let i = 0; i < p.length; i += 2)
    p.set(project(mesh.positions[i], mesh.positions[i + 1]), i);
  let triangles = 0;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    triangles += Math.abs(
      (p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) -
        (p[2 * c] - p[2 * a]) * (p[2 * b + 1] - p[2 * a + 1])
    ) / 2;
  }
  let rings = 0;
  const starts = new Set(mesh.polygonStarts);
  for (let r = 0; r + 1 < mesh.ringStarts.length; r++) {
    let twice = 0;
    for (let v = mesh.ringStarts[r]; v + 1 < mesh.ringStarts[r + 1]; v++)
      twice += p[2 * v] * p[2 * v + 3] - p[2 * v + 2] * p[2 * v + 1];
    // Outer rings add area; holes take it away.
    rings += (starts.has(mesh.ringStarts[r]) ? 1 : -1) * Math.abs(twice / 2);
  }
  return { triangles, rings };
}

describe('polygon mesh', () => {
  it('flattens polygons and triangulates around holes', () => {
    const land: PolygonCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [square(0, 0, 10), square(4, 4, 2)] } },
        { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [[square(20, 0, 5)], [square(30, 0, 5)]] } }
      ]
    };
    const mesh = buildPolygonMesh(land);
    expect([...mesh.polygonStarts]).toEqual([0, 10, 15, 20]);
    expect([...mesh.polygonFeatures]).toEqual([0, 1, 1]);
    expect([...mesh.ringFeatures]).toEqual([0, 0, 1, 1]);
    expect([...mesh.ringStarts]).toEqual([0, 5, 10, 15, 20]);
    expect(meshRings(mesh)[1]).toEqual(square(4, 4, 2));
    const { triangles, rings } = areas(mesh);
    expect(rings).toBe(100 - 4 + 25 + 25);
    expect(triangles).toBeCloseTo(rings, 6);
  });

  it('covers the real land exactly, with every index in range', () => {
    const mesh = buildPolygonMesh(JSON.parse(landRaw) as PolygonCollection);
    const vertices = mesh.positions.length / 2;
    expect(mesh.polygonStarts.length - 1).toBe(4092);
    expect(mesh.indices.length % 3).toBe(0);
    expect(mesh.indices.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(vertices);
    // Triangulated in Mercator, the projection the map draws in.
    const { triangles, rings } = areas(mesh, mercator);
    expect(Math.abs(triangles - rings) / rings).toBeLessThan(1e-9);
  });
});

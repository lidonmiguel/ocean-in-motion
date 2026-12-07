// Water geometry between touching seas, prepared offline by
// python/ocean_pipeline/temperature_routes.py. Paths may run past ±180° so a
// leg stays continuous; draw code normalises and splits them at the seam.
export type Position = [number, number];
export type CoolingNode = {
  id: string;
  areaId: string;
  position: Position;
};
export type CoolingNetwork = {
  nodes: CoolingNode[];
  links: { from: string; to: string; proximityKm: number; path: Position[] }[];
};
// Reconstruct dense render vertices from the compact offline control points.
// Raw import prevents TypeScript from inferring a giant tuple type for geometry.
function renderPath(path: Position[]): Position[] {
  const result: Position[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    const pieces = Math.max(
      1,
      Math.ceil(
        Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / 0.2 - 1e-9
      )
    );
    for (let j = 1; j <= pieces; j++)
      result.push([
        Math.round((a[0] + ((b[0] - a[0]) * j) / pieces) * 1e5) / 1e5,
        Math.round((a[1] + ((b[1] - a[1]) * j) / pieces) * 1e5) / 1e5
      ]);
  }
  return result;
}
export function prepareTemperatureNetwork(
  compact: CoolingNetwork
): CoolingNetwork {
  return {
    nodes: compact.nodes,
    links: compact.links.map((l) => ({ ...l, path: renderPath(l.path) }))
  };
}

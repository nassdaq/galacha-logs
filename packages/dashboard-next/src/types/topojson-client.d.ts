declare module "topojson-client" {
  export function feature(topology: unknown, object: unknown): { type: string; features: Array<{ id: string; type: string; geometry: { type: string; coordinates: unknown } }> };
}

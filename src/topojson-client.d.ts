declare module "topojson-client" {
  export function feature(
    topology: unknown,
    object: unknown,
  ): { features: { id?: string | number; geometry: object | null }[] };
}

declare module "topojson-client" {
  export function feature(
    topology: unknown,
    object: unknown,
  ): { features: { id?: string | number; geometry: object | null }[] };
  export function mesh(
    topology: unknown,
    object: unknown,
    filter?: (a: { id?: string | number } | null, b: { id?: string | number } | null) => boolean,
  ): object;
}

declare module "d3-geo" {
  export interface GeoProjection {
    (coordinates: [number, number]): [number, number] | null;
    fitExtent(extent: [[number, number], [number, number]], object: unknown): this;
  }

  export function geoAlbers(): GeoProjection;

  export function geoPath(projection: GeoProjection): (object: unknown) => string | null;
}

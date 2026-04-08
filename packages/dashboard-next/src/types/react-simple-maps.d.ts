declare module "react-simple-maps" {
  import { ComponentType, CSSProperties, ReactNode } from "react";

  interface ProjectionConfig {
    rotate?: [number, number, number];
    center?: [number, number];
    scale?: number;
  }

  interface ComposableMapProps {
    projection?: string;
    projectionConfig?: ProjectionConfig;
    width?: number;
    height?: number;
    style?: CSSProperties;
    children?: ReactNode;
  }

  interface GeographiesProps {
    geography: string | object;
    children: (data: { geographies: Array<{ rsmKey: string; properties: Record<string, string> }> }) => ReactNode;
    parseGeographies?: (features: unknown[]) => unknown[];
  }

  interface GeoStyleMap {
    default?: CSSProperties;
    hover?: CSSProperties;
    pressed?: CSSProperties;
  }

  interface GeographyProps {
    geography: unknown;
    fill?: string;
    fillOpacity?: number;
    stroke?: string;
    strokeWidth?: number;
    strokeOpacity?: number;
    style?: GeoStyleMap;
    className?: string;
    onMouseEnter?: (e: React.MouseEvent) => void;
    onMouseLeave?: (e: React.MouseEvent) => void;
    onClick?: (e: React.MouseEvent) => void;
  }

  interface MarkerProps {
    coordinates: [number, number];
    children?: ReactNode;
    style?: GeoStyleMap;
    className?: string;
  }

  interface GraticuleProps {
    stroke?: string;
    strokeWidth?: number;
    strokeOpacity?: number;
    fill?: string;
    step?: [number, number];
  }

  export const ComposableMap: ComponentType<ComposableMapProps>;
  export const Geographies: ComponentType<GeographiesProps>;
  export const Geography: ComponentType<GeographyProps>;
  export const Marker: ComponentType<MarkerProps>;
  export const Graticule: ComponentType<GraticuleProps>;
  export const ZoomableGroup: ComponentType<{ center?: [number, number]; zoom?: number; children?: ReactNode }>;
  export const Sphere: ComponentType<{ fill?: string; stroke?: string; strokeWidth?: number }>;
  export const Line: ComponentType<{ from: [number, number]; to: [number, number]; stroke?: string; strokeWidth?: number }>;
  export const Annotation: ComponentType<{ subject: [number, number]; dx?: number; dy?: number; children?: ReactNode }>;
}

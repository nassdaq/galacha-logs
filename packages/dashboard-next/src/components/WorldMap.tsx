"use client";

import { useEffect, useMemo, useState } from "react";
// eslint-disable-next-line @typescript-eslint/no-require-imports
import { feature } from "topojson-client";

const GEO_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";

/* Country centroid coordinates [lng, lat] for marker placement */
const CENTROIDS: Record<string, [number, number]> = {
  AF: [65, 33], AL: [20, 41], DZ: [3, 28], AO: [18.5, -12.5], AR: [-64, -34],
  AM: [45, 40], AU: [134, -25], AT: [14, 47.5], AZ: [50, 40.5], BS: [-76, 24],
  BH: [50.5, 26], BD: [90, 24], BY: [28, 53], BE: [4.3, 50.8], BZ: [-88.7, 17.2],
  BJ: [2.3, 9.3], BT: [90.5, 27.5], BO: [-65, -17], BA: [18, 44], BW: [24, -22],
  BR: [-55, -10], BN: [115, 4.5], BG: [25.5, 43], BF: [-1.5, 13], BI: [30, -3.5],
  KH: [105, 12.5], CM: [12.5, 6], CA: [-106, 56], CF: [21, 7], TD: [19, 15],
  CL: [-71, -30], CN: [105, 35], CO: [-72, 4], CD: [24, -3], CG: [15.5, -1],
  CR: [-84, 10], CI: [-5.5, 7.5], HR: [16, 45], CU: [-80, 22], CY: [33, 35],
  CZ: [15.5, 49.8], DK: [10, 56], DJ: [43, 11.5], DO: [-70.2, 19], EC: [-77.5, -2],
  EG: [30, 27], SV: [-88.9, 13.8], GQ: [10.5, 1.5], ER: [39.8, 15.3], EE: [25.5, 59],
  SZ: [31.5, -26.5], ET: [39.5, 8], FI: [26, 64], FR: [2, 46], GA: [11.6, -0.8],
  GM: [-15.4, 13.5], GE: [43.5, 42], DE: [10, 51], GH: [-1.2, 8], GR: [22, 39],
  GT: [-90.3, 15.5], GN: [-10, 11], GW: [-15, 12], GY: [-59, 5], HT: [-72.3, 19],
  HN: [-86.5, 15], HU: [19.5, 47], IS: [-18, 65], IN: [79, 22], ID: [120, -5],
  IR: [53, 32], IQ: [44, 33], IE: [-8, 53], IL: [35, 31.5], IT: [12.5, 42],
  JM: [-77.3, 18.1], JP: [138, 36], JO: [36.5, 31], KZ: [67, 48], KE: [38, 1],
  KW: [47.8, 29.5], KG: [75, 41], LA: [105, 18], LV: [25, 57], LB: [35.9, 33.9],
  LS: [28.5, -29.5], LR: [-9.5, 6.5], LY: [17, 27], LT: [24, 56], LU: [6.1, 49.8],
  MG: [47, -20], MW: [34, -13.5], MY: [109, 4.2], ML: [-4, 17], MR: [-10.5, 20],
  MX: [-102, 23], MD: [29, 47], MN: [105, 46], ME: [19.3, 42.5], MA: [-5, 32],
  MZ: [35, -18.3], MM: [98, 22], NA: [17, -22], NP: [84, 28], NL: [5.3, 52.2],
  NZ: [174, -41], NI: [-85.2, 12.9], NE: [8, 17.6], NG: [8.7, 9.1], KP: [127, 40],
  MK: [22, 41.5], NO: [10, 62], OM: [57, 21], PK: [69, 30], PA: [-80, 9],
  PY: [-58, -23], PE: [-76, -10], PH: [122, 13], PL: [20, 52], PT: [-8, 39.5],
  QA: [51.2, 25.3], RO: [25, 46], RU: [100, 60], RW: [29.9, -2], SA: [45, 24],
  SN: [-14.5, 14.5], RS: [21, 44], SL: [-11.8, 8.5], SG: [103.8, 1.35], SK: [19.7, 48.7],
  SI: [15, 46.2], SO: [46, 5], ZA: [24, -29], KR: [128, 37], SS: [30.5, 7],
  ES: [-4, 40], LK: [80.8, 7.9], SD: [30, 16], SR: [-56, 4], SE: [15, 62],
  CH: [8.2, 46.8], SY: [38, 35], TW: [121, 23.7], TJ: [71, 39], TZ: [35, -6.3],
  TH: [101, 15.9], TG: [1.2, 8.6], TT: [-61.3, 10.5], TN: [9, 34], TR: [35.2, 39],
  TM: [60, 40], UG: [32, 1], UA: [32, 49], AE: [54, 24], GB: [-2, 54],
  US: [-98, 39], UY: [-56, -33], UZ: [64, 41], VE: [-66, 8], VN: [108, 16],
  YE: [48, 15.5], ZM: [28, -15], ZW: [29.8, -19],
};

const W = 960, H = 500;

/* Natural Earth projection (looks more realistic than equirectangular) */
function naturalEarth(lng: number, lat: number): [number, number] {
  const toRad = Math.PI / 180;
  const lambda = lng * toRad;
  const phi = lat * toRad;
  const phi2 = phi * phi;
  const phi4 = phi2 * phi2;
  const phi6 = phi2 * phi4;

  const x = lambda * (0.8707 - 0.131979 * phi2 + phi6 * (-0.013791 + phi2 * 0.003971));
  const y = phi * (1.007226 + phi2 * (0.015085 + phi6 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));

  const scale = 155;
  const cx = W / 2;
  const cy = H / 2;
  return [cx + x * scale, cy - y * scale];
}

/* Convert GeoJSON coordinate ring to SVG path */
function ringToPath(ring: number[][]): string {
  return ring
    .map((coord, i) => {
      const [x, y] = naturalEarth(coord[0], coord[1]);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ") + " Z";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function geoToPath(geometry: any): string {
  if (geometry.type === "Polygon") {
    return geometry.coordinates.map(ringToPath).join(" ");
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.map((poly: number[][][]) => poly.map(ringToPath).join(" ")).join(" ");
  }
  return "";
}

/* Graticule lines */
function graticuleLines(): string[] {
  const lines: string[] = [];
  // Meridians
  for (let lng = -180; lng <= 180; lng += 30) {
    const pts: string[] = [];
    for (let lat = -90; lat <= 90; lat += 2) {
      const [x, y] = naturalEarth(lng, lat);
      pts.push(`${pts.length === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    lines.push(pts.join(" "));
  }
  // Parallels
  for (let lat = -60; lat <= 80; lat += 30) {
    const pts: string[] = [];
    for (let lng = -180; lng <= 180; lng += 2) {
      const [x, y] = naturalEarth(lng, lat);
      pts.push(`${pts.length === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    lines.push(pts.join(" "));
  }
  return lines;
}

interface WorldMapProps {
  items: Array<{ country: string; country_code: string | null; city: string | null; count: number }>;
}

/* Cache fetched topology */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let geoCache: any[] | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let geoPromise: Promise<any[]> | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fetchGeo(): Promise<any[]> {
  if (geoCache) return Promise.resolve(geoCache);
  if (geoPromise) return geoPromise;
  geoPromise = fetch(GEO_URL)
    .then(r => r.json())
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .then((topo: any) => {
      const countries = feature(topo, topo.objects.countries);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      geoCache = (countries as any).features;
      return geoCache!;
    });
  return geoPromise;
}

export function WorldMap({ items }: WorldMapProps) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [countries, setCountries] = useState<any[]>(geoCache || []);

  useEffect(() => {
    if (geoCache) { setCountries(geoCache); return; }
    fetchGeo().then(setCountries);
  }, []);

  const gratLines = useMemo(() => graticuleLines(), []);

  const markers = useMemo(() => {
    const byCode: Record<string, { count: number; country: string }> = {};
    items.forEach(item => {
      const code = item.country_code?.toUpperCase();
      if (!code) return;
      if (!byCode[code]) byCode[code] = { count: 0, country: item.country };
      byCode[code].count += item.count;
    });

    const max = Math.max(...Object.values(byCode).map(v => v.count), 1);

    return Object.entries(byCode)
      .map(([code, { count, country }]) => {
        const coords = CENTROIDS[code];
        if (!coords) return null;
        const [x, y] = naturalEarth(coords[0], coords[1]);
        const ratio = count / max;
        return { code, x, y, count, country, ratio };
      })
      .filter(Boolean) as Array<{ code: string; x: number; y: number; count: number; country: string; ratio: number }>;
  }, [items]);

  const countryPaths = useMemo(() => {
    return countries.map(f => ({ key: f.id as string, d: geoToPath(f.geometry) }));
  }, [countries]);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: "100%" }} preserveAspectRatio="xMidYMid meet">
      <defs>
        <radialGradient id="wm-dot-glow">
          <stop offset="0%" stopColor="var(--t-glow)" stopOpacity="0.8" />
          <stop offset="60%" stopColor="var(--t-glow)" stopOpacity="0.2" />
          <stop offset="100%" stopColor="var(--t-glow)" stopOpacity="0" />
        </radialGradient>
        <filter id="wm-blur" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="4" />
        </filter>
      </defs>

      {/* Graticule */}
      {gratLines.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="var(--t-panel-border)" strokeWidth="0.4" opacity="0.25" />
      ))}

      {/* Country shapes */}
      {countryPaths.map(({ key, d }) => (
        <path
          key={key}
          d={d}
          fill="var(--t-panel-border)"
          fillOpacity={0.3}
          stroke="var(--t-panel-border)"
          strokeWidth={0.5}
          strokeOpacity={0.5}
        />
      ))}

      {/* Glow layer */}
      {markers.map((m) => (
        <circle
          key={`g-${m.code}`}
          cx={m.x}
          cy={m.y}
          r={5 + m.ratio * 22}
          fill="url(#wm-dot-glow)"
          opacity={0.25 + m.ratio * 0.35}
          filter="url(#wm-blur)"
        />
      ))}

      {/* Session dots */}
      {markers.map((m) => {
        const r = 3 + m.ratio * 10;
        return (
          <g key={m.code} className="cursor-pointer">
            <circle
              cx={m.x}
              cy={m.y}
              r={r}
              fill="var(--t-glow)"
              opacity={0.45 + m.ratio * 0.55}
              className="transition-all duration-300"
            />
            <circle
              cx={m.x}
              cy={m.y}
              r={r * 0.4}
              fill="white"
              opacity={0.5 + m.ratio * 0.4}
            />
            <title>{m.country}: {m.count.toLocaleString()} sessions</title>
          </g>
        );
      })}
    </svg>
  );
}

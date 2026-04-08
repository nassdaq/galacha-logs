"use client";

import { useMemo } from "react";

/* Country centroid coordinates [lat, lng] */
const CC: Record<string, [number, number]> = {
  AF: [33, 65], AL: [41, 20], DZ: [28, 3], AO: [-12.5, 18.5], AR: [-34, -64],
  AM: [40, 45], AU: [-25, 134], AT: [47.5, 14], AZ: [40.5, 50], BS: [24, -76],
  BH: [26, 50.5], BD: [24, 90], BY: [53, 28], BE: [50.8, 4.3], BZ: [17.2, -88.7],
  BJ: [9.3, 2.3], BT: [27.5, 90.5], BO: [-17, -65], BA: [44, 18], BW: [-22, 24],
  BR: [-10, -55], BN: [4.5, 115], BG: [43, 25.5], BF: [13, -1.5], BI: [-3.5, 30],
  KH: [12.5, 105], CM: [6, 12.5], CA: [56, -106], CF: [7, 21], TD: [15, 19],
  CL: [-30, -71], CN: [35, 105], CO: [4, -72], CD: [-3, 24], CG: [-1, 15.5],
  CR: [10, -84], CI: [7.5, -5.5], HR: [45, 16], CU: [22, -80], CY: [35, 33],
  CZ: [49.8, 15.5], DK: [56, 10], DJ: [11.5, 43], DO: [19, -70.2], EC: [-2, -77.5],
  EG: [27, 30], SV: [13.8, -88.9], GQ: [1.5, 10.5], ER: [15.3, 39.8], EE: [59, 25.5],
  SZ: [-26.5, 31.5], ET: [8, 39.5], FI: [64, 26], FR: [46, 2], GA: [-0.8, 11.6],
  GM: [13.5, -15.4], GE: [42, 43.5], DE: [51, 10], GH: [8, -1.2], GR: [39, 22],
  GT: [15.5, -90.3], GN: [11, -10], GW: [12, -15], GY: [5, -59], HT: [19, -72.3],
  HN: [15, -86.5], HU: [47, 19.5], IS: [65, -18], IN: [22, 79], ID: [-5, 120],
  IR: [32, 53], IQ: [33, 44], IE: [53, -8], IL: [31.5, 35], IT: [42, 12.5],
  JM: [18.1, -77.3], JP: [36, 138], JO: [31, 36.5], KZ: [48, 67], KE: [1, 38],
  KW: [29.5, 47.8], KG: [41, 75], LA: [18, 105], LV: [57, 25], LB: [33.9, 35.9],
  LS: [-29.5, 28.5], LR: [6.5, -9.5], LY: [27, 17], LT: [56, 24], LU: [49.8, 6.1],
  MG: [-20, 47], MW: [-13.5, 34], MY: [4.2, 109], ML: [17, -4], MR: [20, -10.5],
  MX: [23, -102], MD: [47, 29], MN: [46, 105], ME: [42.5, 19.3], MA: [32, -5],
  MZ: [-18.3, 35], MM: [22, 98], NA: [-22, 17], NP: [28, 84], NL: [52.2, 5.3],
  NZ: [-41, 174], NI: [12.9, -85.2], NE: [17.6, 8], NG: [9.1, 8.7], KP: [40, 127],
  MK: [41.5, 22], NO: [62, 10], OM: [21, 57], PK: [30, 69], PA: [9, -80],
  PY: [-23, -58], PE: [-10, -76], PH: [13, 122], PL: [52, 20], PT: [39.5, -8],
  QA: [25.3, 51.2], RO: [46, 25], RU: [60, 100], RW: [-2, 29.9], SA: [24, 45],
  SN: [14.5, -14.5], RS: [44, 21], SL: [8.5, -11.8], SG: [1.35, 103.8], SK: [48.7, 19.7],
  SI: [46.2, 15], SO: [5, 46], ZA: [-29, 24], KR: [37, 128], SS: [7, 30.5],
  ES: [40, -4], LK: [7.9, 80.8], SD: [16, 30], SR: [4, -56], SE: [62, 15],
  CH: [46.8, 8.2], SY: [35, 38], TW: [23.7, 121], TJ: [39, 71], TZ: [-6.3, 35],
  TH: [15.9, 101], TG: [8.6, 1.2], TT: [10.5, -61.3], TN: [34, 9], TR: [39, 35.2],
  TM: [40, 60], UG: [1, 32], UA: [49, 32], AE: [24, 54], GB: [54, -2],
  US: [39, -98], UY: [-33, -56], UZ: [41, 64], VE: [8, -66], VN: [16, 108],
  YE: [15.5, 48], ZM: [-15, 28], ZW: [-19, 29.8],
};

const W = 800, H = 400;

/* Equirectangular projection */
function proj(lat: number, lng: number): [number, number] {
  return [((lng + 180) / 360) * W, ((90 - lat) / 180) * H];
}

function p(lng: number, lat: number): string {
  const [x, y] = proj(lat, lng);
  return `${x.toFixed(1)},${y.toFixed(1)}`;
}

/* Pre-computed simplified continent outlines */
const CONTINENTS = [
  /* North America */
  `M ${p(-10, 72)} L ${p(-60, 83)} ${p(-95, 72)} ${p(-130, 56)} ${p(-168, 64)} ${p(-168, 56)} ${p(-125, 34)} ${p(-117, 33)} ${p(-105, 20)} ${p(-97, 18)} ${p(-87, 15)} ${p(-82, 10)} ${p(-79, 9)} ${p(-77, 18)} ${p(-81, 25)} ${p(-88, 30)} ${p(-90, 30)} ${p(-95, 37)} ${p(-82, 42)} ${p(-77, 39)} ${p(-67, 44)} ${p(-60, 47)} ${p(-53, 47)} ${p(-55, 52)} ${p(-60, 55)} ${p(-64, 60)} ${p(-62, 66)} ${p(-46, 62)} ${p(-25, 72)} Z`,
  /* South America */
  `M ${p(-82, 10)} L ${p(-77, 8)} ${p(-71, 12)} ${p(-60, 6)} ${p(-50, 0)} ${p(-35, -5)} ${p(-35, -10)} ${p(-37, -14)} ${p(-41, -23)} ${p(-48, -25)} ${p(-49, -29)} ${p(-53, -33)} ${p(-58, -38)} ${p(-65, -42)} ${p(-68, -47)} ${p(-68, -55)} ${p(-75, -50)} ${p(-72, -40)} ${p(-71, -30)} ${p(-75, -15)} ${p(-80, -3)} ${p(-78, 2)} ${p(-82, 8)} Z`,
  /* Europe */
  `M ${p(-10, 72)} L ${p(-10, 36)} ${p(-5, 36)} ${p(0, 39)} ${p(3, 43)} ${p(5, 44)} ${p(10, 38)} ${p(13, 38)} ${p(15, 41)} ${p(19, 40)} ${p(24, 38)} ${p(26, 41)} ${p(30, 42)} ${p(29, 45)} ${p(32, 47)} ${p(40, 42)} ${p(42, 43)} ${p(40, 55)} ${p(50, 52)} ${p(60, 56)} ${p(68, 58)} ${p(70, 67)} ${p(55, 72)} ${p(40, 70)} ${p(28, 71)} ${p(17, 70)} ${p(10, 63)} ${p(5, 62)} Z`,
  /* Africa */
  `M ${p(-18, 36)} L ${p(-5, 36)} ${p(0, 36)} ${p(10, 32)} ${p(12, 33)} ${p(32, 32)} ${p(37, 15)} ${p(43, 12)} ${p(51, 12)} ${p(50, 1)} ${p(42, -2)} ${p(40, -12)} ${p(36, -18)} ${p(30, -30)} ${p(32, -34)} ${p(27, -34)} ${p(18, -28)} ${p(12, -6)} ${p(10, 5)} ${p(1, 6)} ${p(-5, 5)} ${p(-8, 5)} ${p(-15, 11)} ${p(-17, 15)} ${p(-17, 21)} ${p(-13, 28)} ${p(-14, 36)} Z`,
  /* Asia */
  `M ${p(26, 41)} L ${p(30, 42)} ${p(35, 37)} ${p(40, 38)} ${p(45, 32)} ${p(50, 30)} ${p(55, 27)} ${p(60, 25)} ${p(67, 25)} ${p(72, 19)} ${p(78, 7)} ${p(80, 12)} ${p(90, 22)} ${p(95, 12)} ${p(100, 14)} ${p(105, 21)} ${p(108, 22)} ${p(110, 18)} ${p(117, 24)} ${p(120, 24)} ${p(122, 30)} ${p(130, 33)} ${p(131, 36)} ${p(129, 39)} ${p(132, 43)} ${p(142, 46)} ${p(145, 44)} ${p(143, 50)} ${p(138, 52)} ${p(135, 55)} ${p(130, 58)} ${p(140, 62)} ${p(160, 60)} ${p(175, 64)} ${p(180, 68)} ${p(170, 69)} ${p(125, 74)} ${p(70, 67)} ${p(60, 56)} ${p(50, 52)} ${p(40, 55)} ${p(42, 43)} ${p(40, 42)} Z`,
  /* Australia */
  `M ${p(115, -15)} L ${p(130, -12)} ${p(140, -11)} ${p(149, -15)} ${p(153, -26)} ${p(150, -32)} ${p(149, -38)} ${p(145, -38)} ${p(137, -35)} ${p(132, -33)} ${p(129, -32)} ${p(115, -35)} ${p(114, -26)} ${p(114, -22)} Z`,
];

interface WorldMapProps {
  items: Array<{ country: string; country_code: string | null; city: string | null; count: number }>;
}

export function WorldMap({ items }: WorldMapProps) {
  const dots = useMemo(() => {
    const byCode: Record<string, { count: number; country: string }> = {};
    items.forEach(item => {
      const code = item.country_code?.toUpperCase();
      if (!code) return;
      if (!byCode[code]) byCode[code] = { count: 0, country: item.country };
      byCode[code].count += item.count;
    });

    const maxCount = Math.max(...Object.values(byCode).map(v => v.count), 1);

    return Object.entries(byCode)
      .map(([code, { count, country }]) => {
        const coords = CC[code];
        if (!coords) return null;
        const [x, y] = proj(coords[0], coords[1]);
        const ratio = count / maxCount;
        const r = 3 + ratio * 12;
        return { code, x, y, r, count, country, ratio };
      })
      .filter(Boolean) as Array<{ code: string; x: number; y: number; r: number; count: number; country: string; ratio: number }>;
  }, [items]);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: "100%" }} preserveAspectRatio="xMidYMid meet">
      <defs>
        <radialGradient id="dotGlow">
          <stop offset="0%" stopColor="var(--t-glow)" stopOpacity="0.9" />
          <stop offset="50%" stopColor="var(--t-glow)" stopOpacity="0.4" />
          <stop offset="100%" stopColor="var(--t-glow)" stopOpacity="0" />
        </radialGradient>
        <filter id="mapGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="3" />
        </filter>
      </defs>

      {/* Grid lines */}
      {Array.from({ length: 7 }, (_, i) => {
        const y = (i / 6) * H;
        return <line key={`h${i}`} x1="0" y1={y} x2={W} y2={y} stroke="var(--t-panel-border)" strokeWidth="0.5" opacity="0.3" />;
      })}
      {Array.from({ length: 13 }, (_, i) => {
        const x = (i / 12) * W;
        return <line key={`v${i}`} x1={x} y1="0" x2={x} y2={H} stroke="var(--t-panel-border)" strokeWidth="0.5" opacity="0.3" />;
      })}

      {/* Landmasses */}
      {CONTINENTS.map((d, i) => (
        <path key={i} d={d} fill="var(--t-panel-border)" opacity="0.25" stroke="var(--t-panel-border)" strokeWidth="0.5" />
      ))}

      {/* Glow layer */}
      {dots.map((dot) => (
        <circle
          key={`g-${dot.code}`}
          cx={dot.x}
          cy={dot.y}
          r={dot.r * 2.5}
          fill="url(#dotGlow)"
          opacity={0.2 + dot.ratio * 0.4}
          filter="url(#mapGlow)"
        />
      ))}

      {/* Dots */}
      {dots.map((dot) => (
        <g key={dot.code} className="cursor-pointer">
          <circle
            cx={dot.x}
            cy={dot.y}
            r={dot.r}
            fill="var(--t-glow)"
            opacity={0.5 + dot.ratio * 0.5}
            className="transition-all duration-300 hover:brightness-125"
          />
          <circle
            cx={dot.x}
            cy={dot.y}
            r={dot.r * 0.5}
            fill="white"
            opacity={0.6 + dot.ratio * 0.3}
          />
          <title>{dot.country}: {dot.count.toLocaleString()} sessions</title>
        </g>
      ))}
    </svg>
  );
}

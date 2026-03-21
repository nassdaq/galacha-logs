/**
 * Maps IANA timezone strings to country names and flag emojis.
 * Used to show approximate country from session metadata without
 * requiring a GeoIP database. Covers the most common timezones.
 */

interface CountryInfo {
  country: string;
  flag: string;
  code: string;
}

const TIMEZONE_TO_COUNTRY: Record<string, CountryInfo> = {
  // Africa
  "Africa/Dar_es_Salaam": { country: "Tanzania", flag: "\u{1F1F9}\u{1F1FF}", code: "TZ" },
  "Africa/Nairobi": { country: "Kenya", flag: "\u{1F1F0}\u{1F1EA}", code: "KE" },
  "Africa/Lagos": { country: "Nigeria", flag: "\u{1F1F3}\u{1F1EC}", code: "NG" },
  "Africa/Johannesburg": { country: "South Africa", flag: "\u{1F1FF}\u{1F1E6}", code: "ZA" },
  "Africa/Cairo": { country: "Egypt", flag: "\u{1F1EA}\u{1F1EC}", code: "EG" },
  "Africa/Casablanca": { country: "Morocco", flag: "\u{1F1F2}\u{1F1E6}", code: "MA" },
  "Africa/Accra": { country: "Ghana", flag: "\u{1F1EC}\u{1F1ED}", code: "GH" },
  "Africa/Addis_Ababa": { country: "Ethiopia", flag: "\u{1F1EA}\u{1F1F9}", code: "ET" },
  "Africa/Kampala": { country: "Uganda", flag: "\u{1F1FA}\u{1F1EC}", code: "UG" },
  "Africa/Kigali": { country: "Rwanda", flag: "\u{1F1F7}\u{1F1FC}", code: "RW" },
  "Africa/Lusaka": { country: "Zambia", flag: "\u{1F1FF}\u{1F1F2}", code: "ZM" },
  "Africa/Harare": { country: "Zimbabwe", flag: "\u{1F1FF}\u{1F1FC}", code: "ZW" },
  "Africa/Maputo": { country: "Mozambique", flag: "\u{1F1F2}\u{1F1FF}", code: "MZ" },
  "Africa/Algiers": { country: "Algeria", flag: "\u{1F1E9}\u{1F1FF}", code: "DZ" },
  "Africa/Tunis": { country: "Tunisia", flag: "\u{1F1F9}\u{1F1F3}", code: "TN" },
  "Africa/Dakar": { country: "Senegal", flag: "\u{1F1F8}\u{1F1F3}", code: "SN" },
  "Africa/Abidjan": { country: "Ivory Coast", flag: "\u{1F1E8}\u{1F1EE}", code: "CI" },

  // Americas
  "America/New_York": { country: "United States", flag: "\u{1F1FA}\u{1F1F8}", code: "US" },
  "America/Chicago": { country: "United States", flag: "\u{1F1FA}\u{1F1F8}", code: "US" },
  "America/Denver": { country: "United States", flag: "\u{1F1FA}\u{1F1F8}", code: "US" },
  "America/Los_Angeles": { country: "United States", flag: "\u{1F1FA}\u{1F1F8}", code: "US" },
  "America/Anchorage": { country: "United States", flag: "\u{1F1FA}\u{1F1F8}", code: "US" },
  "Pacific/Honolulu": { country: "United States", flag: "\u{1F1FA}\u{1F1F8}", code: "US" },
  "America/Toronto": { country: "Canada", flag: "\u{1F1E8}\u{1F1E6}", code: "CA" },
  "America/Vancouver": { country: "Canada", flag: "\u{1F1E8}\u{1F1E6}", code: "CA" },
  "America/Mexico_City": { country: "Mexico", flag: "\u{1F1F2}\u{1F1FD}", code: "MX" },
  "America/Sao_Paulo": { country: "Brazil", flag: "\u{1F1E7}\u{1F1F7}", code: "BR" },
  "America/Argentina/Buenos_Aires": { country: "Argentina", flag: "\u{1F1E6}\u{1F1F7}", code: "AR" },
  "America/Bogota": { country: "Colombia", flag: "\u{1F1E8}\u{1F1F4}", code: "CO" },
  "America/Lima": { country: "Peru", flag: "\u{1F1F5}\u{1F1EA}", code: "PE" },
  "America/Santiago": { country: "Chile", flag: "\u{1F1E8}\u{1F1F1}", code: "CL" },

  // Europe
  "Europe/London": { country: "United Kingdom", flag: "\u{1F1EC}\u{1F1E7}", code: "GB" },
  "Europe/Paris": { country: "France", flag: "\u{1F1EB}\u{1F1F7}", code: "FR" },
  "Europe/Berlin": { country: "Germany", flag: "\u{1F1E9}\u{1F1EA}", code: "DE" },
  "Europe/Madrid": { country: "Spain", flag: "\u{1F1EA}\u{1F1F8}", code: "ES" },
  "Europe/Rome": { country: "Italy", flag: "\u{1F1EE}\u{1F1F9}", code: "IT" },
  "Europe/Amsterdam": { country: "Netherlands", flag: "\u{1F1F3}\u{1F1F1}", code: "NL" },
  "Europe/Brussels": { country: "Belgium", flag: "\u{1F1E7}\u{1F1EA}", code: "BE" },
  "Europe/Zurich": { country: "Switzerland", flag: "\u{1F1E8}\u{1F1ED}", code: "CH" },
  "Europe/Vienna": { country: "Austria", flag: "\u{1F1E6}\u{1F1F9}", code: "AT" },
  "Europe/Stockholm": { country: "Sweden", flag: "\u{1F1F8}\u{1F1EA}", code: "SE" },
  "Europe/Oslo": { country: "Norway", flag: "\u{1F1F3}\u{1F1F4}", code: "NO" },
  "Europe/Copenhagen": { country: "Denmark", flag: "\u{1F1E9}\u{1F1F0}", code: "DK" },
  "Europe/Helsinki": { country: "Finland", flag: "\u{1F1EB}\u{1F1EE}", code: "FI" },
  "Europe/Warsaw": { country: "Poland", flag: "\u{1F1F5}\u{1F1F1}", code: "PL" },
  "Europe/Prague": { country: "Czech Republic", flag: "\u{1F1E8}\u{1F1FF}", code: "CZ" },
  "Europe/Bucharest": { country: "Romania", flag: "\u{1F1F7}\u{1F1F4}", code: "RO" },
  "Europe/Athens": { country: "Greece", flag: "\u{1F1EC}\u{1F1F7}", code: "GR" },
  "Europe/Istanbul": { country: "Turkey", flag: "\u{1F1F9}\u{1F1F7}", code: "TR" },
  "Europe/Moscow": { country: "Russia", flag: "\u{1F1F7}\u{1F1FA}", code: "RU" },
  "Europe/Lisbon": { country: "Portugal", flag: "\u{1F1F5}\u{1F1F9}", code: "PT" },
  "Europe/Dublin": { country: "Ireland", flag: "\u{1F1EE}\u{1F1EA}", code: "IE" },
  "Europe/Kiev": { country: "Ukraine", flag: "\u{1F1FA}\u{1F1E6}", code: "UA" },
  "Europe/Kyiv": { country: "Ukraine", flag: "\u{1F1FA}\u{1F1E6}", code: "UA" },

  // Asia
  "Asia/Tokyo": { country: "Japan", flag: "\u{1F1EF}\u{1F1F5}", code: "JP" },
  "Asia/Shanghai": { country: "China", flag: "\u{1F1E8}\u{1F1F3}", code: "CN" },
  "Asia/Hong_Kong": { country: "Hong Kong", flag: "\u{1F1ED}\u{1F1F0}", code: "HK" },
  "Asia/Singapore": { country: "Singapore", flag: "\u{1F1F8}\u{1F1EC}", code: "SG" },
  "Asia/Seoul": { country: "South Korea", flag: "\u{1F1F0}\u{1F1F7}", code: "KR" },
  "Asia/Kolkata": { country: "India", flag: "\u{1F1EE}\u{1F1F3}", code: "IN" },
  "Asia/Calcutta": { country: "India", flag: "\u{1F1EE}\u{1F1F3}", code: "IN" },
  "Asia/Dubai": { country: "UAE", flag: "\u{1F1E6}\u{1F1EA}", code: "AE" },
  "Asia/Riyadh": { country: "Saudi Arabia", flag: "\u{1F1F8}\u{1F1E6}", code: "SA" },
  "Asia/Bangkok": { country: "Thailand", flag: "\u{1F1F9}\u{1F1ED}", code: "TH" },
  "Asia/Jakarta": { country: "Indonesia", flag: "\u{1F1EE}\u{1F1E9}", code: "ID" },
  "Asia/Manila": { country: "Philippines", flag: "\u{1F1F5}\u{1F1ED}", code: "PH" },
  "Asia/Kuala_Lumpur": { country: "Malaysia", flag: "\u{1F1F2}\u{1F1FE}", code: "MY" },
  "Asia/Taipei": { country: "Taiwan", flag: "\u{1F1F9}\u{1F1FC}", code: "TW" },
  "Asia/Karachi": { country: "Pakistan", flag: "\u{1F1F5}\u{1F1F0}", code: "PK" },
  "Asia/Dhaka": { country: "Bangladesh", flag: "\u{1F1E7}\u{1F1E9}", code: "BD" },
  "Asia/Colombo": { country: "Sri Lanka", flag: "\u{1F1F1}\u{1F1F0}", code: "LK" },
  "Asia/Ho_Chi_Minh": { country: "Vietnam", flag: "\u{1F1FB}\u{1F1F3}", code: "VN" },
  "Asia/Tel_Aviv": { country: "Israel", flag: "\u{1F1EE}\u{1F1F1}", code: "IL" },
  "Asia/Jerusalem": { country: "Israel", flag: "\u{1F1EE}\u{1F1F1}", code: "IL" },
  "Asia/Beirut": { country: "Lebanon", flag: "\u{1F1F1}\u{1F1E7}", code: "LB" },

  // Oceania
  "Australia/Sydney": { country: "Australia", flag: "\u{1F1E6}\u{1F1FA}", code: "AU" },
  "Australia/Melbourne": { country: "Australia", flag: "\u{1F1E6}\u{1F1FA}", code: "AU" },
  "Australia/Perth": { country: "Australia", flag: "\u{1F1E6}\u{1F1FA}", code: "AU" },
  "Pacific/Auckland": { country: "New Zealand", flag: "\u{1F1F3}\u{1F1FF}", code: "NZ" },
};

/**
 * Resolve a timezone string to country info.
 * Returns null if timezone is unknown or not mappable.
 */
export function timezoneToCountry(timezone: string | undefined): CountryInfo | null {
  if (!timezone) return null;
  return TIMEZONE_TO_COUNTRY[timezone] ?? null;
}

/**
 * Get a short country label with flag for display.
 */
export function formatCountry(timezone: string | undefined): string | null {
  const info = timezoneToCountry(timezone);
  if (!info) return null;
  return `${info.flag} ${info.country}`;
}

/**
 * Convert an ISO 3166-1 alpha-2 country code to a flag emoji.
 * Works by converting each letter to a Regional Indicator Symbol.
 * e.g. "US" → 🇺🇸, "TZ" → 🇹🇿, "DE" → 🇩🇪
 */
export function codeToFlag(code: string | undefined | null): string {
  if (!code || code.length !== 2) return "";
  const upper = code.toUpperCase();
  return String.fromCodePoint(
    ...Array.from(upper).map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
}

/**
 * Map a country name to its ISO 3166-1 alpha-2 code.
 * Falls back to first 2 chars uppercased if not found.
 */
const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  "tanzania": "TZ", "kenya": "KE", "nigeria": "NG", "south africa": "ZA",
  "egypt": "EG", "morocco": "MA", "ghana": "GH", "ethiopia": "ET",
  "uganda": "UG", "rwanda": "RW", "zambia": "ZM", "zimbabwe": "ZW",
  "mozambique": "MZ", "algeria": "DZ", "tunisia": "TN", "senegal": "SN",
  "ivory coast": "CI", "cameroon": "CM", "democratic republic of the congo": "CD",
  "angola": "AO", "mali": "ML", "burkina faso": "BF", "niger": "NE",
  "malawi": "MW", "chad": "TD", "somalia": "SO", "congo": "CG",
  "united states": "US", "canada": "CA", "mexico": "MX", "brazil": "BR",
  "argentina": "AR", "colombia": "CO", "peru": "PE", "chile": "CL",
  "united kingdom": "GB", "france": "FR", "germany": "DE", "spain": "ES",
  "italy": "IT", "netherlands": "NL", "belgium": "BE", "switzerland": "CH",
  "austria": "AT", "sweden": "SE", "norway": "NO", "denmark": "DK",
  "finland": "FI", "poland": "PL", "czech republic": "CZ", "czechia": "CZ",
  "romania": "RO", "greece": "GR", "turkey": "TR", "russia": "RU",
  "portugal": "PT", "ireland": "IE", "ukraine": "UA", "hungary": "HU",
  "japan": "JP", "china": "CN", "hong kong": "HK", "singapore": "SG",
  "south korea": "KR", "india": "IN", "uae": "AE",
  "united arab emirates": "AE", "saudi arabia": "SA", "thailand": "TH",
  "indonesia": "ID", "philippines": "PH", "malaysia": "MY", "taiwan": "TW",
  "pakistan": "PK", "bangladesh": "BD", "sri lanka": "LK", "vietnam": "VN",
  "israel": "IL", "lebanon": "LB", "australia": "AU", "new zealand": "NZ",
};

/**
 * Get flag emoji for a country name.
 * e.g. "Tanzania" → "🇹🇿", "United States" → "🇺🇸"
 */
export function countryNameToFlag(name: string | undefined | null): string {
  if (!name || name === "Unknown") return "🌍";
  const code = COUNTRY_NAME_TO_CODE[name.toLowerCase()];
  if (code) return codeToFlag(code);
  // If name looks like a 2-letter code already, try it
  if (name.length === 2) return codeToFlag(name);
  return "🌍";
}

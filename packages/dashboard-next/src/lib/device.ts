/**
 * Client-side userAgent parser — extracts OS, browser, and device type
 * from the session metadata userAgent string. No external dependencies.
 */

export interface DeviceInfo {
  os: string;
  browser: string;
  device: 'Desktop' | 'Mobile' | 'Tablet' | 'Unknown';
}

export function parseUserAgent(ua: string | undefined): DeviceInfo {
  if (!ua) return { os: 'Unknown', browser: 'Unknown', device: 'Unknown' };

  // ── OS Detection ──
  let os = 'Unknown';
  if (/Windows NT 10/i.test(ua)) os = 'Windows 10+';
  else if (/Windows NT 6\.3/i.test(ua)) os = 'Windows 8.1';
  else if (/Windows NT 6\.2/i.test(ua)) os = 'Windows 8';
  else if (/Windows NT 6\.1/i.test(ua)) os = 'Windows 7';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X 10[._](\d+)/i.test(ua)) {
    const ver = ua.match(/Mac OS X 10[._](\d+)/i);
    os = `macOS 10.${ver?.[1] ?? ''}`;
  } else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'Chrome OS';
  else if (/Android (\d+)/i.test(ua)) {
    const ver = ua.match(/Android (\d+)/i);
    os = `Android ${ver?.[1] ?? ''}`;
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    const ver = ua.match(/OS (\d+)_(\d+)/i);
    os = ver ? `iOS ${ver[1]}.${ver[2]}` : 'iOS';
  } else if (/Linux/i.test(ua)) os = 'Linux';

  // ── Browser Detection ──
  let browser = 'Unknown';
  if (/Edg\//i.test(ua)) {
    const ver = ua.match(/Edg\/(\d+)/i);
    browser = `Edge ${ver?.[1] ?? ''}`;
  } else if (/OPR\/|Opera/i.test(ua)) {
    const ver = ua.match(/OPR\/(\d+)/i);
    browser = `Opera ${ver?.[1] ?? ''}`;
  } else if (/Firefox\/(\d+)/i.test(ua)) {
    const ver = ua.match(/Firefox\/(\d+)/i);
    browser = `Firefox ${ver?.[1] ?? ''}`;
  } else if (/CriOS\/(\d+)/i.test(ua)) {
    const ver = ua.match(/CriOS\/(\d+)/i);
    browser = `Chrome ${ver?.[1] ?? ''}`;
  } else if (/Chrome\/(\d+)/i.test(ua)) {
    const ver = ua.match(/Chrome\/(\d+)/i);
    browser = `Chrome ${ver?.[1] ?? ''}`;
  } else if (/Safari\/(\d+)/i.test(ua) && /Version\/(\d+)/i.test(ua)) {
    const ver = ua.match(/Version\/(\d+)/i);
    browser = `Safari ${ver?.[1] ?? ''}`;
  }

  // ── Device Type ──
  let device: DeviceInfo['device'] = 'Desktop';
  if (/iPad|tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    device = 'Tablet';
  } else if (/iPhone|iPod|Android.*Mobile|Mobile.*Android|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    device = 'Mobile';
  }

  return { os, browser, device };
}

/** Get a short screen resolution label like "1920×1080" */
export function formatScreen(w: unknown, h: unknown): string {
  if (typeof w === 'number' && typeof h === 'number') {
    return `${w}×${h}`;
  }
  return 'Unknown';
}

/** Get OS icon emoji for display */
export function getOsIcon(os: string): string {
  if (/windows/i.test(os)) return '🪟';
  if (/mac|ios/i.test(os)) return '🍎';
  if (/android/i.test(os)) return '🤖';
  if (/linux/i.test(os)) return '🐧';
  if (/chrome os/i.test(os)) return '💻';
  return '💻';
}

/** Get browser icon emoji */
export function getBrowserIcon(browser: string): string {
  if (/chrome/i.test(browser)) return '🌐';
  if (/firefox/i.test(browser)) return '🦊';
  if (/safari/i.test(browser)) return '🧭';
  if (/edge/i.test(browser)) return '🔷';
  if (/opera/i.test(browser)) return '🔴';
  return '🌐';
}

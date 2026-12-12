/**
 * A rough device description from a user-agent, like "Firefox, Android", for
 * telling a user where something happened. Returns null when neither the
 * browser nor the OS is recognized.
 */
export function describeDevice(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  const parts = [browserName(userAgent), osName(userAgent)].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(", ") : null;
}

function browserName(ua: string): string | null {
  if (/\bEdg(e|A|iOS)?\//.test(ua)) return "Edge";
  // Other Chromium- and Firefox-based browsers also claim to be Chrome or Safari
  if (/\b(OPR|Opera|SamsungBrowser|YaBrowser|Vivaldi|UCBrowser)\//.test(ua)) return null;
  if (/\b(Firefox|FxiOS)\//.test(ua)) return "Firefox";
  if (/\b(Chrome|CriOS)\//.test(ua)) return "Chrome";
  if (/\bVersion\/[\d.]+.*\bSafari\//.test(ua) && !/\b(Chromium|Android)\b/.test(ua)) return "Safari";
  return null;
}

function osName(ua: string): string | null {
  if (/\biPad\b/.test(ua)) return "iPadOS";
  if (/\b(iPhone|iPod)\b/.test(ua)) return "iOS";
  if (/\bAndroid\b/.test(ua)) return "Android";
  if (/\bWindows NT\b/.test(ua)) return "Windows";
  if (/\bMacintosh\b/.test(ua)) return "macOS";
  if (/\bLinux\b/.test(ua)) return "Linux";
  return null;
}

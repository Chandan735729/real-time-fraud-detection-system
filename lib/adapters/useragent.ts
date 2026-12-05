// Minimal User-Agent parser: turns a browser UA string into the same shapes the model was trained on
// (IEEE-CIS id_30 / id_31 / DeviceInfo style), e.g. os "Windows 10", browser "chrome 120.0" or
// "mobile safari 17.0", model "SM-G991B". Explicit device.os / device.browser always win over this.

export interface UaParts {
  os?: string;
  browser?: string;
  model?: string;
  type?: "mobile" | "desktop";
}

export function parseUserAgent(ua?: string): UaParts {
  if (!ua) return {};
  const s = ua.slice(0, 512);
  const out: UaParts = {};
  const mobile = /Mobile|Android|iPhone|iPad/i.test(s);
  out.type = mobile ? "mobile" : "desktop";

  let m: RegExpMatchArray | null;
  if ((m = s.match(/Windows NT (\d+\.\d+)/))) out.os = `Windows ${m[1] === "10.0" ? "10" : m[1]}`;
  else if ((m = s.match(/(?:iPhone|iPad).*?OS (\d+)[_.](\d+)/))) out.os = `iOS ${m[1]}.${m[2]}`;
  else if ((m = s.match(/Mac OS X (\d+[_.]\d+(?:[_.]\d+)?)/))) out.os = `Mac OS X ${m[1]}`;
  else if ((m = s.match(/Android (\d+(?:\.\d+)?)/))) out.os = `Android ${m[1]}`;
  else if (/Linux/.test(s)) out.os = "Linux";

  const ver = (re: RegExp) => {
    const v = s.match(re);
    return v ? `${v[1]}.0` : "";
  };
  if (/Edg\//.test(s)) out.browser = `edge ${ver(/Edg\/(\d+)/)}`.trim();
  else if (/SamsungBrowser\//.test(s)) out.browser = `samsung browser ${ver(/SamsungBrowser\/(\d+)/)}`.trim();
  else if (/OPR\//.test(s)) out.browser = `opera ${ver(/OPR\/(\d+)/)}`.trim();
  else if (/Firefox\//.test(s)) out.browser = `${mobile ? "mobile " : ""}firefox ${ver(/Firefox\/(\d+)/)}`.trim();
  else if (/(?:Chrome|CriOS)\//.test(s)) {
    const v = ver(/(?:Chrome|CriOS)\/(\d+)/);
    out.browser = /Android/.test(s) ? `chrome ${v} for android` : /CriOS/.test(s) ? `chrome ${v} for ios` : `chrome ${v}`;
  } else if (/Safari\//.test(s)) out.browser = `${mobile ? "mobile " : ""}safari ${ver(/Version\/(\d+)/)}`.trim();

  if ((m = s.match(/Android [^;]*;\s*([^;)]+?)(?:\s+Build|\))/))) out.model = m[1].trim();
  else if (/iPhone|iPad/.test(s)) out.model = "iOS Device";
  else if (/Macintosh/.test(s)) out.model = "MacOS";
  else if (/Windows/.test(s)) out.model = "Windows";
  return out;
}

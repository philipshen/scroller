/**
 * URL safety checks that need no network: used by the server (before fetching)
 * and by the phone (before its hidden WebView loads a story link).
 * Refuses non-http(s) schemes, odd ports, credentials, internal host names,
 * and private / loopback / link-local / reserved IP addresses.
 */

function v4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p) || Number(p) > 255) return null;
    n = n * 256 + Number(p);
  }
  return n;
}

const V4_BLOCKS: [string, number][] = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved + broadcast
];

function privateV4(ip: string): boolean {
  const n = v4ToInt(ip);
  if (n === null) return true;
  return V4_BLOCKS.some(([base, bits]) => {
    const b = v4ToInt(base)!;
    const size = 2 ** (32 - bits);
    return n >= b && n < b + size;
  });
}

function privateV6(raw: string): boolean {
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (ip === '::' || ip === '::1') return true;
  // IPv4-mapped / translated: check the embedded IPv4 address.
  const mapped = ip.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return privateV4(mapped[1]);
  if (/^::ffff:/.test(ip) || /^64:ff9b:/.test(ip)) return true; // hex form of a mapped address: refuse
  // Only global unicast (2000::/3) is public; everything else (::/96, fc00::/7,
  // fe80::/10, fec0::/10, multicast, ...) is refused by default.
  const parts = ip.split(':');
  const first = parseInt(parts[0] || '0', 16);
  const second = parseInt(parts[1] || '0', 16);
  if ((first & 0xe000) !== 0x2000) return true;
  if (first === 0x2002) return true; // 6to4: wraps an IPv4 address
  if (first === 0x2001 && (second === 0 || second === 0x0db8)) return true; // Teredo, documentation
  return false;
}

export function isPrivateAddress(ip: string): boolean {
  return ip.includes(':') ? privateV6(ip) : privateV4(ip);
}

export function isIpLiteral(host: string) {
  return /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':');
}

/** Throws if the URL must not be fetched. Does not touch the network. */
export function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('bad-url');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad-scheme');
  if (u.username || u.password) throw new Error('credentials-in-url');
  if (u.port && !((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')))
    throw new Error('non-default-port');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) throw new Error('bad-host');
  if (isIpLiteral(host)) {
    if (isPrivateAddress(host)) throw new Error('private-address');
  } else if (
    !host.includes('.') ||
    host === 'localhost' ||
    /\.(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(host)
  ) {
    throw new Error('internal-host');
  }
  return u;
}

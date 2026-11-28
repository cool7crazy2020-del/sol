const dns = require('node:dns').promises;
const net = require('node:net');

function isPublicAddress(address) {
  if (net.isIP(address) === 4) {
    const p = address.split('.').map(Number);
    return !(p[0] === 10 || p[0] === 127 || p[0] === 0 ||
      (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) || p[0] >= 224);
  }
  const a = address.toLowerCase();
  return !(a === '::1' || a === '::' || a.startsWith('fc') || a.startsWith('fd') ||
    a.startsWith('fe8') || a.startsWith('fe9') || a.startsWith('fea') ||
    a.startsWith('feb') || a.startsWith('::ffff:127.') || a.startsWith('::ffff:10.') ||
    a.startsWith('::ffff:192.168.'));
}

async function validateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new Error('Blocked host');
  const literal = net.isIP(host);
  const addresses = literal ? [{ address: host }] : await dns.lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => !isPublicAddress(item.address))) throw new Error('Blocked host');
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }
  const raw = typeof req.query?.url === 'string' ? req.query.url : '';
  if (!raw || raw.length > 4096) return res.status(400).send('Missing or invalid image URL');
  let current;
  try {
    current = new URL(raw);
    if (!['http:', 'https:'].includes(current.protocol) || current.username || current.password) throw new Error('Invalid URL');
    for (let redirects = 0; redirects <= 3; redirects++) {
      await validateHost(current.hostname);
      const response = await fetch(current, {
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SOL-Image-Proxy/1.0)',
          'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          'Referer': current.origin + '/'
        },
        signal: AbortSignal.timeout(12000)
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location || redirects === 3) return res.status(502).send('Image redirect failed');
        current = new URL(location, current);
        if (!['http:', 'https:'].includes(current.protocol)) return res.status(400).send('Invalid redirect');
        continue;
      }
      if (!response.ok) return res.status(502).send('Image host returned ' + response.status);
      const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!type.startsWith('image/')) return res.status(415).send('Source did not return an image');
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared > 12 * 1024 * 1024) return res.status(413).send('Image is too large');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || bytes.length > 12 * 1024 * 1024) return res.status(413).send('Image is empty or too large');
      res.setHeader('Content-Type', type);
      res.setHeader('Content-Length', String(bytes.length));
      res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(bytes);
    }
  } catch (error) {
    return res.status(502).send('Unable to load this product image');
  }
  return res.status(502).send('Unable to load this product image');
};

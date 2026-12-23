// Bygger data/offers.json från handinlagda erbjudanden och affiliatenätverkens prisflöden.
// Körs dagligen av .github/workflows/update-offers.yml. Kräver Node 20+ (inbyggd fetch).
// Lokalt: node scripts/update-offers.mjs
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));

const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const toPrice = (v) => {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

const decodeXml = (s) =>
  String(s || '')
    .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

const xmlField = (block, tag) => {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
};

const baseOffer = (source, { name, brand, price, url, description }) => ({
  id: `feed-${source.id}-${slug(brand || source.provider)}-${slug(name)}`.slice(0, 120),
  category: source.category,
  provider: brand || source.provider || 'Okänd',
  planName: name,
  monthlyPrice: price,
  bindingMonths: Number(source.bindingMonths) || 0,
  badge: source.badge || 'Aktuellt pris',
  highlights: description ? [description.slice(0, 80)] : [],
  affiliateUrl: url,
  network: source.type.split('-')[0],
  source: source.id
});

const fetchers = {
  // https://dev.tradedoubler.com/products/publisher
  async tradedoubler(source) {
    const token = process.env[source.tokenEnv];
    if (!token) throw new Error(`saknar hemligheten ${source.tokenEnv}`);
    if (!source.feedIds?.length) throw new Error('feedIds är tom');
    const keys = [`fid=${source.feedIds.join(',')}`, 'limit=100'];
    if (source.query) keys.push(`q=${encodeURIComponent(source.query)}`);
    const url = `https://api.tradedoubler.com/1.0/products.json;${keys.join(';')}?token=${token}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return (data.products || []).map((p) => {
      const offer = p.offers?.[0] || {};
      return baseOffer(source, {
        name: p.name,
        brand: p.brand,
        price: toPrice(offer.priceHistory?.[0]?.price?.value ?? offer.price?.value ?? p.price),
        url: offer.productUrl || p.productUrl,
        description: p.description
      });
    });
  },

  // Adtraction levererar flöden som XML via en personlig flödes-URL
  async 'adtraction-xml'(source) {
    const feedUrl = process.env[source.urlEnv];
    if (!feedUrl) throw new Error(`saknar hemligheten ${source.urlEnv}`);
    const res = await fetch(feedUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const f = source.fields || {};
    const items = xml.match(new RegExp(`<${f.item || 'product'}[\\s>][\\s\\S]*?</${f.item || 'product'}>`, 'gi')) || [];
    return items.map((block) =>
      baseOffer(source, {
        name: xmlField(block, f.name || 'ProductName'),
        brand: xmlField(block, f.brand || 'Manufacturer'),
        price: toPrice(xmlField(block, f.price || 'Price')),
        url: xmlField(block, f.url || 'TrackingUrl'),
        description: xmlField(block, f.description || 'Description')
      })
    );
  }
};

const isValid = (o) =>
  o && o.id && o.provider && o.planName && o.monthlyPrice > 0 && o.category &&
  (!o.affiliateUrl || /^https:\/\//i.test(o.affiliateUrl));

async function main() {
  const manual = (await readJson('data/offers-manual.json')).offers.map((o) => ({ ...o, source: 'manual' }));
  const config = await readJson('data/sources.json');
  const fromFeeds = [];
  const report = [];

  for (const source of config.sources.filter((s) => s.enabled)) {
    try {
      const fetcher = fetchers[source.type];
      if (!fetcher) throw new Error(`okänd typ ${source.type}`);
      const offers = (await fetcher(source)).filter(isValid);
      // Billigast först, max N per flöde
      offers.sort((a, b) => a.monthlyPrice - b.monthlyPrice);
      fromFeeds.push(...offers.slice(0, config.maxPerCategory || 4));
      report.push(`${source.id}: ${offers.length} erbjudanden`);
    } catch (err) {
      report.push(`${source.id}: HOPPADES ÖVER (${err.message})`);
    }
  }

  const byId = new Map();
  for (const o of [...manual, ...fromFeeds]) if (isValid(o)) byId.set(o.id, o);
  const offers = [...byId.values()].sort(
    (a, b) => a.category.localeCompare(b.category, 'sv') || a.monthlyPrice - b.monthlyPrice
  );

  const out = { updatedAt: new Date().toISOString(), offers };
  await writeFile(new URL('data/offers.json', root), JSON.stringify(out, null, 2) + '\n');
  console.log([`Skrev ${offers.length} erbjudanden till data/offers.json`, ...report].join('\n'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

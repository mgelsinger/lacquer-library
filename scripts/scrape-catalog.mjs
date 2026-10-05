#!/usr/bin/env node
/** Refresh official public catalogs. Node 20+, no dependencies.
 * Usage: node scrape-catalog.mjs --output public/catalog.json
 * Optional: --brand mooncat --raw-dir path/to/raw --from-raw path/to/raw
 * Failed sources retain their last saved products with an explicit stale status.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRANDS = [
  { id: 'mooncat', name: 'Mooncat', url: 'https://www.mooncat.com', platform: 'shopify' },
  { id: 'glitch-lacquer', name: 'Glitch Lacquer', url: 'https://glitchlacquer.com', platform: 'shopify' },
  { id: 'lynb-designs', name: 'LynB Designs', url: 'https://lynbdesigns.store', platform: 'shopify' },
  { id: 'cracked-polish', name: 'Cracked Polish', url: 'https://crackedpolish.com', platform: 'shopify' },
  { id: 'cirque-colors', name: 'Cirque Colors', url: 'https://www.cirquecolors.com', platform: 'shopify' },
  { id: 'ilnp', name: 'ILNP', url: 'https://www.ilnp.com', platform: 'woocommerce' },
  { id: 'bkl', name: "Bee's Knees Lacquer", aliases: ['BKL', 'Bees Knees'], url: 'https://www.beeskneeslacquer.com', platform: 'shopify' },
  { id: 'haunted-polish', name: 'Haunted Polish', url: 'https://hauntedpolish.com', platform: 'shopify' },
];

const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', trade: 'TM', hellip: '...', eacute: 'é', egrave: 'è', ocirc: 'ô' };
export function plain(value = '') {
  return String(value).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, n) => { const code = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n); return code <= 0x10ffff ? String.fromCodePoint(code) : ''; })
    .replace(/&([a-z]+);/gi, (whole, name) => entities[name.toLowerCase()] ?? whole)
    .replace(/\u2014/g, '-').replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '')
    .replace(/\s+/g, ' ').trim();
}

const colors = { pink: 'Pink', rose: 'Pink', magenta: 'Pink', fuchsia: 'Pink', purple: 'Purple', violet: 'Purple', lavender: 'Purple', lilac: 'Purple', plum: 'Purple', blue: 'Blue', navy: 'Blue', indigo: 'Blue', periwinkle: 'Blue', cerulean: 'Blue', teal: 'Teal', turquoise: 'Teal', aqua: 'Teal', green: 'Green', olive: 'Green', sage: 'Green', emerald: 'Green', red: 'Red', burgundy: 'Red', maroon: 'Red', orange: 'Orange', coral: 'Orange', peach: 'Orange', yellow: 'Yellow', gold: 'Gold', golden: 'Gold', silver: 'Silver', copper: 'Copper', bronze: 'Copper', brown: 'Brown', chocolate: 'Brown', russet: 'Brown', beige: 'Neutral', nude: 'Neutral', neutral: 'Neutral', taupe: 'Neutral', tan: 'Neutral', black: 'Black', grey: 'Gray', gray: 'Gray', white: 'White', clear: 'Clear', multicolored: 'Multicolor' };
const finishes = [
  ['Magnetic', /\bmagnetic\b/i], ['Thermal', /\bthermal\b/i], ['Solar', /\bsolar\b/i],
  ['Glow in the dark', /\bglow[ -]in[ -]the[ -]dark\b/i], ['Multichrome', /\b(?:multi|duo)[ -]?chrome\b/i],
  ['Reflective', /\breflective\b/i], ['Holographic', /\bholo(?:graphic)?\b/i], ['Matte', /\bmatte\b/i],
  ['Flakie', /\bflak(?:e|es|ie|ies)\b/i], ['Glitter', /\bglitter(?:s)?\b/i],
  ['Shimmer', /\bshimmer(?:s|ing|graphic)?\b/i], ['Metallic', /\bmetallic\b/i],
  ['Crelly', /\bcrelly\b/i], ['Jelly', /\bjelly\b/i], ['Creme', /\bcr[eè]me\b/i],
  ['Pearl', /\bpearl(?:s|escent|escence)?\b/i], ['Sheer', /\bsheer\b/i], ['Topper', /\btopper\b/i],
];

function classifyFinish(text) { return finishes.find(([, re]) => re.test(text))?.[0]; }
function normalizeColor(text) {
  const clean = text.toLowerCase().replace(/^colors?:\s*/, '').replace(/s$/, '');
  return colors[clean];
}
function excerpt(html) {
  return plain(html).split(/Our turnaround time|Swatches (?:are )?provided by|Disclaimer:|Ingredients:|Application:|Storage:|Each of my polishes/i)[0].trim().slice(0, 1000);
}

export function isPolish(brand, p) {
  const name = plain(p.title ?? p.name), type = plain(p.product_type).toLowerCase();
  const tags = (p.tags ?? []).map(t => plain(typeof t === 'string' ? t : t.name).toLowerCase());
  const description = plain(p.body_html ?? p.description);
  if (/\b(?:bundle|duo|trio|quad|gift card|mystery(?: bag| overpour)?|refill)\b|\bset$/i.test(name)) return false;
  if (/\b(?:top\s?coat|base\s?coat|primer|strengthener|ridge filler|cuticle oil)\b/i.test(name)) return false;
  if (brand.id === 'ilnp') return (p.categories ?? []).some(c => ['boutique-effect-nail-polish', 'studio-color-nail-polish'].includes(c.slug));
  if (brand.id === 'mooncat') return /nail polish/.test(type) && !tags.includes('collection-set') && !/nail elixir|neutralizer/i.test(name);
  if (brand.id === 'glitch-lacquer') return Boolean(type) && !/full set|cuticle|base coat|brush|sticker|top coat|donation|gift card/.test(type);
  if (brand.id === 'lynb-designs') {
    if (/wax melt|candle|dry oil|fragrance|perfume|keychain|essentials/i.test(name)) return false;
    if (!/\bfrom\b/i.test(name) && /\bcollection\b|^The [“"]Under the Big Top/i.test(name)) return false;
    return /\bfrom\b|15ml|moisture induced glitter clump/i.test(name);
  }
  if (brand.id === 'cracked-polish') return type === 'nail polish' && !tags.includes('treatment') && !/^neutralizer$|^ridge filler$/i.test(name);
  if (brand.id === 'cirque-colors') {
    if (/sets|tools|nail care|nail art|base coat|duo/.test(type)) return false;
    if (!type) return /\bpolish\b/i.test(description) && !/collection|charms|set/i.test(name);
    return true;
  }
  if (brand.id === 'haunted-polish') return !['BEYOND THE VEIL', 'RITUOIL'].includes(name.toUpperCase()) && /\b(?:polish|shimmer|holographic|creme|crème|lacquer|magnetic|pearlescent|pearlescence)\b/i.test(description);
  return !/\b(?:collection|lotion|oil pen)\b/i.test(name) && /\b(?:polish|shimmer|magnetic|holographic|lacquer)\b/i.test(description);
}

export function normalizeProduct(brand, p, fetchedAt) {
  const sourceName = plain(p.title ?? p.name);
  const name = brand.id === 'lynb-designs' ? sourceName.replace(/\s+from\s+.*$/i, '').replace(/\s+15ml\s+5-free.*$/i, '') : sourceName;
  const description = excerpt(p.body_html ?? p.description ?? p.short_description);
  const tags = [...new Set((p.tags ?? []).map(t => plain(typeof t === 'string' ? t : t.name)).filter(Boolean))];
  const attributes = p.attributes ?? [];
  const attr = name => attributes.find(a => a.name === name)?.terms?.filter(t => t.name !== 'n/a').map(t => plain(t.name)).join(', ');
  const provenance = {};
  const url = p.permalink ?? `${brand.url}/products/${p.handle}`;
  let finish, colorFamily;
  const finishTag = tags.find(t => /^finish:/i.test(t));
  const colorTag = tags.find(t => /^color:/i.test(t));
  const finishAttribute = attr('Primary Effect');
  const colorAttribute = attr('Primary Color');
  if (finishAttribute) {
    finish = classifyFinish(finishAttribute) ?? finishAttribute;
    provenance.finish = { method: 'source-attribute', evidence: finishAttribute };
  } else if (finishTag) {
    finish = classifyFinish(finishTag);
    if (finish) provenance.finish = { method: 'source-tag', evidence: finishTag };
  } else if (p.product_type && classifyFinish(p.product_type)) {
    finish = classifyFinish(p.product_type);
    provenance.finish = { method: 'source-product-type', evidence: p.product_type };
  }
  // Classification is limited to the shade's introductory description, excluding instructions.
  let intro = plain(brand.id === 'ilnp' ? p.short_description : description).slice(0, 450);
  if (intro.toLowerCase().startsWith(name.toLowerCase())) intro = intro.slice(name.length).replace(/^\s*[-:]?\s*(?:is\s+)?/i, '');
  intro = intro.split(/\b(?:Apply|Photos|wear base|for best|inspired by|Note:|Our)\b/i)[0];
  if (!finish) {
    finish = classifyFinish(intro);
    if (finish) provenance.finish = { method: 'description-keyword', evidence: intro.slice(0, 300) };
  }
  if (colorAttribute) {
    colorFamily = normalizeColor(colorAttribute) ?? colorAttribute;
    provenance.colorFamily = { method: 'source-attribute', evidence: colorAttribute };
  } else if (colorTag) {
    colorFamily = normalizeColor(colorTag);
    if (colorFamily) provenance.colorFamily = { method: 'source-tag', evidence: colorTag };
  } else if (brand.id === 'cirque-colors') {
    const tag = tags.find(t => normalizeColor(t));
    if (tag) { colorFamily = normalizeColor(tag); provenance.colorFamily = { method: 'source-tag', evidence: tag }; }
  }
  if (!colorFamily) {
    const pattern = new RegExp(`\\b(${Object.keys(colors).join('|')})\\b`, 'i');
    const found = intro.match(pattern);
    if (found) { colorFamily = colors[found[1].toLowerCase()]; provenance.colorFamily = { method: 'description-keyword', evidence: intro.slice(0, 300) }; }
  }
  const images = (p.images ?? []).map(i => ({ url: i.src, alt: plain(i.alt ?? i.name ?? sourceName) })).filter(i => /^https:\/\//.test(i.url));
  const id = `${brand.id}-${p.handle ?? p.slug}`;
  const product = { id, brand: brand.name, brandId: brand.id, name, url, image: images[0]?.url ?? '', description, tags, available: typeof p.is_in_stock === 'boolean' ? p.is_in_stock : (p.variants ?? []).some(v => v.available), fetchedAt, sourceProductId: String(p.id) };
  if (sourceName !== name) product.sourceName = sourceName;
  if (finish) product.finish = finish.toLowerCase();
  if (colorFamily) product.colorFamily = colorFamily.toLowerCase();
  if (Object.keys(provenance).length) product.provenance = provenance;
  return product;
}

class FetchError extends Error { constructor(message, status) { super(message); this.status = status; } }
async function fetchJson(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json', 'User-Agent': 'LacquerTrackerCatalog/1.0 (personal catalog refresh)' } });
      if (!response.ok) throw new FetchError(`HTTP ${response.status}`, response.status);
      try { return { data: await response.json(), response }; } catch { throw new FetchError('The source returned a storefront or non-JSON response.'); }
    } catch (error) {
      // Respect authorization and access denial. Only retry transient network/server failures.
      if ([401, 403, 404].includes(error.status) || attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

async function retrieve(brand, options) {
  if (options.fromRaw) {
    try { return { raw: JSON.parse(await readFile(path.join(options.fromRaw, `${brand.id}.json`), 'utf8')), complete: true }; }
    catch { return { raw: [], complete: false, error: brand.id === 'bkl' ? 'Storefront is password-protected / Opening soon; public catalog returned HTTP 401 during live check.' : 'No raw source file available.' }; }
  }
  const raw = [], seen = new Set();
  try {
    for (let page = 1; page <= 100; page++) {
      const limit = brand.platform === 'shopify' ? 250 : 100;
      const endpoint = brand.platform === 'shopify' ? `/products.json?limit=${limit}&page=${page}` : `/wp-json/wc/store/v1/products?per_page=${limit}&page=${page}`;
      const { data, response } = await fetchJson(brand.url + endpoint);
      const products = brand.platform === 'shopify' ? data.products : data;
      if (!Array.isArray(products)) throw new Error('Catalog response has an unexpected format.');
      let added = 0;
      for (const product of products) if (!seen.has(product.id)) { seen.add(product.id); raw.push(product); added++; }
      process.stdout.write(`${brand.name}: page ${page}, ${products.length} source products\n`);
      const pageCount = Number(response.headers.get('x-wp-totalpages'));
      if (products.length < limit || (pageCount && page >= pageCount)) return { raw, complete: true };
      if (!added) throw new Error('Source repeated a catalog page; refresh stopped to prevent an endless loop.');
      await new Promise(resolve => setTimeout(resolve, 450));
    }
    throw new Error('Pagination safety limit reached.');
  } catch (error) {
    let message = error.message;
    if (brand.id === 'bkl' && error.status === 401) message = 'The public catalog requires access (HTTP 401). The store may be temporarily closed between releases; add shades manually or refresh when it reopens.';
    return { raw, complete: false, error: message };
  }
}

export async function refreshCatalog(options = {}) {
  const output = path.resolve(options.output ?? 'public/catalog.json');
  let previous = { products: [], brands: [] };
  try { previous = JSON.parse(await readFile(output, 'utf8')); } catch {}
  if (!Array.isArray(previous.products) || !Array.isArray(previous.brands)) previous = { products: [], brands: [] };
  const fetchedAt = new Date().toISOString();
  const results = [];
  for (let start = 0; start < BRANDS.length; start += 3) {
    const batch = await Promise.all(BRANDS.slice(start, start + 3).map(async brand => {
      if (options.brand && options.brand !== brand.id) return { brand: previous.brands.find(b => b.id === brand.id) ?? { ...brand, status: 'unavailable', count: 0, message: 'This brand has not been refreshed.' }, products: previous.products.filter(p => p.brandId === brand.id) };
      const result = await retrieve(brand, options);
      if (options.rawDir && result.raw.length) { await mkdir(options.rawDir, { recursive: true }); await writeFile(path.join(options.rawDir, `${brand.id}.json`), JSON.stringify(result.raw)); }
      const current = result.raw.filter(p => isPolish(brand, p)).map(p => normalizeProduct(brand, p, fetchedAt));
      // A partial failure never discards prior inventory references or the last good snapshot.
      const products = result.complete ? current : [...new Map([...previous.products.filter(p => p.brandId === brand.id), ...current].map(p => [p.id, p])).values()];
      const old = previous.brands.find(b => b.id === brand.id);
      const status = result.complete ? 'complete' : products.length ? 'partial' : 'unavailable';
      return { products, brand: { ...brand, sourceUrl: brand.url + (brand.platform === 'shopify' ? '/products.json' : '/wp-json/wc/store/v1/products'), catalogUrl: brand.url + (brand.platform === 'shopify' ? '/collections/all' : '/nail-polish/'), status, count: products.length, sourceProductCount: result.raw.length, excludedCount: result.raw.length - current.length, fetchedAt: result.complete || current.length ? fetchedAt : old?.fetchedAt ?? null, attemptedAt: fetchedAt, stale: !result.complete && products.length > 0, message: result.complete ? 'All currently exposed public catalog pages fetched. Retired or unlisted shades may be missing.' : result.error } };
    }));
    results.push(...batch);
  }
  const products = results.flatMap(r => r.products).map(product => ({ ...product, ...(product.finish ? { finish: product.finish.toLowerCase() } : {}), ...(product.colorFamily ? { colorFamily: product.colorFamily.toLowerCase() } : {}) }));
  const catalog = { schemaVersion: 1, generatedAt: fetchedAt, scope: 'Official publicly exposed individual nail color products, including listed sold-out shades. This is not a complete historical archive. Sets, tools, nail care, gift cards and unidentified mystery offers are excluded.', metadataNote: 'Finish and color family use official attributes or explicit description keywords. Keyword classifications are approximate and include provenance. No authoritative hex swatches are supplied.', brands: results.map(r => r.brand), products };
  await mkdir(path.dirname(output), { recursive: true });
  const temporary = `${output}.tmp`;
  await writeFile(temporary, JSON.stringify(catalog, null, 2) + '\n');
  await rename(temporary, output);
  process.stdout.write(`Saved ${catalog.products.length} polish colors to ${output}\n`);
  for (const brand of catalog.brands) process.stdout.write(`${brand.name}: ${brand.status}, ${brand.count} colors\n`);
  return catalog;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), options = {};
  const known = { '--output': 'output', '--brand': 'brand', '--raw-dir': 'rawDir', '--from-raw': 'fromRaw' };
  for (let i = 0; i < args.length; i += 2) {
    if (!known[args[i]] || !args[i + 1]) throw new Error('Usage: node scrape-catalog.mjs [--output file.json] [--brand brand-id] [--raw-dir directory] [--from-raw directory]');
    options[known[args[i]]] = args[i + 1];
  }
  if (options.brand && !BRANDS.some(b => b.id === options.brand)) throw new Error(`Unknown brand: ${options.brand}`);
  await refreshCatalog(options);
}

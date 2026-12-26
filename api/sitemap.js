// Mapa del sitio para Google y Bing: la página principal y cada producto.
import { readData } from './_lib.js';

const SITIO = 'https://regalosbombon.com';
const fecha = (ms) => new Date(ms || Date.now()).toISOString().slice(0, 10);

export async function GET() {
  let productos = [];
  try { productos = (await readData()).productos; } catch (e) { console.error(e); }
  const ultimo = Math.max(0, ...productos.map((p) => p.editado || p.creado || 0));
  const urls = [
    `<url><loc>${SITIO}/</loc><lastmod>${fecha(ultimo)}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>`,
    ...['envolturas', 'catalogo', 'que-regalo', 'beneficios', 'ofertas', 'visitanos', 'ugreen'].map((r) => `<url><loc>${SITIO}/${r}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`),
    `<url><loc>${SITIO}/mensaje</loc><changefreq>monthly</changefreq><priority>0.6</priority></url>`,
    ...productos.map((p) => `<url><loc>${SITIO}/producto/${encodeURIComponent(p.id)}</loc><lastmod>${fecha(p.editado || p.creado)}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>`),
  ];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`, {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=3600' },
  });
}

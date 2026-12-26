// Arma la página de inicio (y la de cada producto) en el servidor, con el catálogo ya escrito.
// Así Google, WhatsApp/Facebook (vista previa) y los asistentes de IA ven los productos sin tener que correr JavaScript.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readData, ordenCatalogo } from './_lib.js';

const SITIO = 'https://regalosbombon.com';
let PLANTILLA = null;
const plantilla = () => (PLANTILLA ??= readFileSync(join(process.cwd(), 'plantillas', 'index.html'), 'utf8'));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null ? 'Pregunta el precio' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n));
const esUgreen = (p) => /ugreen/i.test(`${p.nombre} ${p.categoria || ''} ${p.descripcion || ''}`);
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

// Misma tarjeta que dibuja la página en el navegador
const enOferta = (p) => p.precio != null && p.precio_antes != null && p.precio_antes > p.precio;
const descuento = (p) => Math.round((1 - p.precio / p.precio_antes) * 100);
const precioHTML = (p) => enOferta(p) ? `<span class="price oferta"><s>${fmt(p.precio_antes)}</s>${fmt(p.precio)}</span>` : `<span class="price">${fmt(p.precio)}</span>`;
const tarjeta = (p) => `
    <a class="card ${p.disponible === false ? 'out' : ''}" data-id="${esc(p.id)}" href="/producto/${encodeURIComponent(p.id)}">
      <div class="img">${p.foto ? `<img src="${esc(p.foto)}" alt="${esc(p.nombre)}" loading="lazy">` : '<div class="ph"><img src="/regalo.svg" alt=""></div>'}${p.disponible === false ? '<span class="badge">Agotado</span>' : enOferta(p) ? `<span class="obadge">-${descuento(p)}%</span>` : ''}${esUgreen(p) ? '<span class="ugbadge">UGREEN</span>' : ''}</div>
      ${esUgreen(p) ? '<span class="cat ugc">UGREEN original</span>' : p.categoria ? `<span class="cat">${esc(p.categoria)}</span>` : ''}
      <h3>${esc(p.nombre)}</h3>
      ${precioHTML(p)}
    </a>`;

function negocio(config) {
  return {
    '@type': 'Store',
    '@id': `${SITIO}/#tienda`,
    name: config.nombre || 'Regalos Bombón',
    description: 'Tienda de regalos y envolturas en Guadalupe, Nuevo León: cajas, bolsas y papel de regalo, moños, tarjetas, regalitos y accesorios UGREEN. Envolvemos tu regalo al momento.',
    slogan: 'Si quieres que tu regalo se vea fregón, envuélvelo en Regalos Bombón',
    ...([config.facebook, config.instagram].filter(Boolean).length ? { sameAs: [config.facebook, config.instagram].filter(Boolean) } : {}),
    url: SITIO,
    logo: `${SITIO}/icono-512.png`,
    image: `${SITIO}/og.jpg`,
    telephone: config.telefono ? `+${config.telefono}` : undefined,
    priceRange: '$',
    currenciesAccepted: 'MXN',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Gral. Plutarco Elías Calles 313, Col. Azteca',
      addressLocality: 'Guadalupe',
      addressRegion: 'Nuevo León',
      postalCode: '67150',
      addressCountry: 'MX',
    },
    geo: { '@type': 'GeoCoordinates', latitude: 25.681617, longitude: -100.238653 },
    hasMap: config.mapa || undefined,
    areaServed: ['Guadalupe', 'Monterrey', 'Área metropolitana de Monterrey'],
    openingHoursSpecification: [
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '11:00', closes: '21:00' },
      { '@type': 'OpeningHoursSpecification', dayOfWeek: 'Sunday', opens: '13:00', closes: '21:00' },
    ],
    knowsAbout: ['envoltura de regalos', 'cajas de regalo', 'bolsas de regalo', 'papel para envolver', 'moños y listones', 'regalos de Navidad', 'accesorios UGREEN'],
    sameAs: config.mapa ? [config.mapa] : undefined,
  };
}

function producto(p) {
  return {
    '@type': 'Product',
    '@id': `${SITIO}/producto/${encodeURIComponent(p.id)}`,
    name: p.nombre,
    url: `${SITIO}/producto/${encodeURIComponent(p.id)}`,
    image: p.foto || undefined,
    description: p.descripcion || `${p.nombre} en Regalos Bombón, Guadalupe, N.L.`,
    category: p.categoria || undefined,
    brand: esUgreen(p) ? { '@type': 'Brand', name: 'UGREEN' } : undefined,
    offers: p.precio != null ? {
      '@type': 'Offer',
      price: p.precio,
      priceCurrency: 'MXN',
      availability: p.disponible === false ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStoreOnly',
      seller: { '@id': `${SITIO}/#tienda` },
    } : undefined,
  };
}

function seo({ titulo, descripcion, url, imagen, ld, tipo = 'website' }) {
  return `
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descripcion)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="${tipo}">
<meta property="og:site_name" content="Regalos Bombón">
<meta property="og:locale" content="es_MX">
<meta property="og:title" content="${esc(titulo)}">
<meta property="og:description" content="${esc(descripcion)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(imagen)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(titulo)}">
<meta name="twitter:description" content="${esc(descripcion)}">
<meta name="twitter:image" content="${esc(imagen)}">
<meta name="geo.region" content="MX-NLE">
<meta name="geo.placename" content="Guadalupe, Nuevo León">
<meta name="geo.position" content="25.681617;-100.238653">
<link rel="alternate" type="text/plain" title="Información para asistentes de IA" href="/llms.txt">
<script type="application/ld+json">${json(ld)}</script>`;
}

// Apartados de la página, cada uno con su propia dirección (regalosbombon.com/catalogo, /ofertas, …)
export const PAGINAS = {
  inicio: { ruta: '/', titulo: 'Regalos Bombón · Tienda de regalos y envolturas en Guadalupe, N.L.',
    descripcion: 'Envolturas y regalos en Guadalupe, Nuevo León (Monterrey): te envolvemos tu regalo al momento. Papel, bolsas y cajas de regalo, moños, tarjetas y regalitos. Aparta en línea o pide por WhatsApp.' },
  catalogo: { ruta: '/catalogo', titulo: 'Catálogo de regalos y envolturas · Regalos Bombón',
    descripcion: 'Todo lo que tenemos en Regalos Bombón: cajas y bolsas de regalo, papel para envolver, moños, tarjetas, regalitos y UGREEN, con precios. Aparta en línea.' },
  ofertas: { ruta: '/ofertas', titulo: 'Ofertas y producto de la semana · Regalos Bombón',
    descripcion: 'Precios especiales en regalos y envolturas en Regalos Bombón, Guadalupe, N.L.' },
  'que-regalo': { ruta: '/que-regalo', titulo: '¿Qué le regalo? Buscador de regalos · Regalos Bombón',
    descripcion: 'Contesta tres preguntas (para quién, la ocasión y tu presupuesto) y te sugerimos regalos y envoltura de nuestra tienda.' },
  ugreen: { ruta: '/ugreen', titulo: 'UGREEN original · Distribuidores oficiales en Guadalupe, N.L. · Regalos Bombón',
    descripcion: 'Somos distribuidores oficiales de UGREEN: cargadores, cables, power banks y accesorios originales en Guadalupe, Nuevo León.' },
  envolturas: { ruta: '/envolturas', titulo: 'Servicio de envoltura de regalos al momento · Regalos Bombón',
    descripcion: 'Tráelo o escógelo aquí y te lo envolvemos al momento: papel, bolsas, cajas, moños y tarjetas para cualquier ocasión en Guadalupe, N.L.' },
  beneficios: { ruta: '/beneficios', titulo: 'Tarjeta de sellos, tarjetas de regalo y recordatorios · Regalos Bombón',
    descripcion: 'Junta sellos y tu envoltura sale gratis, regala una tarjeta de regalo y apunta tus fechas importantes: te avisamos por WhatsApp antes.' },
  visitanos: { ruta: '/visitanos', titulo: 'Dirección y horario · Regalos Bombón, Guadalupe, N.L.',
    descripcion: 'Gral. Plutarco Elías Calles 313, Col. Azteca, Guadalupe, N.L. Lunes a sábado de 11 a 9, domingo de 1 a 9. Escríbenos por WhatsApp.' },
};

const entre = (html, marca, contenido) => html.replace(new RegExp(`<!--${marca}-->[\\s\\S]*?<!--/${marca}-->`), contenido);

export async function GET(request) {
  const url = new URL(request.url);
  const id = url.searchParams.get('p');
  const pag = id ? 'catalogo' : (PAGINAS[url.searchParams.get('pag')] ? url.searchParams.get('pag') : 'inicio');
  let data;
  try { data = await readData(); }
  catch (e) {
    console.error(e);
    // Si la base falla, se manda la página normal; el navegador intenta cargar el catálogo por su cuenta
    return new Response(plantilla(), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const { config } = data;
  const productos = data.productos.filter((x) => !x.oculto).sort(ordenCatalogo);
  const { ayudaWhatsapp, ...configPublica } = config;

  let p = null;
  if (id) {
    p = productos.find((x) => x.id === id);
    if (!p) return Response.redirect(`${url.origin}/`, 302);
  }

  const catalogo = { '@type': 'OfferCatalog', name: 'Catálogo de Regalos Bombón', itemListElement: productos.map((x) => ({ '@type': 'Offer', itemOffered: producto(x) })) };
  const ld = p
    ? { '@context': 'https://schema.org', '@graph': [{ ...negocio(config) }, producto(p)] }
    : { '@context': 'https://schema.org', '@graph': [{ ...negocio(config), hasOfferCatalog: catalogo }, { '@type': 'WebSite', '@id': `${SITIO}/#sitio`, url: SITIO, name: 'Regalos Bombón', inLanguage: 'es-MX' }] };

  const cabeza = p
    ? seo({
      titulo: `${p.nombre}${p.precio != null ? ' · ' + fmt(p.precio) : ''} · Regalos Bombón`,
      descripcion: `${p.nombre}${p.precio != null ? ' a ' + fmt(p.precio) : ''} en Regalos Bombón, tienda de regalos y envolturas en Guadalupe, N.L. Apártalo en línea y te lo envolvemos al momento.`,
      url: `${SITIO}/producto/${encodeURIComponent(p.id)}`,
      imagen: p.foto || `${SITIO}/og.jpg`,
      tipo: 'product',
      ld,
    })
    : seo({
      titulo: PAGINAS[pag].titulo,
      descripcion: PAGINAS[pag].descripcion,
      url: `${SITIO}${PAGINAS[pag].ruta}`,
      imagen: `${SITIO}/og.jpg`,
      ld,
    });

  let html = plantilla();
  html = entre(html, 'SEO', cabeza);
  html = html.replace('<body>', `<body data-pag="${pag}">`);
  html = entre(html, 'GRID', productos.length ? productos.map(tarjeta).join('') : '<div class="skel"></div>');
  html = entre(html, 'UGRID', productos.filter(esUgreen).map(tarjeta).join(''));
  html = html.replace('<!--DATOS-->', `<script>window.__INICIAL=${json({ config: configPublica, productos, galeria: data.galeria })};${p ? `window.__ABRIR=${json(p.id)};` : ''}</script>`);

  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=300' },
  });
}

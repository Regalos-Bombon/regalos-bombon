import { get, put, del } from '@vercel/blob';
import { createHmac, timingSafeEqual, randomUUID, randomInt } from 'node:crypto';
import webpush from 'web-push';

export const DEFAULT_DATA = {
  config: {
    nombre: 'Regalos Bombón',
    lema: 'Cajas, bolsas, papel de regalo, moños y detalles para toda ocasión. Te ayudamos a escoger y envolver tu regalo.',
    whatsapp: '528117990804',   // solo números, con 52 de México
    telefono: '528117990804',
    direccion: 'Gral. Plutarco Elías Calles 313, Col. Azteca, 67150 Guadalupe, N.L.',
    ciudad: 'Guadalupe, N.L.',
    mapa: 'https://www.google.com/maps/search/?api=1&query=Regalos%20Bomb%C3%B3n&query_place_id=ChIJRbmtFqDqYoYRxlrXeR2VV8c',
    horario: 'Lunes a sábado · 11:00 a 21:00\nDomingo · 13:00 a 21:00',
    ayudaWhatsapp: '',          // número de quien le ayuda (botón "Pedir ayuda" del panel)
    categorias: ['Cajas de regalo', 'Bolsas de regalo', 'Papel para envolver', 'Moños y listones', 'Tarjetas', 'Regalitos'],
  },
  productos: [],
};

// ===================== Base de datos (Supabase, esquema "bombon") =====================
// Todo pasa por una sola función de la base (bombon_api) con una llave secreta del servidor.
// Los cambios son atómicos: dos cambios al mismo tiempo ya no se pisan.
export async function db(accion, datos = {}) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_KEY, llave = process.env.BOMBON_DB_KEY;
  if (!url || !key || !llave) throw new Error('Falta configurar la base de datos');
  const r = await fetch(`${url}/rest/v1/rpc/bombon_api`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json' },
    body: JSON.stringify({ p_llave: llave, p_accion: accion, p_datos: datos }),
  });
  const t = await r.text();
  if (!r.ok) { console.error('db', accion, r.status, t); throw new Error('No se pudo guardar. Intente otra vez.'); }
  return t ? JSON.parse(t) : null;
}

const num = (v) => (v == null ? null : Number(v));
const limpiaProducto = (p) => p && ({ ...p, precio: num(p.precio), precio_antes: num(p.precio_antes) });
const limpiaPedido = (p) => p && ({ ...p, total: num(p.total), items: (p.items || []).map((i) => ({ ...i, precio: num(i.precio) })) });

// Lee config + productos; la primera vez trae lo que había guardado en archivos.
export async function readData() {
  let t = await db('leer_tienda');
  if (!t.iniciada) { await importarDeArchivos(); t = await db('leer_tienda'); }
  return {
    config: { ...DEFAULT_DATA.config, ...(t.config || {}) },
    productos: (t.productos || []).map(limpiaProducto),
    galeria: t.galeria || [],
  };
}
export const guardarConfig = (cambios) => db('guardar_config', cambios);
export const productoAgregar = async (p) => limpiaProducto(await db('producto_agregar', p));
export const productoEditar = async (id, cambios) => limpiaProducto(await db('producto_editar', { id, ...cambios }));
export const productoBorrar = (id) => db('producto_borrar', { id });

// ---- Orden del catálogo: primero envolturas, luego regalos, al final UGREEN ----
const ENVOLTURA = /papel|envolt|bolsa|caja|moño|mono|listón|liston|tarjeta|celof|cinta|etiqueta/i;
export const rangoProducto = (p) => /ugreen/i.test(`${p.nombre} ${p.categoria || ''} ${p.descripcion || ''}`) ? 2 : ENVOLTURA.test(`${p.categoria || ''} ${p.nombre}`) ? 0 : 1;
export const ordenCatalogo = (a, b) => rangoProducto(a) - rangoProducto(b) || (b.creado || 0) - (a.creado || 0);

// ---- Beneficios: sellos, tarjetas de regalo, recordatorios ----
export const META_SELLOS = 10;
export const telefono10 = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length === 10 ? '52' + d : d.length === 12 && d.startsWith('52') ? d : null; };
const LETRAS_TJ = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const codigoTarjeta = () => { const r = () => Array.from({ length: 4 }, () => LETRAS_TJ[randomInt(LETRAS_TJ.length)]).join(''); return `RB-${r()}-${r()}`; };
export const CODIGO_TJ = /^RB-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;
export const limpiaTarjeta = (t) => t && ({ ...t, monto: Number(t.monto), saldo: Number(t.saldo) });
// Días que faltan para la próxima vez que llega una fecha (día/mes), en hora de Monterrey
export function diasPara(dia, mes) {
  const hoy = diaMty(), [y, m, d] = hoy.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d);
  let f = Date.UTC(y, mes - 1, dia);
  if (f < base) f = Date.UTC(y + 1, mes - 1, dia);
  return { dias: Math.round((f - base) / 86400000), anio: new Date(f).getUTCFullYear() };
}

// ---- Mensajes sorpresa ----
export const CODIGO = /^[A-HJKMNP-Z2-9]{7}$/;
export const mensajeCrear = (m) => db('mensaje_crear', m);
export const mensajeVer = (codigo, contar) => db('mensaje_ver', { codigo, contar: !!contar });
export const listaMensajes = async () => (await db('mensajes')) || [];
export async function mensajeBorrar(codigo) {
  const m = await db('mensaje_borrar', { codigo });
  const urls = (m?.media || []).map((x) => x.url).filter(Boolean);
  if (urls.length) await del(urls).catch((e) => console.error('borrar media', e));
  return m;
}

// Límite por conexión en 24 horas (para que nadie llene la tienda de basura)
export const ipDe = (request) => (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'sin-ip';
export async function limite(request, tipo, max) {
  const ip = createHmac('sha256', process.env.SESSION_SECRET || 'dev-secret').update(ipDe(request)).digest('hex').slice(0, 24);
  const r = await db('limite', { ip, tipo, max });
  return !!r?.ok;
}

export const pedidoCrear = async (p) => limpiaPedido(await db('pedido_crear', p));
export const listaPedidos = async () => ((await db('pedidos')) || []).map(limpiaPedido);
export const pedidoEstado = async (id, estado) => limpiaPedido(await db('pedido_estado', { id, estado, dia: diaMty() }));

export async function readCuaderno() {
  const c = await db('cuaderno');
  return { ventas: (c.ventas || []).map((v) => ({ ...v, monto: num(v.monto) })), surtir: c.surtir || [], avisos: c.avisos || 0 };
}
export const ventaAgregar = async (monto, nota) => { const v = await db('venta_agregar', { id: newId(), monto, nota, dia: diaMty() }); return { ...v, monto: num(v.monto) }; };
export const ventaBorrar = (id) => db('venta_borrar', { id });
export const surtirAgregar = (texto) => db('surtir_agregar', { id: newId(), texto });
export const surtirQuitar = (id) => db('surtir_quitar', { id });
export const suscribir = (sub, aparato) => db('sub_alta', { id: newId(), endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, aparato });

// ---- Importación única desde los archivos viejos (Blob) ----
function rutaPrivada(nombre) {
  const h = createHmac('sha256', process.env.SESSION_SECRET || 'dev-secret').update(nombre + '-v1').digest('hex').slice(0, 40);
  return `privado/${nombre}-${h}.json`;
}
async function leerArchivo(path) {
  try {
    const res = await get(path, { access: 'public', useCache: false });
    if (!res || res.statusCode !== 200) return null;
    return JSON.parse(await new Response(res.stream).text());
  } catch { return null; }
}
async function importarDeArchivos() {
  const [tienda, ped, cuad] = await Promise.all([leerArchivo('data/tienda.json'), leerArchivo(rutaPrivada('pedidos')), leerArchivo(rutaPrivada('cuaderno'))]);
  await db('importar', {
    config: tienda?.config || {},
    productos: tienda?.productos || [],
    pedidos: ped?.pedidos || [],
    ultimoFolio: ped?.ultimoFolio || 0,
    ventas: cuad?.ventas || [],
    surtir: cuad?.surtir || [],
  });
  for (const s of cuad?.suscripciones || []) { try { await suscribir(s.sub, s.aparato || ''); } catch {} }
}

// Día en horario de Monterrey, ej. "2026-12-17"
export const diaMty = (ms = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Monterrey', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

// ---- Notificaciones al celular (Web Push) ----
export async function avisarCelulares({ title, body, url = '/panel#pedidos', tag = 'pedido' }) {
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return;
  webpush.setVapidDetails('https://regalosbombon.com', pub, priv);
  const subs = (await db('subs')) || [];
  if (!subs.length) return;
  const payload = JSON.stringify({ title, body, url, tag });
  const muertas = [];
  await Promise.allSettled(subs.map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 12, urgency: 'high' }); }
    catch (e) { if (e?.statusCode === 404 || e?.statusCode === 410) muertas.push(s.id); }
  }));
  if (muertas.length) await db('subs_borrar', { ids: muertas });
}

export async function savePhoto(base64) {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(base64 || '');
  if (!m) throw new Error('Foto inválida');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3.5 * 1024 * 1024) throw new Error('La foto es muy pesada');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const blob = await put(`fotos/${randomUUID()}.${ext}`, buf, {
    access: 'public', contentType: `image/${m[1]}`, addRandomSuffix: false,
    cacheControlMaxAge: 60 * 60 * 24 * 365,
  });
  return blob.url;
}

// ---- Sesión simple con PIN ----
function secret() {
  return (process.env.SESSION_SECRET || 'dev-secret') + ':' + (process.env.ADMIN_PIN || '');
}
export function makeToken() {
  return createHmac('sha256', secret()).update('panel-v1').digest('hex');
}
export function checkToken(token) {
  if (typeof token !== 'string' || token.length !== 64) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(makeToken());
  return a.length === b.length && timingSafeEqual(a, b);
}
export function checkPin(pin) {
  const real = String(process.env.ADMIN_PIN || '');
  if (!real) return false;
  const a = Buffer.from(String(pin || '').padEnd(16));
  const b = Buffer.from(real.padEnd(16));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

export const newId = () => randomUUID().slice(0, 8);

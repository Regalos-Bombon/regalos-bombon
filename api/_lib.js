import { get, put } from '@vercel/blob';
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';

const DATA_PATH = 'data/tienda.json';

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

export async function readData() {
  try {
    const res = await get(DATA_PATH, { access: 'public', useCache: false });
    if (!res || res.statusCode !== 200) return structuredClone(DEFAULT_DATA);
    const text = await new Response(res.stream).text();
    const data = JSON.parse(text);
    return {
      config: { ...DEFAULT_DATA.config, ...(data.config || {}) },
      productos: Array.isArray(data.productos) ? data.productos : [],
    };
  } catch (e) {
    if (e?.name === 'BlobNotFoundError') return structuredClone(DEFAULT_DATA);
    throw e;
  }
}

export async function writeData(data) {
  const body = JSON.stringify(data);
  await put(DATA_PATH, body, {
    access: 'public',
    allowOverwrite: true,
    addRandomSuffix: false,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
  // Respaldo diario (uno por día, se sobrescribe dentro del mismo día)
  const dia = new Date().toISOString().slice(0, 10);
  put(`respaldos/${dia}.json`, body, {
    access: 'public', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json',
  }).catch(() => {});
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

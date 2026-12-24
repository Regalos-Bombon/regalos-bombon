import { randomUUID, randomInt } from 'node:crypto';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { mensajeCrear, mensajeVer, limite, json, CODIGO } from './_lib.js';

// "Regalo con mensaje sorpresa": el cliente graba un video, un audio, sube una foto o escribe,
// y se lleva una etiqueta con QR para pegarla en el regalo. Quien lo recibe la escanea y lo ve.

const txt = (v, max) => String(v ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  // sin 0/O ni 1/I/L para que no se confundan
const nuevoCodigo = () => Array.from({ length: 7 }, () => LETRAS[randomInt(LETRAS.length)]).join('');

const MB = 1024 * 1024;
const TIPOS = {
  foto: { max: 8 * MB, ext: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } },
  video: { max: 40 * MB, ext: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' } },
  audio: { max: 12 * MB, ext: { 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav' } },
};
// Solo se aceptan archivos que se subieron a nuestra propia bodega de fotos, en la carpeta de mensajes
const URL_OK = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/mensajes\/[A-Za-z0-9-]+\.(jpg|png|webp|mp4|webm|mov|m4a|aac|mp3|ogg|wav)$/;

export async function GET(request) {
  const u = new URL(request.url);
  const codigo = String(u.searchParams.get('c') || '').toUpperCase();
  if (!CODIGO.test(codigo)) return json({ error: 'No existe' }, 404, { 'cache-control': 'no-store' });
  try {
    const m = await mensajeVer(codigo, u.searchParams.get('contar') === '1');
    if (!m) return json({ error: 'No existe' }, 404, { 'cache-control': 'no-store' });
    return json({ codigo: m.codigo, de: m.de, para: m.para, texto: m.texto, media: m.media || [] }, 200, { 'cache-control': 'no-store' });
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo abrir' }, 500);
  }
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Datos inválidos' }, 400); }

  try {
    // 1) Permiso para subir UN archivo directo a la bodega (el archivo no pasa por aquí)
    if (body?.accion === 'subir') {
      const t = TIPOS[body.tipo];
      const ext = t?.ext[String(body.contentType || '').split(';')[0]];
      if (!ext) return json({ error: 'Ese tipo de archivo no se puede usar' }, 400);
      if (Number(body.tamano) > t.max) return json({ error: `El archivo está muy pesado (máximo ${t.max / MB} MB)` }, 400);
      if (!(await limite(request, 'subida', 30))) return json({ error: 'Ya subiste muchos archivos hoy. Intenta mañana.' }, 429);
      const pathname = `mensajes/${randomUUID()}.${ext}`;
      const token = await generateClientTokenFromReadWriteToken({
        token: process.env.BLOB_READ_WRITE_TOKEN,
        pathname,
        allowedContentTypes: Object.keys(t.ext),
        maximumSizeInBytes: t.max,
        addRandomSuffix: false,
        validUntil: Date.now() + 15 * 60 * 1000,
      });
      return json({ token, pathname });
    }

    // 2) Guardar el mensaje
    if (body?.accion === 'crear') {
      if (body.empresa) return json({ codigo: 'AAAAAAA' }); // trampa para robots
      const de = txt(body.de, 40), para = txt(body.para, 40), texto = txt(body.texto, 1200);
      const media = [];
      for (const tipo of ['video', 'foto', 'audio']) {
        const m = (Array.isArray(body.media) ? body.media : []).find((x) => x?.tipo === tipo);
        if (m && URL_OK.test(String(m.url))) media.push({ tipo, url: String(m.url) });
      }
      if (!texto && !media.length) return json({ error: 'Escribe un mensaje o agrega un video, audio o foto' }, 400);
      if (!(await limite(request, 'mensaje', 15))) return json({ error: 'Ya hiciste muchos mensajes hoy. Intenta mañana.' }, 429);
      let m = null;
      for (let i = 0; i < 5 && !m; i++) m = await mensajeCrear({ codigo: nuevoCodigo(), de, para, texto, media });
      if (!m) throw new Error('sin código');
      return json({ ok: true, codigo: m.codigo });
    }

    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo guardar. Intenta otra vez.' }, 500);
  }
}

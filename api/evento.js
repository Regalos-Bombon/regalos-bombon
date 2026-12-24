import { db, diaMty, json } from './_lib.js';
import { createHmac } from 'node:crypto';

// Cuenta visitas y clics para las estadísticas del panel. No guarda nada de la persona:
// solo suma +1 al contador del día (la conexión se usa revuelta, únicamente para frenar abusos).
const TIPOS = new Set(['visita', 'vista', 'producto', 'carrito', 'whatsapp', 'buscador']);

export async function POST(request) {
  try {
    const d = JSON.parse(await request.text());
    const tipo = String(d?.t || '');
    if (!TIPOS.has(tipo)) return json({ ok: false }, 400);
    const clave = String(d?.c || '').replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 60);
    const ipc = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'sin-ip';
    const ip = createHmac('sha256', process.env.SESSION_SECRET || 'dev-secret').update(ipc).digest('hex').slice(0, 24);
    await db('contar', { ip, dia: diaMty(), tipo, clave });
    return new Response(null, { status: 204 });
  } catch (e) {
    console.error(e);
    return new Response(null, { status: 204 });
  }
}

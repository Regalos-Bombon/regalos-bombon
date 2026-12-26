import { db, json, limite, newId, META_SELLOS, telefono10, CODIGO_TJ } from './_lib.js';

// Lo que el cliente puede hacer en la página de Beneficios:
// consultar sus sellos, consultar el saldo de una tarjeta de regalo y apuntar una fecha para que le recordemos.
const txt = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export async function POST(request) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'Datos inválidos' }, 400); }
  try {
    if (b?.accion === 'sellos') {
      const tel = telefono10(b.telefono);
      if (!tel) return json({ error: 'Escribe tu WhatsApp a 10 dígitos' }, 400);
      if (!(await limite(request, 'consulta', 40))) return json({ error: 'Demasiadas consultas. Intenta mañana.' }, 429);
      const c = await db('sello_ver', { telefono: tel });
      return json({ meta: META_SELLOS, sellos: c?.sellos || 0, canjes: c?.canjes || 0 });
    }
    if (b?.accion === 'tarjeta') {
      const codigo = String(b.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^RB?/, '').replace(/^(.{4})(.{4})$/, 'RB-$1-$2');
      if (!CODIGO_TJ.test(codigo)) return json({ error: 'Revisa el código: es como RB-ABCD-EFGH' }, 400);
      if (!(await limite(request, 'consulta', 40))) return json({ error: 'Demasiadas consultas. Intenta mañana.' }, 429);
      const t = await db('tarjeta_ver', { codigo });
      if (!t) return json({ error: 'No encontramos esa tarjeta. Revisa el código.' }, 404);
      return json({ codigo, monto: Number(t.monto), saldo: Number(t.saldo), para: t.para, de: t.de });
    }
    if (b?.accion === 'recordatorio') {
      if (b.empresa) return json({ ok: true });
      const nombre = txt(b.nombre, 60), tel = telefono10(b.telefono), para = txt(b.para, 60), ocasion = txt(b.ocasion, 40);
      const dia = Number(b.dia), mes = Number(b.mes);
      if (nombre.length < 2) return json({ error: 'Escribe tu nombre' }, 400);
      if (!tel) return json({ error: 'Escribe tu WhatsApp a 10 dígitos' }, 400);
      if (!para) return json({ error: '¿De quién es la fecha?' }, 400);
      const ok = mes >= 1 && mes <= 12 && dia >= 1 && dia <= new Date(Date.UTC(2024, mes, 0)).getUTCDate();
      if (!ok) return json({ error: 'Escoge el día y el mes' }, 400);
      if (!(await limite(request, 'recordatorio', 12))) return json({ error: 'Ya apuntaste muchas fechas hoy. Intenta mañana.' }, 429);
      await db('recordatorio_crear', { id: newId(), nombre, telefono: tel, para, ocasion, dia, mes });
      return json({ ok: true });
    }
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo. Intenta otra vez.' }, 500);
  }
}

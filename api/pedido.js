import { readData, readPedidos, writePedidos, json, newId } from './_lib.js';

const txt = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// El cliente manda su pedido desde la página. Los precios se toman del catálogo, no del navegador.
export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Datos inválidos' }, 400); }

  // Trampa para robots: este campo va oculto en la página; una persona nunca lo llena.
  if (body?.empresa) return json({ ok: true, folio: 0 });

  const nombre = txt(body?.nombre, 60);
  let telefono = String(body?.telefono ?? '').replace(/\D/g, '').slice(0, 15);
  const nota = txt(body?.nota, 300);
  if (nombre.length < 2) return json({ error: 'Escribe tu nombre' }, 400);
  if (telefono.length < 10) return json({ error: 'Escribe tu WhatsApp a 10 dígitos' }, 400);
  if (telefono.length === 10) telefono = '52' + telefono;

  const pedidos = Array.isArray(body?.items) ? body.items.slice(0, 30) : [];
  if (!pedidos.length) return json({ error: 'Tu pedido está vacío' }, 400);

  try {
    const { productos } = await readData();
    const items = [];
    for (const it of pedidos) {
      const p = productos.find((x) => x.id === it?.id);
      const cant = Math.min(99, Math.max(1, Math.floor(Number(it?.cant) || 1)));
      if (!p) continue;
      items.push({ id: p.id, nombre: p.nombre, precio: p.precio ?? null, cant, foto: p.foto || '', agotado: p.disponible === false });
    }
    if (!items.length) return json({ error: 'Esos productos ya no están en el catálogo' }, 400);

    const total = items.every((i) => i.precio != null) ? items.reduce((s, i) => s + i.precio * i.cant, 0) : null;
    const data = await readPedidos();
    const folio = (data.ultimoFolio || 0) + 1;
    data.ultimoFolio = folio;
    data.pedidos.push({ id: newId(), folio, nombre, telefono, nota, items, total, estado: 'nuevo', creado: Date.now() });
    await writePedidos(data);
    return json({ ok: true, folio, total });
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo enviar. Intenta otra vez o escríbenos por WhatsApp.' }, 500);
  }
}

import { readData, pedidoCrear, avisarCelulares, json, newId, CODIGO } from './_lib.js';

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
  const mensaje = CODIGO.test(String(body?.mensaje || '')) ? String(body.mensaje) : null;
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
    const pedido = await pedidoCrear({ id: newId(), nombre, telefono, nota, items, total, mensaje });

    // Aviso al celular de la señora (si lo activó). Si falla, el pedido ya quedó guardado.
    const piezas = items.reduce((s, i) => s + i.cant, 0);
    const fmt = (n) => '$' + Number(n).toLocaleString('es-MX');
    await avisarCelulares({
      title: '🎁 ¡Tienes un pedido nuevo, Bombón!',
      body: `#${pedido.folio} · ${nombre} · ${piezas} pieza${piezas === 1 ? '' : 's'}${total != null ? ' · ' + fmt(total) : ''}${pedido.mensaje ? ' · 💌 con mensaje sorpresa' : ''}`,
      tag: 'pedido-' + pedido.folio,
    }).catch((e) => console.error('push', e));

    return json({ ok: true, folio: pedido.folio, total, mensaje: pedido.mensaje || null });
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo enviar. Intenta otra vez o escríbenos por WhatsApp.' }, 500);
  }
}

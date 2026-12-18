import { readData, writeData, readPedidos, writePedidos, readCuaderno, writeCuaderno, diaMty, savePhoto, makeToken, checkToken, checkPin, json, newId } from './_lib.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const txt = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const precio = (v) => {
  if (v == null || v === '') return null;
  const n = Number(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const tel = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 15);

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Datos inválidos' }, 400); }
  const { accion } = body || {};

  if (accion === 'entrar') {
    if (!checkPin(body.pin)) {
      await sleep(1500);
      return json({ error: 'Ese número no es. Intente otra vez.' }, 401);
    }
    return json({ token: makeToken() });
  }

  if (!checkToken(body.token)) return json({ error: 'sesion' }, 401);

  try {
    // ---- Pedidos (van en su propio archivo) ----
    if (accion === 'pedidos') {
      const { pedidos } = await readPedidos();
      return json({ pedidos: pedidos.slice().sort((x, y) => y.creado - x.creado) });
    }
    if (accion === 'pedidoEstado') {
      const estados = ['nuevo', 'listo', 'entregado', 'cancelado'];
      if (!estados.includes(body.estado)) return json({ error: 'Estado inválido' }, 400);
      const d = await readPedidos();
      const p = d.pedidos.find((x) => x.id === body.id);
      if (!p) return json({ error: 'No encontré ese pedido' }, 404);
      const antes = p.estado;
      p.estado = body.estado;
      p.cambio = Date.now();
      await writePedidos(d);
      // Al entregar un pedido con precio, se anota solo en las ventas del día (y se quita si lo regresa)
      if (antes !== p.estado && (antes === 'entregado' || p.estado === 'entregado')) {
        const c = await readCuaderno();
        c.ventas = c.ventas.filter((v) => v.pedido !== p.id);
        if (p.estado === 'entregado' && p.total != null) {
          c.ventas.push({ id: newId(), monto: p.total, fecha: Date.now(), dia: diaMty(), nota: `Pedido #${p.folio} · ${p.nombre}`, pedido: p.id });
        }
        await writeCuaderno(c);
      }
      return json({ ok: true, pedido: p });
    }

    // ---- Cuaderno: ventas y lo que falta surtir ----
    if (accion === 'cuaderno') {
      const c = await readCuaderno();
      return json({ ...c, hoy: diaMty() });
    }
    if (accion === 'venta') {
      const monto = precio(body.monto);
      if (!monto) return json({ error: 'Escriba cuánto cobró' }, 400);
      const c = await readCuaderno();
      const v = { id: newId(), monto, fecha: Date.now(), dia: diaMty(), nota: txt(body.nota, 120) };
      c.ventas.push(v);
      await writeCuaderno(c);
      return json({ ok: true, venta: v, hoy: diaMty() });
    }
    if (accion === 'ventaBorrar') {
      const c = await readCuaderno();
      c.ventas = c.ventas.filter((v) => v.id !== body.id);
      await writeCuaderno(c);
      return json({ ok: true });
    }
    if (accion === 'surtirAgregar') {
      const texto = txt(body.texto, 100);
      if (!texto) return json({ error: 'Escriba qué le falta' }, 400);
      const c = await readCuaderno();
      const it = { id: newId(), texto: texto.charAt(0).toUpperCase() + texto.slice(1), fecha: Date.now() };
      c.surtir.push(it);
      await writeCuaderno(c);
      return json({ ok: true, item: it });
    }
    if (accion === 'surtirQuitar') {
      const c = await readCuaderno();
      c.surtir = c.surtir.filter((x) => x.id !== body.id);
      await writeCuaderno(c);
      return json({ ok: true });
    }

    const data = await readData();

    switch (accion) {
      case 'datos':
        return json(data);

      case 'agregar': {
        const nombre = txt(body.nombre, 80);
        if (!nombre) return json({ error: 'Falta el nombre' }, 400);
        const p = {
          id: newId(),
          nombre,
          precio: precio(body.precio),
          categoria: txt(body.categoria, 40),
          descripcion: txt(body.descripcion, 300),
          foto: body.foto ? await savePhoto(body.foto) : '',
          disponible: true,
          creado: Date.now(),
        };
        data.productos.push(p);
        await writeData(data);
        return json({ ok: true, producto: p });
      }

      case 'editar': {
        const p = data.productos.find((x) => x.id === body.id);
        if (!p) return json({ error: 'No encontré ese producto' }, 404);
        const c = body.cambios || {};
        if ('nombre' in c && txt(c.nombre, 80)) p.nombre = txt(c.nombre, 80);
        if ('precio' in c) p.precio = precio(c.precio);
        if ('categoria' in c) p.categoria = txt(c.categoria, 40);
        if ('descripcion' in c) p.descripcion = txt(c.descripcion, 300);
        if ('disponible' in c) p.disponible = !!c.disponible;
        if (c.foto) p.foto = await savePhoto(c.foto);
        p.editado = Date.now();
        await writeData(data);
        return json({ ok: true, producto: p });
      }

      case 'borrar': {
        const antes = data.productos.length;
        data.productos = data.productos.filter((x) => x.id !== body.id);
        if (data.productos.length === antes) return json({ error: 'No encontré ese producto' }, 404);
        await writeData(data);
        return json({ ok: true });
      }

      case 'aviso': {
        const temas = ['navidad', 'sanvalentin', 'madres', 'clases', 'otro'];
        data.config.aviso = body.activo && temas.includes(body.tema)
          ? { activo: true, tema: body.tema, texto: txt(body.texto, 140) }
          : { activo: false };
        await writeData(data);
        return json({ ok: true, aviso: data.config.aviso });
      }

      case 'config': {
        const c = body.config || {};
        const cfg = data.config;
        for (const k of ['nombre', 'lema', 'direccion', 'horario', 'mapa', 'ciudad']) if (k in c) cfg[k] = txt(c[k], 300);
        for (const k of ['whatsapp', 'telefono', 'ayudaWhatsapp']) if (k in c) cfg[k] = tel(c[k]);
        if (Array.isArray(c.categorias)) cfg.categorias = c.categorias.map((x) => txt(x, 40)).filter(Boolean).slice(0, 20);
        await writeData(data);
        return json({ ok: true, config: cfg });
      }

      default:
        return json({ error: 'Acción desconocida' }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: e.message || 'Algo falló, intente de nuevo' }, 500);
  }
}

import {
  readData, guardarConfig, productoAgregar, productoEditar, productoBorrar,
  listaPedidos, pedidoEstado, readCuaderno, ventaAgregar, ventaBorrar, surtirAgregar, surtirQuitar,
  suscribir, avisarCelulares, diaMty, savePhoto, makeToken, checkToken, checkPin, json, newId,
  listaMensajes, mensajeBorrar, db,
} from './_lib.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const txt = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const precio = (v) => {
  if (v == null || v === '') return null;
  const n = Number(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const tel = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 15);
const mayus = (t) => t.charAt(0).toUpperCase() + t.slice(1);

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
    switch (accion) {
      // ---------- tienda ----------
      case 'datos':
        return json(await readData());

      case 'agregar': {
        const nombre = txt(body.nombre, 80);
        if (!nombre) return json({ error: 'Falta el nombre' }, 400);
        const p = await productoAgregar({
          id: newId(), nombre, precio: precio(body.precio),
          categoria: txt(body.categoria, 40), descripcion: txt(body.descripcion, 300),
          foto: body.foto ? await savePhoto(body.foto) : '',
        });
        return json({ ok: true, producto: p });
      }

      case 'editar': {
        const c = body.cambios || {};
        const cambios = {};
        if ('nombre' in c && txt(c.nombre, 80)) cambios.nombre = txt(c.nombre, 80);
        if ('precio' in c) cambios.precio = precio(c.precio);
        if ('categoria' in c) cambios.categoria = txt(c.categoria, 40);
        if ('descripcion' in c) cambios.descripcion = txt(c.descripcion, 300);
        if ('disponible' in c) cambios.disponible = !!c.disponible;
        if ('destacado' in c) cambios.destacado = !!c.destacado;
        if (c.foto) cambios.foto = await savePhoto(c.foto);
        const p = await productoEditar(body.id, cambios);
        if (!p) return json({ error: 'No encontré ese producto' }, 404);
        return json({ ok: true, producto: p });
      }

      // ---------- ofertas ----------
      case 'oferta': {
        const p = (await readData()).productos.find((x) => x.id === body.id);
        if (!p) return json({ error: 'No encontré ese producto' }, 404);
        const antes = p.precio_antes ?? p.precio;
        const nuevo = precio(body.precio);
        if (antes == null) return json({ error: 'Primero póngale precio a este producto' }, 400);
        if (!nuevo || nuevo >= antes) return json({ error: `El precio de oferta tiene que ser menos de $${antes}` }, 400);
        return json({ ok: true, producto: await productoEditar(p.id, { precio: nuevo, precio_antes: antes }) });
      }
      case 'quitarOferta': {
        const p = (await readData()).productos.find((x) => x.id === body.id);
        if (!p) return json({ error: 'No encontré ese producto' }, 404);
        const cambios = p.precio_antes != null ? { precio: p.precio_antes, precio_antes: null } : { precio_antes: null };
        return json({ ok: true, producto: await productoEditar(p.id, cambios) });
      }

      case 'borrar': {
        const r = await productoBorrar(body.id);
        if (!r?.ok) return json({ error: 'No encontré ese producto' }, 404);
        return json({ ok: true });
      }

      case 'decoracion': {
        const ok = ['auto', 'apagada', 'navidad', 'sanvalentin', 'madres', 'clases'];
        const decoracion = ok.includes(body.valor) ? body.valor : 'auto';
        await guardarConfig({ decoracion });
        return json({ ok: true, decoracion });
      }

      case 'config': {
        const c = body.config || {};
        const cambios = {};
        for (const k of ['nombre', 'lema', 'direccion', 'horario', 'mapa', 'ciudad']) if (k in c) cambios[k] = txt(c[k], 300);
        for (const k of ['whatsapp', 'telefono', 'ayudaWhatsapp']) if (k in c) cambios[k] = tel(c[k]);
        for (const k of ['facebook', 'instagram', 'resena']) if (k in c) {
          const v = txt(c[k], 300);
          cambios[k] = /^https:\/\/[^\s]+$/i.test(v) ? v : (k !== 'resena' && /^@?[\w.]{2,40}$/.test(v) ? `https://www.${k}.com/${v.replace('@', '')}` : '');
        }
        if (Array.isArray(c.categorias)) cambios.categorias = c.categorias.map((x) => txt(x, 40)).filter(Boolean).slice(0, 20);
        await guardarConfig(cambios);
        return json({ ok: true, config: (await readData()).config });
      }

      case 'cupon': {
        const codigo = String(body.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
        const porcentaje = [5, 10, 15, 20].includes(Number(body.porcentaje)) ? Number(body.porcentaje) : 10;
        if (body.activo && codigo.length < 3) return json({ error: 'Escriba un código de al menos 3 letras' }, 400);
        await guardarConfig({ cupon: { activo: !!body.activo, codigo: codigo || 'BOMBON', porcentaje } });
        return json({ ok: true, config: (await readData()).config });
      }

      case 'aviso': {
        const temas = ['navidad', 'sanvalentin', 'madres', 'clases', 'otro'];
        const aviso = body.activo && temas.includes(body.tema)
          ? { activo: true, tema: body.tema, texto: txt(body.texto, 140) }
          : { activo: false };
        await guardarConfig({ aviso });
        return json({ ok: true, aviso });
      }

      // ---------- pedidos ----------
      case 'pedidos':
        return json({ pedidos: await listaPedidos() });

      case 'pedidoEstado': {
        if (!['nuevo', 'listo', 'entregado', 'cancelado'].includes(body.estado)) return json({ error: 'Estado inválido' }, 400);
        const p = await pedidoEstado(body.id, body.estado);
        if (!p) return json({ error: 'No encontré ese pedido' }, 404);
        return json({ ok: true, pedido: p });
      }

      // ---------- estadísticas ----------
      case 'estadisticas': {
        const dias = [1, 7, 30, 365].includes(Number(body.dias)) ? Number(body.dias) : 7;
        const lista = Array.from({ length: Math.min(dias, 31) }, (_, i) => diaMty(Date.now() - (Math.min(dias, 31) - 1 - i) * 86400000));
        const desde = diaMty(Date.now() - (dias - 1) * 86400000);
        const desde_ms = Date.parse(`${desde}T00:00:00-06:00`);
        const [r, { productos }] = await Promise.all([db('estadisticas', { desde, desde_ms }), readData()]);
        const suma = (tipo) => r.conteos.filter((c) => c.tipo === tipo).reduce((t, c) => t + c.n, 0);
        const agrupa = (tipo) => Object.entries(r.conteos.filter((c) => c.tipo === tipo).reduce((o, c) => ((o[c.clave] = (o[c.clave] || 0) + c.n), o), {}))
          .map(([clave, n]) => ({ clave, n })).sort((a, b) => b.n - a.n);
        const prod = Object.fromEntries(productos.map((p) => [p.id, p]));
        const pedidos = r.pedidos || [];
        const pedidosItems = {};
        for (const pe of pedidos) for (const it of pe.items || []) {
          const k = it.id || it.nombre;
          pedidosItems[k] ??= { nombre: prod[it.id]?.nombre || it.nombre, foto: prod[it.id]?.foto || it.foto || '', n: 0 };
          pedidosItems[k].n += Number(it.cant) || 1;
        }
        return json({
          dias, desde, desdeConteo: r.desde_conteo,
          visitas: suma('visita'), vistas: suma('vista'), whatsapp: suma('whatsapp'), buscador: suma('buscador'), carrito: suma('carrito'),
          pedidos: pedidos.length, entregados: pedidos.filter((p) => p.estado === 'entregado').length,
          ventas: (r.ventas || []).reduce((t, v) => t + Number(v.monto || 0), 0),
          mensajes: r.mensajes,
          porDia: lista.map((d) => ({
            dia: d,
            visitas: r.conteos.filter((c) => c.tipo === 'visita' && c.dia === d).reduce((t, c) => t + c.n, 0),
            pedidos: pedidos.filter((p) => p.dia === d).length,
          })),
          masVistos: agrupa('producto').filter((x) => prod[x.clave]).slice(0, 6).map((x) => ({ nombre: prod[x.clave].nombre, foto: prod[x.clave].foto || '', n: x.n })),
          masPedidos: Object.values(pedidosItems).sort((a, b) => b.n - a.n).slice(0, 6),
          origen: agrupa('visita'),
          paginas: agrupa('vista'),
        });
      }

      // ---------- mensajes sorpresa ----------
      case 'mensajes':
        return json({ mensajes: await listaMensajes() });
      case 'mensajeBorrar': {
        const m = await mensajeBorrar(String(body.codigo || ''));
        if (!m) return json({ error: 'No encontré ese mensaje' }, 404);
        return json({ ok: true });
      }

      // ---------- ventas y surtir ----------
      case 'cuaderno':
        return json({ ...(await readCuaderno()), hoy: diaMty() });

      case 'venta': {
        const monto = precio(body.monto);
        if (!monto) return json({ error: 'Escriba cuánto cobró' }, 400);
        const v = await ventaAgregar(monto, txt(body.nota, 120));
        return json({ ok: true, venta: v, hoy: diaMty() });
      }
      case 'ventaBorrar':
        await ventaBorrar(body.id);
        return json({ ok: true });

      case 'surtirAgregar': {
        const texto = txt(body.texto, 100);
        if (!texto) return json({ error: 'Escriba qué le falta' }, 400);
        return json({ ok: true, item: await surtirAgregar(mayus(texto)) });
      }
      case 'surtirQuitar':
        await surtirQuitar(body.id);
        return json({ ok: true });

      // ---------- notificaciones ----------
      case 'avisosClave':
        return json({ clave: process.env.VAPID_PUBLIC_KEY || '' });

      case 'avisosAlta': {
        const sub = body.sub;
        if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) return json({ error: 'No se pudo activar' }, 400);
        await suscribir(sub, txt(body.aparato, 60));
        return json({ ok: true });
      }

      case 'avisosPrueba':
        await avisarCelulares({ title: '🎁 Regalos Bombón', body: '¡Así le van a llegar los avisos de pedidos!', tag: 'prueba' });
        return json({ ok: true });

      default:
        return json({ error: 'Acción desconocida' }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: e.message || 'Algo falló, intente de nuevo' }, 500);
  }
}

import {
  readData, guardarConfig, productoAgregar, productoEditar, productoBorrar,
  listaPedidos, pedidoEstado, readCuaderno, ventaAgregar, ventaBorrar, surtirAgregar, surtirQuitar,
  suscribir, avisarCelulares, diaMty, savePhoto, makeToken, checkToken, checkPin, json, newId,
  listaMensajes, mensajeBorrar, db,
  META_SELLOS, telefono10, codigoTarjeta, CODIGO_TJ, limpiaTarjeta, diasPara,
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

      // ---------- tarjeta de sellos ----------
      case 'sellos': {
        if (body.telefono) {
          const tel = telefono10(body.telefono);
          if (!tel) return json({ error: 'Escriba el WhatsApp a 10 dígitos' }, 400);
          return json({ meta: META_SELLOS, cliente: (await db('sello_ver', { telefono: tel })) || { telefono: tel, sellos: 0, canjes: 0, nombre: '' } });
        }
        return json({ meta: META_SELLOS, lista: await db('sellos_lista') });
      }
      case 'selloSumar': {
        const tel = telefono10(body.telefono);
        if (!tel) return json({ error: 'Escriba el WhatsApp a 10 dígitos' }, 400);
        const n = Number(body.n) === -1 ? -1 : 1;
        return json({ meta: META_SELLOS, cliente: await db('sello_sumar', { telefono: tel, nombre: txt(body.nombre, 60), n }) });
      }
      case 'selloCanjear': {
        const tel = telefono10(body.telefono);
        const c = tel && await db('sello_canjear', { telefono: tel, meta: META_SELLOS });
        if (!c) return json({ error: `Todavía no junta ${META_SELLOS} sellos` }, 400);
        return json({ meta: META_SELLOS, cliente: c });
      }

      // ---------- tarjetas de regalo ----------
      case 'tarjetas':
        return json({ tarjetas: ((await db('tarjetas')) || []).map(limpiaTarjeta) });
      case 'tarjetaCrear': {
        const monto = precio(body.monto);
        if (!monto || monto > 20000) return json({ error: 'Escriba cuánto vale la tarjeta' }, 400);
        let t = null;
        for (let i = 0; i < 5 && !t; i++) t = await db('tarjeta_crear', { codigo: codigoTarjeta(), monto, para: txt(body.para, 40), de: txt(body.de, 40) });
        return json({ ok: true, tarjeta: limpiaTarjeta(t) });
      }
      case 'tarjetaVer': {
        const codigo = String(body.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^RB?/, '').replace(/^(.{4})(.{4})$/, 'RB-$1-$2');
        const t = CODIGO_TJ.test(codigo) && await db('tarjeta_ver', { codigo });
        if (!t) return json({ error: 'No encontré esa tarjeta. Revise el código.' }, 404);
        return json({ tarjeta: limpiaTarjeta(t) });
      }
      case 'tarjetaCobrar': {
        const monto = precio(body.monto);
        const t = monto && await db('tarjeta_cobrar', { codigo: String(body.codigo || ''), monto });
        if (!t) return json({ error: 'No alcanza el saldo de la tarjeta' }, 400);
        return json({ ok: true, tarjeta: limpiaTarjeta(t) });
      }

      // ---------- recordatorios ----------
      case 'recordatorios': {
        const lista = ((await db('recordatorios')) || []).map((r) => {
          const { dias, anio } = diasPara(r.dia, r.mes);
          return { ...r, dias, anio, avisado: r.avisado_anio === anio };
        }).sort((a, b) => a.dias - b.dias);
        return json({ recordatorios: lista });
      }
      case 'recordatorioAvisado':
        return json({ ok: true, recordatorio: await db('recordatorio_avisado', { id: String(body.id), anio: Number(body.anio) }) });
      case 'recordatorioBorrar':
        await db('recordatorio_borrar', { id: String(body.id) });
        return json({ ok: true });

      // ---------- galería de envolturas ----------
      case 'galeria':
        return json({ galeria: (await readData()).galeria });
      case 'galeriaAgregar': {
        if (!body.foto) return json({ error: 'Falta la foto' }, 400);
        const g = await db('galeria_agregar', { id: newId(), foto: await savePhoto(body.foto), texto: txt(body.texto, 80) });
        return json({ ok: true, foto: g });
      }
      case 'galeriaBorrar':
        await db('galeria_borrar', { id: String(body.id) });
        return json({ ok: true });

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

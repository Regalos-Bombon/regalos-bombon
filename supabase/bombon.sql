-- Regalos Bombón: datos de la tienda en su propio esquema (separado de lo demás del proyecto).
create schema if not exists bombon;
revoke all on schema bombon from public, anon, authenticated;

-- Hash SHA-256 de la llave secreta del servidor (BOMBON_DB_KEY). La llave nunca se guarda aquí.
create table bombon.llave (hash text primary key);

create table bombon.config (id int primary key default 1 check (id = 1), data jsonb not null default '{}');

create table bombon.productos (
  id text primary key, nombre text not null, precio numeric, categoria text default '', descripcion text default '',
  foto text default '', disponible boolean not null default true, creado bigint not null, editado bigint,
  precio_antes numeric, destacado boolean not null default false
);

create sequence bombon.folio_seq;
create table bombon.pedidos (
  id text primary key, folio int not null unique, nombre text not null, telefono text not null, nota text default '',
  items jsonb not null, total numeric, estado text not null default 'nuevo' check (estado in ('nuevo','listo','entregado','cancelado')),
  creado bigint not null, cambio bigint, mensaje text, recoger text
);
create index on bombon.pedidos (creado desc);

create table bombon.ventas (id text primary key, monto numeric not null, fecha bigint not null, dia text not null, nota text default '', pedido text);
create index on bombon.ventas (fecha);
create unique index ventas_pedido_uq on bombon.ventas (pedido) where pedido is not null;

create table bombon.surtir (id text primary key, texto text not null, fecha bigint not null);

create table bombon.suscripciones (id text primary key, endpoint text not null unique, p256dh text not null, auth text not null, aparato text default '', fecha bigint not null);

-- Mensajes sorpresa (QR en el regalo) y límites para que nadie abuse
create table bombon.mensajes (
  codigo text primary key, de text default '', para text default '', texto text default '',
  media jsonb not null default '[]', creado bigint not null, vistas int not null default 0, visto bigint
);
create index on bombon.mensajes (creado desc);
create table bombon.limites (ip text not null, tipo text not null, fecha bigint not null);
create index on bombon.limites (ip, tipo, fecha);

-- Estadísticas: un contador por día, tipo y clave (sin datos de las personas)
create table bombon.conteos (dia text not null, tipo text not null, clave text not null default '', n int not null default 0, primary key (dia, tipo, clave));

-- Tarjeta de sellos, recordatorios de fechas, tarjetas de regalo y galería de envolturas
create table bombon.sellos (telefono text primary key, nombre text default '', sellos int not null default 0, canjes int not null default 0, actualizado bigint);
create table bombon.recordatorios (id text primary key, nombre text not null, telefono text not null, para text default '', ocasion text default '',
  dia int not null, mes int not null, creado bigint not null, avisado_anio int);
create table bombon.tarjetas (codigo text primary key, monto numeric not null, saldo numeric not null, para text default '', de text default '',
  creado bigint not null, movs jsonb not null default '[]');
create table bombon.galeria (id text primary key, foto text not null, texto text default '', creado bigint not null);

alter table bombon.llave enable row level security;
alter table bombon.sellos enable row level security;
alter table bombon.recordatorios enable row level security;
alter table bombon.tarjetas enable row level security;
alter table bombon.galeria enable row level security;
alter table bombon.conteos enable row level security;
alter table bombon.mensajes enable row level security;
alter table bombon.limites enable row level security;
alter table bombon.config enable row level security;
alter table bombon.productos enable row level security;
alter table bombon.pedidos enable row level security;
alter table bombon.ventas enable row level security;
alter table bombon.surtir enable row level security;
alter table bombon.suscripciones enable row level security;
revoke all on all tables in schema bombon from public, anon, authenticated;
revoke all on all sequences in schema bombon from public, anon, authenticated;

-- Única puerta de entrada: el servidor de la página manda su llave secreta.
CREATE OR REPLACE FUNCTION public.bombon_api(p_llave text, p_accion text, p_datos jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'bombon', 'pg_temp'
AS $function$
declare
  d jsonb := coalesce(p_datos, '{}');
  r jsonb;
  ped bombon.pedidos;
  antes text;
  ahora bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not exists (select 1 from bombon.llave where hash = encode(extensions.digest(coalesce(p_llave, ''), 'sha256'), 'hex')) then
    raise exception 'llave inválida' using errcode = '28000';
  end if;

  case p_accion

  when 'leer_tienda' then
    return jsonb_build_object(
      'iniciada', exists (select 1 from bombon.config),
      'config', coalesce((select data from bombon.config), '{}'),
      'productos', coalesce((select jsonb_agg(to_jsonb(p) order by p.creado) from bombon.productos p), '[]'),
      'galeria', coalesce((select jsonb_agg(to_jsonb(g) order by g.creado desc) from (select * from bombon.galeria order by creado desc limit 60) g), '[]'));

  when 'guardar_config' then
    insert into bombon.config (id, data) values (1, d) on conflict (id) do update set data = bombon.config.data || excluded.data;
    return (select data from bombon.config);

  when 'producto_agregar' then
    insert into bombon.productos (id, nombre, precio, categoria, descripcion, foto, disponible, creado)
    values (d->>'id', d->>'nombre', (d->>'precio')::numeric, coalesce(d->>'categoria',''), coalesce(d->>'descripcion',''), coalesce(d->>'foto',''), true, ahora)
    returning to_jsonb(productos.*) into r;
    return r;

  when 'producto_editar' then
    -- Solo hay un "Producto de la semana" a la vez
    if coalesce((d->>'destacado')::boolean, false) then
      update bombon.productos set destacado = false where destacado and id <> d->>'id';
    end if;
    update bombon.productos p set
      nombre = case when d ? 'nombre' then d->>'nombre' else p.nombre end,
      precio = case when d ? 'precio' then (d->>'precio')::numeric else p.precio end,
      categoria = case when d ? 'categoria' then d->>'categoria' else p.categoria end,
      descripcion = case when d ? 'descripcion' then d->>'descripcion' else p.descripcion end,
      disponible = case when d ? 'disponible' then (d->>'disponible')::boolean else p.disponible end,
      foto = case when d ? 'foto' then d->>'foto' else p.foto end,
      precio_antes = case when d ? 'precio_antes' then (d->>'precio_antes')::numeric else p.precio_antes end,
      destacado = case when d ? 'destacado' then (d->>'destacado')::boolean else p.destacado end,
      editado = ahora
    where p.id = d->>'id'
    returning to_jsonb(p.*) into r;
    return r;

  when 'producto_borrar' then
    delete from bombon.productos where id = d->>'id';
    return jsonb_build_object('ok', found);

  when 'pedido_crear' then
    insert into bombon.pedidos (id, folio, nombre, telefono, nota, items, total, estado, creado, mensaje, recoger)
    values (d->>'id', nextval('bombon.folio_seq'), d->>'nombre', d->>'telefono', coalesce(d->>'nota',''), d->'items', (d->>'total')::numeric, 'nuevo', ahora,
            (select m.codigo from bombon.mensajes m where m.codigo = d->>'mensaje'), nullif(d->>'recoger', ''))
    returning to_jsonb(pedidos.*) into r;
    return r;

  when 'pedidos' then
    return coalesce((select jsonb_agg(to_jsonb(p) order by p.creado desc) from (select * from bombon.pedidos order by creado desc limit 400) p), '[]');

  when 'pedido_estado' then
    -- Bloquea el renglón: dos cambios al mismo tiempo ya no se pisan
    select * into ped from bombon.pedidos where id = d->>'id' for update;
    if not found then return null; end if;
    antes := ped.estado;
    update bombon.pedidos set estado = d->>'estado', cambio = ahora where id = ped.id returning * into ped;
    if antes <> ped.estado and (antes = 'entregado' or ped.estado = 'entregado') then
      delete from bombon.ventas where pedido = ped.id;
      if ped.estado = 'entregado' and ped.total is not null then
        insert into bombon.ventas (id, monto, fecha, dia, nota, pedido)
        values (substr(md5(random()::text), 1, 8), ped.total, ahora, d->>'dia', 'Pedido #' || ped.folio || ' · ' || ped.nombre, ped.id);
      end if;
      -- Cada pedido entregado suma un sello a la tarjeta del cliente (y se quita si se regresa)
      if ped.estado = 'entregado' then
        insert into bombon.sellos (telefono, nombre, sellos, actualizado) values (ped.telefono, ped.nombre, 1, ahora)
        on conflict (telefono) do update set sellos = bombon.sellos.sellos + 1, nombre = excluded.nombre, actualizado = ahora;
      else
        update bombon.sellos set sellos = greatest(sellos - 1, 0), actualizado = ahora where telefono = ped.telefono;
      end if;
    end if;
    return to_jsonb(ped);

  when 'cuaderno' then
    return jsonb_build_object(
      'ventas', coalesce((select jsonb_agg(to_jsonb(v) order by v.fecha) from bombon.ventas v where v.fecha > ahora - 400::bigint * 86400000), '[]'),
      'surtir', coalesce((select jsonb_agg(to_jsonb(s) order by s.fecha) from bombon.surtir s), '[]'),
      'avisos', (select count(*) from bombon.suscripciones));

  when 'venta_agregar' then
    insert into bombon.ventas (id, monto, fecha, dia, nota) values (d->>'id', (d->>'monto')::numeric, ahora, d->>'dia', coalesce(d->>'nota',''))
    returning to_jsonb(ventas.*) into r;
    return r;

  when 'venta_borrar' then
    delete from bombon.ventas where id = d->>'id';
    return jsonb_build_object('ok', found);

  when 'surtir_agregar' then
    insert into bombon.surtir (id, texto, fecha) values (d->>'id', d->>'texto', ahora) returning to_jsonb(surtir.*) into r;
    return r;

  when 'surtir_quitar' then
    delete from bombon.surtir where id = d->>'id';
    return jsonb_build_object('ok', found);

  when 'subs' then
    return coalesce((select jsonb_agg(to_jsonb(s)) from bombon.suscripciones s), '[]');

  when 'sub_alta' then
    insert into bombon.suscripciones (id, endpoint, p256dh, auth, aparato, fecha)
    values (d->>'id', d->>'endpoint', d->>'p256dh', d->>'auth', coalesce(d->>'aparato',''), ahora)
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, aparato = excluded.aparato, fecha = excluded.fecha;
    return jsonb_build_object('ok', true);

  when 'subs_borrar' then
    delete from bombon.suscripciones where id in (select jsonb_array_elements_text(d->'ids'));
    return jsonb_build_object('ok', true);

  when 'limite' then
    -- Cuenta cuántas veces hizo algo la misma conexión en las últimas 24 horas
    delete from bombon.limites where fecha < ahora - 2::bigint * 86400000;
    if (select count(*) from bombon.limites where ip = d->>'ip' and tipo = d->>'tipo' and fecha > ahora - 86400000) >= (d->>'max')::int then
      return jsonb_build_object('ok', false);
    end if;
    insert into bombon.limites (ip, tipo, fecha) values (d->>'ip', d->>'tipo', ahora);
    return jsonb_build_object('ok', true);

  when 'mensaje_crear' then
    insert into bombon.mensajes (codigo, de, para, texto, media, creado)
    values (d->>'codigo', coalesce(d->>'de',''), coalesce(d->>'para',''), coalesce(d->>'texto',''), coalesce(d->'media','[]'), ahora)
    on conflict do nothing
    returning to_jsonb(mensajes.*) into r;
    return r;

  when 'mensaje_ver' then
    if coalesce((d->>'contar')::boolean, false) then
      update bombon.mensajes set vistas = vistas + 1, visto = ahora where codigo = d->>'codigo' returning to_jsonb(mensajes.*) into r;
    else
      select to_jsonb(m) into r from bombon.mensajes m where codigo = d->>'codigo';
    end if;
    return r;

  when 'mensajes' then
    return coalesce((select jsonb_agg(to_jsonb(m) order by m.creado desc) from (select * from bombon.mensajes order by creado desc limit 100) m), '[]');

  when 'mensaje_borrar' then
    delete from bombon.mensajes where codigo = d->>'codigo' returning to_jsonb(mensajes.*) into r;
    update bombon.pedidos set mensaje = null where mensaje = d->>'codigo';
    return r;

  when 'contar' then
    if random() < 0.02 then delete from bombon.limites where fecha < ahora - 2::bigint * 86400000; end if;
    if (select count(*) from bombon.limites where ip = d->>'ip' and tipo = 'evento' and fecha > ahora - 86400000) >= 300 then
      return jsonb_build_object('ok', false);
    end if;
    insert into bombon.limites (ip, tipo, fecha) values (d->>'ip', 'evento', ahora);
    insert into bombon.conteos (dia, tipo, clave, n) values (d->>'dia', d->>'tipo', coalesce(d->>'clave', ''), 1)
    on conflict (dia, tipo, clave) do update set n = bombon.conteos.n + 1;
    return jsonb_build_object('ok', true);

  when 'estadisticas' then
    return jsonb_build_object(
      'conteos', coalesce((select jsonb_agg(jsonb_build_object('dia', c.dia, 'tipo', c.tipo, 'clave', c.clave, 'n', c.n)) from bombon.conteos c where c.dia >= d->>'desde'), '[]'),
      'pedidos', coalesce((select jsonb_agg(jsonb_build_object(
          'dia', to_char(to_timestamp(p.creado / 1000.0) at time zone 'America/Monterrey', 'YYYY-MM-DD'),
          'total', p.total, 'estado', p.estado, 'items', p.items, 'mensaje', p.mensaje is not null))
        from bombon.pedidos p where p.creado >= (d->>'desde_ms')::bigint), '[]'),
      'ventas', coalesce((select jsonb_agg(jsonb_build_object('dia', v.dia, 'monto', v.monto)) from bombon.ventas v where v.dia >= d->>'desde'), '[]'),
      'mensajes', (select jsonb_build_object('creados', count(*), 'vistas', coalesce(sum(m.vistas), 0), 'abiertos', count(*) filter (where m.vistas > 0))
        from bombon.mensajes m where m.creado >= (d->>'desde_ms')::bigint),
      'desde_conteo', (select min(c.dia) from bombon.conteos c));

  -- ---------- tarjeta de sellos ----------
  when 'sello_ver' then
    select to_jsonb(x) into r from bombon.sellos x where telefono = d->>'telefono';
    return r;
  when 'sello_sumar' then
    insert into bombon.sellos (telefono, nombre, sellos, actualizado) values (d->>'telefono', coalesce(d->>'nombre',''), greatest((d->>'n')::int, 0), ahora)
    on conflict (telefono) do update set sellos = greatest(bombon.sellos.sellos + (d->>'n')::int, 0),
      nombre = case when coalesce(d->>'nombre','') <> '' then d->>'nombre' else bombon.sellos.nombre end, actualizado = ahora
    returning to_jsonb(sellos.*) into r;
    return r;
  when 'sello_canjear' then
    update bombon.sellos set sellos = sellos - (d->>'meta')::int, canjes = canjes + 1, actualizado = ahora
    where telefono = d->>'telefono' and sellos >= (d->>'meta')::int returning to_jsonb(sellos.*) into r;
    return r;
  when 'sellos_lista' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.actualizado desc nulls last) from (select * from bombon.sellos order by actualizado desc nulls last limit 100) x), '[]');

  -- ---------- recordatorios de fechas ----------
  when 'recordatorio_crear' then
    insert into bombon.recordatorios (id, nombre, telefono, para, ocasion, dia, mes, creado)
    values (d->>'id', d->>'nombre', d->>'telefono', coalesce(d->>'para',''), coalesce(d->>'ocasion',''), (d->>'dia')::int, (d->>'mes')::int, ahora)
    returning to_jsonb(recordatorios.*) into r;
    return r;
  when 'recordatorios' then
    return coalesce((select jsonb_agg(to_jsonb(x)) from bombon.recordatorios x), '[]');
  when 'recordatorio_avisado' then
    update bombon.recordatorios set avisado_anio = (d->>'anio')::int where id = d->>'id' returning to_jsonb(recordatorios.*) into r;
    return r;
  when 'recordatorio_borrar' then
    delete from bombon.recordatorios where id = d->>'id';
    return jsonb_build_object('ok', found);

  -- ---------- tarjetas de regalo ----------
  when 'tarjeta_crear' then
    insert into bombon.tarjetas (codigo, monto, saldo, para, de, creado, movs)
    values (d->>'codigo', (d->>'monto')::numeric, (d->>'monto')::numeric, coalesce(d->>'para',''), coalesce(d->>'de',''), ahora,
            jsonb_build_array(jsonb_build_object('fecha', ahora, 'monto', (d->>'monto')::numeric, 'tipo', 'alta')))
    on conflict do nothing
    returning to_jsonb(tarjetas.*) into r;
    return r;
  when 'tarjeta_ver' then
    select to_jsonb(x) into r from bombon.tarjetas x where codigo = d->>'codigo';
    return r;
  when 'tarjeta_cobrar' then
    update bombon.tarjetas set saldo = saldo - (d->>'monto')::numeric,
      movs = movs || jsonb_build_array(jsonb_build_object('fecha', ahora, 'monto', -(d->>'monto')::numeric, 'tipo', 'cobro'))
    where codigo = d->>'codigo' and saldo >= (d->>'monto')::numeric and (d->>'monto')::numeric > 0
    returning to_jsonb(tarjetas.*) into r;
    return r;
  when 'tarjetas' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.creado desc) from (select * from bombon.tarjetas order by creado desc limit 100) x), '[]');

  -- ---------- galería de envolturas ----------
  when 'galeria_agregar' then
    insert into bombon.galeria (id, foto, texto, creado) values (d->>'id', d->>'foto', coalesce(d->>'texto',''), ahora)
    returning to_jsonb(galeria.*) into r;
    return r;
  when 'galeria_borrar' then
    delete from bombon.galeria where id = d->>'id' returning to_jsonb(galeria.*) into r;
    return r;

  when 'importar' then
    -- Solo la primera vez: trae lo que ya estaba guardado en archivos
    if exists (select 1 from bombon.config) then return jsonb_build_object('ok', false, 'motivo', 'ya importado'); end if;
    insert into bombon.config (id, data) values (1, coalesce(d->'config', '{}'));
    insert into bombon.productos (id, nombre, precio, categoria, descripcion, foto, disponible, creado, editado)
      select x->>'id', x->>'nombre', (x->>'precio')::numeric, coalesce(x->>'categoria',''), coalesce(x->>'descripcion',''), coalesce(x->>'foto',''),
             coalesce((x->>'disponible')::boolean, true), coalesce((x->>'creado')::bigint, ahora), (x->>'editado')::bigint
      from jsonb_array_elements(coalesce(d->'productos','[]')) x on conflict do nothing;
    insert into bombon.pedidos (id, folio, nombre, telefono, nota, items, total, estado, creado, cambio)
      select x->>'id', (x->>'folio')::int, x->>'nombre', x->>'telefono', coalesce(x->>'nota',''), x->'items', (x->>'total')::numeric,
             x->>'estado', (x->>'creado')::bigint, (x->>'cambio')::bigint
      from jsonb_array_elements(coalesce(d->'pedidos','[]')) x on conflict do nothing;
    perform setval('bombon.folio_seq', greatest(coalesce((d->>'ultimoFolio')::bigint, 0), coalesce((select max(folio) from bombon.pedidos), 0), 1),
                   greatest(coalesce((d->>'ultimoFolio')::bigint, 0), coalesce((select max(folio) from bombon.pedidos), 0)) > 0);
    insert into bombon.ventas (id, monto, fecha, dia, nota, pedido)
      select x->>'id', (x->>'monto')::numeric, (x->>'fecha')::bigint, x->>'dia', coalesce(x->>'nota',''), x->>'pedido'
      from jsonb_array_elements(coalesce(d->'ventas','[]')) x on conflict do nothing;
    insert into bombon.surtir (id, texto, fecha)
      select x->>'id', x->>'texto', (x->>'fecha')::bigint from jsonb_array_elements(coalesce(d->'surtir','[]')) x on conflict do nothing;
    return jsonb_build_object('ok', true);

  else
    raise exception 'acción desconocida: %', p_accion;
  end case;
end;
$function$;

revoke all on function public.bombon_api(text, text, jsonb) from public;
grant execute on function public.bombon_api(text, text, jsonb) to anon;

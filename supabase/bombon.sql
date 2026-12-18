-- Regalos Bombón: datos de la tienda en su propio esquema (separado de lo demás del proyecto).
create schema if not exists bombon;
revoke all on schema bombon from public, anon, authenticated;

-- Hash SHA-256 de la llave secreta del servidor (BOMBON_DB_KEY). La llave nunca se guarda aquí.
create table bombon.llave (hash text primary key);

create table bombon.config (id int primary key default 1 check (id = 1), data jsonb not null default '{}');

create table bombon.productos (
  id text primary key, nombre text not null, precio numeric, categoria text default '', descripcion text default '',
  foto text default '', disponible boolean not null default true, creado bigint not null, editado bigint
);

create sequence bombon.folio_seq;
create table bombon.pedidos (
  id text primary key, folio int not null unique, nombre text not null, telefono text not null, nota text default '',
  items jsonb not null, total numeric, estado text not null default 'nuevo' check (estado in ('nuevo','listo','entregado','cancelado')),
  creado bigint not null, cambio bigint
);
create index on bombon.pedidos (creado desc);

create table bombon.ventas (id text primary key, monto numeric not null, fecha bigint not null, dia text not null, nota text default '', pedido text);
create index on bombon.ventas (fecha);
create unique index ventas_pedido_uq on bombon.ventas (pedido) where pedido is not null;

create table bombon.surtir (id text primary key, texto text not null, fecha bigint not null);

create table bombon.suscripciones (id text primary key, endpoint text not null unique, p256dh text not null, auth text not null, aparato text default '', fecha bigint not null);

alter table bombon.llave enable row level security;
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
      'productos', coalesce((select jsonb_agg(to_jsonb(p) order by p.creado) from bombon.productos p), '[]'));

  when 'guardar_config' then
    insert into bombon.config (id, data) values (1, d) on conflict (id) do update set data = bombon.config.data || excluded.data;
    return (select data from bombon.config);

  when 'producto_agregar' then
    insert into bombon.productos (id, nombre, precio, categoria, descripcion, foto, disponible, creado)
    values (d->>'id', d->>'nombre', (d->>'precio')::numeric, coalesce(d->>'categoria',''), coalesce(d->>'descripcion',''), coalesce(d->>'foto',''), true, ahora)
    returning to_jsonb(productos.*) into r;
    return r;

  when 'producto_editar' then
    update bombon.productos p set
      nombre = case when d ? 'nombre' then d->>'nombre' else p.nombre end,
      precio = case when d ? 'precio' then (d->>'precio')::numeric else p.precio end,
      categoria = case when d ? 'categoria' then d->>'categoria' else p.categoria end,
      descripcion = case when d ? 'descripcion' then d->>'descripcion' else p.descripcion end,
      disponible = case when d ? 'disponible' then (d->>'disponible')::boolean else p.disponible end,
      foto = case when d ? 'foto' then d->>'foto' else p.foto end,
      editado = ahora
    where p.id = d->>'id'
    returning to_jsonb(p.*) into r;
    return r;

  when 'producto_borrar' then
    delete from bombon.productos where id = d->>'id';
    return jsonb_build_object('ok', found);

  when 'pedido_crear' then
    insert into bombon.pedidos (id, folio, nombre, telefono, nota, items, total, estado, creado)
    values (d->>'id', nextval('bombon.folio_seq'), d->>'nombre', d->>'telefono', coalesce(d->>'nota',''), d->'items', (d->>'total')::numeric, 'nuevo', ahora)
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

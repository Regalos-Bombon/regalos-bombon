# Base de datos de Regalos Bombón

Los datos (configuración, productos, pedidos, ventas, lista para surtir y suscripciones a avisos)
viven en Supabase, en el esquema `bombon`, separado del resto del proyecto.

- Nadie entra directo a las tablas: todo pasa por la función `public.bombon_api(llave, accion, datos)`.
- La función solo responde si recibe la llave secreta del servidor (variable `BOMBON_DB_KEY` en Vercel).
  En la base solo se guarda el hash SHA-256 de esa llave (tabla `bombon.llave`).
- El cambio de estado de un pedido bloquea su renglón, así que dos cambios al mismo tiempo no se pisan.

Variables en Vercel: `SUPABASE_URL`, `SUPABASE_KEY` (llave pública), `BOMBON_DB_KEY` (secreta).

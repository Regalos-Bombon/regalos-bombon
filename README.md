# Regalos Bombón

Página y catálogo de **Regalos Bombón** (Guadalupe, N.L.) con un panel súper sencillo para la dueña.

- `/` — página pública con catálogo; cada producto se pide por WhatsApp.
- `/panel` — panel con PIN: subir producto (foto → nombre → precio → tipo), marcar "ya no hay", cambiar precio/foto/nombre, quitar.

## Cómo está hecho
- HTML/CSS/JS sin framework en `public/`.
- Funciones de Vercel en `api/` (`catalogo.js` público, `admin.js` con PIN).
- Datos y fotos en **Vercel Blob** (`data/tienda.json`, `fotos/`, respaldo diario en `respaldos/`).

## Variables de entorno (Vercel)
| Variable | Para qué |
|---|---|
| `ADMIN_PIN` | PIN de 4 dígitos del panel (cambiarlo cierra la sesión en todos los teléfonos) |
| `SESSION_SECRET` | Secreto para firmar la sesión |
| `BLOB_READ_WRITE_TOKEN` | Lo pone Vercel al conectar el Blob store |

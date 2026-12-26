import { readData, json, ordenCatalogo } from './_lib.js';

export async function GET() {
  try {
    const data = await readData();
    const productos = data.productos
      .filter((p) => !p.oculto)
      .sort(ordenCatalogo);
    const { ayudaWhatsapp, ...config } = data.config;
    return json({ config, productos, galeria: data.galeria }, 200, {
      'cache-control': 'public, max-age=0, s-maxage=5, stale-while-revalidate=30',
    });
  } catch (e) {
    return json({ error: 'No se pudo cargar el catálogo' }, 500);
  }
}

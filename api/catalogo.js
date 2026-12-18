import { readData, json } from './_lib.js';

export async function GET() {
  try {
    const data = await readData();
    const productos = data.productos
      .filter((p) => !p.oculto)
      .sort((a, b) => (b.creado || 0) - (a.creado || 0));
    const { ayudaWhatsapp, ...config } = data.config;
    return json({ config, productos }, 200, {
      'cache-control': 'public, s-maxage=15, stale-while-revalidate=120',
    });
  } catch (e) {
    return json({ error: 'No se pudo cargar el catálogo' }, 500);
  }
}

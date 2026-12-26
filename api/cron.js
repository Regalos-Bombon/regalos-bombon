import { db, readData, guardarConfig, avisarCelulares, diaMty, diasPara, json } from './_lib.js';

// Corre una vez al día (vercel.json → crons). Si hay fechas de clientes en los próximos 5 días
// a las que todavía no se les avisa, le manda una notificación al celular de la señora.
export async function GET() {
  try {
    const hoy = diaMty();
    const { config } = await readData();
    if (config.ultimoCron === hoy) return json({ ok: true, ya: true });
    await guardarConfig({ ultimoCron: hoy });
    const proximos = ((await db('recordatorios')) || []).map((r) => ({ ...r, ...diasPara(r.dia, r.mes) }))
      .filter((r) => r.dias <= 5 && r.avisado_anio !== r.anio);
    if (proximos.length) {
      const uno = proximos[0];
      await avisarCelulares({
        title: '📅 Fechas de clientes cerca',
        body: proximos.length === 1
          ? `${uno.nombre}: ${uno.ocasion ? uno.ocasion + ' de ' : ''}${uno.para} ${uno.dias === 0 ? 'es hoy' : `en ${uno.dias} día${uno.dias === 1 ? '' : 's'}`}. Mándele WhatsApp.`
          : `${proximos.length} clientes tienen una fecha en los próximos días. Ábralo en Recordatorios.`,
        url: '/panel#recordatorios', tag: 'recordatorio',
      });
    }
    return json({ ok: true, avisos: proximos.length });
  } catch (e) {
    console.error(e);
    return json({ error: 'falló' }, 500);
  }
}

// Versión publicada: el panel y el tablero la revisan y se recargan solos cuando hay cambios.
export function GET() {
  return new Response(JSON.stringify({ v: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'dev' }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

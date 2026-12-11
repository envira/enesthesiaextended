/**
 * Optional Cloudflare Worker script for global Visitor & Simulation Session tracking.
 *
 * Setup (2 minutes, 100% Free Tier):
 * 1. In Cloudflare Dashboard -> Storage & Databases -> KV -> Create namespace "ENESTHESIA_STATS".
 * 2. In your Worker -> Settings -> Bindings -> Add KV Namespace binding:
 *      Variable name: STATS_KV
 *      KV namespace:  ENESTHESIA_STATS
 * 3. Use this as your Worker entry (serves static assets via env.ASSETS and handles /api/stats).
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/stats') {
      const headers = {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      };

      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers });
      }

      if (!env.STATS_KV) {
        return new Response(JSON.stringify({ error: 'STATS_KV binding not configured' }), { status: 503, headers });
      }

      let visits = parseInt((await env.STATS_KV.get('visits')) || '0', 10);
      let sessions = parseInt((await env.STATS_KV.get('sessions')) || '0', 10);

      if (request.method === 'POST') {
        try {
          const body = await request.json();
          if (body && body.event === 'visit') {
            visits += 1;
            await env.STATS_KV.put('visits', String(visits));
          } else if (body && body.event === 'session') {
            sessions += 1;
            await env.STATS_KV.put('sessions', String(sessions));
          }
        } catch (e) {}
      }

      return new Response(JSON.stringify({ visits, sessions }), { status: 200, headers });
    }

    // Serve static files from Cloudflare Workers Assets
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  }
};

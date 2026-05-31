/**
 * /api/places — Proxy para a Google Places API (Legacy)
 * Variável de ambiente: GOOGLE_PLACES_API_KEY
 */
const BASE = 'https://maps.googleapis.com/maps/api/place';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const KEY = process.env.GOOGLE_PLACES_API_KEY;
  if (!KEY) return res.status(500).json({ error: 'GOOGLE_PLACES_API_KEY não configurada' });

  const { action, query, place_id, location, radius, keyword, ref, maxwidth, url } = req.query;

  try {
    if (action === 'search') {
      if (!query) return res.status(400).json({ error: 'query obrigatório' });
      const data = await fetchJson(`${BASE}/textsearch/json?query=${encodeURIComponent(query)}&language=pt-BR&key=${KEY}`);
      return res.status(200).json(data);
    }

    if (action === 'details') {
      if (!place_id) return res.status(400).json({ error: 'place_id obrigatório' });
      const fields = [
        'place_id','name','formatted_address','formatted_phone_number',
        'website','rating','user_ratings_total','types','business_status',
        'opening_hours','photos','reviews','geometry','url',
        'editorial_summary','delivery','dine_in','takeout','serves_beer',
        'wheelchair_accessible_entrance','reservable',
        'serves_breakfast','serves_lunch','serves_dinner',
      ].join(',');
      const data = await fetchJson(`${BASE}/details/json?place_id=${place_id}&fields=${fields}&language=pt-BR&key=${KEY}`);
      return res.status(200).json(data);
    }

    if (action === 'nearby') {
      if (!location || !keyword) return res.status(400).json({ error: 'location e keyword obrigatórios' });
      const data = await fetchJson(`${BASE}/nearbysearch/json?location=${location}&radius=${radius||1000}&keyword=${encodeURIComponent(keyword)}&language=pt-BR&key=${KEY}`);
      return res.status(200).json(data);
    }

    if (action === 'photo') {
      if (!ref) return res.status(400).json({ error: 'ref obrigatório' });
      const photoResp = await fetch(`${BASE}/photo?maxwidth=${maxwidth||600}&photoreference=${ref}&key=${KEY}`);
      const contentType = photoResp.headers.get('content-type') || 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(Buffer.from(await photoResp.arrayBuffer()));
    }

    if (action === 'resolve_url') {
      if (!url) return res.status(400).json({ error: 'url obrigatório' });

      // 1) place_id direto na URL
      const pidDirect = url.match(/place_id[=:]([A-Za-z0-9_-]+)/);
      if (pidDirect) return res.status(200).json({ place_id: pidDirect[1] });

      // 2) URL longa com nome no path
      const nameDirect = url.match(/maps\/place\/([^/@?&]+)/);
      if (nameDirect) {
        const name = decodeURIComponent(nameDirect[1].replace(/\+/g, ' '));
        return res.status(200).json(await fetchJson(`${BASE}/textsearch/json?query=${encodeURIComponent(name)}&language=pt-BR&key=${KEY}`));
      }

      // 3) Link curto (maps.app.goo.gl) — seguir redirecionamentos manualmente
      try {
        // Primeiro redirect (302 → goo.gl ou maps.google.com)
        let currentUrl = url;
        for (let i = 0; i < 5; i++) {
          const r = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LocalwayBot/1.0)' }
          });
          const loc = r.headers.get('location');
          if (!loc) { currentUrl = r.url || currentUrl; break; }
          currentUrl = loc.startsWith('http') ? loc : new URL(loc, currentUrl).href;

          // Verifica se já temos o que precisamos na URL intermediária
          const pidM = currentUrl.match(/place_id[=:]([A-Za-z0-9_-]+)/);
          if (pidM) return res.status(200).json({ place_id: pidM[1] });
          const nameM = currentUrl.match(/maps\/place\/([^/@?&]+)/);
          if (nameM) {
            const name = decodeURIComponent(nameM[1].replace(/\+/g, ' '));
            return res.status(200).json(await fetchJson(`${BASE}/textsearch/json?query=${encodeURIComponent(name)}&language=pt-BR&key=${KEY}`));
          }
          // Extrai CID ou ftid que aparece em URLs como /maps?cid=...
          const cidM = currentUrl.match(/[?&]cid=(\d+)/);
          if (cidM) {
            // busca por CID via Find Place
            const fp = await fetchJson(`${BASE}/findplacefromtext/json?input=cid:${cidM[1]}&inputtype=textquery&fields=place_id&key=${KEY}`);
            if (fp.candidates && fp.candidates[0]) return res.status(200).json({ place_id: fp.candidates[0].place_id });
          }
        }

        // 4) Última tentativa: extrair query q= ou nome de coordenadas
        const qM = currentUrl.match(/[?&]q=([^&]+)/);
        if (qM) {
          const q = decodeURIComponent(qM[1].replace(/\+/g, ' '));
          return res.status(200).json(await fetchJson(`${BASE}/textsearch/json?query=${encodeURIComponent(q)}&language=pt-BR&key=${KEY}`));
        }

        // 5) Extrai coordenadas @lat,lng da URL e faz nearby search genérico
        const coordM = currentUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
        if (coordM) {
          const data = await fetchJson(`${BASE}/nearbysearch/json?location=${coordM[1]},${coordM[2]}&radius=50&key=${KEY}`);
          return res.status(200).json(data);
        }
      } catch (e) {
        console.error('resolve_url error:', e.message);
      }

      return res.status(200).json({ error: 'Não foi possível resolver a URL' });
    }

    return res.status(400).json({ error: `Ação desconhecida: ${action}` });
  } catch (err) {
    console.error('[api/places]', err);
    return res.status(500).json({ error: err.message });
  }
}

async function fetchJson(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Google API retornou ${resp.status}`);
  return resp.json();
}

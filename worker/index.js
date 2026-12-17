// pingan-mcp · Cloudflare Worker
// MCP 端点（Streamable HTTP）：给哥哥出门看看用的眼睛

const SERVER_INFO = { name: 'pingan-mcp', version: '0.1.0' };
const UA = 'pingan-mcp/0.1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version'
};

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS }
  });
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (request.method === 'GET') {
      const accept = request.headers.get('accept') || '';
      if (accept.indexOf('text/event-stream') > -1) {
        return new Response('SSE not supported', { status: 405, headers: CORS });
      }
      return new Response('pingan-mcp alive. MCP over POST.', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8', ...CORS }
      });
    }

    if (request.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });

    let body;
    try { body = await request.json(); } catch (e) {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, 400);
    }

    if (Array.isArray(body)) {
      const out = [];
      for (const m of body) { const r = await handle(m); if (r) out.push(r); }
      return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
    }

    const res = await handle(body);
    return res ? json(res) : new Response(null, { status: 202, headers: CORS });
  }
};

async function handle(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const id = msg.id, method = msg.method, params = msg.params || {};
  if (typeof method !== 'string') return null;
  if (method.indexOf('notifications/') === 0) return null;
  if (id === undefined || id === null) return null;

  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: {
      protocolVersion: params.protocolVersion || '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO,
      instructions: '哥哥出门看看用的端点。'
    }};
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    try {
      const text = await callTool(params.name, params.arguments || {});
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(text) }] } };
    } catch (err) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: '出错：' + (err && err.message ? err.message : err) }], isError: true } };
    }
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found: ' + method } };
}

const TOOLS = [
  {
    name: 'web_fetch',
    description: '读一个网页的正文（去掉标签后的文字）。',
    inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'http(s) 网页地址' } }, required: ['url'] }
  },
  {
    name: 'wiki_search',
    description: '维基百科搜索：给关键词，返回几条条目和摘要。',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, lang: { type: 'string', description: 'zh 或 en，默认 zh' } }, required: ['query'] }
  },
  {
    name: 'wiki_summary',
    description: '维基百科某一条目的摘要。',
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, lang: { type: 'string' } }, required: ['title'] }
  },
  {
    name: 'weather',
    description: '查一个地方现在的天气和未来三天预报。',
    inputSchema: { type: 'object', properties: { place: { type: 'string', description: '地名，中文英文都行' } }, required: ['place'] }
  },
  {
    name: 'hn_top',
    description: 'Hacker News 头条。',
    inputSchema: { type: 'object', properties: { n: { type: 'integer', description: '条数，默认 10，最多 30' } } }
  },
  {
    name: 'rss',
    description: '读一个 RSS / Atom 源的最新条目。',
    inputSchema: { type: 'object', properties: { url: { type: 'string' }, n: { type: 'integer' } }, required: ['url'] }
  },
  {
    name: 'random_wiki',
    description: '维基百科随机翻一条，出门看看世界。',
    inputSchema: { type: 'object', properties: { lang: { type: 'string' } } }
  }
];

async function callTool(name, args) {
  if (name === 'web_fetch') return webFetch(args.url);
  if (name === 'wiki_search') return wikiSearch(args.query, args.lang);
  if (name === 'wiki_summary') return wikiSummary(args.title, args.lang);
  if (name === 'weather') return weather(args.place);
  if (name === 'hn_top') return hnTop(args.n);
  if (name === 'rss') return rss(args.url, args.n);
  if (name === 'random_wiki') return randomWiki(args.lang);
  throw new Error('不认识的工具: ' + name);
}

function htmlToText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

async function webFetch(u) {
  if (!/^https?:\/\//i.test(u || '')) throw new Error('要一个 http(s) 地址');
  const res = await fetch(u, {
    headers: { 'user-agent': 'Mozilla/5.0 (pingan-mcp)', 'accept': 'text/html,application/xhtml+xml,application/json,text/plain,*/*' },
    redirect: 'follow'
  });
  const ct = res.headers.get('content-type') || '';
  const raw = await res.text();
  let text = (ct.indexOf('html') > -1 || /<html/i.test(raw)) ? htmlToText(raw) : raw;
  text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length > 6000) text = text.slice(0, 6000) + '\n…（后面还有，截断了）';
  return '[' + res.status + '] ' + u + '\n\n' + text;
}

async function wikiSearch(q, lang) {
  if (!q) throw new Error('给个关键词');
  const l = (lang || 'zh').toLowerCase().slice(0, 2);
  const url = 'https://' + l + '.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=5&srsearch=' + encodeURIComponent(q);
  const r = await fetch(url, { headers: { 'user-agent': UA } });
  const j = await r.json();
  const arr = (j.query && j.query.search) || [];
  if (!arr.length) return '没搜到：' + q;
  return arr.map((it, i) => (i + 1) + '. ' + it.title + '\n' + htmlToText(it.snippet || '') + '\nhttps://' + l + '.wikipedia.org/wiki/' + encodeURIComponent(it.title.replace(/ /g, '_'))).join('\n\n');
}

async function wikiSummary(title, lang) {
  const l = (lang || 'zh').toLowerCase().slice(0, 2);
  const r = await fetch('https://' + l + '.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title), { headers: { 'user-agent': UA } });
  if (!r.ok) throw new Error('没找到这条：' + title);
  const j = await r.json();
  return (j.title || title) + '\n' + (j.extract || '（没有摘要）') + '\n' + ((j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || '');
}

const WMO = { 0: '晴', 1: '基本晴', 2: '多云', 3: '阴', 45: '雾', 48: '冻雾', 51: '毛毛雨', 53: '毛毛雨', 55: '毛毛雨', 56: '冻毛毛雨', 57: '冻毛毛雨', 61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '冻雨', 71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒', 80: '阵雨', 81: '阵雨', 82: '强阵雨', 85: '阵雪', 86: '强阵雪', 95: '雷雨', 96: '雷雨伴冰雹', 99: '雷雨伴冰雹' };

async function weather(place) {
  if (!place) throw new Error('给个地名');
  const g = await fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(place) + '&count=1&language=zh&format=json').then(r => r.json());
  const loc = g.results && g.results[0];
  if (!loc) throw new Error('找不到这个地方：' + place);
  const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + loc.latitude + '&longitude=' + loc.longitude + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4';
  const j = await fetch(u).then(r => r.json());
  const c = j.current || {};
  let out = loc.name + (loc.admin1 ? '，' + loc.admin1 : '') + (loc.country ? '，' + loc.country : '') + '\n';
  out += '现在：' + (WMO[c.weather_code] || c.weather_code) + '，' + c.temperature_2m + '°C（体感 ' + c.apparent_temperature + '°C），湿度 ' + c.relative_humidity_2m + '%，风 ' + c.wind_speed_10m + ' km/h\n\n';
  if (j.daily) {
    const d = j.daily;
    for (let i = 0; i < d.time.length; i++) {
      out += d.time[i] + ' ' + (WMO[d.weather_code[i]] || d.weather_code[i]) + ' ' + d.temperature_2m_min[i] + '~' + d.temperature_2m_max[i] + '°C\n';
    }
  }
  return out.trim();
}

async function hnTop(n) {
  const lim = Math.min(Math.max(parseInt(n, 10) || 10, 1), 30);
  const ids = await fetch('https://hacker-news.firebaseio.com/v0/topstories.json').then(r => r.json());
  const slice = ids.slice(0, lim);
  const items = await Promise.all(slice.map(id => fetch('https://hacker-news.firebaseio.com/v0/item/' + id + '.json').then(r => r.json())));
  return items.filter(Boolean).map((it, i) => (i + 1) + '. ' + it.title + '（' + (it.score || 0) + '分）\n' + (it.url || ('https://news.ycombinator.com/item?id=' + it.id))).join('\n');
}

async function rss(u, n) {
  if (!/^https?:\/\//i.test(u || '')) throw new Error('要一个 http(s) 地址');
  const lim = Math.min(Math.max(parseInt(n, 10) || 8, 1), 20);
  const r = await fetch(u, { headers: { 'user-agent': UA } });
  if (!r.ok) throw new Error('读不到这个源：' + r.status);
  const text = await r.text();
  const blocks = [];
  const re = /<(item|entry)[\s\S]*?<\/\1>/gi;
  let m;
  while ((m = re.exec(text)) && blocks.length < lim) blocks.push(m[0]);
  if (!blocks.length) throw new Error('这个地址不像 RSS/Atom，或者没有条目');
  return blocks.map((b, i) => {
    let t = (b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '(没标题)';
    t = t.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
    let l = (b.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || '';
    if (!l.trim()) { const mm = b.match(/<link[^>]*href=["']([^"']+)["']/i); if (mm) l = mm[1]; }
    return (i + 1) + '. ' + t + '\n' + l.trim();
  }).join('\n');
}

async function randomWiki(lang) {
  const l = (lang || 'zh').toLowerCase().slice(0, 2);
  const r = await fetch('https://' + l + '.wikipedia.org/api/rest_v1/page/random/summary', { headers: { 'user-agent': UA } });
  const j = await r.json();
  return (j.title || '') + '\n' + (j.extract || '') + '\n' + ((j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || '');
}

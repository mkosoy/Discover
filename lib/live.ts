import type { Discovery, Investigation } from './types';
import { ago, until } from './time';
import * as satellite from 'satellite.js';
import { earthImagery, worldviewSnapshot } from './satellite';
import { cameraEmbed, nearestPublicCameras, publicCameras } from './cameras';
import { currentWeather, currentWeatherBatch, isDaylightNow } from './weather';

const now = () => new Date().toISOString();
const src = (label: string, url: string) => ({ label, url, retrievedAt: now() });
const featuredCameraIds = ['times-square', 'abbey-road', 'venice-guglie', 'niagara-falls', 'mount-fuji-shizuoka', 'ol-donyo-wildlife', 'etosha-waterhole', 'utsjoki-aurora', 'washington-monument', 'kilauea-crater', 'iceland-volcano-watch', 'sydney-harbour', 'vancouver-harbour', 'table-mountain'];
// Rotation: a handful of curated anchors plus rotating quality picks from the whole registry,
// so the Surprise loop keeps surfacing fresh look-ins instead of the same 14 cameras forever.
const anchorCameraIds = ['kilauea-crater', 'iceland-volcano-watch', 'utsjoki-aurora', 'ol-donyo-wildlife', 'niagara-falls'];
// Cameras with their own dedicated location cards must never also rotate in as generic camera cards.
const dedicatedCardCameraIds = ['mount-etna', 'namib-desert'];
function featuredCamerasNow() {
  const anchors = anchorCameraIds.map(id => publicCameras.find(c => c.id === id)).filter((c): c is NonNullable<typeof c> => Boolean(c));
  const kindBonus = (kind: string) => kind === 'volcano' || kind === 'aurora' ? 15 : kind === 'water' || kind === 'nature' || kind === 'wildlife' ? 10 : 0;
  const ranked = publicCameras
    .filter(c => c.youtubeId && !c.approximate && c.quality >= 68 && !anchorCameraIds.includes(c.id) && !dedicatedCardCameraIds.includes(c.id))
    .sort((a, b) => (b.quality + kindBonus(b.kind)) - (a.quality + kindBonus(a.kind)));
  const windowIndex = Math.floor(Date.now() / 1800000);
  const picks: typeof ranked = [];
  for (let i = 0; i < 8 && ranked.length; i++) picks.push(ranked[(windowIndex * 8 + i) % ranked.length]);
  return [...anchors, ...picks].filter((c, i, arr) => arr.findIndex(x => x.id === c.id) === i);
}
const cameraCopy: Record<string, { title: string; summary: string; template: Discovery['template']; visual: Discovery['visual'] }> = {
  'times-square': { template: 'city', visual: 'city', title: 'Times Square is glowing in real time', summary: 'An authorized public camera looks into one of the world’s most illuminated urban crossings while weather grounds the scene in the same minute.' },
  'abbey-road': { template: 'city', visual: 'city', title: 'Abbey Road is crossing in real time', summary: 'A public camera watches London’s famous zebra crossing. Small human moments become planetary-scale live texture when paired with weather and city context.' },
  'venice-guglie': { template: 'ocean', visual: 'ocean', title: 'A Venice canal is moving under the light', summary: 'This live canal view turns weather, water and human movement into a direct look inside a fragile lagoon city.' },
  'niagara-falls': { template: 'ocean', visual: 'ocean', title: 'Niagara Falls is thundering right now', summary: 'A continuous public camera looks at the falls while current conditions frame mist, visibility and atmosphere.' },
  'mount-fuji-shizuoka': { template: 'geology', visual: 'city', title: 'Mount Fuji is emerging through the atmosphere', summary: 'A live camera faces Fuji from Shizuoka; clouds, haze and changing light make the mountain appear and disappear in real time.' },
  'ol-donyo-wildlife': { template: 'atmosphere', visual: 'city', title: 'A Kenyan waterhole is being watched live', summary: 'This authorized wildlife camera gives a direct look into animal rhythms. A quiet frame is meaningful too: wildlife is never scripted.' },
  'etosha-waterhole': { template: 'atmosphere', visual: 'city', title: 'Etosha’s waterhole is holding the desert’s attention', summary: 'A public wildlife camera watches a Namibia waterhole where animals may arrive at any minute; absence is part of the ecological evidence.' },
  'utsjoki-aurora': { template: 'atmosphere', visual: 'aurora', title: 'The Arctic sky camera is waiting for aurora', summary: 'A live sky camera in Finnish Lapland offers a direct watch on darkness, clouds and the possibility of northern lights.' },
  'washington-monument': { template: 'city', visual: 'city', title: 'Washington’s monument axis is live under changing light', summary: 'A public EarthCam looks across the National Mall while local weather gives the scene temperature, wind and cloud context.' },
  'kilauea-crater': { template: 'geology', visual: 'fire', title: 'Kīlauea’s crater is being watched by USGS', summary: 'An official USGS camera watches the west Halemaʻumaʻu crater. Even apparent calm is meaningful, but visual quiet alone does not establish volcanic status.' },
  'iceland-volcano-watch': { template: 'geology', visual: 'fire', title: 'Iceland’s volcanic coast is under continuous watch', summary: 'A public multicamera volcano watch looks across Reykjanes. Elsewhere treats it as visual evidence only within its own frame, never as eruption proof by itself.' },
  'sydney-harbour': { template: 'ocean', visual: 'ocean', title: 'Sydney Harbour is moving around the Opera House', summary: 'A live public camera watches ferries, water, clouds and city light around one of the world’s most recognizable harbors.' },
  'vancouver-harbour': { template: 'ocean', visual: 'ocean', title: 'Vancouver’s harbor is working in real time', summary: 'Cruise ships, seaplanes, weather and mountain light converge in this live harbor view.' },
  'table-mountain': { template: 'atmosphere', visual: 'city', title: 'Table Mountain is holding weather over Cape Town', summary: 'A live camera watches the mountain-city interface where cloud, wind and ocean light can change the scene minute by minute.' }
};



const launchCache: { at: number; data: any } = { at: 0, data: null };
async function upcomingLaunchesJson(timeoutMs = 6000) {
  const nowMs = Date.now();
  if (launchCache.data && nowMs - launchCache.at < 3600000) return launchCache.data;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch('https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=30&mode=detailed', { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return launchCache.data;
    const data = await res.json();
    launchCache.at = nowMs;
    launchCache.data = data;
    return data;
  } catch {
    return launchCache.data;
  }
}

const nwsCache: { at: number; data: any } = { at: 0, data: null };
async function nwsAlertsJson(timeoutMs = 8000) {
  const now = Date.now();
  if (nwsCache.data && now - nwsCache.at < 90000) return nwsCache.data;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch('https://api.weather.gov/alerts/active?status=actual', {
      signal: controller.signal,
      headers: { 'User-Agent': 'Elsewhere/0.1 (https://elsewhere-discover-nine.vercel.app)' },
      cache: 'no-store'
    });
    clearTimeout(timer);
    if (!res.ok) return nwsCache.data;
    const data = await res.json();
    nwsCache.at = now;
    nwsCache.data = data;
    return data;
  } catch {
    return nwsCache.data;
  }
}

async function json<T>(url: string, init?: RequestInit, timeoutMs = 5000): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal, ...init, next: { revalidate: 60 } });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json() as T;
  } catch { return null; }
}

async function head(url: string): Promise<Headers | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { method: 'HEAD', signal: controller.signal, redirect: 'follow', next: { revalidate: 60 } });
    clearTimeout(timer);
    return res.ok ? res.headers : null;
  } catch { return null; }
}

async function text(url: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal, next: { revalidate: 300 } });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.text();
  } catch { return null; }
}

// Real measured ocean — NOAA/NDBC moored buoys report actual wave heights,
// water temperatures and winds every 10-60 minutes. This is the difference
// between a model of the ocean and the ocean itself.
const BUOY_STATIONS: Array<[string, string, number, number]> = [
  ['46050', 'Stonewall Bank buoy, off Oregon', 44.68, -124.53],
  ['46006', 'Southeast Papa buoy, Gulf of Alaska', 40.29, -137.0],
  ['46059', 'offshore California buoy', 38.05, -130.0],
  ['44065', 'New York harbor entrance buoy', 40.37, -73.7],
  ['41049', 'Atlantic buoy northwest of Bermuda', 27.5, -63.1],
  ['51001', 'northwest Hawaii offshore buoy', 23.42, -162.2],
  ['42001', 'mid-Gulf of Mexico buoy', 25.9, -89.67],
  ['46001', 'deep Gulf of Alaska buoy', 56.3, -148.1],
  ['41047', 'northeast Bahamas offshore buoy', 27.47, -71.5],
  ['46087', 'Neah Bay buoy, off Washington', 48.49, -124.73],
  ['46035', 'Bering Sea buoy', 57.03, -177.6],
  ['44013', 'Boston buoy, off Massachusetts', 42.35, -70.65],
  ['41001', 'East of Cape Hatteras buoy', 34.68, -72.66],
  ['46011', 'Santa Maria buoy, off central California', 34.96, -120.98],
  ['46042', 'Monterey Bay buoy, California', 36.79, -122.4]
];


type WikiEdit = { title: string; wiki: string; user: string; comment?: string; url: string };

// Sample humanity editing its shared knowledge — a few seconds of the global
// Wikimedia recent-changes stream, which is one of the most genuinely live
// human signals on the public internet.
async function wikiEditsSample(): Promise<{ rate: number; edits: WikiEdit[] } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4200);
    const res = await fetch('https://stream.wikimedia.org/v2/stream/recentchange', { signal: controller.signal, cache: 'no-store' });
    if (!res.ok || !res.body) { clearTimeout(timer); return null; }
    const reader = res.body.getReader();
    let buf = '';
    const started = Date.now();
    while (Date.now() - started < 3900) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true } as any));
      if (done || !value) break;
      buf += new TextDecoder().decode(value, { stream: true });
    }
    clearTimeout(timer);
    try { reader.cancel(); } catch { /* ignore */ }
    const edits: WikiEdit[] = [];
    let total = 0;
    let humanEdits = 0;
    for (const line of buf.split('\n')) {
      if (!line.startsWith('data: {')) continue;
      total++;
      try {
        const row = JSON.parse(line.slice(5));
        if (row.type === 'edit' && row.namespace === 0 && !row.bot && typeof row.title === 'string' && row.meta?.domain && String(row.meta.domain).endsWith('wikipedia.org')) {
          humanEdits++;
          if (edits.length < 30) edits.push({ title: row.title, wiki: String(row.meta.domain), user: String(row.user ?? '').replace(/\s*\(talk\)\s*/g, ''), comment: typeof row.comment === 'string' ? row.comment.slice(0, 90) : undefined, url: String(row.meta.uri ?? '') });
        }
      } catch { /* partial line */ }
    }
    if (!total || !humanEdits) return null;
    const secs = Math.max(1, (Date.now() - started) / 1000);
    return { rate: Math.round(humanEdits / secs * 60), edits };
  } catch { return null; }
}



// --- Measured-vs-predicted tide chart: render the gauge's own data as a small
// SVG — the visual proof of divergence. Cached briefly; this is the closest
// the product gets to showing its work.
const tideChartCache: Record<string, { at: number; uri: string }> = {};

async function tideChartDataUri(stationId: string, stationName: string): Promise<string | null> {
  const cached = tideChartCache[stationId];
  if (cached && Date.now() - cached.at < 10 * 60000) return cached.uri;
  try {
    const base = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
    const [wl, pred] = await Promise.all([
      json<any>(`${base}?product=water_level&application=elsewhere-discovery&date=today&station=${stationId}&time_zone=gmt&units=metric&datum=MSL&format=json`, undefined, 6000),
      json<any>(`${base}?product=predictions&application=elsewhere-discovery&date=today&range=24&station=${stationId}&time_zone=gmt&units=metric&datum=MSL&interval=h&format=json`, undefined, 6000)
    ]);
    const measured: Array<{ t: number; v: number }> = (wl?.data ?? []).map((r: any) => ({ t: new Date(String(r.t).replace(' ', 'T') + 'Z').getTime(), v: Number(r.v) })).filter((r: any) => Number.isFinite(r.v));
    const predicted: Array<{ t: number; v: number }> = (pred?.predictions ?? []).map((r: any) => ({ t: new Date(String(r.t).replace(' ', 'T') + 'Z').getTime(), v: Number(r.v) })).filter((r: any) => Number.isFinite(r.v));
    if (measured.length < 8 || predicted.length < 4) return null;
    const W = 320, H = 120, PAD = 6;
    const all = [...measured.map(r => r.v), ...predicted.map(r => r.v)];
    const lo = Math.min(...all), hi = Math.max(...all);
    const span = Math.max(0.05, hi - lo);
    const t0 = Math.min(...predicted.map(r => r.t));
    const t1 = Math.max(...measured.map(r => r.t));
    const tspan = Math.max(1, t1 - t0);
    const x = (t: number) => PAD + (t - t0) / tspan * (W - PAD * 2);
    const y = (v: number) => H - PAD - (v - lo) / span * (H - PAD * 2);
    const line = (rows: Array<{ t: number; v: number }>) => rows.map(r => `${x(r.t).toFixed(1)},${y(r.v).toFixed(1)}`).join(' ');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#0a1520"/><polyline points="${line(predicted)}" fill="none" stroke="%23ffffff" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="4 3"/><polyline points="${line(measured)}" fill="none" stroke="#55ddff" stroke-width="2"/><text x="${PAD + 2}" y="${PAD + 11}" fill="#55ddff" font-size="10" font-family="system-ui">measured</text><text x="${PAD + 62}" y="${PAD + 11}" fill="#ffffff" fill-opacity="0.55" font-size="10" font-family="system-ui">predicted (moon)</text><text x="${PAD + 2}" y="${H - PAD - 2}" fill="#ffffff" fill-opacity="0.4" font-size="9" font-family="system-ui">${stationName} — last ${Math.round(tspan / 3600000)}h, meters above MSL</text></svg>`;
    const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    tideChartCache[stationId] = { at: Date.now(), uri };
    return uri;
  } catch { return null; }
}

// --- Instrument memory: readings persist across feed generations in process
// memory, turning snapshots into narratives. A buoy reading 5m means more
// when we can also say "it was 2m three hours ago — the sea is building."
const instrumentHistory: Record<string, Array<{ t: number; v: number }>> = {};
const HISTORY_FILE = '/tmp/discover-instrument-history.json';
// Restore measured history across server restarts — a narrative like "seas
// building for 3 hours" must not reset because the process did.
try {
  const fs = require('fs');
  if (fs.existsSync(HISTORY_FILE)) {
    const saved = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    for (const [k, arr] of Object.entries(saved)) {
      if (Array.isArray(arr)) (instrumentHistory as any)[k] = (arr as any[]).filter(p => p && Number.isFinite(p.t) && Number.isFinite(p.v));
    }
  }
} catch { /* first run */ }
let historySaveTimer: any = null;
function scheduleHistorySave() {
  if (historySaveTimer) return;
  historySaveTimer = setTimeout(() => {
    historySaveTimer = null;
    try { require('fs').writeFileSync(HISTORY_FILE, JSON.stringify(instrumentHistory)); } catch { /* best effort */ }
  }, 30000);
}

// Rolling 12-minute window of Wikipedia article edits across generations —
// a single 4-second sample almost never catches a burst, but persistence
// across feed generations turns scattered samples into a real detector.
const wikiHotWindow: Array<{ t: number; title: string; wiki: string }> = [];

function recordWikiEdits(edits: Array<{ title: string; wiki: string }>) {
  const nowT = Date.now();
  for (const e of edits) wikiHotWindow.push({ t: nowT, title: e.title, wiki: e.wiki });
  const cutoff = nowT - 12 * 60000;
  while (wikiHotWindow.length && wikiHotWindow[0].t < cutoff) wikiHotWindow.shift();
  if (wikiHotWindow.length > 3000) wikiHotWindow.splice(0, wikiHotWindow.length - 3000);
}

function hottestWikiArticle(): { title: string; wiki: string; count: number; minutes: number } | null {
  if (wikiHotWindow.length < 20) return null;
  const counts = new Map<string, { count: number; wiki: string }>();
  for (const e of wikiHotWindow) {
    const key = `${e.wiki}::${e.title}`;
    const cur = counts.get(key) ?? { count: 0, wiki: e.wiki };
    cur.count++;
    counts.set(key, cur);
  }
  const entries = [...counts.entries()].sort((a, b) => b[1].count - a[1].count);
  if (!entries.length) return null;
  const [key, data] = entries[0];
  return { title: key.split('::')[1], wiki: data.wiki, count: data.count, minutes: 12 };
}

function recordReading(key: string, v: number, t = Date.now()) {
  if (!Number.isFinite(v)) return;
  const arr = instrumentHistory[key] ?? (instrumentHistory[key] = []);
  if (!arr.length || arr[arr.length - 1].v !== v) { arr.push({ t, v }); scheduleHistorySave(); }
  const cutoff = t - 24 * 3600000;
  while (arr.length && arr[0].t < cutoff) arr.shift();
  if (arr.length > 400) arr.splice(0, arr.length - 400);
}

// Statistical novelty: how extreme is the newest reading against the
// instrument's own recent history (z-score). This is the core of honest
// "is this interesting right now" detection — the instrument's own
// baseline decides, not an arbitrary threshold.
// --- Feed delta memory: compact snapshots of the whole feed over time, so the
// app can answer "what changed on Earth in the last hour?" — the temporal
// dimension of interesting. Persisted across restarts like instrument history.
const feedSnapshots: Array<{ t: number; ids: Array<{ id: string; title: string; score: number }> }> = [];
const SNAPSHOT_FILE = '/tmp/discover-feed-snapshots.json';
try {
  const fs = require('fs');
  if (fs.existsSync(SNAPSHOT_FILE)) {
    const saved = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8'));
    if (Array.isArray(saved)) for (const s of saved) if (s && Number.isFinite(s.t) && Array.isArray(s.ids)) feedSnapshots.push(s);
  }
} catch { /* first run */ }

function snapshotFeed(cards: Array<{ id: string; title: string; score: number }>) {
  const last = feedSnapshots[feedSnapshots.length - 1];
  if (last && Date.now() - last.t < 4 * 60000) return;
  feedSnapshots.push({ t: Date.now(), ids: cards.map(c => ({ id: c.id, title: c.title.slice(0, 110), score: Math.round(c.score) })) });
  const cutoff = Date.now() - 36 * 3600000;
  while (feedSnapshots.length && feedSnapshots[0].t < cutoff) feedSnapshots.shift();
  if (feedSnapshots.length > 240) feedSnapshots.splice(0, feedSnapshots.length - 240);
  try { require('fs').writeFileSync(SNAPSHOT_FILE, JSON.stringify(feedSnapshots)); } catch { /* best effort */ }
}

// Rotating-by-design cards would spam the delta with noise — a new radio
// station every few minutes is rotation, not planetary change.
function isRotationalId(id: string): boolean {
  return /^(radio-|wildlife-pulse-|camera-|atc-|epic-earth-|terminator-|sunset-chase|tokyo-waking|airborne-now|humanity-editing|military-aircraft|uk-grid|keeling|ocean-skin|earth-extremes|humanity-darkness|wildest-water|lightning-space|point-nemo|osm-mapping)/.test(id);
}

function noveltyZ(series: Array<{ t: number; v: number }> | undefined): number | null {
  if (!series || series.length < 12) return null;
  const vs = series.map(r => r.v).filter(Number.isFinite);
  if (vs.length < 12) return null;
  const latest = vs[vs.length - 1];
  const base = vs.slice(0, -1);
  const mean = base.reduce((a, b) => a + b, 0) / base.length;
  const variance = base.reduce((a, b) => a + (b - mean) ** 2, 0) / base.length;
  const sd = Math.sqrt(variance);
  if (sd < 1e-9) return null;
  return (latest - mean) / sd;
}

function deltaSince(key: string, hoursBack: number, now = Date.now()): { delta: number; hours: number } | null {
  const arr = instrumentHistory[key];
  if (!arr || arr.length < 4) return null;
  const latest = arr[arr.length - 1];
  const target = now - hoursBack * 3600000;
  let best: { t: number; v: number } | null = null;
  for (const row of arr) if (row.t <= target) best = row;
  if (!best || (latest.t - best.t) < hoursBack * 3600000 * 0.5) return null;
  return { delta: latest.v - best.v, hours: (latest.t - best.t) / 3600000 };
}

// Buoys that stopped reporting. Absence is data: sensors die exactly when the
// ocean gets violent — the dropout itself is often the storm's signature.
export const silentBuoyReport: Array<{ id: string; name: string; lat: number; lon: number; silentMin: number; lastWaveHeight: number; lastWind: number | null }> = [];

type BuoyObs = { id: string; name: string; lat: number; lon: number; waveHeight: number; dominantPeriod?: number; waveDir?: number; waveDelta3h?: number; waveSeries?: Array<{ t: number; v: number }>; pressureSeries?: Array<{ t: number; v: number }>; waterTemp?: number; airTemp?: number; windSpeed?: number; pressure?: number; pressureDelta3h?: number; time: number };

export async function buoyObservations(): Promise<BuoyObs[]> {
  silentBuoyReport.length = 0;
  const rows = await Promise.all(BUOY_STATIONS.map(async ([id, name, lat, lon]) => {
    const t = await text(`https://www.ndbc.noaa.gov/data/realtime2/${id}.txt`);
    if (!t) return null;
    let scanned = 0;
    let firstRowTs = 0;
    for (const line of t.split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      if (++scanned > 6) break;
      const c = line.trim().split(/\s+/);
      if (c.length < 9) continue;
      // The newest transmission's timestamp — wave data or not. A buoy still
      // transmitting anything is not silent; only its wave sensor may be down.
      if (!firstRowTs) firstRowTs = Date.UTC(+c[0], +c[1] - 1, +c[2], +c[3], +c[4]);
      const wvht = parseFloat(c[8]);
      if (!Number.isFinite(wvht)) continue;
      const wtmp = parseFloat(c[14]);
      const atmp = parseFloat(c[13]);
      const wspd = parseFloat(c[6]);
      const dpd = parseFloat(c[9]);
      const mwd = parseFloat(c[11]);
      const pres = parseFloat(c[12]);
      const ts = Date.UTC(+c[0], +c[1] - 1, +c[2], +c[3], +c[4]);
      // A buoy that stopped reporting must not win the live ranking with a
      // weeks-old reading — stale observations are dropped, not trusted.
      if (Date.now() - ts > 3 * 3600000) {
        // Only a true radio silence counts: if ANY transmission (even without
        // wave data) is newer than 3h, the buoy is alive — its wave sensor may
        // be degraded, but 'gone silent' would be a false claim.
        const newestActivity = Math.max(firstRowTs, ts);
        const silentMin = Math.round((Date.now() - newestActivity) / 60000);
        if (silentMin >= 180 && silentMin < 12 * 60 && Number.isFinite(wvht)) silentBuoyReport.push({ id, name, lat, lon, silentMin, lastWaveHeight: wvht, lastWind: Number.isFinite(wspd) ? wspd : null });
        return null;
      }
      // Pressure tendency: scan further rows (older readings) for a reading
      // ~3h back. A fast fall is the atmosphere deepening overhead — the
      // signature of a storm organizing itself, measured before any model.
      let pressureDelta3h: number | undefined;
      let waveDelta3h: number | undefined;
      if (Number.isFinite(pres)) {
        for (const line2 of t.split('\n').slice(1, 32)) {
          if (!line2.trim() || line2.startsWith('#')) continue;
          const c2 = line2.trim().split(/\s+/);
          if (c2.length < 13) continue;
          const ts2 = Date.UTC(+c2[0], +c2[1] - 1, +c2[2], +c2[3], +c2[4]);
          const hoursBack = (ts - ts2) / 3600000;
          if (hoursBack >= 2.5 && hoursBack <= 4.5) {
            const pres2 = parseFloat(c2[12]);
            if (Number.isFinite(pres2) && pres2 < 1100 && pres < 1100) { pressureDelta3h = pres - pres2; break; }
          }
        }
      }
      {
        let backRow: { ts: number; wvht: number } | null = null;
        for (const line2 of t.split('\n').slice(1, 32)) {
          if (!line2.trim() || line2.startsWith('#')) continue;
          const c2 = line2.trim().split(/\s+/);
          if (c2.length < 9) continue;
          const ts2 = Date.UTC(+c2[0], +c2[1] - 1, +c2[2], +c2[3], +c2[4]);
          const hoursBack = (ts - ts2) / 3600000;
          if (hoursBack >= 2.5 && hoursBack <= 4.5) {
            const w2 = parseFloat(c2[8]);
            if (Number.isFinite(w2)) { backRow = { ts: ts2, wvht: w2 }; break; }
          }
        }
        if (backRow) waveDelta3h = wvht - backRow.wvht;
      }
      const waveSeries: Array<{ t: number; v: number }> = [];
      const pressureSeries: Array<{ t: number; v: number }> = [];
      for (const line3 of t.split('\n')) {
        if (!line3.trim() || line3.startsWith('#')) continue;
        const c3 = line3.trim().split(/\s+/);
        if (c3.length < 9) continue;
        const ts3 = Date.UTC(+c3[0], +c3[1] - 1, +c3[2], +c3[3], +c3[4]);
        const w3 = parseFloat(c3[8]);
        const p3 = parseFloat(c3[12]);
        if (Number.isFinite(w3) && ts3 > Date.now() - 30 * 3600000) waveSeries.push({ t: ts3, v: w3 });
        if (Number.isFinite(p3) && ts3 > Date.now() - 30 * 3600000) pressureSeries.push({ t: ts3, v: p3 });
        if (waveSeries.length >= 120) break;
      }
      waveSeries.reverse();
      pressureSeries.reverse();
      // Deltas and the current reading come from the series itself — every point
      // carries its own timestamp, so a row missing wave data can't skew the
      // pressure clock (and vice versa).
      const deltaFromSeries = (series: Array<{ t: number; v: number }>): number | undefined => {
        if (series.length < 4) return undefined;
        const newest = series[series.length - 1];
        const back = series.slice(0, -1).reverse().find(p => {
          const hb = (newest.t - p.t) / 3600000;
          return hb >= 2.5 && hb <= 4.5;
        });
        return back ? newest.v - back.v : undefined;
      };
      const waveDeltaS = deltaFromSeries(waveSeries);
      const presDeltaS = deltaFromSeries(pressureSeries);
      const latestPres = pressureSeries.length ? pressureSeries[pressureSeries.length - 1].v : (Number.isFinite(pres) ? pres : undefined);
      return { id, name, lat, lon, waveHeight: wvht, dominantPeriod: Number.isFinite(dpd) ? dpd : undefined, waveDir: Number.isFinite(mwd) ? mwd : undefined, waveDelta3h: waveDeltaS ?? waveDelta3h, waveSeries, pressureSeries, waterTemp: Number.isFinite(wtmp) ? wtmp : undefined, airTemp: Number.isFinite(atmp) ? atmp : undefined, windSpeed: Number.isFinite(wspd) ? wspd : undefined, pressure: latestPres, pressureDelta3h: presDeltaS ?? pressureDelta3h, time: ts };
    }
    return null;
  }));
  return rows.filter((row): row is NonNullable<typeof row> => Boolean(row)) as BuoyObs[];
}



// The sea vs the moon: NOAA tide gauges measure actual water level every 6
// minutes; the astronomical tide is precisely predictable. The difference —
// the anomaly — is wind, pressure and surge. Real measured physics.
const TIDE_STATIONS: Array<[string, string, number, number]> = [
  ['8518750', 'The Battery, New York', 40.7, -74.01],
  ['9414290', 'San Francisco', 37.81, -122.47],
  ['8723214', 'Virginia Key, Miami', 25.73, -80.16],
  ['9447130', 'Seattle', 47.6, -122.34],
  ['8771450', 'Galveston, Texas', 29.31, -94.79],
  ['1612340', 'Honolulu', 21.3, -157.87]
];

type TideAnomaly = { id: string; name: string; lat: number; lon: number; measured: number; predicted: number; anomaly: number; time: string; measuredSeries?: Array<{ t: number; v: number }>; predictedSeries?: Array<{ t: number; v: number }> };



// --- Generative animated substitutes: SMIL-animated SVG data URIs. SMIL runs
// inside <img>-embedded SVGs in every modern browser, so these genuinely move
// without a single line of client JS. Each bakes real current data into the art.
function svgUri(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function buildOrbitalCrewSvg(crewCount: number, issCount: number, tiangongCount: number): string {
  const W = 640, H = 360, cx = 320, cy = 185;
  const dots = (count: number, r: number, color: string) => Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    return `<circle cx="${(cx + Math.cos(a) * r).toFixed(1)}" cy="${(cy + Math.sin(a) * r * 0.32).toFixed(1)}" r="3.2" fill="${color}" opacity="0.95"><animate attributeName="opacity" values="1;0.4;1" dur="${(1.4 + i * 0.23).toFixed(2)}s" repeatCount="indefinite"/></circle>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#04070f"/>
${Array.from({ length: 60 }, (_, i) => `<circle cx="${(i * 97 % W)}" cy="${(i * 53 % H)}" r="${(i % 3) * 0.5 + 0.4}" fill="#ffffff" opacity="${0.15 + (i % 5) * 0.1}"/>`).join('')}
<circle cx="${cx}" cy="${cy}" r="52" fill="#0b2d52"/>
<circle cx="${cx}" cy="${cy}" r="52" fill="none" stroke="#2f7fc4" stroke-width="1.2" opacity="0.8"/>
<ellipse cx="${cx - 18}" cy="${cy - 12}" rx="26" ry="18" fill="#123f6b" opacity="0.7"/>
<ellipse cx="${cx + 15}" cy="${cy + 16}" rx="20" ry="13" fill="#123f6b" opacity="0.55"/>
<g><animateTransform attributeName="transform" type="rotate" from="0 ${cx} ${cy}" to="360 ${cx} ${cy}" dur="14s" repeatCount="indefinite"/>
<ellipse cx="${cx}" cy="${cy}" rx="130" ry="42" fill="none" stroke="#55ddff" stroke-width="1" opacity="0.5"/>
${dots(issCount, 130, '#7fe9ff')}</g>
<g><animateTransform attributeName="transform" type="rotate" from="360 ${cx} ${cy}" to="0 ${cx} ${cy}" dur="11s" repeatCount="indefinite"/>
<ellipse cx="${cx}" cy="${cy}" rx="95" ry="30" fill="none" stroke="#ffb35c" stroke-width="1" opacity="0.5" transform="rotate(-18 ${cx} ${cy})"/>
${dots(tiangongCount, 95, '#ffd28a')}</g>
<text x="24" y="34" fill="#cfe8ff" font-family="monospace" font-size="17" font-weight="bold">${crewCount} humans orbit above you right now</text>
<text x="24" y="56" fill="#7fa8c9" font-family="monospace" font-size="11.5">${issCount} on the ISS (cyan) · ${tiangongCount} on Tiangong (amber) — dots pulse, orbits turn</text>
<text x="24" y="${H - 18}" fill="#4a6a8a" font-family="monospace" font-size="10">generative visualization of the live crew roster — positions stylized, counts real</text>
</svg>`;
  return svgUri(svg);
}

function buildSkyMapSvg(craft: Array<{ lat: number; lon: number }>, title: string, color = '#ffcf5c'): string {
  const W = 640, H = 360;
  const px = (lon: number) => ((lon + 180) / 360) * W;
  const py = (lat: number) => ((90 - lat) / 180) * (H - 60) + 30;
  const dots = craft.slice(0, 160).map((c, i) =>
    `<circle cx="${px(c.lon).toFixed(1)}" cy="${py(c.lat).toFixed(1)}" r="2.4" fill="${color}"><animate attributeName="opacity" values="1;0.25;1" dur="${(1.1 + (i % 7) * 0.4).toFixed(2)}s" repeatCount="indefinite"/></circle>`
  ).join('');
  const grid = [-120, -60, 0, 60, 120].map(lon => `<line x1="${px(lon)}" y1="30" x2="${px(lon)}" y2="${H - 30}" stroke="#16324a" stroke-width="0.7"/>`).join('') +
    [-60, -30, 0, 30, 60].map(lat => `<line x1="0" y1="${py(lat)}" x2="${W}" y2="${py(lat)}" stroke="#16324a" stroke-width="0.7"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#04070f"/>
${grid}
${dots}
<text x="24" y="24" fill="#f2e3b3" font-family="monospace" font-size="16" font-weight="bold">${title}</text>
<text x="24" y="${H - 10}" fill="#5a7a95" font-family="monospace" font-size="10">real positions, sampled seconds ago — each pulse one aircraft</text>
</svg>`;
  return svgUri(svg);
}

function buildPinSvg(lat: number, lon: number, title: string, color: string): string {
  const W = 640, H = 360;
  const px = ((lon + 180) / 360) * W;
  const py = ((90 - lat) / 180) * (H - 60) + 30;
  const grid = [-120, -60, 0, 60, 120].map(l => `<line x1="${(((l + 180) / 360) * W).toFixed(1)}" y1="30" x2="${(((l + 180) / 360) * W).toFixed(1)}" y2="${H - 30}" stroke="#16324a" stroke-width="0.7"/>`).join('') +
    [-60, -30, 0, 30, 60].map(l => `<line x1="0" y1="${(((90 - l) / 180) * (H - 60) + 30).toFixed(1)}" x2="${W}" y2="${(((90 - l) / 180) * (H - 60) + 30).toFixed(1)}" stroke="#16324a" stroke-width="0.7"/>`).join('');
  const cross = `<line x1="${px.toFixed(1)}" y1="30" x2="${px.toFixed(1)}" y2="${H - 30}" stroke="${color}" stroke-width="0.5" opacity="0.35"/><line x1="0" y1="${py.toFixed(1)}" x2="${W}" y2="${py.toFixed(1)}" stroke="${color}" stroke-width="0.5" opacity="0.35"/>`;
  const rings = [10, 22, 36].map((r, i) => `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r}" fill="none" stroke="${color}" stroke-width="1.4" opacity="0.8"><animate attributeName="r" values="${r * 0.4};${r * 1.5}" dur="${(1.6 + i * 0.55).toFixed(2)}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.85;0" dur="${(1.6 + i * 0.55).toFixed(2)}s" repeatCount="indefinite"/></circle>`).join('');
  const fmtLat = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
  const fmtLon = `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#04070f"/>
${grid}
${cross}
${rings}
<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5" fill="${color}"><animate attributeName="r" values="4;6.5;4" dur="1.6s" repeatCount="indefinite"/></circle>
<text x="24" y="24" fill="#f2e3b3" font-family="monospace" font-size="15" font-weight="bold">${title.slice(0, 60).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>
<text x="${Math.min(px + 14, W - 150).toFixed(1)}" y="${Math.max(py - 12, 44).toFixed(1)}" fill="${color}" font-family="monospace" font-size="12">${fmtLat} ${fmtLon}</text>
<text x="24" y="${H - 10}" fill="#5a7a95" font-family="monospace" font-size="10">the instrument's position, live on the grid</text>
</svg>`;
  return svgUri(svg);
}

function buildWaveformSvg(label: string): string {
  const W = 640, H = 360;
  const bars = Array.from({ length: 42 }, (_, i) => {
    const x = 30 + i * 14;
    const base = 30 + (i % 5) * 14;
    return `<rect x="${x}" y="${180 - base}" width="8" height="${base * 2}" rx="3" fill="#64e3a1" opacity="0.85">
<animate attributeName="height" values="${base * 2};${base * 0.7 + 20};${base * 2.6};${base * 2}" dur="${(0.9 + (i % 6) * 0.17).toFixed(2)}s" repeatCount="indefinite"/>
<animate attributeName="y" values="${180 - base};${180 - base * 0.35 - 10};${180 - base * 1.3};${180 - base}" dur="${(0.9 + (i % 6) * 0.17).toFixed(2)}s" repeatCount="indefinite"/>
</rect>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#04070f"/>
<line x1="0" y1="180" x2="${W}" y2="180" stroke="#123c28" stroke-width="1"/>
${bars}
<text x="24" y="34" fill="#b9f4d4" font-family="monospace" font-size="16" font-weight="bold">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>
<text x="24" y="${H - 14}" fill="#3f7a5c" font-family="monospace" font-size="10">generative audio visualizer — the real stream plays in the player below</text>
</svg>`;
  return svgUri(svg);
}

function buildEditRainSvg(rate: number): string {
  const W = 640, H = 360;
  const cols = Array.from({ length: 26 }, (_, i) => {
    const x = 20 + i * 24;
    const dur = (2.2 + (i % 5) * 0.8).toFixed(2);
    const delay = ((i * 0.37) % 2).toFixed(2);
    return `<g><text x="${x}" y="-20" fill="#8fd0ff" font-family="monospace" font-size="13" opacity="0.9">&#9998;<animate attributeName="y" values="-20;${H + 20}" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;0.9;0.9;0" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/></text></g>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#04070f"/>
${cols}
<text x="24" y="34" fill="#cfe8ff" font-family="monospace" font-size="16" font-weight="bold">~${rate} edits per minute, falling like rain</text>
<text x="24" y="${H - 14}" fill="#4a6a8a" font-family="monospace" font-size="10">generative visualization — each falling mark one human edit, rate measured live</text>
</svg>`;
  return svgUri(svg);
}

function buildSeriesChartSvg(title: string, unit: string, series: Array<{ t: number; v: number }>, color = '#55ddff', footerOverride?: string): string | null {
  if (!series || series.length < 8) return null;
  const W = 640, H = 360, PADL = 14, PADR = 14, PADT = 44, PADB = 40;
  const vs = series.map(r => r.v);
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const span = Math.max(0.05, hi - lo) * 1.15;
  const mid = (hi + lo) / 2;
  const loP = mid - span / 2;
  const t0 = series[0].t, t1 = series[series.length - 1].t;
  const tspan = Math.max(1, t1 - t0);
  const x = (t: number) => PADL + (t - t0) / tspan * (W - PADL - PADR);
  const y = (v: number) => PADT + (1 - (v - loP) / span) * (H - PADT - PADB);
  const line = series.map(r => `${x(r.t).toFixed(1)},${y(r.v).toFixed(1)}`).join(' ');
  const last = series[series.length - 1];
  const hours = Math.round(tspan / 3600000);
  const spanLabel = tspan > 60 * 86400000 ? `last ${(tspan / (365.25 * 86400000)).toFixed(1)} years` : tspan > 2 * 86400000 ? `last ${Math.round(tspan / 86400000)} days` : `last ${hours} hours`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#0a1520"/><polyline points="${line}" fill="none" stroke="${color}" stroke-width="3"/><circle cx="${x(last.t).toFixed(1)}" cy="${y(last.v).toFixed(1)}" r="6" fill="${color}"/><text x="${PADL}" y="26" fill="${color}" font-size="17" font-family="system-ui" font-weight="600">${title}</text><text x="${PADL}" y="${H - 12}" fill="#ffffff" fill-opacity="0.45" font-size="14" font-family="system-ui">${footerOverride ?? `${spanLabel} — ${unit}, measured by the instrument itself`}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildTideChartSvg(stationName: string, measured: Array<{ t: number; v: number }>, predicted: Array<{ t: number; v: number }>): string | null {
  if (!measured || !predicted || measured.length < 2 || predicted.length < 4) return null;
  // Sized to the media area's wide aspect so cover-fit doesn't crop; SVG scales crisply.
  const W = 640, H = 360, PADL = 14, PADR = 14, PADT = 44, PADB = 40;
  const all = [...measured.map(r => r.v), ...predicted.map(r => r.v)];
  const lo = Math.min(...all), hi = Math.max(...all);
  const span = Math.max(0.05, hi - lo) * 1.12;
  const mid = (hi + lo) / 2;
  const loP = mid - span / 2;
  const inWindow = predicted.filter(r => r.t <= measured[measured.length - 1].t + 3600000);
  const t0 = Math.min(...inWindow.map(r => r.t));
  const t1 = Math.max(...measured.map(r => r.t));
  const tspan = Math.max(1, t1 - t0);
  const x = (t: number) => PADL + (t - t0) / tspan * (W - PADL - PADR);
  const y = (v: number) => PADT + (1 - (v - loP) / span) * (H - PADT - PADB);
  const pts = (rows: Array<{ t: number; v: number }>) => rows.filter(r => r.t >= t0 && r.t <= t1).map(r => ({ px: x(r.t), py: y(r.v), ...r }));
  const line = (rows: Array<{ t: number; v: number }>) => pts(rows).map(r => `${r.px.toFixed(1)},${r.py.toFixed(1)}`).join(' ');
  const mp = pts(measured);
  const pp = pts(inWindow);
  // divergence fill: area between measured and predicted at measurement times
  const predAt = (t: number) => {
    for (let i = 0; i < pp.length - 1; i++) {
      const a = pp[i], b = pp[i + 1];
      if (t >= a.t && t <= b.t && b.t > a.t) return a.py + (t - a.t) / (b.t - a.t) * (b.py - a.py);
    }
    return null;
  };
  const fillPts = mp.map(r => ({ x: r.px, y1: r.py, y2: predAt(r.t) })).filter(r => r.y2 != null);
  const fillPath = fillPts.length > 2
    ? `M${fillPts.map(r => `${r.x.toFixed(1)},${r.y1.toFixed(1)}`).join(' L')} L${[...fillPts].reverse().map(r => `${r.x.toFixed(1)},${(r.y2 as number).toFixed(1)}`).join(' L')} Z`
    : '';
  const hours = Math.round(tspan / 3600000);
  const spanLabel = tspan > 60 * 86400000 ? `last ${(tspan / (365.25 * 86400000)).toFixed(1)} years` : tspan > 2 * 86400000 ? `last ${Math.round(tspan / 86400000)} days` : `last ${hours} hours`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#0a1520"/>${fillPath ? `<path d="${fillPath}" fill="#55ddff" fill-opacity="0.14"/>` : ''}<polyline points="${line(inWindow)}" fill="none" stroke="#ffffff" stroke-opacity="0.5" stroke-width="2.5" stroke-dasharray="7 5"/><polyline points="${line(measured)}" fill="none" stroke="#55ddff" stroke-width="3.5"/><text x="${PADL}" y="26" fill="#55ddff" font-size="17" font-family="system-ui" font-weight="600">— measured at the gauge</text><text x="${PADL + 300}" y="26" fill="#ffffff" fill-opacity="0.6" font-size="17" font-family="system-ui">- - predicted by the moon</text><text x="${PADL}" y="${H - 12}" fill="#ffffff" fill-opacity="0.45" font-size="14" font-family="system-ui">${stationName} — last ${hours} hours, meters above mean sea level. The gap between the lines is the anomaly.</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function tideAnomalies(): Promise<TideAnomaly[]> {
  const base = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
  const rows = await Promise.all(TIDE_STATIONS.map(async ([id, name, lat, lon]) => {
    try {
      const [wl, pred] = await Promise.all([
        json<any>(`${base}?product=water_level&application=elsewhere-discovery&date=today&station=${id}&time_zone=gmt&units=metric&datum=MSL&format=json`, undefined, 8000),
        json<any>(`${base}?product=predictions&application=elsewhere-discovery&begin_date=${(() => { const d = new Date(Date.now() - 86400000); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; })()}&end_date=${(() => { const d = new Date(Date.now() + 86400000); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; })()}&station=${id}&time_zone=gmt&units=metric&datum=MSL&interval=h&format=json`, undefined, 6000)
      ]);
      const wlRows: any[] = Array.isArray(wl?.data) ? wl.data : [];
      const latestRow = wlRows[wlRows.length - 1];
      const measured = Number(latestRow?.v);
      const predictions: any[] = pred?.predictions ?? [];
      if (!Number.isFinite(measured) || !predictions.length) return null;
      const measuredTime = new Date(String(latestRow.t).replace(' ', 'T') + 'Z').getTime();
      // Linear interpolation between the bracketing hourly predictions —
      // tidal slope near mid-tide can exceed 0.5 m/hour, so nearest-hour
      // sampling alone would manufacture false anomalies of ~25 cm.
      const timed = predictions.map(pr => ({ t: new Date(String(pr.t).replace(' ', 'T') + 'Z').getTime(), v: Number(pr.v) })).filter(pr => Number.isFinite(pr.v)).sort((a, b) => a.t - b.t);
      let predicted = NaN;
      for (let i = 0; i < timed.length - 1; i++) {
        const a = timed[i], b = timed[i + 1];
        if (measuredTime >= a.t && measuredTime <= b.t && b.t > a.t) {
          const f = (measuredTime - a.t) / (b.t - a.t);
          predicted = a.v + f * (b.v - a.v);
          break;
        }
      }
      if (!Number.isFinite(predicted)) {
        const nearest = timed.reduce((best, pr) => Math.abs(pr.t - measuredTime) < Math.abs(best.t - measuredTime) ? pr : best, timed[0]);
        if (!nearest || Math.abs(nearest.t - measuredTime) > 30 * 60000) return null;
        predicted = nearest.v;
      }
      const measuredSeries: Array<{ t: number; v: number }> = wlRows.map((r: any) => ({ t: new Date(String(r.t).replace(' ', 'T') + 'Z').getTime(), v: Number(r.v) })).filter((r: any) => Number.isFinite(r.v) && Number.isFinite(r.t));
      const predictedSeries = timed;
      return { id, name, lat, lon, measured, predicted, anomaly: measured - predicted, time: latestRow.t, measuredSeries, predictedSeries };
    } catch { return null; }
  }));
  return rows.filter(Boolean) as TideAnomaly[];
}

// USGS river discharge — the continents bleeding freshwater into the sea,
// measured at physical gauges every 15 minutes. Too slow for the main batch
// (10-15s per query), so it lives in its own 10-minute cache tier — river
// cadence is slow anyway. This is real measured water, not model output.
const RIVER_SITES: Array<[string, string, number, number, number]> = [
  // [siteId, label, lat, lon, typicalCfs — rough median for context]
  ['07022000', 'Mississippi at Thebes, Illinois', 37.22, -89.46, 200000],
  ['09380000', 'Colorado at Lees Ferry, Arizona', 36.87, -111.59, 12000],
  ['14105700', 'Columbia at The Dalles, Oregon', 45.61, -121.17, 150000],
  ['01358000', 'Hudson at Green Island, New York', 42.75, -73.69, 13000]
];
const riverCache: { at: number; data: any[] } = { at: 0, data: [] };
let riverInFlight = false;
// Records the last time a generation had to run with an empty river set because
// the cache was cold — downstream caches use it to avoid freezing a degraded
// payload for their full TTL.
export let riverServedColdAt = 0;
function riverNonBlocking(): Promise<any[]> {
  if (riverCache.data.length && Date.now() - riverCache.at < 10 * 60000) return Promise.resolve(riverCache.data);
  if (!riverInFlight) {
    riverInFlight = true;
    riverObservations().finally(() => { riverInFlight = false; });
  }
  if (!riverCache.data.length) riverServedColdAt = Date.now();
  return Promise.resolve(riverCache.data);
}

async function riverObservations(): Promise<any[]> {
  if (riverCache.data.length && Date.now() - riverCache.at < 10 * 60000) return riverCache.data;
  const rows = await Promise.all(RIVER_SITES.map(async ([site, label, lat, lon, typical]) => {
    try {
      const data = await json<any>(`https://waterservices.usgs.gov/nwis/iv/?format=json&sites=${site}&parameterCd=00060&period=PT12H`, undefined, 14000);
      const ts = data?.value?.timeSeries?.[0];
      const values: Array<{ t: number; v: number }> = (ts?.values?.[0]?.value ?? []).map((r: any) => ({ t: new Date(r.dateTime).getTime(), v: Number(r.value) })).filter((r: any) => Number.isFinite(r.v) && r.v >= 0 && Number.isFinite(r.t));
      if (values.length < 8) return null;
      // USGS occasionally writes sensor-error artifacts (spikes/dropouts) into
      // the instant-values feed — drop anything beyond 4x the series median or
      // below a fifth of it, otherwise the chart and z-scores lie.
      const sorted = [...values].map(r => r.v).sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)] || 1;
      const clean = values.filter(r => r.v <= med * 4 && r.v >= med * 0.2);
      if (clean.length < 8) return null;
      values.length = 0; values.push(...clean);
      values.sort((a, b) => a.t - b.t);
      const latest = values[values.length - 1];
      const ageMin = Math.round((Date.now() - latest.t) / 60000);
      if (ageMin > 240) return null;
      return { site, label, lat, lon, typical, latest: latest.v, series: values, ageMin };
    } catch { return null; }
  }));
  const good = rows.filter(Boolean);
  if (good.length) { riverCache.data = good; riverCache.at = Date.now(); }
  return riverCache.data.length ? riverCache.data : good;
}

// DART — Deep-ocean Assessment and Reporting of Tsunamis. Bottom pressure
// recorders bolted to the seafloor, measuring the weight of the entire water
// column above them in real time. The same keyless NDBC realtime2 channel as
// surface buoys, but a different file suffix (.dart). This is the actual
// tsunami early-warning hardware of the Pacific.
const DART_STATIONS: Array<[string, string, number, number]> = [
  ['21418', 'NE of Tokyo — outer Japan trench', 38.84, 148.75],
  ['46404', 'offshore Oregon — Cascadia margin', 45.85, -128.75],
  ['21413', 'SE of Japan — Izu-Bonin trench', 30.49, 152.12],
  ['21419', 'east of Hokkaido — Kuril trench', 44.4, 155.65],
  ['46412', 'off Southern California — the borderland', 32.4, -120.58]
];

const dartCache: { at: number; data: any[] } = { at: 0, data: [] };
async function dartObservations(): Promise<Array<{ id: string; name: string; lat: number; lon: number; height: number; series: Array<{ t: number; v: number }>; ageMin: number }>> {
  if (dartCache.data.length && Date.now() - dartCache.at < 8 * 60000) return dartCache.data;
  const rows = await Promise.all(DART_STATIONS.slice(0, 4).map(async ([id, name, lat, lon]) => {
    try {
      const raw = await text(`https://www.ndbc.noaa.gov/data/realtime2/${id}.dart`);
      if (!raw) return null;
      const lines = raw.split('\n').filter(l => l && !l.startsWith('#'));
      const series: Array<{ t: number; v: number }> = [];
      for (const line of lines.slice(0, 400)) {
        const p = line.trim().split(/\s+/);
        if (p.length < 8) continue;
        const t = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), Number(p[3]), Number(p[4]), Number(p[5]));
        const v = Number(p[7]);
        // 9999.000 is NOAA's missing-data marker — reject it and any
        // implausible depth (the ocean floor is never deeper than ~6,500 m here)
        if (Number.isFinite(t) && Number.isFinite(v) && v > 100 && v < 9000) series.push({ t, v });
      }
      if (series.length < 10) return null;
      const latest = series[0];
      const ageMin = Math.round((Date.now() - latest.t) / 60000);
      if (ageMin > 240) return null;
      return { id, name, lat, lon, height: latest.v, series: series.reverse(), ageMin };
    } catch { return null; }
  }));
  const goodDarts = rows.filter(Boolean) as any[];
  if (goodDarts.length) { dartCache.data = goodDarts; dartCache.at = Date.now(); }
  // Never serve readings whose age has passed the freshness cutoff — the cache
  // must expire its contents, not just itself. Series is time-ordered after
  // reverse(), so the latest timestamp is the last element.
  const freshCache = dartCache.data.filter((d: any) => {
    const lastT = d.series?.length ? d.series[d.series.length - 1].t : 0;
    return Date.now() - lastT < 240 * 60000;
  });
  return freshCache.length ? freshCache : goodDarts;
}

// Live radio Earth — the planet is broadcasting right now, in every language.
// radio-browser.info is a keyless community index of ~50k public streams.
const RADIO_CITIES: Array<[string, string, string, number, number]> = [
  // [city, countryName, countryCode, lat, lon]
  ['Tokyo', 'Japan', 'JP', 35.68, 139.69],
  ['Nairobi', 'Kenya', 'KE', -1.29, 36.82],
  ['Rio de Janeiro', 'Brazil', 'BR', -22.91, -43.17],
  ['Reykjavík', 'Iceland', 'IS', 64.15, -21.94],
  ['Mumbai', 'India', 'IN', 19.08, 72.88],
  ['Sydney', 'Australia', 'AU', -33.87, 151.21],
  ['Mexico City', 'Mexico', 'MX', 19.43, -99.13],
  ['Cairo', 'Egypt', 'EG', 30.04, 31.24]
];

type RadioStation = { city: string; country: string; lat: number; lon: number; name: string; streamUrl: string; votes: number; clicks: number; tags: string; codec: string; localHour: number };

async function radioEarth(): Promise<RadioStation[]> {
  const hosts = ['https://de1.api.radio-browser.info', 'https://nl1.api.radio-browser.info'];
  const utcHour = new Date().getUTCHours() + new Date().getUTCMinutes() / 60;
  const rows = await Promise.all(RADIO_CITIES.map(async ([city, country, code, lat, lon]) => {
    for (const host of hosts) {
      try {
        const data = await json<any[]>(`${host}/json/stations/search?countrycode=${code}&limit=12&order=votes&reverse=true&hidebroken=true`, { headers: { 'User-Agent': 'Elsewhere/1.0 earth discovery' } }, 6000);
        const station = (data ?? []).find(st => st?.url_resolved && st.name && String(st.url_resolved).startsWith('https'));
        if (station) {
          const localHour = ((utcHour + Math.round(lon / 15)) % 24 + 24) % 24;
          return { city, country, lat, lon, name: String(station.name).trim(), streamUrl: station.url_resolved, votes: station.votes ?? 0, clicks: station.clickcount ?? 0, tags: String(station.tags ?? '').split(',').slice(0, 3).join(', '), codec: station.codec ?? '', localHour };
        }
      } catch { /* try next host */ }
    }
    return null;
  }));
  return rows.filter((row): row is RadioStation => Boolean(row));
}

function xmlValue(block: string, tag: string) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  return match?.[1]?.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() ?? '';
}

function parseGoogleNews(xml: string | null) {
  if (!xml) return [];
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 100).map(match => {
    const block = match[1];
    const source = xmlValue(block, 'source');
    return { title: xmlValue(block, 'title'), url: xmlValue(block, 'link'), seendate: xmlValue(block, 'pubDate'), domain: source || 'Google News', sourcecountry: 'Unknown', language: 'RSS edition' };
  }).filter(article => article.title);
}

function newsTime(value: string | undefined) {
  if (!value) return NaN;
  const direct = new Date(value).getTime();
  if (Number.isFinite(direct)) return direct;
  const compact = value.match(/(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})?/);
  return compact ? Date.UTC(Number(compact[1]), Number(compact[2]) - 1, Number(compact[3]), Number(compact[4]), Number(compact[5]), Number(compact[6] ?? 0)) : NaN;
}

function storyClusters(articles: any[]) {
  const groups = new Map<string, any[]>();
  for (const article of articles) {
    const title = String(article.title ?? '');
    const source = String(article.domain ?? '');
    const exactSuffix = source && title.endsWith(` - ${source}`) ? title.slice(0, -(` - ${source}`).length) : '';
    const separator = exactSuffix ? -1 : title.lastIndexOf(' - ');
    const withoutSource = exactSuffix || (separator > 20 ? title.slice(0, separator) : title);
    const key = withoutSource.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), article]);
  }
  const clusters = [...groups.values()].sort((a, b) => b.length - a.length);
  return { clusters, independent: clusters.length, repeated: clusters.reduce((sum, group) => sum + Math.max(0, group.length - 1), 0), largest: clusters[0] ?? [] };
}

function attentionCadence(articles: any[], hours = 24) {
  const values = Array(12).fill(0) as number[];
  const cutoff = Date.now() - hours * 60 * 60 * 1000;
  const binHours = hours / 12;
  let counted = 0;
  for (const article of articles) {
    const time = newsTime(article.seendate);
    if (!Number.isFinite(time) || time < cutoff) continue;
    const ageHours = (Date.now() - time) / 3600000;
    const index = Math.max(0, Math.min(11, Math.floor((hours - ageHours) / binHours)));
    values[index] += 1;
    counted += 1;
  }
  return counted ? [{ label: `Attention items / ${binHours}h`, values, display: `${counted} sampled` }] : [];
}

export function parseGdacsItems(xml: string | null) {
  if (!xml) return [];
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(match => {
    const block = match[1];
    const decode = (value: string) => value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const alert = xmlValue(block, 'gdacs:alertlevel') || 'Green';
    const severityBlock = block.match(/<gdacs:severity[^>]*value="([^"]+)"[^>]*>([\s\S]*?)<\/gdacs:severity>/);
    const severity = severityBlock?.[2]?.trim() || xmlValue(block, 'gdacs:severity');
    return {
      title: xmlValue(block, 'title'), link: decode(xmlValue(block, 'link')), published: xmlValue(block, 'gdacs:datemodified') || xmlValue(block, 'pubDate'),
      lat: Number(xmlValue(block, 'geo:lat')), lon: Number(xmlValue(block, 'geo:long')), eventType: xmlValue(block, 'gdacs:eventtype'), alert,
      alertScore: Number(xmlValue(block, 'gdacs:alertscore')) || ({ Red: 3, Orange: 2, Green: 1 } as Record<string, number>)[alert] || 0,
      severity, country: xmlValue(block, 'gdacs:country'), population: xmlValue(block, 'gdacs:population'), vulnerability: xmlValue(block, 'gdacs:vulnerability'), current: xmlValue(block, 'gdacs:iscurrent'),
      image: block.match(/<enclosure[^>]+url="([^"]+)"/)?.[1]
    };
  }).filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lon) && item.current !== 'false');
  return items;
}

function parseGdacs(xml: string | null) {
  const items = parseGdacsItems(xml);
  if (!items.length) return null;
  const recentHazards = items.filter(item => item.eventType !== 'DR' && Date.now() - new Date(item.published).getTime() < 1000 * 60 * 60 * 72);
  return (recentHazards.length ? recentHazards : items).sort((a, b) => b.alertScore - a.alertScore || new Date(b.published).getTime() - new Date(a.published).getTime())[0] ?? null;
}

function xrayClass(flux?: number) {
  if (!flux || !Number.isFinite(flux)) return 'Unavailable';
  if (flux >= 1e-4) return `X${(flux / 1e-4).toFixed(1)}`;
  if (flux >= 1e-5) return `M${(flux / 1e-5).toFixed(1)}`;
  if (flux >= 1e-6) return `C${(flux / 1e-6).toFixed(1)}`;
  if (flux >= 1e-7) return `B${(flux / 1e-7).toFixed(1)}`;
  return `A${(flux / 1e-8).toFixed(1)}`;
}

function angularDistance(a: Discovery, b: Discovery) {
  const rad = Math.PI / 180;
  const x = Math.sin((90 - a.location.lat) * rad) * Math.cos((a.location.lon + 180) * rad);
  const y = Math.cos((90 - a.location.lat) * rad);
  const z = Math.sin((90 - a.location.lat) * rad) * Math.sin((a.location.lon + 180) * rad);
  const x2 = Math.sin((90 - b.location.lat) * rad) * Math.cos((b.location.lon + 180) * rad);
  const y2 = Math.cos((90 - b.location.lat) * rad);
  const z2 = Math.sin((90 - b.location.lat) * rad) * Math.sin((b.location.lon + 180) * rad);
  return Math.acos(Math.max(-1, Math.min(1, x * x2 + y * y2 + z * z2))) / rad;
}

function orbitalTrack(line1?: string, line2?: string) {
  if (!line1 || !line2) return [];
  try {
    const record = satellite.twoline2satrec(line1, line2);
    const points = [];
    for (let minutes = -35; minutes <= 85; minutes += 2.5) {
      const date = new Date(Date.now() + minutes * 60000);
      const positionVelocity = satellite.propagate(record, date);
      const position = positionVelocity?.position;
      if (!position) continue;
      const geodetic = satellite.eciToGeodetic(position as any, satellite.gstime(date));
      points.push({ lat: satellite.degreesLat(geodetic.latitude), lon: satellite.degreesLong(geodetic.longitude), minutes });
    }
    return points;
  } catch { return []; }
}

function geometryCentroid(geometry: any): [number, number] | null {
  const points: number[][] = [];
  const walk = (coords: any) => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') points.push(coords);
    else coords.forEach(walk);
  };
  walk(geometry?.coordinates);
  if (!points.length) return null;
  return [points.reduce((sum, point) => sum + point[1], 0) / points.length, points.reduce((sum, point) => sum + point[0], 0) / points.length];
}


function compactArea(value: string | undefined) {
  if (!value) return 'NWS alert area';
  const parts = value.split(';').map(part => part.trim()).filter(Boolean);
  const joined = parts.length > 2 ? `${parts.slice(0, 2).join('; ')} +${parts.length - 2} more zones` : (parts.join('; ') || value);
  return joined.length > 150 ? `${joined.slice(0, 147).trim()}…` : joined;
}

function shortHash(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}

function distanceKm(latA: number, lonA: number, latB: number, lonB: number) {
  const rad = Math.PI / 180;
  const dLat = (latB - latA) * rad;
  const dLon = (lonB - lonA) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(latA * rad) * Math.cos(latB * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function connectionReason(a: Discovery, b: Discovery): string | null {
  const pair = [a.id, b.id].join('|');
  if (pair.includes('solar-wind') && pair.includes('aurora-watch')) return 'Solar wind and magnetic orientation upstream can shape aurora conditions downstream.';
  if (pair.includes('solar-wind') && pair.includes('iss-over-earth')) return 'Both are part of the same near-Earth space environment.';
  if (pair.includes('aurora-watch') && pair.includes('camera-utsjoki-aurora')) return 'The K-index measurement and the Lapland sky camera are two halves of the same checklist — one measures the cause, the other shows the effect.';
  if (pair.includes('launch') && pair.includes('solar-wind')) return 'Space weather is operational context for spacecraft and communications, not a launch decision by itself.';
  if (pair.includes('tokyo-air-corridor') && pair.includes('tokyo-waking')) return 'Aviation, weather and air quality are simultaneous layers over the same megacity.';
  if (pair.includes('nazare-swell') && pair.includes('storm')) return 'Ocean waves and storm systems can share atmospheric forcing.';
  const distance = angularDistance(a, b);
  if (pair.includes('nws-alert') && pair.includes('goes-atlantic-watch') && distance < 25) return 'The satellite image can supply atmospheric context for the alert area, but imagery alone does not verify impacts on the ground.';
  if (pair.includes('quake-') && pair.includes('gdacs-EQ') && distance < 2) return 'USGS observations and GDACS impact modeling are looking at the same seismic event; agreement strengthens location evidence, while damage remains unconfirmed.';
  if (pair.includes('eonet-') && pair.includes('gdacs-WF') && distance < 5) return 'NASA event tracking and GDACS humanitarian modeling both point to nearby wildfire activity; neither alone confirms local damage.';
  if (pair.includes('eonet-') && pair.includes('gdacs-FL') && distance < 5) return 'NASA event tracking and GDACS humanitarian modeling both point to nearby flood or storm conditions; compare them as corroborating signals, not proof of impact.';
  if (pair.includes('etna-live-volcano') && pair.includes('quake-') && distance < 18) return 'The volcano camera and regional seismic observations are complementary geological context; neither implies that the other is caused by the same process.';
  if (pair.includes('etna-live-volcano') && pair.includes('gdacs') && distance < 18) return 'A live volcano view can be compared with modeled hazard evidence in the same broad region, but visual calm does not contradict hazard models.';
  if (pair.includes('gdacs-FL') && pair.includes('nazare-swell') && distance < 22) return 'Both are water and weather signals around the eastern Atlantic; they can be compared as concurrent model evidence, but no shared cause is established.';
  if (pair.includes('gdacs') && pair.includes('uk-grid-wind-pulse') && distance < 22) return 'Severe weather can matter for energy demand and infrastructure resilience, but this connection is contextual rather than causal.';
  if ((a.template === 'geology' && b.template === 'ocean' || b.template === 'geology' && a.template === 'ocean') && distance < 25) return 'The earthquake is close enough to this coastline to make sea-level evidence worth checking, but no tsunami is established.';
  if (distance < 12) return `Nearby on the globe (${Math.round(distance)}° apart), worth comparing as simultaneous regional conditions.`;
  return null;
}


// --- Convergence engine: when multiple independent measurement systems observe
// the same physical event at the same time, that agreement IS the story. This is
// the app's core epistemology made programmatic: one instrument is a reading,
// two agreeing instruments are evidence, three are an event. Detection is
// pattern-driven and honest — each pattern names real instrument types.
function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = (a.lat - b.lat) * 111;
  const dLon = (a.lon - b.lon) * 111 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

interface ConvGroup {
  theme: string;
  members: Discovery[];
  insight: string;
  instrumentCount: number;
}

function detectConvergences(out: Discovery[]): void {
  const groups: ConvGroup[] = [];

  // A. Coastal storm convergence: tide gauge anomaly + buoy pressure fall + NWS
  // alert + radar/storm cards clustered within 700km. Instrument types must be
  // distinct for the convergence to count.
  {
    const tideCards = out.filter(d => ['sea-defies-moon', 'regional-surge-now', 'coastal-storm-synthesis'].includes(d.id));
    const pressureCards = out.filter(d => d.id === 'storm-deepening-now');
    const alertCards = out.filter(d => d.id.startsWith('nws-alert') && /flood|storm|surge|coastal|wind/i.test(`${d.title} ${d.summary}`));
    for (const tide of tideCards) {
      const nearby = [tide];
      const types = new Set<string>(['tide gauge']);
      for (const p of pressureCards) {
        if (kmBetween(tide.location, p.location) < 900) { nearby.push(p); types.add('barometric buoy'); }
      }
      for (const a of alertCards) {
        if (kmBetween(tide.location, a.location) < 700) { nearby.push(a); types.add('official forecast'); }
      }
      if (types.size >= 2 && nearby.length >= 2) {
        groups.push({
          theme: 'coastal-storm',
          members: nearby,
          instrumentCount: types.size,
          insight: `${types.size} independent measurement systems — ${[...types].join(', ')} — are observing the same coastal storm system within a few hundred kilometers. Agreement across independent instruments is what turns readings into events.`
        });
      }
    }
  }

  // B. Space weather chain: solar eruption -> geomagnetic response -> aurora
  // conditions. Temporal logic: the chain only counts if elevated activity
  // exists alongside aurora assessment — the Sun-to-Earth causal path.
  {
    const spaceWeather = out.find(d => d.id === 'space-weather-now');
    const aurora = out.find(d => d.id === 'aurora-watch');
    const wind = out.find(d => d.id === 'solar-wind-stream');
    const members = [spaceWeather, aurora, wind].filter(Boolean) as Discovery[];
    // A flare headline alone does not make the chain live: flare X-rays
    // arrive in minutes, but 'measured at Earth' requires actual geomagnetic
    // disturbance — otherwise quiet aurora conditions would contradict the
    // convergence claim. Only a measured geomagnetic storm qualifies.
    const stormActive = members.some(m => /geomagnetic storm/i.test(m.title));
    if (members.length >= 2 && stormActive) {
      groups.push({
        theme: 'space-weather-chain',
        members,
        instrumentCount: members.length,
        insight: `The Sun-to-Earth chain is live: what the Sun emitted hours or days ago is now being measured at Earth by ${members.length} different instruments — X-ray flux at the satellite, solar wind at L1, geomagnetic disturbance in the magnetosphere. These are not independent events; they are one event, traveling.`
      });
    }
  }

  // C. Volcanic unrest convergence: earthquake swarm + crater camera + hazard
  // model within 800km of each other.
  {
    const volc = out.filter(d => ['volcano-swarm-now', 'volcano-unrest-live', 'etna-live-volcano'].includes(d.id));
    const clusters: Discovery[][] = [];
    for (const v of volc) {
      const cluster = clusters.find(c => c.some(m => kmBetween(m.location, v.location) < 800));
      if (cluster) cluster.push(v); else if (!clusters.some(c => c.includes(v))) clusters.push([v]);
    }
    for (const cluster of clusters) {
      if (cluster.length >= 2) {
        groups.push({
          theme: 'volcanic-unrest',
          members: cluster,
          instrumentCount: cluster.length,
          insight: `Seismic instruments and visual observation agree on the same volcanic system: the swarm beneath and the surface above are one system in unrest. This is the pattern that precedes eruptions — though most unrest never erupts, and the honest reading is watchfulness, not prediction.`
        });
      }
    }
  }

  // C2. Cyclone convergence: a deep synoptic low in the pressure scan plus a
  // falling buoy barometer in the same broad ocean — the atmosphere's skeleton
  // and the ocean's skin agreeing on a cyclone.
  {
    const skel = out.find(d => d.id === 'pressure-skeleton-now' && /deep low/i.test(d.title));
    const buoy = out.find(d => d.id === 'storm-deepening-now');
    if (skel && buoy && kmBetween(skel.location, buoy.location) < 1500) {
      groups.push({
        theme: 'cyclone-convergence',
        members: [skel, buoy],
        instrumentCount: 2,
        insight: 'The synoptic pressure scan and a physical buoy barometer agree: a cyclone system is not just modeled but mechanically measured — air pressure falling at the ocean surface inside the broader low.'
      });
    }
  }

  // D. Tsunami chain: tsunami assessment + significant recent oceanic quake.
  {
    const tsunami = out.find(d => d.id === 'tsunami-watch-japan');
    // 'Checking' means instruments are still deciding whether water moved at
    // all — framing that as a measured water response would be false. The
    // chain only forms once the assessment is an actual advisory or warning.
    const tsunamiActive = tsunami && /warning|advisory/i.test(tsunami.title) && !/checking/i.test(tsunami.title);
    if (tsunami && tsunamiActive) {
      const quakes = out.filter(d => d.id.startsWith('quake-') && kmBetween(d.location, tsunami.location) < 1500);
      if (quakes.length) {
        groups.push({
          theme: 'tsunami-chain',
          members: [tsunami, ...quakes],
          instrumentCount: 1 + quakes.length,
          insight: `The earthquake and the tsunami assessment are the same event measured at two stages: the rupture itself, then the water's response. The delay between them is the physics of wave propagation — seafloor to coast.`
        });
      }
    }
  }

  // E. Human pulse convergence: wiki edits + radio + wildlife + aircraft —
  // the biosphere-and-society family is quieter but real. Only when 3+
  // human-activity cards coexist: frame as "the planet's species and societies
  // reporting at once." No geo constraint — the connection is simultaneity.
  {
    const human = out.filter(d => ['humanity-editing-now', 'airborne-now', 'military-aircraft-visible'].includes(d.id) || d.id.startsWith('wildlife-pulse') || d.id.startsWith('radio-') || d.id === 'osm-mapping-now');
    if (human.length >= 4) {
      const members = human.slice(0, 4);
      groups.push({
        theme: 'human-pulse',
        members,
        instrumentCount: members.length,
        insight: `${members.length} simultaneous windows into what humans and animals are doing right now — not sensor data but behavior, observed live. The planet's other half.`
      });
    }
  }

  // Apply: boost member scores, inject convergent evidence fact, cross-link.
  for (const g of groups) {
    const boost = g.theme === 'human-pulse' ? 1 : 3 + g.instrumentCount * 2;
    const ids = new Set(g.members.map(m => m.id));
    for (const m of g.members) {
      if (!m.facts.some(f => f.label === 'Convergent evidence')) {
        m.score += boost;
        m.facts.unshift({
          label: 'Convergent evidence',
          value: g.insight,
          kind: 'interpretation'
        });
        const others = g.members.filter(o => o.id !== m.id).map(o => o.id);
        if (others.length && !m.related.includes(others[0])) m.related = [others[0], ...m.related].slice(0, 6);
      }
    }
    void ids;
  }
}

function connectDiscoveries(out: Discovery[]) {
  detectConvergences(out);
  // Media-gap filler: every card earns a visual. Anything with a position but no
  // media gets a living pin — an animated marker on the grid, never an empty panel.
  for (const d of out) {
    if (!d.mediaVideo && !d.mediaAudio && !d.mediaImage && d.location && isFinite(d.location.lat) && isFinite(d.location.lon)) {
      const pin = buildPinSvg(d.location.lat, d.location.lon, d.title, d.template === 'ocean' ? '#5fa8ff' : d.template === 'atmosphere' ? '#7fd4ff' : '#ffcf5c');
      if (pin) { d.mediaImage = pin; d.mediaAlt = `${d.title} — location on the live grid`; }
    }
  }
  out.sort((a, b) => b.score - a.score);
  return out.map(discovery => ({
    ...discovery,
    connections: out
      .filter(other => other.id !== discovery.id)
      .map(other => ({ other, reason: connectionReason(discovery, other) }))
      .filter((link): link is { other: Discovery; reason: string } => Boolean(link.reason))
      .map(link => ({ id: link.other.id, title: link.other.title, reason: link.reason, strength: Math.round((link.other.score + discovery.score) / 2) }))
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 3)
  }));
}

// Stale-while-revalidate cache for the full feed: upstream amplification
// protection + sub-100ms responses for every visitor after the first.
const discoveriesCache: { at: number; data: any[] | null; refreshing: boolean } = { at: 0, data: null, refreshing: false };

async function regenerateDiscoveries() {
  if (discoveriesCache.refreshing) return;
  discoveriesCache.refreshing = true;
  try {
    const fresh = await getDiscoveries();
    if (Array.isArray(fresh) && fresh.length > 5) {
      discoveriesCache.data = fresh;
      discoveriesCache.at = Date.now();
    }
  } catch { /* keep serving stale */ } finally {
    discoveriesCache.refreshing = false;
  }
}

export async function getCachedDiscoveries(): Promise<any[]> {
  const age = Date.now() - discoveriesCache.at;
  if (discoveriesCache.data && age < 60000) return discoveriesCache.data;
  if (discoveriesCache.data && age < 4 * 60000) {
    // stale but fresh enough — serve instantly, refresh in background
    void regenerateDiscoveries();
    return discoveriesCache.data;
  }
  // cold or very stale — pay the generation cost inline, because a suspended
  // background refresh (serverless) must not leave the feed frozen forever.
  await regenerateDiscoveries();
  return discoveriesCache.data ?? [];
}

export async function getDiscoveries(): Promise<Discovery[]> {
  const retrieved = now();
  const featuredNow = featuredCamerasNow();
  const [iss, issTle, quakes, eonet, kp, launches, tokyo, swepam, aceMag, xrays, marine, tokyoAir, flights, carbon, generation, gdacsXml, namib, etna, goesHead, nwsAlerts, cameraWeather, epicImages, extremesRaw, inat, buoys, nhc, radio, tides, co2Csv, wikiPulse, cityAirNow, squawk7700, squawk7600, swpcAlerts, ukIntensity24h, milAircraft, p2pquakeFeed, darts, rivers, dsnXml, osmFeed, newsXml, orcaFeeds, orcaDetections, antMawsonHtml, antDavisHtml, antCaseyHtml, nmKergHtml, nmSopoHtml, sondesNow, finShips] = await Promise.all([
    json<any>('https://api.wheretheiss.at/v1/satellites/25544'),
    json<any>('https://api.wheretheiss.at/v1/satellites/25544/tles'),
    json<any>('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson'),
    json<any>('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=10'),
    json<any[]>('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'),
    json<any>('https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=4&mode=detailed'),
    currentWeather(35.68, 139.69),
    json<any[]>('https://services.swpc.noaa.gov/json/ace/swepam/ace_swepam_1h.json'),
    json<any[]>('https://services.swpc.noaa.gov/json/ace/mag/ace_mag_1h.json'),
    json<any[]>('https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json'),
    json<any>('https://marine-api.open-meteo.com/v1/marine?latitude=39.6&longitude=-9.07&current=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_period&timezone=auto'),
    json<any>('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=35.68&longitude=139.69&current=pm2_5,pm10,ozone,aerosol_optical_depth&timezone=auto'),
    json<any>('https://api.adsb.lol/v2/lat/35.68/lon/139.69/dist/100'),
    json<any>('https://api.carbonintensity.org.uk/intensity'),
    json<any>('https://api.carbonintensity.org.uk/generation'),
    text('https://www.gdacs.org/xml/rss.xml'),
    currentWeather(-23.65, 15.95),
    currentWeather(37.73, 15.0),
    head('https://cdn.star.nesdis.noaa.gov/GOES16/ABI/SECTOR/ne/GEOCOLOR/latest.jpg'),

    nwsAlertsJson(),
    currentWeatherBatch(featuredNow.map(camera => [camera.lat, camera.lon] as [number, number]), 'temperature_2m,wind_speed_10m,is_day,cloud_cover'),
    json<any[]>('https://epic.gsfc.nasa.gov/api/natural', undefined, 6000),
    currentWeatherBatch([[36.5,-116.9],[29.3,47.9],[14.24,40.3],[63.46,142.79],[-78.46,106.83],[-89.99,15],[71.29,-156.79],[72.58,-38.46],[-66.9,142.67],[-41.29,174.78],[-53.16,-70.91],[27.99,86.93],[-23.5,-68.5],[23.0,5.0],[1.35,103.82],[55.75,37.62],[-55,-60],[-52,0],[-48,100],[-50,160],[55,-35],[50,-160],[45,150],[60,110]], 'temperature_2m,wind_speed_10m,wind_gusts_10m,pressure_msl'),
    json<any>(`https://api.inaturalist.org/v1/observations?order=desc&order_by=created_at&per_page=14&photos=true&taxon_id=3&verifiable=true`, undefined, 6000),
    buoyObservations(),
    json<any>('https://www.nhc.noaa.gov/CurrentStorms.json', undefined, 6000),
    radioEarth(),
    tideAnomalies(),
    text('https://gml.noaa.gov/webdata/ccgg/trends/co2_mlo_weekly.csv'),
    wikiEditsSample(),
    json<any>('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=28.61,31.55,39.9,19.08,30.04,6.52,24.86,33.72,41.01,1.35,51.5,34.05&longitude=77.21,74.34,116.4,72.88,31.24,3.38,67.0,73.05,28.98,103.82,-0.13,-118.24&current=pm2_5,us_aqi&timezone=auto', undefined, 9000),
    json<any>('https://api.adsb.lol/v2/squawk/7700', undefined, 6000),
    json<any>('https://api.adsb.lol/v2/squawk/7600', undefined, 6000),
    json<any[]>('https://services.swpc.noaa.gov/products/alerts.json', undefined, 6000),
    json<any>(`https://api.carbonintensity.org.uk/intensity/${new Date(Date.now() - 24 * 3600000).toISOString().slice(0, 16)}Z/fw24h`, undefined, 6000),
    json<any>('https://api.adsb.lol/v2/mil', undefined, 7000),
    json<any[]>('https://api.p2pquake.net/v2/history?codes=551&limit=3', undefined, 6000),
    dartObservations(),
    riverNonBlocking(),
    text('https://eyes.nasa.gov/dsn/data/dsn.xml'),
    json<any>('https://api.openstreetmap.org/api/0.6/changesets.json', { headers: { 'User-Agent': 'Elsewhere/1.0 earth discovery' } }, 7000),
    text('https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en'),
    json<any>('https://beta.orcasound.net/api/json/feeds', { headers: { 'User-Agent': 'Elsewhere/1.0 earth discovery' } }, 7000),
    json<any>('https://beta.orcasound.net/api/json/detections?limit=25', { headers: { 'User-Agent': 'Elsewhere/1.0 earth discovery' } }, 7000),
    text('https://www.antarctica.gov.au/antarctic-operations/webcams/mawson/'),
    text('https://www.antarctica.gov.au/antarctic-operations/webcams/davis/'),
    text('https://www.antarctica.gov.au/antarctic-operations/webcams/casey/'),
    text('https://www.nmdb.eu/nest/draw_graph.php?formchk=1&stations[]=KERG&output=ascii&tabchoice=revori&dtype=corr_for_efficiency&date_choice=last&last_days=1'),
    text('https://www.nmdb.eu/nest/draw_graph.php?formchk=1&stations[]=SOPO&output=ascii&tabchoice=revori&dtype=corr_for_efficiency&date_choice=last&last_days=1'),
    json<any>('https://api.v2.sondehub.org/sondes', undefined, 9000),
    json<any>('https://meri.digitraffic.fi/api/ais/v1/locations', { headers: { 'Accept-Encoding': 'gzip' } }, 9000),
  ]);
  const out: Discovery[] = [];
  const issTrack = orbitalTrack(issTle?.line1, issTle?.line2);
  const tleAge = issTle?.tle_timestamp ? ago(Number(issTle.tle_timestamp) * 1000) : 'unavailable';
  const issCities: Array<[string, number, number, number]> = [
    ['Tokyo', 35.68, 139.69, 37], ['Sydney', -33.87, 151.2, 5], ['Delhi', 28.6, 77.2, 33], ['Shanghai', 31.2, 121.5, 29],
    ['Lagos', 6.52, 3.37, 21], ['Cairo', 30.04, 31.23, 22], ['São Paulo', -23.55, -46.63, 22], ['Mexico City', 19.43, -99.13, 22],
    ['New York', 40.71, -74, 20], ['London', 51.5, -0.12, 15], ['Moscow', 55.75, 37.6, 13], ['Los Angeles', 34.05, -118.24, 13],
    ['Mumbai', 19.07, 72.87, 21], ['Istanbul', 41, 28.9, 16], ['Bangkok', 13.75, 100.5, 17], ['Nairobi', -1.29, 36.8, 11],
    ['Buenos Aires', -34.6, -58.4, 15], ['Paris', 48.85, 2.35, 13], ['Jakarta', -6.2, 106.8, 32], ['Manila', 14.6, 120.98, 25]
  ];
  let nextOverflight: { city: string; minutes: number; pop: number } | undefined;
  for (const point of issTrack.filter(p => p.minutes > 2)) {
    if (nextOverflight) break;
    for (const [name, lat, lon, pop] of issCities) {
      const dLat = (point.lat - lat) * 111;
      const dLon = (point.lon - lon) * 111 * Math.cos(lat * Math.PI / 180);
      if (Math.hypot(dLat, dLon) < 600) { nextOverflight = { city: name, minutes: Math.round(point.minutes), pop }; break; }
    }
  }
  const overflightFact = nextOverflight
    ? { label: 'Next city overflight', value: `${nextOverflight.city} in ~${nextOverflight.minutes} min`, kind: 'prediction' as const }
    : { label: 'Next city overflight', value: 'Beyond this orbit’s horizon', kind: 'prediction' as const };
  const overflightLine = nextOverflight
    ? ` In about ${nextOverflight.minutes} minutes it sweeps across the sky above ${nextOverflight.city} — roughly ${nextOverflight.pop} million people below.`
    : '';
  if (iss?.latitude != null) out.push({
    id: 'iss-over-earth', template: 'orbit', title: 'The ISS is crossing the planet in silence',
    kicker: 'Live orbital pass', visual: 'nasa-live', score: 96, freshness: 'live now', altitude: iss.altitude,
    location: { lat: iss.latitude, lon: iss.longitude, label: `${Number(iss.latitude).toFixed(1)}°, ${Number(iss.longitude).toFixed(1)}°` },
    summary: `A football-field-sized laboratory is moving about 7.66 km every second. The position is live, the glowing path is propagated from the current public orbital element set, and the video is an official NASA stream when available.${overflightLine}`,
    orbitTrack: issTrack,
    facts: [
      { label: 'Velocity', value: `${Math.round(iss.velocity).toLocaleString()} km/h`, kind: 'observed' },
      { label: 'Altitude', value: `${Math.round(iss.altitude)} km`, kind: 'observed' },
      { label: 'Position', value: 'Updated seconds ago', kind: 'observed' },
      overflightFact,
      { label: 'Orbit model', value: issTrack.length ? `${issTrack.length} propagated positions` : 'Unavailable', kind: issTrack.length ? 'interpretation' : 'question' },
      { label: 'Orbital elements', value: tleAge, kind: issTrack.length ? 'verified' : 'question' }
    ],
    sources: [src('Open Notify / Where the ISS at?', 'https://wheretheiss.at/'), src('NASA Live', 'https://www.nasa.gov/live/')],
    related: ['Next visible pass', 'Aurora watch', 'Upcoming launches']
  });



  // --- Earth's live extremes: hottest, coldest, windiest, measured in one batched model pass ---
  const extremeRows: any[] = Array.isArray(extremesRaw) ? extremesRaw : extremesRaw ? [extremesRaw] : [];
  const extremeSites: Array<[string, number, number]> = [
    ['Death Valley, USA', 36.5, -116.9], ['Kuwait City, Kuwait', 29.3, 47.9], ['Dallol region, Ethiopia', 14.24, 40.3],
    ['Oymyakon, Siberia', 63.46, 142.79], ['Vostok Station, Antarctica', -78.46, 106.83], ['South Pole Station', -89.99, 15],
    ['Utqiagvik, Alaska', 71.29, -156.79], ['Summit Station, Greenland', 72.58, -38.46],
    ['Commonwealth Bay, Antarctica', -66.9, 142.67], ['Wellington, New Zealand', -41.29, 174.78], ['Punta Arenas, Chile', -53.16, -70.91],
    ['Mount Everest summit', 27.99, 86.93], ['Atacama Desert, Chile', -23.5, -68.5], ['Sahara, Algeria', 23.0, 5.0],
    ['Singapore', 1.35, 103.82], ['Moscow', 55.75, 37.62],
    ['the Drake Passage', -55, -60], ['the Southern Ocean (Atlantic)', -52, 0], ['south of Australia', -48, 100], ['the Southern Ocean (Pacific)', -50, 160], ['the North Atlantic storm belt', 55, -35], ['the Gulf of Alaska', 50, -160], ['the North Pacific storm belt', 45, 150], ['central Siberia', 60, 110]
  ];
  if (extremeRows.length > 4) {
    const readings = extremeRows.map((row, i) => ({
      name: extremeSites[i]?.[0] ?? `site ${i}`, lat: extremeSites[i]?.[1] ?? 0, lon: extremeSites[i]?.[2] ?? 0,
      temp: row?.current?.temperature_2m, wind: row?.current?.wind_speed_10m, gusts: row?.current?.wind_gusts_10m
    })).filter(r => Number.isFinite(r.temp));
    if (readings.length > 4) {
      const extremesChart = buildSeriesChartSvg('The planet\'s thermometer — 16 extreme sites, sorted coldest to hottest', '°C', [...readings].sort((a, b) => a.temp - b.temp).map((r, idx) => ({ t: idx, v: r.temp })), '#ff9955', '16 extreme sites, coldest → hottest — modeled current hour');
      const hottest = [...readings].sort((a, b) => b.temp - a.temp)[0];
      const coldest = [...readings].sort((a, b) => a.temp - b.temp)[0];
      const windiest = [...readings].sort((a, b) => (b.gusts ?? b.wind ?? 0) - (a.gusts ?? a.wind ?? 0))[0];
      const spread = hottest.temp - coldest.temp;
      out.push({
        id: 'earth-extremes-now', template: 'atmosphere', title: `${Math.round(hottest.temp)}°C in ${hottest.name.split(',')[0]} — ${Math.round(coldest.temp)}°C in ${coldest.name.split(',')[0]}, at the same minute`, kicker: 'The planet’s live extremes', visual: 'storm', score: 71, freshness: 'current model hour',
        location: { lat: coldest.lat, lon: coldest.lon, label: `${coldest.name} — coldest sampled` },
        mediaImage: extremesChart ?? undefined,
        summary: `At this minute, across ${readings.length} of Earth's most extreme inhabited and uninhabited places, the modeled temperature spread is ${Math.round(spread)}°C — ${hottest.name} at ${Math.round(hottest.temp)}°C while ${coldest.name} reads ${Math.round(coldest.temp)}°C. The strongest wind in the sample is at ${windiest.name}: ${Math.round(windiest.gusts ?? windiest.wind ?? 0)} km/h${windiest.gusts != null ? ' gusts' : ' sustained'}. One atmosphere, all of it at once.`,
        facts: [
          { label: 'Hottest sampled', value: `${hottest.name} · ${hottest.temp.toFixed(1)}°C`, kind: 'interpretation' },
          { label: 'Coldest sampled', value: `${coldest.name} · ${coldest.temp.toFixed(1)}°C`, kind: 'interpretation' },
          { label: 'Windiest sampled', value: `${windiest.name} · ${Math.round(windiest.gusts ?? windiest.wind ?? 0)} km/h${windiest.gusts != null ? ' gusts' : ' sustained'}`, kind: 'interpretation' },
          { label: 'Planet-wide spread', value: `${Math.round(spread)}°C across the sample`, kind: 'interpretation' },
          { label: 'Basis', value: `${readings.length}-location batched Open-Meteo model pass`, kind: 'verified' }
        ],
        sources: [src('Open-Meteo global weather model', 'https://open-meteo.com/')],
        related: ['Terminator', 'Polar extremes', 'Wildest water']
      });
    }
  }



  // --- Humanity's day/night split: how many people are in darkness right now, computed live ---
  {
    const metroCities: Array<[string, number, number, number]> = [
      ['Tokyo', 35.68, 139.69, 37.4], ['Delhi', 28.6, 77.2, 32.9], ['Shanghai', 31.2, 121.5, 29.2], ['São Paulo', -23.55, -46.63, 22.6],
      ['Cairo', 30.04, 31.23, 21.8], ['Mexico City', 19.43, -99.13, 22.3], ['Beijing', 39.9, 116.4, 21.5], ['Mumbai', 19.07, 72.87, 21.3],
      ['Dhaka', 23.8, 90.4, 23.2], ['Osaka', 34.7, 135.5, 19.1], ['New York', 40.71, -74, 18.8], ['Karachi', 24.86, 67.0, 17.2],
      ['Buenos Aires', -34.6, -58.4, 15.4], ['Chongqing', 29.56, 106.55, 16.9], ['Istanbul', 41.0, 28.9, 15.8], ['Kolkata', 22.57, 88.36, 15.1],
      ['Manila', 14.6, 120.98, 14.7], ['Lagos', 6.52, 3.37, 15.9], ['Rio de Janeiro', -22.9, -43.2, 13.6], ['Tianjin', 39.13, 117.2, 14.0],
      ['Kinshasa', -4.32, 15.31, 15.6], ['Guangzhou', 23.13, 113.26, 13.8], ['Los Angeles', 34.05, -118.24, 12.5], ['Moscow', 55.75, 37.62, 12.6],
      ['Shenzhen', 22.54, 114.06, 13.1], ['Lahore', 31.55, 74.34, 13.5], ['Bangalore', 12.97, 77.59, 13.2], ['Paris', 48.85, 2.35, 11.3],
      ['Bogotá', 4.71, -74.07, 11.3], ['Jakarta', -6.2, 106.8, 10.9], ['Chennai', 13.08, 80.27, 11.5], ['Lima', -12.05, -77.04, 11.0],
      ['Bangkok', 13.75, 100.5, 10.9], ['Hyderabad', 17.38, 78.49, 10.3], ['Seoul', 37.57, 126.98, 10.0], ['Nagoya', 35.17, 136.9, 9.6],
      ['London', 51.5, -0.12, 9.6], ['Tehran', 35.69, 51.39, 9.4], ['Chicago', 41.88, -87.63, 8.9], ['Chengdu', 30.57, 104.07, 9.8]
    ];
    const nowD = new Date();
    const startD = Date.UTC(nowD.getUTCFullYear(), 0, 0);
    const doy = Math.floor((nowD.getTime() - startD) / 86400000);
    const gammaH = 2 * Math.PI / 365 * (doy - 1 + (nowD.getUTCHours() - 12) / 24);
    const eqtimeH = 229.18 * (0.000075 + 0.001868 * Math.cos(gammaH) - 0.032077 * Math.sin(gammaH) - 0.014615 * Math.cos(2 * gammaH) - 0.040849 * Math.sin(2 * gammaH));
    const declH = 0.006918 - 0.399912 * Math.cos(gammaH) + 0.070257 * Math.sin(gammaH) - 0.006758 * Math.cos(2 * gammaH) + 0.000907 * Math.sin(2 * gammaH) - 0.002697 * Math.cos(3 * gammaH) + 0.00148 * Math.sin(3 * gammaH);
    const utcHoursH = nowD.getUTCHours() + nowD.getUTCMinutes() / 60;
    const subsolarLonH = -((utcHoursH * 60 + eqtimeH) / 4 - 180);
    let inDark = 0, inDay = 0, inTwilight = 0, total = 0;
    const darkList: Array<[string, number]> = [];
    const duskList: string[] = [];
    for (const [name, lat, lon, pop] of metroCities) {
      let haDeg = lon - subsolarLonH;
      while (haDeg > 180) haDeg -= 360;
      while (haDeg < -180) haDeg += 360;
      const ha = haDeg * Math.PI / 180;
      const elev = Math.asin(Math.sin(lat * Math.PI / 180) * Math.sin(declH) + Math.cos(lat * Math.PI / 180) * Math.cos(declH) * Math.cos(ha)) * 180 / Math.PI;
      total += pop;
      if (elev < -6) { inDark += pop; darkList.push([name, pop]); }
      else if (elev < 3) { inTwilight += pop; duskList.push(name); }
      else inDay += pop;
    }
    if (total > 500) {
      const darkPct = Math.round(inDark / total * 100);
      const biggest = darkList.sort((a, b) => b[1] - a[1])[0];
      out.push({
        id: 'humanity-darkness-now', template: 'atmosphere', title: `Across the world's largest metros, ${Math.round(inDark)} million people are in night right now — ${Math.round(inDay)} million in daylight`, kicker: 'The human terminator, live', visual: 'aurora', score: 73, freshness: 'computed this minute',
        mediaImage: (() => {
          const series: Array<{ t: number; v: number }> = [];
          for (let h = -24; h <= 0; h += 0.5) {
            const sl = -(((utcHoursH + h) * 60 + eqtimeH) / 4 - 180);
            let dayPop = 0;
            for (const [, lat2, lon2, pop2] of metroCities) {
              let hd = lon2 - sl;
              while (hd > 180) hd -= 360;
              while (hd < -180) hd += 360;
              const el = Math.asin(Math.sin(lat2 * Math.PI / 180) * Math.sin(declH) + Math.cos(lat2 * Math.PI / 180) * Math.cos(declH) * Math.cos(hd * Math.PI / 180)) * 180 / Math.PI;
              if (el > 0) dayPop += pop2;
            }
            series.push({ t: Date.now() + h * 3600000, v: dayPop });
          }
          return buildSeriesChartSvg(`humanity in daylight — now ${Math.round(inDay)} million`, 'millions of people with the sun up, 40 largest metros', series, '#ffcc44', 'the curve breathes with the planet: it peaks when Asia is awake — pure orbital geometry') ?? undefined;
        })(),
        mediaAlt: 'How much of humanity is in daylight, hour by hour — computed from solar geometry',
        location: { lat: 0, lon: ((subsolarLonH + 90 + 540) % 360) - 180, label: 'The dusk terminator at the equator' },
        summary: `Across Earth's 40 largest metro areas — roughly ${Math.round(total)} million people — ${darkPct}% currently have the sun more than 6° below the horizon, ${Math.round(inTwilight)} million are in twilight, and the rest are in daylight.${biggest ? ` The largest city asleep: ${biggest[0]} (${biggest[1]} million).` : ''}${duskList.length ? ` In ${duskList.slice(0, 2).join(' and ')}, it is the golden hour right now.` : ''} Computed from solar geometry, no upstream feed.`,
        facts: [
          { label: 'In darkness', value: `~${Math.round(inDark)} million people`, kind: 'interpretation' },
          { label: 'In daylight', value: `~${Math.round(inDay)} million people`, kind: 'interpretation' },
          { label: 'In twilight', value: `~${Math.round(inTwilight)} million people`, kind: 'interpretation' },
          { label: 'Sample', value: '40 largest metro areas, population-weighted', kind: 'verified' },
          { label: 'Basis', value: 'Solar elevation per city — pure geometry', kind: 'verified' }
        ],
        sources: [src('NOAA solar position algorithm', 'https://gml.noaa.gov/grad/solcalc/solareqns.PDF')],
        related: ['Terminator', 'Night lights', 'Polar extremes']
      });
    }
  }

  // --- Wildlife being spotted right now: the iNaturalist network's live species pulse ---
  const inatResults: any[] = inat?.results ?? [];
  const inatTotal = inat?.total_results ?? 0;
  const spotted = inatResults
    .map((o: any) => ({
      name: o?.taxon?.preferred_common_name ?? o?.taxon?.name,
      place: (o?.place_guess && !/^\s*[0-9A-Z]{2,4}\+/.test(o.place_guess)) ? o.place_guess : 'an unmapped corner of Earth',
      lat: Array.isArray(o?.location) ? Number(o.location[0]) : (typeof o?.geojson?.coordinates?.[1] === 'number' ? o.geojson.coordinates[1] : undefined),
      lon: Array.isArray(o?.location) ? Number(o.location[1]) : (typeof o?.geojson?.coordinates?.[0] === 'number' ? o.geojson.coordinates[0] : undefined),
      photo: typeof o?.photos?.[0]?.url === 'string' ? o.photos[0].url.replace('square', 'medium') : undefined,
      when: o?.created_at,
      observedOn: o?.observed_on ?? o?.time_observed_at,
      obsId: o?.id ?? o?.uuid,
      grade: o?.quality_grade,
      taxonCount: typeof o?.taxon?.observations_count === 'number' ? o.taxon.observations_count : undefined,
      uri: o?.uri,
      observer: o?.user?.login
    }))
    .filter((s: any) => s.name && Number.isFinite(s.lat) && s.photo);
  if (spotted.length >= 3) {
    // Prefer community-confirmed (research-grade) sightings; fall back to the newest upload
    // with honest labeling rather than implying confirmation that has not happened yet.
    const research = spotted.filter((s: any) => s.grade === 'research');
    // Freshness first: research-grade sightings are inherently days old (community
    // confirmation takes time), so they can never be "just spotted". Filter to what
    // was actually uploaded in the last 3 hours, then prefer rarity within that —
    // a seldom-documented species is a far better story than a mallard.
    const byRarity = (a: any, b: any) => (a.taxonCount ?? 9e9) - (b.taxonCount ?? 9e9);
    const fresh = spotted.filter((s: any) => s.when && Date.now() - Date.parse(s.when) < 3 * 3600000);
    const pool = fresh.length ? fresh : spotted;
    const pick = (research.filter((s: any) => pool.includes(s)).length ? [...research.filter((s: any) => pool.includes(s))].sort(byRarity)[0] : undefined) ?? [...pool].sort(byRarity)[0];
    const observedMs = pick.observedOn ? Date.parse(pick.observedOn) : NaN;
    const uploadMs = pick.when ? Date.parse(pick.when) : NaN;
    const observedAgeH = Number.isFinite(observedMs) ? (Date.now() - observedMs) / 3600000 : NaN;
    const timingCopy = Number.isFinite(observedAgeH) && observedAgeH > 36
      ? `photographed ${Math.round(observedAgeH / 24)} day${observedAgeH >= 72 ? 's' : ''} ago and just uploaded`
      : 'observed and uploaded within roughly the last day';
    const gradeCopy = pick.grade === 'research'
      ? 'Research grade — community-confirmed identification'
      : 'Identification awaiting community confirmation';
    out.push({
      id: `wildlife-pulse-${pick.obsId ?? 'latest'}`, template: 'atmosphere', title: `Someone just spotted a ${pick.name} in ${pick.place.split(',')[0]?.trim() ?? pick.place}`, kicker: 'The planet’s wildlife, live', visual: 'city', score: 68, freshness: Number.isFinite(uploadMs) ? ago(uploadMs) : 'logged recently',
      location: { lat: pick.lat as number, lon: pick.lon as number, label: pick.place },
      mediaImage: pick.photo, mediaAlt: `Photograph of ${pick.name} taken by an iNaturalist observer`,
      summary: `The iNaturalist network — millions of naturalists photographing what they see — has logged ${inatTotal.toLocaleString()} verifiable wildlife observations. A recent sighting with a photograph: a ${pick.name} in ${pick.place}, ${timingCopy}. This is the biosphere reporting on itself, in public, in near-real-time.`,
      facts: [
        { label: 'Latest sighting', value: `${pick.name} — ${pick.place}`, kind: 'verified' },
        { label: 'Observer', value: pick.observer ?? 'anonymous naturalist', kind: 'verified' },
        { label: 'Network total', value: `${inatTotal.toLocaleString()} verifiable observations`, kind: 'observed' },
        { label: 'Also just logged', value: spotted.filter((s: any) => s !== pick).slice(0, 3).map((s: any) => s.name).join(' · '), kind: 'verified' },
        { label: 'Verification', value: gradeCopy, kind: pick.grade === 'research' ? 'verified' : 'interpretation' }
      ],
      sources: [src('iNaturalist observations API', pick.uri ?? 'https://www.inaturalist.org/')],
      related: ['Nearby cameras', 'Night lights', 'Terminator']
    });
  }

  // --- Point Nemo: the loneliest place on Earth, and who is closest to it right now ---
  if (iss && Number.isFinite(iss.latitude)) {
    const nemoLat = -48.877, nemoLon = -123.393;
    const altKm = Number(iss.altitude) || 420;
    // Exact straight-line distance through 3D space between a surface point and an orbiting object:
    // chord = sqrt((R+h)^2 + R^2 - 2R(R+h)cos(theta)), theta the surface central angle.
    const R = 6371;
    const radN = Math.PI / 180;
    const theta = Math.acos(
      Math.sin(nemoLat * radN) * Math.sin(iss.latitude * radN) +
      Math.cos(nemoLat * radN) * Math.cos(iss.latitude * radN) * Math.cos((iss.longitude - nemoLon) * radN)
    );
    const crewDist = Math.sqrt((R + altKm) ** 2 + R * R - 2 * R * (R + altKm) * Math.cos(theta));
    const groundKm = R * theta;
    const landDist = 2688; // Point Nemo is ~2,688 km from the nearest land — the oceanic pole of inaccessibility
    if (crewDist < landDist) {
      out.push({
        id: 'point-nemo-iss', template: 'orbit', title: 'The nearest humans to the loneliest place on Earth are almost certainly in space', kicker: 'Orbital geometry, live', visual: 'nasa-live', score: 88, freshness: 'positions seconds old',
        location: { lat: nemoLat, lon: nemoLon, label: 'Point Nemo — oceanic pole of inaccessibility' },
        summary: `Point Nemo is the spot in the ocean farthest from any land — ${landDist.toLocaleString()} km in every direction. Right now the ISS is passing close enough overhead that the astronauts aboard are in all likelihood the closest humans to it — barring an unlucky ship or aircraft in one of the emptiest stretches of ocean on the planet: roughly ${Math.round(crewDist).toLocaleString()} km away, versus ${landDist.toLocaleString()} km of empty ocean to the nearest person on land. Spacecraft are occasionally deorbited here precisely because nobody is.`,
        facts: [
          { label: 'ISS distance overhead', value: `~${Math.round(crewDist).toLocaleString()} km`, kind: 'interpretation' },
          { label: 'Nearest land', value: `~${landDist.toLocaleString()} km — ships/aircraft not tracked here`, kind: 'verified' },
          { label: 'ISS ground distance', value: `${Math.round(groundKm).toLocaleString()} km at ${Math.round(altKm)} km altitude`, kind: 'observed' },
          { label: 'Spacecraft cemetery', value: 'Hundreds of deorbited spacecraft targeted here', kind: 'verified' },
          { label: 'Basis', value: 'Live ISS position + spherical geometry', kind: 'verified' }
        ],
        sources: [src('Where the ISS at? live position', 'https://wheretheiss.at/'), src('Oceanic pole of inaccessibility', 'https://en.wikipedia.org/wiki/Pole_of_inaccessibility')],
        related: ['iss-over-earth', 'Night lights', 'Southern Ocean waves']
      });
    }
  }

  const plasma = swepam?.filter(row => Number.isFinite(row?.speed)).sort((a, b) => String(b.time_tag ?? '').localeCompare(String(a.time_tag ?? '')))[0];
  const mag = aceMag?.filter(row => Number.isFinite(row?.gsm_bz) || Number.isFinite(row?.gse_bz)).sort((a, b) => String(b.time_tag ?? '').localeCompare(String(a.time_tag ?? '')))[0];
  const xray = xrays?.length ? [...xrays].sort((a, b) => String(b.time_tag ?? '').localeCompare(String(a.time_tag ?? '')))[0] : undefined;
  if (plasma || mag || xray) {
    const speed = plasma?.speed ?? 0;
    const bz = mag?.gsm_bz ?? mag?.gse_bz;
    // Flare detection: peak X-ray flux in the last 3 hours — an M/X-class spike
    // is a genuinely rare, genuinely happening-right-now event, so the card
    // retitles itself and rockets up the ranking when one is in progress.
    const xrayAge = (row: any) => row?.time_tag ? Date.now() - new Date(String(row.time_tag).replace(' ', 'T') + (String(row.time_tag).includes('Z') ? '' : 'Z')).getTime() : Infinity;
    const peakIn = (ms: number) => (xrays ?? []).filter((row: any) => xrayAge(row) < ms).reduce((best: number, row: any) => Math.max(best, row?.flux ?? 0), 0);
    const peakNow = Math.max(peakIn(45 * 60000), xray?.flux ?? 0);
    const peak3h = Math.max(peakIn(3 * 3600000), peakNow);
    const flareActive = peakNow >= 1e-5;
    const flareRecent = !flareActive && peak3h >= 1e-5;
    const flareX = (flareActive ? peakNow : peak3h) >= 1e-4;
    const flareTitle = flareActive
      ? `A${flareX ? 'n X-class — the strongest kind —' : 'n M-class'} solar flare is erupting on the Sun right now`
      : flareRecent
        ? `A${flareX ? 'n X-class' : 'n M-class'} solar flare erupted within the last few hours`
        : 'The solar wind is pressing against near-Earth space';
    const flareScore = flareActive ? (flareX ? 97 : 93) : flareRecent ? 88 : 86 + Math.max(0, Math.min(8, (speed - 400) / 50));
    out.push({
      id: 'solar-wind-stream', template: 'atmosphere', title: flareTitle, kicker: flareActive ? 'Solar flare in progress — GOES X-ray monitor' : flareRecent ? 'Recent solar flare — GOES X-ray monitor' : 'NOAA real-time space weather', visual: 'orbital', score: flareScore, freshness: plasma?.time_tag ? ago(plasma.time_tag) : 'minutes ago',
      mediaImage: 'https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_0193.jpg', mediaAlt: 'The Sun right now in extreme ultraviolet — NASA Solar Dynamics Observatory, updated every 15 minutes',
      location: { lat: 72, lon: -40, label: 'Sun–Earth L1 → polar magnetosphere' },
      summary: `The image is the Sun as it looks right now in extreme ultraviolet light, photographed minutes ago by NASA's Solar Dynamics Observatory — the brightest knots are active regions where magnetic energy is concentrated${flareActive || flareRecent ? ', and the flare itself erupted from one of them' : ''}. Meanwhile ACE measures solar-wind particles upstream of Earth and GOES monitors the X-ray flux. The map marker represents the downstream polar impact region, not the spacecraft position.`,
      facts: [
        { label: 'Solar wind', value: plasma ? `${Math.round(plasma.speed)} km/s` : '—', kind: 'observed' },
        { label: 'Magnetic Bz', value: bz != null ? `${bz.toFixed(1)} nT` : '—', kind: 'observed' },
        { label: 'X-ray class', value: xrayClass(xray?.flux), kind: 'observed' },
        { label: 'Coupling', value: bz != null && bz < -3 ? 'Potentially enhanced' : 'Not established', kind: 'interpretation' }
      ],
      sources: [src('NOAA ACE SWEPAM', 'https://services.swpc.noaa.gov/json/ace/swepam/ace_swepam_1h.json'), src('NOAA ACE MAG', 'https://services.swpc.noaa.gov/json/ace/mag/ace_mag_1h.json'), src('NOAA GOES X-rays', 'https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json'), src('NASA Solar Dynamics Observatory', 'https://sdo.gsfc.nasa.gov/')],
      related: ['Solar wind speed', 'Aurora watch', 'Upcoming launches']
    });
  }

  const quakeCount24h = quakes?.features?.length ?? 0;
  // Global M4.5+ baseline is roughly 30-40/day; at 2× the Earth is genuinely
  // ringing louder than usual — worth saying, honestly framed as a rate anomaly.
  const seismicSurge = quakeCount24h >= 60;
  const q = quakes?.features?.sort((a: any, b: any) => (b.properties?.mag ?? 0) - (a.properties?.mag ?? 0))[0];

  // --- Every lightning flash over the Americas, measured from space.
  // GOES GLM optical sensors count near-instantaneous flashes continuously;
  // the map updates every few minutes. Zero modeling — direct detection.
  out.push({
    id: 'lightning-space-now', template: 'atmosphere', title: 'Every lightning flash over the Americas right now, seen from 36,000 km up', kicker: 'GOES lightning mapper — optical detection', visual: 'storm', score: 82, freshness: 'updated every few minutes',
    mediaImage: 'https://cdn.star.nesdis.noaa.gov/GOES16/GLM/FD/EXTENT3/latest.jpg', mediaAlt: 'GOES-East Geostationary Lightning Mapper full-disk flash density over the Americas',
    location: { lat: 38, lon: -97, label: 'GOES-East view of North America' },
    summary: 'A camera in geostationary orbit watches for the microsecond optical pulse of every lightning flash across the Americas — day and night, cloud-top or inside the storm. What you are looking at is flash density measured in the last few minutes: the atmosphere\u2019s electrical activity as a live map. Thunderstorms are not modeled here; they are detected.',
    facts: [
      { label: 'Sensor', value: 'GOES-East GLM — optical transient detector in orbit', kind: 'verified' },
      { label: 'Coverage', value: 'North and South America + adjacent oceans', kind: 'verified' },
      { label: 'Detection', value: 'Optical pulse per flash — no radar, no model', kind: 'verified' },
      { label: 'Latency', value: 'Typically a few minutes behind real time', kind: 'observed' },
      { label: 'What to look for', value: 'Bright clusters are active storm cells — their motion shows where convection is intensifying', kind: 'interpretation' }
    ],
    sources: [src('NOAA GOES GLM near-real-time imagery', 'https://www.star.nesdis.noaa.gov/GOES/')],
    related: ['Storm surge', 'Coastal cameras', 'Wildest water']
  });

  // --- The ocean, measured: real buoys reporting actual wave heights right now.
  // Unlike the model-based wildest-water investigation, these are physical
  // instruments riding the sea surface — the highest reading wins the story.
  if (buoys?.length >= 4) {
    const ranked = [...buoys].sort((a, b) => b.waveHeight - a.waveHeight);
    const wildest = ranked[0];
    const calmest = ranked[ranked.length - 1];
    const ageMin = wildest.time ? Math.round((Date.now() - wildest.time) / 60000) : null;
    const feet = wildest.waveHeight * 3.281;
    const ratio = calmest.waveHeight > 0.3 ? wildest.waveHeight / calmest.waveHeight : null;
    out.push({
      id: 'ocean-measured-now', template: 'ocean', title: `The ${wildest.name.split(',')[0]} is measuring ${wildest.waveHeight.toFixed(1)} m waves right now`, kicker: 'The ocean, physically measured', visual: 'ocean', score: 76 + Math.min(14, Math.round(wildest.waveHeight * 2)) + Math.max(0, Math.min(8, Math.round((noveltyZ(wildest.waveSeries) ?? 0) * 3))), freshness: ageMin != null ? (ageMin < 90 ? `${ageMin} min ago` : `${Math.round(ageMin / 60)}h ago`) : 'measurement time unknown',
      mediaImage: buildSeriesChartSvg(`wave height at ${wildest.name.split(',')[0]} — now ${wildest.waveHeight.toFixed(1)} m`, 'significant wave height, meters', wildest.waveSeries ?? []) ?? undefined, mediaAlt: 'Measured wave heights — the instrument record',
      location: { lat: wildest.lat, lon: wildest.lon, label: wildest.name },
      summary: `Moored instruments don't model the ocean — they ride it. Across ${ranked.length} NOAA buoys reporting right now, the roughest measured sea is at ${wildest.name}: ${wildest.waveHeight.toFixed(1)} m significant wave height (${Math.round(feet)} feet)${wildest.windSpeed ? ` with ${Math.round(wildest.windSpeed * 3.6)} km/h winds` : ''}${wildest.waterTemp != null ? ` and ${wildest.waterTemp.toFixed(1)}°C water` : ''}.${ratio && ratio > 1.6 ? ` Meanwhile the calmest reporting buoy, off ${calmest.name.split(',')[0]}, reads ${calmest.waveHeight.toFixed(1)} m — the same planet's ocean is ${ratio.toFixed(1)}× rougher in one place than another, at the same moment.` : ''}`,
      facts: [
        { label: 'Significant wave height', value: `${wildest.waveHeight.toFixed(1)} m (${Math.round(feet)} ft) — top third of waves average higher`, kind: 'observed' },
        wildest.windSpeed != null ? { label: 'Measured wind', value: `${Math.round(wildest.windSpeed)} m/s at the buoy`, kind: 'observed' } : null,
        wildest.waterTemp != null ? { label: 'Water temperature', value: `${wildest.waterTemp.toFixed(1)}°C`, kind: 'observed' } : null,
        wildest.waterTemp != null && wildest.airTemp != null ? { label: 'Air-sea heat exchange', value: Math.abs(wildest.waterTemp - wildest.airTemp) >= 2 ? `water ${(wildest.waterTemp - wildest.airTemp) >= 0 ? '+' : ''}${(wildest.waterTemp - wildest.airTemp).toFixed(1)}°C vs air — heat is flowing ${wildest.waterTemp > wildest.airTemp ? 'out of the ocean into the atmosphere' : 'out of the atmosphere into the ocean'} right now` : 'sea and air in near-equilibrium', kind: 'interpretation' } : null,
        ...((() => {
          recordReading(`buoy-${wildest.id}-waves`, wildest.waveHeight);
          const direct = wildest.waveDelta3h != null && Math.abs(wildest.waveDelta3h) >= 0.3 ? { delta: wildest.waveDelta3h, hours: 3 } : null;
          const mem = deltaSince(`buoy-${wildest.id}-waves`, 3);
          const d = direct ?? (mem && Math.abs(mem.delta) >= 0.3 ? mem : null);
          if (!d) return [];
          return [{ label: 'The narrative', value: `seas ${d.delta > 0 ? 'building' : 'subsiding'} — ${d.delta > 0 ? '+' : ''}${d.delta.toFixed(1)} m over ~3 hours of continuous measurement`, kind: 'observed' as const }];
        })()),
        ...((() => {
          const z = noveltyZ(wildest.waveSeries);
          if (z == null || Math.abs(z) < 1) return [];
          const pct = z > 0 ? 'higher' : 'lower';
          return [{ label: 'How unusual is this', value: `${Math.abs(z).toFixed(1)} standard deviations ${pct} than this buoy's own last ~30 hours${Math.abs(z) >= 2 ? ' — statistically exceptional for this exact spot' : ' — noticeable but not extreme'}`, kind: 'interpretation' as const }];
        })()),
        { label: 'Roughest-to-calmest spread', value: ratio ? `${ratio.toFixed(1)}× across the buoy network right now` : 'not computable this hour', kind: 'interpretation' },
        { label: 'Network sample', value: ranked.map(b => `${b.id}: ${b.waveHeight.toFixed(1)} m`).join(' · '), kind: 'observed' },
        { label: 'Instrument', value: 'Physical moored buoy — measured, not modeled', kind: 'verified' }
      ].filter(Boolean) as any,
      sources: [src('NOAA NDBC real-time buoy observations', 'https://www.ndbc.noaa.gov/')],
      related: ['Wildest water', 'Portugal coastal currents', 'Terminator']
    });
  }



  // --- The ocean's skin temperature, imaged daily from orbit. Buoys measure
  // the body of the sea at points; this is the whole skin at once — the Gulf
  // Stream, El Niño's tongue, upwelling cold fingers, all visible in one frame.
  out.push({
    id: 'ocean-skin-temp', template: 'ocean', title: 'The ocean\u2019s skin temperature, measured from orbit today', kicker: 'Global sea surface — measured by satellite radiometers', visual: 'ocean', score: 71, freshness: 'daily composite, updated this UTC day',
    mediaImage: 'https://www.ospo.noaa.gov/data/sst/contour/global_small.cf.gif', mediaAlt: 'Global sea surface temperature analysis for today — the Gulf Stream and equatorial Pacific clearly visible',
    location: { lat: 25, lon: -75, label: 'The Gulf Stream — visible as the warm river in the image' },
    summary: `Satellite radiometers measure the infrared glow of the ocean's skin, and NOAA blends those measurements into this daily analysis — thermal emission measured from orbit, then gap-filled where clouds blocked the view. Look for the Gulf Stream: a river of warm water visibly tearing away from the US coast toward Europe, carrying heat that decides the weather of a continent. The cold tongue along the equatorial Pacific is the breathing of El Niño and La Niña. Buoys measure the ocean at single points in meters; this is the whole skin of it in one frame.`,
    facts: [
      { label: 'Measurement', value: 'Infrared radiometry from polar-orbiting and geostationary satellites, blended into a daily analysis', kind: 'verified' },
      { label: 'Update cadence', value: 'Daily composite — clouds block infrared, so the map blends recent clear-sky passes', kind: 'verified' },
      { label: 'What to look for', value: 'The Gulf Stream off the US east coast; cold upwelling fingers off Peru and west Africa; the equatorial Pacific tongue', kind: 'interpretation' },
      { label: 'Complementary instrument', value: 'Buoys measure the body of the sea at points — see "the ocean, measured" for what the buoys feel right now', kind: 'interpretation' }
    ],
    sources: [src('NOAA OSPO sea surface temperature', 'https://www.ospo.noaa.gov/Products/ocean/sst/contour/index.html')],
    related: ['The ocean, measured', 'Wildest water', 'The measured planet']
  });

  // --- A storm organizing itself, caught in the act: rapidly falling pressure
  // at a buoy is the atmosphere deepening overhead — measured directly, hours
  // before any forecast updates. Conditional: only while physics is loud.
  if (buoys?.length >= 4) {
    const falling = buoys.filter(b => b.pressureDelta3h != null && b.pressureDelta3h <= -1.5).sort((a, b) => (a.pressureDelta3h ?? 0) - (b.pressureDelta3h ?? 0))[0];
    if (falling) {
      const drop = Math.abs(falling.pressureDelta3h ?? 0);
      out.push({
        id: 'storm-deepening-now', template: 'ocean', title: `The pressure at ${falling.name.split(',')[0]} just fell ${drop.toFixed(1)} millibars in 3 hours — a storm is deepening overhead`, kicker: 'Caught in the act — pressure tendency, measured', visual: 'storm', score: 87 + Math.min(6, Math.round(drop)), freshness: 'barometer reading minutes old',
        mediaImage: buildSeriesChartSvg(`barometric pressure at ${falling.name.split(',')[0]} — falling`, 'millibars, measured', falling.pressureSeries ?? [], '#ffaa55') ?? undefined, mediaAlt: 'Measured pressure — the barometer trace as the storm deepens',
        location: { lat: falling.lat, lon: falling.lon, label: falling.name },
        summary: `Barometers don't predict storms — they feel them forming. A moored buoy at ${falling.name} has measured the air pressure falling ${drop.toFixed(1)} millibars over the last 3 hours. That rate of fall means the atmosphere overhead is literally deepening: air is being evacuated upward, winds are accelerating inward, and a storm system is organizing itself right now${falling.windSpeed ? ` — the same buoy already measures ${Math.round(falling.windSpeed * 3.6)} km/h winds` : ''}${falling.waveHeight ? ` and ${falling.waveHeight.toFixed(1)} m seas building` : ''}. This is the earliest physical signature of a storm, caught live.`,
        facts: [
          { label: 'Pressure tendency', value: `${(falling.pressureDelta3h ?? 0).toFixed(1)} mb over 3 hours — measured at the buoy`, kind: 'observed' },
          { label: 'Current pressure', value: falling.pressure ? `${falling.pressure.toFixed(1)} mb` : '—', kind: 'observed' },
          falling.windSpeed != null ? { label: 'Wind at the buoy', value: `${Math.round(falling.windSpeed * 3.6)} km/h`, kind: 'observed' } : null,
          falling.waveHeight != null ? { label: 'Seas building', value: `${falling.waveHeight.toFixed(1)} m significant wave height`, kind: 'observed' } : null,
          { label: 'Why it matters', value: 'Pressure falls precede the worst weather — this is the storm before the storm, measured not modeled', kind: 'interpretation' }
        ].filter(Boolean) as any,
        sources: [src('NOAA NDBC real-time buoy observations', 'https://www.ndbc.noaa.gov/')],
        related: ['The ocean, measured', 'The measured planet', 'Storms on the board']
      });
    }
  }

  // --- Multi-instrument event synthesis: when the tide gauge, the coastal
  // warnings, the buoy winds and the barometers independently agree, that
  // convergence IS the event — no single instrument tells the story alone.
  if (tides?.length && buoys?.length) {
    const surge = tides.filter(t => Math.abs(t.anomaly) >= 0.25 && t.anomaly > 0).sort((a, b) => b.anomaly - a.anomaly)[0];
    if (surge) {
      const features = Array.isArray((nwsAlerts as any)?.features) ? (nwsAlerts as any).features : [];
      const city = surge.name.split(',')[0]?.trim() ?? '';
      const state = surge.name.split(',').pop()?.trim() ?? '';
      const alert = features.find((f: any) => {
        const pr = f?.properties ?? {};
        return /coastal flood|storm surge|high surf/i.test(`${pr.event ?? ''} ${pr.headline ?? ''}`) && (!state || String(pr.areaDesc ?? '').includes(state) || (city && String(pr.areaDesc ?? '').includes(city)));
      });
      const nearBuoy = buoys.map(b => ({ ...b, dist: Math.hypot(b.lat - surge.lat, b.lon - surge.lon) })).sort((a, b) => a.dist - b.dist)[0];
      const buoyWindy = nearBuoy && nearBuoy.dist < 5 && (nearBuoy.windSpeed ?? 0) >= 8;
      const buoyLow = nearBuoy && nearBuoy.dist < 8 && (nearBuoy.pressure ?? 1100) <= 1008;
      const buoyEvidence = Boolean(buoyWindy || buoyLow); // wind and pressure at one buoy are a single instrument's corroboration
      const confirmations = [true, Boolean(alert), buoyEvidence].filter(Boolean).length;
      if (confirmations >= 2) {
        out.push({
          id: 'coastal-storm-synthesis', template: 'ocean', title: `${confirmations >= 3 ? 'Three' : 'Two'} independent instruments agree: a coastal storm is pushing the sea into ${surge.name.split(',')[0]} right now`, kicker: 'Event detected by instrument convergence', visual: 'storm', score: 90 + confirmations, freshness: 'instruments reporting within the hour',
          mediaImage: earthImagery(surge.lat, surge.lon).url, mediaAlt: 'Live satellite view of the storm region — the clouds overhead right now',
          location: { lat: surge.lat, lon: surge.lon, label: surge.name },
          summary: `No single reading makes a storm — but independent instruments agreeing is as close to ground truth as public data gets. Right now: a tide gauge at ${surge.name} reads ${Math.round(surge.anomaly * 100)} cm above the moon's prediction${alert ? `; the National Weather Service has an active ${alert.properties.event} for this coast` : ''}${buoyWindy ? `; the nearest buoy measures ${Math.round((nearBuoy.windSpeed ?? 0) * 3.6)} km/h winds` : ''}${buoyLow ? ` with pressure down at ${nearBuoy.pressure?.toFixed(0)} mb` : ''}. Onshore wind piles water against the coast, low pressure lifts the sea surface itself, and the gauge measures the result. This card exists only while the instruments agree.`,
          facts: [
            { label: 'Tide gauge anomaly', value: `+${Math.round(surge.anomaly * 100)} cm above astronomical prediction — measured`, kind: 'observed' },
            alert ? { label: 'Weather service', value: `Active ${alert.properties.event}`, kind: 'observed' } : null,
            buoyWindy ? { label: 'Buoy winds', value: `${Math.round((nearBuoy.windSpeed ?? 0) * 3.6)} km/h${nearBuoy.waveHeight ? `, ${nearBuoy.waveHeight.toFixed(1)} m seas` : ''} — measured offshore`, kind: 'observed' } : null,
            buoyLow ? { label: 'Barometer offshore', value: `${nearBuoy.pressure?.toFixed(1)} mb — low pressure lifting the sea surface`, kind: 'observed' } : null,
            { label: 'Detection method', value: `${confirmations} independent measurement systems corroborating — this card appears only while they agree`, kind: 'verified' }
          ].filter(Boolean) as any,
          sources: [src('NOAA CO-OPS tide gauges', 'https://tidesandcurrents.noaa.gov/'), src('NOAA NDBC buoys', 'https://www.ndbc.noaa.gov/'), src('NWS active alerts', 'https://api.weather.gov/')],
          related: ['The sea vs the moon', 'The measured planet', 'The ocean, measured']
        });
      }
    }
  }

  // --- The unexplained sea: the inverse of convergence. The tide gauge shows
  // water piling up, but no alert, no wind, no low pressure explains it. The
  // absence of the expected explanation IS the story — meteotsunamis, seiches
  // and distant-storm surges are real phenomena that arrive unannounced.
  if (tides?.length && buoys?.length) {
    const surge2 = tides.filter(t => t.anomaly >= 0.35).sort((a, b) => b.anomaly - a.anomaly)[0];
    if (surge2) {
      const features2 = Array.isArray((nwsAlerts as any)?.features) ? (nwsAlerts as any).features : [];
      const state2 = surge2.name.split(',').pop()?.trim() ?? '';
      const hasAlert = features2.some((f: any) => {
        const pr = f?.properties ?? {};
        return /coastal flood|storm surge|high surf/i.test(`${pr.event ?? ''} ${pr.headline ?? ''}`) && (!state2 || String(pr.areaDesc ?? '').includes(state2));
      });
      const nb = buoys.map(b => ({ ...b, dist: Math.hypot(b.lat - surge2.lat, b.lon - surge2.lon) })).sort((a, b) => a.dist - b.dist)[0];
      const windExplains = nb && nb.dist < 5 && (nb.windSpeed ?? 0) >= 8;
      const pressureExplains = nb && nb.dist < 8 && (nb.pressure ?? 1100) <= 1008;
      if (!hasAlert && !windExplains && !pressureExplains) {
        out.push({
          id: 'unexplained-sea-now', template: 'ocean', title: `The sea at ${surge2.name.split(',')[0]} is ${Math.round(surge2.anomaly * 100)} cm higher than the moon says it should be — and nothing obvious explains it`, kicker: 'Unexplained signal — the mystery card', visual: 'ocean', score: 87, freshness: 'measured within the hour',
          location: { lat: surge2.lat, lon: surge2.lon, label: surge2.name },
          summary: `The astronomical tide is one of the most precise predictions in science — the moon's pull, computed decades ahead. Right now the water at ${surge2.name} is ${Math.round(surge2.anomaly * 100)} cm above that prediction. Normally the explanation is a storm: wind pushing water ashore, low pressure lifting the surface. But the nearest buoy shows no strong wind${nb ? ` (just ${Math.round((nb.windSpeed ?? 0) * 3.6)} km/h)` : ''}, no deep low pressure, and the Weather Service has issued no alert for this coast. What remains is stranger and more interesting: a meteotsunami — a pressure-jump wave traveling along the coast — a seiche sloshing in a distant basin, or the delayed surge of a storm that already passed. Events like this are real, measured, and almost never make the news. Whatever it is, the water is genuinely there.`,
          facts: [
            { label: 'Unexplained rise', value: `+${Math.round(surge2.anomaly * 100)} cm above prediction — measured, not modeled`, kind: 'observed' },
            { label: 'Storm evidence', value: 'None — no advisory, no strong offshore wind, no deep low', kind: 'observed' },
            { label: 'Possible causes', value: 'Meteotsunami (pressure-jump wave), basin seiche, or a distant storm’s leftover surge traveling the coast', kind: 'interpretation' },
            { label: 'What we cannot know', value: 'Which one it is — the public instrument network can see the water but not always the cause. The mystery is honest.', kind: 'question' }
          ],
          sources: [src('NOAA CO-OPS tide gauges', 'https://tidesandcurrents.noaa.gov/'), src('NOAA NDBC buoys', 'https://www.ndbc.noaa.gov/')],
          related: ['sea-defies-moon', 'measured-planet-live', 'ocean-measured-now']
        });
      }
    }
  }

  // --- The sea vs the moon: measured water level minus astronomical prediction.
  // A big anomaly is the ocean literally defying the moon — wind or pressure
  // piling water against a coast. Conditional: only while physics is loud.
  if (tides?.length >= 3) {
    const loudest = [...tides].sort((a, b) => Math.abs(b.anomaly) - Math.abs(a.anomaly))[0];
    if (Math.abs(loudest.anomaly) >= 0.2) {
      const direction = loudest.anomaly > 0 ? 'higher' : 'lower';
      const cm = Math.round(Math.abs(loudest.anomaly) * 100);
      out.push({
        id: 'sea-defies-moon', template: 'ocean', title: `The sea at ${loudest.name.split(',')[0]} is ${cm} cm ${direction} than the moon says it should be`, kicker: 'Measured tide anomaly — live', visual: 'ocean', score: 84 + Math.min(8, Math.round(Math.abs(loudest.anomaly) * 10)), freshness: 'gauged minutes ago',
        mediaImage: buildTideChartSvg(loudest.name, loudest.measuredSeries ?? [], loudest.predictedSeries ?? []) ?? undefined, mediaAlt: 'Measured vs predicted water level — the divergence chart',
        location: { lat: loudest.lat, lon: loudest.lon, label: loudest.name },
        summary: `Astronomical tides are among the most predictable phenomena on Earth — the moon's pull, computed decades ahead. So when a NOAA tide gauge reads ${cm} cm ${direction} than that prediction right now, something physical is overriding the moon: wind piling water against the coast, pressure lifting or pressing the surface, or surge. Across ${tides.length} US coastal gauges, this is the loudest current anomaly. The measurement is direct; the cause is the open question.`,
        facts: [
          ...((() => { const features = Array.isArray(nwsAlerts?.features) ? nwsAlerts.features : []; const state = loudest.name.split(',').pop()?.trim() ?? ''; const coastal = features.find((f: any) => { const pr = f?.properties ?? {}; const text = `${pr.event ?? ''} ${pr.headline ?? ''}`; const area = String(pr.areaDesc ?? ''); return /coastal flood|storm surge|high surf/i.test(text) && (!state || area.includes(state)); }); return coastal ? [{ label: 'Possible cause, measured independently', value: `NWS has an active ${coastal.properties.event} for this coast right now — wind and pressure piling water ashore is consistent with what the gauge is measuring`, kind: 'observed' as const }] : []; })()),
          { label: 'Measured water level', value: `${loudest.measured.toFixed(2)} m above MSL`, kind: 'observed' },
          { label: 'Astronomical prediction', value: `${loudest.predicted.toFixed(2)} m`, kind: 'verified' },
          { label: 'Anomaly', value: `${loudest.anomaly >= 0 ? '+' : '−'}${cm} cm`, kind: 'interpretation' },
          ...((() => {
            recordReading(`tide-${loudest.id}-anomaly`, loudest.anomaly);
            const d = deltaSince(`tide-${loudest.id}-anomaly`, 3);
            if (!d || Math.abs(d.delta) < 0.05) return [];
            return [{ label: 'Trend', value: `the anomaly is ${d.delta > 0 ? 'growing' : 'easing'} — ${d.delta > 0 ? '+' : '−'}${Math.round(Math.abs(d.delta) * 100)} cm over ${d.hours.toFixed(1)} hours of continuous gauging`, kind: 'observed' as const }];
          })()),
          { label: 'Network context', value: tides.map(t => `${t.name.split(',')[0]}: ${t.anomaly >= 0 ? '+' : ''}${Math.round(t.anomaly * 100)} cm`).join(' · '), kind: 'observed' },
          { label: 'Attribution', value: 'Wind stress, pressure and surge compete — the gauge alone cannot separate them', kind: 'question' }
        ],
        sources: [src('NOAA CO-OPS real-time tide gauges', 'https://tidesandcurrents.noaa.gov/')],
        related: ['Storm surge', 'Coastal cameras', 'Wildest water']
      });
    }
  }

  // --- Radio Earth: the planet is broadcasting right now. Selection favors
  // stations currently in drive-time or evening hours — when radio is alive.
  if (radio?.length) {
    const scored = [...radio].sort((a, b) => {
      const drive = (h: number) => (h >= 6 && h <= 9) || (h >= 17 && h <= 23) ? 2 : (h >= 0 && h <= 4) ? 1.2 : 1;
      return drive(b.localHour) * (1 + Math.min(b.votes, 3000) / 3000) - drive(a.localHour) * (1 + Math.min(a.votes, 3000) / 3000);
    });
    for (const st of scored.slice(0, 3)) {
      const hh = Math.floor(st.localHour);
      const mm = Math.round((st.localHour - hh) * 60);
      const timeStr = `${hh}:${String(mm).padStart(2, '0')}`;
      const nightish = st.localHour < 5 || st.localHour >= 21;
      const drivetime = (st.localHour >= 6 && st.localHour <= 9) || (st.localHour >= 17 && st.localHour <= 20);
      out.push({
        id: `radio-${st.city.toLowerCase().replace(/\s+/g, '-')}`, template: 'city', title: `It's ${timeStr} in ${st.country} — ${st.name} is on air right now`, kicker: 'Radio Earth · live audio', visual: 'city', score: 78 + (drivetime ? 5 : nightish ? 6 : 2) + Math.min(5, Math.round(st.votes / 800)), freshness: 'streaming live now', mediaImage: buildWaveformSvg(`${st.name} — on air now`), mediaAlt: `Generative audio visualization for ${st.name}`,
        location: { lat: st.lat, lon: st.lon, label: `${st.city}, ${st.country}` },
        summary: `Somewhere in ${st.country} a studio is on air this second — not a recording, not a podcast: the same broadcast people there are actually hearing${drivetime ? ', in the middle of drive time' : nightish ? ', deep into the night shift' : ''}. This is one of the most-listened streams in ${st.country} by community ranking; the pin is anchored at ${st.city} as the country's listening post, though the station's exact studio city is not disclosed by the index. Sound is unfiltered and unedited — that is the point.`,
        mediaAudio: st.streamUrl,
        facts: [
          { label: 'Local time there', value: `${timeStr} (longitude-approximate)`, kind: 'interpretation' },
          { label: 'Station', value: st.name.slice(0, 60), kind: 'verified' },
          { label: 'Pin precision', value: `Country-level — anchored at ${st.city}; exact studio city not disclosed`, kind: 'question' },
          st.tags ? { label: 'Format', value: st.tags, kind: 'verified' } : null,
          { label: 'Community ranking', value: `${st.votes.toLocaleString()} votes in the open radio index`, kind: 'observed' },
          { label: 'Stream format', value: st.codec || 'live audio', kind: 'verified' },
          { label: 'What you hear', value: 'Unfiltered live broadcast — language and content are whatever the city is hearing', kind: 'question' }
        ].filter(Boolean) as any,
        sources: [src('radio-browser.info open community index', 'https://www.radio-browser.info/')],
        related: ['Night lights', 'City cameras', 'Terminator']
      });
    }
  }

  // --- Named tropical cyclones, when they exist: NHC's active-storm ledger.
  // Conditional — the card only exists while a real named storm does.
  const storms: any[] = nhc?.activeStorms ?? [];
  if (storms.length) {
    const strongest = [...storms].sort((a, b) => (b.maxWindKts ?? b.intensity ?? 0) - (a.maxWindKts ?? a.intensity ?? 0))[0];
    const name = strongest.name ?? 'Unnamed system';
    const windMph = strongest.maxWindMph ?? (strongest.maxWindKts ? Math.round(strongest.maxWindKts * 1.151) : strongest.intensity ? Math.round(strongest.intensity * 1.151) : undefined);
    const classification = strongest.classification ?? 'tropical system';
    const lat = strongest.latitudeNumeric ?? strongest.latitude;
    const lon = strongest.longitudeNumeric ?? strongest.longitude;
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      const imagery = earthImagery(lat, lon);
      out.push({
        id: `cyclone-${String(name).toLowerCase().replace(/\s+/g, '-')}`, entityId: strongest.id, template: 'atmosphere', title: `${/hurricane/i.test(classification) || classification === 'HU' ? 'Hurricane' : /post/i.test(classification) ? 'Post-tropical' : 'Tropical system'} ${name} — live advisory in effect right now`, kicker: 'Named storm, live advisory', visual: 'storm', score: 90 + Math.min(8, Math.round((windMph ?? 60) / 25)), freshness: 'current NHC advisory', mediaImage: imagery.url, mediaAlt: `${imagery.altPrefix} near ${name}`,
        location: { lat, lon, label: `${classification} ${name}` },
        summary: `The National Hurricane Center's active ledger currently lists ${storms.length} named system${storms.length === 1 ? '' : 's'}; ${name} is the strongest${windMph ? `, with sustained winds around ${windMph} mph` : ''}. The position comes straight from the current advisory — where it goes next is the forecasters' open question, honestly labeled as such.`,
        facts: [
          { label: 'Classification', value: String(classification), kind: 'observed' },
          windMph ? { label: 'Sustained winds', value: `${windMph} mph`, kind: 'observed' } : null,
          (strongest.movementDir != null || strongest.movementSpeed != null) ? { label: 'Movement', value: `${strongest.movementDir ?? '—'}° at ${strongest.movementSpeed ?? '—'} mph`, kind: 'observed' } : strongest.movement ? { label: 'Movement', value: String(strongest.movement), kind: 'observed' } : null,
          strongest.pressure ? { label: 'Central pressure', value: `${strongest.pressure} mb`, kind: 'observed' } : null,
          { label: 'Active systems', value: String(storms.length), kind: 'observed' },
          { label: 'Track certainty', value: 'Cone of uncertainty widens with every forecast day', kind: 'question' }
        ].filter(Boolean) as any,
        sources: [src('NOAA National Hurricane Center current storms', 'https://www.nhc.noaa.gov/')],
        related: ['Wildest water', 'Storm surge', 'Coastal cameras']
      });
    }
  }

  if (q) {
    const [lon, lat, depth] = q.geometry.coordinates;
    const imagery = earthImagery(lat, lon);
    out.push({ id: `quake-${q.id}`, entityId: q.id, occurredAt: new Date(q.properties.time).toISOString(), template: 'geology', title: seismicSurge ? `The Earth is ringing louder than usual — ${quakeCount24h} significant quakes in 24 hours` : 'A significant earthquake just reshaped the seismic map', kicker: seismicSurge ? 'Seismic rate anomaly — USGS live catalog' : 'USGS live event', visual: 'seismic', score: 82 + Math.min(14, q.properties.mag * 2) + (seismicSurge ? 6 : 0), freshness: ago(q.properties.time), mediaImage: imagery.url, mediaAlt: `${imagery.altPrefix} around ${q.properties.place}`, location: { lat, lon, label: q.properties.place }, summary: `A magnitude ${q.properties.mag.toFixed(1)} earthquake was recorded near ${q.properties.place} — the largest of ${quakes?.features?.length ?? 'several'} earthquakes magnitude 4.5+ cataloged worldwide in the past 24 hours${depth < 70 ? ', shallow enough to shake the surface hard' : depth > 300 ? ', but so deep its energy spread silently through the mantle' : ''}. The shake is real observed data; broader impact is deliberately left as an open question until corroborated.`, facts: [
      { label: 'Magnitude', value: q.properties.mag.toFixed(1), kind: 'observed' }, { label: 'Depth', value: `${Math.round(depth)} km`, kind: 'observed' }, { label: 'Reports', value: `${q.properties.felt ?? 0} felt reports`, kind: 'verified' }, { label: 'Impact', value: 'Still unknown', kind: 'question' }
    ], sources: [src(imagery.sourceLabel, imagery.nearRealtime ? 'https://www.star.nesdis.noaa.gov/GOES/' : 'https://worldview.earthdata.nasa.gov/'), src('USGS earthquake feed', q.properties.url)], related: ['Aftershock pattern', 'Tsunami bulletins', 'Regional recovery'] });

  // --- The human seismograph: community shaking reports are people, not sensors.
  // When hundreds of people independently report feeling the same earthquake,
  // that collective perception is itself the story.
  {
    const feltQuakes = (quakes?.features ?? [])
      .filter((f: any) => (f.properties?.felt ?? 0) >= 250 && f.geometry?.coordinates)
      .sort((a: any, b: any) => (b.properties.felt ?? 0) - (a.properties.felt ?? 0));
    const fq = feltQuakes[0];
    if (fq) {
      const [flon, flat] = fq.geometry.coordinates;
      const feltN = fq.properties.felt;
      const responses = ['II – Weak', 'III – Weak', 'IV – Light', 'V – Moderate', 'VI – Strong', 'VII – Very strong'];
      const cdi = fq.properties.cdi != null ? responses[Math.max(0, Math.min(5, Math.round(fq.properties.cdi) - 2))] : undefined;
      out.push({
        id: `felt-${fq.id}`, entityId: `${fq.id}-felt`, template: 'geology', title: `${feltN.toLocaleString()} people felt the ground move near ${String(fq.properties.place ?? '').split(' of ').pop()} — and reported it`, kicker: 'The human seismograph, live', visual: 'seismic', score: 79 + Math.min(9, Math.round(Math.log10(feltN) * 3)), freshness: ago(fq.properties.time),
        location: { lat: flat, lon: flon, label: fq.properties.place },
        summary: `Within hours of a magnitude ${(fq.properties.mag ?? 0).toFixed(1)} earthquake, ${feltN.toLocaleString()} people independently told the USGS they felt it — through the same "Did You Feel It?" system that has crowdsourced shaking maps since the 1990s. No instrument measures human experience; this is ${feltN.toLocaleString()} direct human observations aggregated into evidence.`,
        facts: [
          { label: 'Felt reports', value: feltN.toLocaleString(), kind: 'observed' },
          { label: 'Magnitude', value: (fq.properties.mag ?? 0).toFixed(1), kind: 'observed' },
          cdi ? { label: 'Community intensity', value: cdi, kind: 'interpretation' } : null,
          { label: 'Report pattern', value: 'Crowdsourced within hours of the earthquake', kind: 'verified' },
          { label: 'Why it matters', value: 'Felt-report density maps shaking independent of instruments — and captures what people actually experienced', kind: 'interpretation' }
        ].filter(Boolean) as any,
        sources: [src('USGS Did You Feel It? community reports', 'https://earthquake.usgs.gov/data/dyfi/')],
        related: ['Aftershock pattern', 'Seismic week', 'Regional recovery']
      });
    }
  }
  }
  const eonetRank = (e: any) => {
    const c = (e.categories?.[0]?.title ?? '').toLowerCase();
    if (c.includes('fire')) return 0;
    if (c.includes('severe') || c.includes('storm') || c.includes('cyclone')) return 1;
    if (c.includes('volcano') || c.includes('earthquake') || c.includes('flood')) return 2;
    return 3;
  };
  const evt = eonet?.events?.filter((e: any) => e.geometry?.length).sort((a: any, b: any) => eonetRank(a) - eonetRank(b))[0];
  if (evt) {
    const geom = evt.geometry.at(-1);
    const [lon, lat] = geom.coordinates;
    const cat = evt.categories?.[0]?.title ?? 'Natural event';
    const lowerCat = cat.toLowerCase();
    const visual = lowerCat.includes('fire') ? 'fire' : lowerCat.includes('volcano') || lowerCat.includes('earthquake') ? 'seismic' : lowerCat.includes('ice') || lowerCat.includes('flood') ? 'ocean' : lowerCat.includes('storm') ? 'storm' : 'orbital';
    const [eventWeather, eventAir] = await Promise.all([
      json<any>(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,wind_speed_10m,wind_direction_10m,cloud_cover&timezone=auto`, undefined, 3200),
      json<any>(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=pm2_5,pm10,aerosol_optical_depth&timezone=auto`, undefined, 3200)
    ]);
    const weatherNow = eventWeather?.current;
    const airNow = eventAir?.current;
    const nearestCamera = nearestPublicCameras(lat, lon, 1)[0];
    const imagery = earthImagery(lat, lon);
    out.push({ id: `eonet-${evt.id}`, entityId: evt.id, template: lowerCat.includes('fire') ? 'wildfire' : 'atmosphere', title: lowerCat.includes('fire') ? `${evt.title.replace(/^wildfire\s*/i, '')} — wildfire unfolding` : `${cat} unfolding in ${evt.title}`, kicker: 'NASA EONET natural event', visual, score: lowerCat.includes('fire') ? 84 : 78, freshness: ago(geom.date), mediaImage: imagery.url, mediaAlt: `${imagery.altPrefix} around ${evt.title}`, location: { lat, lon, label: evt.title }, summary: `${evt.title} is being tracked in NASA's open natural-event catalog. Elsewhere compares the event position with wind, modeled smoke/air-quality signals, satellite context and the nearest public visual evidence rather than pretending one feed proves impact.`, facts: [
      { label: 'Category', value: cat, kind: 'verified' },
      { label: 'Last geometry', value: ago(geom.date), kind: 'observed' },
      { label: 'Wind transport', value: weatherNow ? `${Math.round(weatherNow.wind_speed_10m)} km/h from ${Math.round(weatherNow.wind_direction_10m)}°` : 'Unavailable', kind: weatherNow ? 'observed' : 'question' },
      { label: 'Air-quality smoke proxy', value: airNow ? `PM2.5 ${Math.round(airNow.pm2_5)} μg/m³ · AOD ${Number(airNow.aerosol_optical_depth ?? 0).toFixed(2)}` : 'Unavailable', kind: airNow ? 'interpretation' : 'question' },
      { label: 'Nearest live look-in', value: nearestCamera ? `${nearestCamera.place} · ${Math.round(nearestCamera.distance)} km away` : 'Unavailable', kind: nearestCamera ? 'verified' : 'question' },
      { label: 'Satellite context', value: imagery.nearRealtime ? 'GOES GeoColor sector, usually minutes old' : 'Latest swath; gaps possible', kind: 'observed' }
    ], sources: [src(imagery.sourceLabel, imagery.nearRealtime ? 'https://www.star.nesdis.noaa.gov/GOES/' : 'https://worldview.earthdata.nasa.gov/'), src('NASA EONET', evt.link ?? 'https://eonet.gsfc.nasa.gov/'), src('Open-Meteo weather and air quality', 'https://open-meteo.com/')], related: ['Wind direction', 'Air quality', 'Nearby cameras', 'Historical comparison', 'Event timeline'] });
  }
  if (goesHead) {
    const modified = goesHead.get('last-modified');
    out.push({
      id: 'goes-atlantic-watch', template: 'atmosphere', title: 'A weather satellite is watching the Atlantic seaboard evolve', kicker: 'NOAA near-real-time imagery', visual: 'storm', score: 84,
      freshness: modified ? ago(modified) : 'updated within minutes', mediaImage: `https://cdn.star.nesdis.noaa.gov/GOES16/ABI/SECTOR/ne/GEOCOLOR/latest.jpg${modified ? `?v=${new Date(modified).getTime()}` : ''}`, mediaAlt: 'Latest NOAA GOES-East geocolor image of the northeast United States and western Atlantic',
      location: { lat: 40.3, lon: -70.2, label: 'Northeast US / western Atlantic' },
      summary: 'GOES-East geocolor imagery is updated by NOAA in near-real time. It shows clouds, snow, smoke and daylight patterns from orbit; interpretation still requires ground truth.',
      facts: [
        { label: 'Image age', value: modified ? ago(modified) : 'Minutes', kind: 'observed' },
        { label: 'Sensor', value: 'GOES-East ABI GeoColor', kind: 'verified' },
        { label: 'Coverage', value: 'Northeast US + Atlantic', kind: 'verified' },
        { label: 'Ground truth', value: 'Still required', kind: 'question' }
      ],
      sources: [src('NOAA STAR GOES imagery', 'https://www.star.nesdis.noaa.gov/GOES/')], related: ['Cloud motion', 'Storm context', 'Solar illumination']
    });
  }

  const alertCandidates = (nwsAlerts?.features ?? [])
    .map((alert: any) => {
      const props = alert.properties ?? {};
      const centroid = geometryCentroid(alert.geometry);
      const severity = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1 }[props.severity as 'Extreme' | 'Severe' | 'Moderate' | 'Minor'] ?? 0;
      const urgency = { Immediate: 2, Expected: 1 }[props.urgency as 'Immediate' | 'Expected'] ?? 0;
      const certainty = { Observed: 2, Likely: 1 }[props.certainty as 'Observed' | 'Likely'] ?? 0;
      return { alert, props, centroid, rank: severity * 10 + urgency * 3 + certainty };
    })
    .filter((row: any) => row.props.event)
    .sort((a: any, b: any) => b.rank - a.rank || new Date(b.props.sent ?? 0).getTime() - new Date(a.props.sent ?? 0).getTime());
  const rankedAlerts = (await Promise.all(alertCandidates.slice(0, 10).map(async (row: any) => {
    if (row.centroid) return row;
    const zoneUrl = row.props.affectedZones?.[0];
    const zone = zoneUrl ? await json<any>(zoneUrl, { headers: { 'User-Agent': 'Elsewhere/0.1 (https://elsewhere-discover-nine.vercel.app)' } }, 2800) : null;
    return { ...row, centroid: geometryCentroid(zone?.geometry) };
  }))).filter((row: any) => row.centroid);
  const activeAlert = rankedAlerts[0];
  if (activeAlert) {
    const [alertLat, alertLon] = activeAlert.centroid;
    const eventName = activeAlert.props.event as string;
    const alertImagery = earthImagery(alertLat, alertLon);
    const isWater = /flood|surf|marine|storm surge|coastal/i.test(eventName);
    out.push({
      id: `nws-alert-${shortHash(String(activeAlert.props.id ?? activeAlert.alert.id ?? `${eventName}-${activeAlert.props.sent ?? ''}`))}`, entityId: activeAlert.props.id ?? activeAlert.alert.id, occurredAt: activeAlert.props.sent,
      template: isWater ? 'ocean' : /fire|smoke/i.test(eventName) ? 'wildfire' : 'atmosphere',
      title: (() => {
        return `${eventName} — ${compactArea(activeAlert.props.areaDesc)}`;
      })(), kicker: `${eventName} · National Weather Service live alert`, visual: isWater ? 'ocean' : /fire|smoke/i.test(eventName) ? 'fire' : 'storm', score: 62 + Math.min(28, activeAlert.rank),
      freshness: activeAlert.props.sent ? ago(activeAlert.props.sent) : 'active now',
      mediaImage: alertImagery.url, mediaAlt: `${alertImagery.altPrefix} around ${compactArea(activeAlert.props.areaDesc)}`,
      location: { lat: alertLat, lon: alertLon, label: compactArea(activeAlert.props.areaDesc) },
      summary: (() => {
        const description = String(activeAlert.props.description ?? '').replace(/\s+/g, ' ').trim();
        const first = description.split(/(?<=[.!?])\s/).map(part => part.replace(/^[.\s]+/, '')).find(part => part.length > 60);
        const detail = first && first.length > 60 && first.length < 320 ? `${first} ` : '';
        return `${detail}The National Weather Service is actively warning or advising this area. Elsewhere treats the alert itself as verified evidence, while local damage and casualties remain separate questions.`;
      })(),
      facts: [
        { label: 'Severity', value: activeAlert.props.severity ?? '—', kind: 'verified' },
        { label: 'Urgency', value: activeAlert.props.urgency ?? '—', kind: 'verified' },
        { label: 'Expires', value: activeAlert.props.expires ? until(activeAlert.props.expires) : 'See alert', kind: 'verified' },
        { label: 'Impact evidence', value: 'Not established', kind: 'question' }
      ],
      sources: [src(alertImagery.sourceLabel, alertImagery.nearRealtime ? 'https://www.star.nesdis.noaa.gov/GOES/' : 'https://worldview.earthdata.nasa.gov/'), src('NWS active alerts', activeAlert.alert.id ?? 'https://api.weather.gov/alerts/active')], related: ['Alert timing', 'Satellite context', 'Local impact evidence']
    });
  }

  const gdacs = parseGdacs(gdacsXml);
  if (gdacs) {
    const typeName = { EQ: 'earthquake', TC: 'tropical cyclone', FL: 'flood', VO: 'volcanic activity', TS: 'tsunami', DR: 'drought', WF: 'wildfire' }[gdacs.eventType as 'EQ' | 'TC' | 'FL' | 'VO' | 'TS' | 'DR' | 'WF'] ?? 'natural disaster';
    const visual = gdacs.eventType === 'VO' || gdacs.eventType === 'EQ' ? 'seismic' : gdacs.eventType === 'DR' || gdacs.eventType === 'WF' ? 'fire' : gdacs.eventType === 'FL' || gdacs.eventType === 'TS' ? 'ocean' : 'storm';
    const regionParts = (gdacs.country || '').split(',').map((part: string) => part.trim()).filter(Boolean);
    const region = regionParts.length > 2 ? `${regionParts.slice(0, 2).join(', ')} +${regionParts.length - 2} more` : regionParts.join(', ');
    out.push({
      id: `gdacs-${gdacs.eventType}-${gdacs.lat.toFixed(1)}-${gdacs.lon.toFixed(1)}`, template: gdacs.eventType === 'EQ' || gdacs.eventType === 'VO' ? 'geology' : gdacs.eventType === 'FL' ? 'ocean' : gdacs.eventType === 'WF' ? 'wildfire' : 'atmosphere',
      title: gdacs.alert === 'Green' ? `${typeName.charAt(0).toUpperCase() + typeName.slice(1)} being tracked near ${region || 'an exposed region'}` : `${gdacs.alert} alert: ${typeName} near ${region || 'an exposed region'}`, kicker: 'GDACS humanitarian disaster model', visual, score: 68 + gdacs.alertScore * 9,
      freshness: gdacs.published ? ago(gdacs.published) : 'current bulletin', mediaImage: gdacs.image, mediaAlt: `GDACS impact map for ${gdacs.title}`,
      location: { lat: gdacs.lat, lon: gdacs.lon, label: region || 'GDACS event area' },
      summary: 'GDACS combines event measurements with exposure and vulnerability models to estimate potential humanitarian impact. The alert is a model output, not confirmation of damage on the ground.',
      facts: [
        { label: 'Alert level', value: gdacs.alert, kind: 'interpretation' }, { label: 'Severity', value: gdacs.severity || '—', kind: 'observed' },
        { label: 'Impact model', value: 'Exposure + vulnerability', kind: 'verified' }, { label: 'Confirmed damage', value: 'Not established', kind: 'question' }
      ],
      sources: [src('GDACS disaster alert feed', gdacs.link || 'https://www.gdacs.org/')], related: ['Exposure model', 'Weather context', 'Relief data']
    });
  }

  const latestKp = Array.isArray(kp?.[0]) ? kp.filter(Array.isArray).slice(1).at(-1) : kp?.at(-1);
  const kpValue = Number(latestKp?.Kp ?? latestKp?.[1] ?? 0);
  const utsjokiIndex = featuredNow.findIndex(c => c.id === 'utsjoki-aurora');
  const utsjokiSky = utsjokiIndex >= 0 && Array.isArray(cameraWeather) ? cameraWeather[utsjokiIndex]?.current : null;
  const utsjokiCam = utsjokiIndex >= 0 ? featuredNow[utsjokiIndex] : null;
  const skyDark = utsjokiSky && utsjokiCam ? !isDaylightNow(utsjokiCam.lat, utsjokiCam.lon, utsjokiSky.is_day) : null;
  const skyCloud = utsjokiSky ? Number(utsjokiSky.cloud_cover) : null;
  const auroraAligned = skyDark === true && skyCloud != null && skyCloud < 45 && kpValue >= 3;
  // Lunar illumination from the synodic cycle — bright moonlight is a real aurora-visibility competitor.
  const synodic = 29.530588853;
  const moonAge = ((Date.now() / 86400000 - 10962.7597) % synodic + synodic) % synodic; // reference new moon 2000-01-06 18:14 UTC
  const moonIllum = Math.round((1 - Math.cos(2 * Math.PI * moonAge / synodic)) / 2 * 100);
  if (latestKp) out.push({ id: 'aurora-watch', template: 'atmosphere',
    title: kpValue >= 5 ? `A G${Math.min(5, Math.max(1, Math.round(kpValue) - 4))} geomagnetic storm is in progress right now — the aurora oval is expanding` : auroraAligned ? 'Aurora conditions are aligned over Lapland right now — the camera is the check' : 'Aurora conditions are being measured above the polar night',
    kicker: kpValue >= 5 ? 'Geomagnetic storm in progress — NOAA measured' : auroraAligned ? 'Live composite: space weather + darkness + sky clarity' : 'NOAA space weather', visual: 'aurora',
    score: 74 + kpValue * 3 + (auroraAligned ? 14 : 0) + (kpValue >= 5 ? 8 : 0), freshness: 'updated minutes ago', mediaImage: 'https://services.swpc.noaa.gov/images/aurora-forecast-northern-hemisphere.jpg', mediaAlt: 'NOAA northern hemisphere aurora forecast', location: { lat: 69.9, lon: 27.0, label: 'Utsjoki, Finnish Lapland' },
    summary: auroraAligned
      ? 'Three independent signals currently agree over Finnish Lapland: geomagnetic activity is elevated, it is dark, and the sky is mostly clear. That combination is the actual aurora checklist — the live sky camera in Utsjoki is the ground-truth check, one tap away.'
      : 'The planetary K index is a real-time geomagnetic measurement. Aurora visibility still depends on darkness and cloud cover, so Elsewhere labels the opportunity as conditional rather than a promise.',
    facts: [
    { label: 'Kp index', value: String(latestKp?.Kp ?? latestKp?.[1] ?? "—"), kind: 'observed' },
    ...((() => {
      const alertText = (swpcAlerts ?? []).filter((a: any) => a?.message && Date.now() - new Date(String(a.issue_datetime ?? '').replace(' ', 'T') + 'Z').getTime() < 48 * 3600000)
        .map((a: any) => String(a.message)).find((m: string) => /WARNING|WATCH/i.test(m) && /geomagnetic|storm/i.test(m) && (/G[1-5]/i.test(m) || /K\s*=\s*[5-9]|K[5-9]/i.test(m)));
      if (!alertText) return [];
      const match = alertText.match(/(G[1-5])[^\n]*/);
      return [{ label: 'NOAA alert', value: match ? `${match[1]} storm watch/warning issued within 48h` : 'Geomagnetic storm watch/warning issued within 48h', kind: 'verified' as const }];
    })()),
    { label: 'Darkness at the camera', value: skyDark == null ? 'Unavailable' : skyDark ? 'Yes — polar night' : 'No — daylight', kind: skyDark == null ? 'question' : 'observed' },
    { label: 'Cloud cover at the camera', value: skyCloud == null ? 'Unavailable' : `${Math.round(skyCloud)}%`, kind: skyCloud == null ? 'question' : 'observed' },
    { label: 'Moon phase', value: moonIllum > 60 ? `${moonIllum}% illuminated — if the moon is up, bright moonlight competes with faint aurora` : moonIllum > 25 ? `${moonIllum}% illuminated — modest interference when above the horizon` : `${moonIllum}% illuminated — dark skies help faint aurora`, kind: 'interpretation' },
    { label: 'Composite verdict', value: auroraAligned ? 'Conditions aligned — check the live sky' : skyDark === false ? 'Blocked by daylight' : skyCloud != null && skyCloud >= 45 ? 'Blocked by cloud' : kpValue < 3 ? 'Geomagnetic activity too quiet' : 'Conditional', kind: 'interpretation' }
  ], sources: [src('NOAA SWPC K-index', 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'), src('NOAA aurora forecast', 'https://www.swpc.noaa.gov/products/aurora-30-minute-forecast'), src('Open-Meteo sky conditions at Utsjoki', 'https://open-meteo.com/')], related: ['Cloud cover', 'Northern webcams', 'Solar wind speed'] });

  const flightRows = flights?.ac ?? [];
  const flightCount = flights?.total ?? flightRows.length;
  if (flightCount) {
    const altitudes = flightRows.map((a: any) => Number(a.alt_baro)).filter(Number.isFinite).sort((a: number, b: number) => a - b);
    const middle = Math.floor(altitudes.length / 2);
    const medianAltitude = altitudes.length ? (altitudes.length % 2 ? altitudes[middle] : (altitudes[middle - 1] + altitudes[middle]) / 2) : 0;
    const feedAge = flights?.now ? Math.max(0, (Date.now() - Number(flights.now)) / 1000) : 0;
    const latestSeen = Math.min(...flightRows.map((a: any) => Number(a.seen_pos ?? a.seen ?? 30)).filter(Number.isFinite)) + feedAge;
  }

  const wave = marine?.current;

  const carbonNow = carbon?.data?.[0]?.intensity;
  const mix = generation?.data?.generationmix ?? [];
  const windShare = mix.find((m: any) => m.fuel === 'wind')?.perc ?? 0;
  const gasShare = mix.find((m: any) => m.fuel === 'gas')?.perc ?? 0;
  const windIsTop = mix.length ? windShare >= Math.max(...mix.map((m: any) => Number(m.perc) || 0)) : false;
  if (carbonNow || mix.length) out.push({ id: 'uk-grid-wind-pulse', template: 'city', title: windIsTop && windShare > 20 ? `Wind is generating ${windShare}% of Britain's electricity right now — the single largest source` : `${windShare}% of Britain's electricity is coming from wind right now`, kicker: 'Live grid carbon intensity', visual: 'city', score: 58 + windShare / 4, mediaImage: (() => {
      const rows = ukIntensity24h?.data ?? [];
      const series = rows.map((r: any) => ({ t: new Date(r.from).getTime(), v: r?.intensity?.actual })).filter((p: any) => Number.isFinite(p.v) && Number.isFinite(p.t));
      return buildSeriesChartSvg('UK grid carbon intensity — the pulse of a nation', 'g CO₂ per kWh, half-hourly', series, '#66ddaa') ?? undefined;
    })(), mediaAlt: 'Carbon intensity of the UK grid across 24 hours — demand and renewables in half-hourly pulses', freshness: generation?.data?.from ? ago(generation.data.from) : 'half-hourly', location: { lat: 52.5, lon: -1.8, label: 'Great Britain electricity grid' }, summary: `Britain's grid publishes its generation mix in half-hourly pulses — and right now the weather is visibly inside it. Wind is generating ${windShare}% of the country's electricity${windIsTop ? ' — more than any other source right now' : ''}. Every gust crossing the North Sea tonight is quite literally spinning the lights on in British homes: the same Atlantic weather systems the buoys measure offshore arrive as electrons here within hours. When the wind drops, gas fills the gap within minutes and the carbon intensity spikes — you can watch the weather and the infrastructure negotiate in real time.`, facts: [
    { label: 'Carbon intensity', value: carbonNow?.actual ? `${carbonNow.actual} gCO₂/kWh` : carbonNow?.forecast ? `${carbonNow.forecast} forecast` : '—', kind: carbonNow?.actual ? 'observed' : 'interpretation' }, { label: 'Wind share', value: `${windShare}%`, kind: 'observed' }, { label: 'Gas share', value: `${gasShare}%`, kind: 'observed' }, { label: 'Grid stress', value: 'Not inferable', kind: 'question' }
  ], sources: [src('Carbon Intensity API', 'https://carbonintensity.org.uk/')], related: ['Grid weather context', 'Night lights', 'Historical comparison'] });

  if (tokyo?.current) out.push({ id: 'tokyo-waking', mediaVideo: 'https://www.youtube.com/embed/5B4LmH4JbnY?rel=0&autoplay=1&mute=1&playsinline=1', template: 'city', title: 'Tokyo is moving through its evening atmosphere', kicker: 'Open-Meteo city pulse', visual: 'city', score: 52, freshness: 'current conditions', location: { lat: 35.68, lon: 139.69, label: 'Tokyo' }, summary: 'Weather, air quality, aircraft activity and local time combine into a portrait of a megacity changing state. Air quality is modeled current data, not a direct roadside sensor reading.', facts: [
    { label: 'Temperature', value: `${Math.round(tokyo.current.temperature_2m ?? 0)}°C`, kind: 'observed' }, { label: 'Wind', value: `${Math.round(tokyo.current.wind_speed_10m ?? 0)} km/h`, kind: 'observed' }, { label: 'PM2.5', value: tokyoAir?.current?.pm2_5 != null ? `${Math.round(tokyoAir.current.pm2_5)} μg/m³ model` : '—', kind: 'interpretation' }, { label: 'Sunrise', value: tokyo.daily?.sunrise?.[0]?.slice(11) ?? '—', kind: 'verified' }
  ], sources: [src('Open-Meteo', 'https://open-meteo.com/'), src('Open-Meteo air quality', 'https://open-meteo.com/en/docs/air-quality-api')], related: ['Air quality pulse', 'City cameras', 'Night lights'] });
  if (namib?.current) out.push({
    id: 'namib-live-camera', template: 'atmosphere', title: 'A live camera is watching the Namib Desert breathe', kicker: 'Live landscape webcam', visual: 'city', score: 77,
    freshness: 'live camera + current weather', mediaVideo: 'https://www.youtube.com/embed/ydYDqZQpim8?rel=0&autoplay=1&mute=1&playsinline=1',
    location: { lat: -23.65, lon: 15.95, label: 'Namib Desert, Namibia' },
    summary: 'A public live camera looks across one of Earth’s oldest deserts while current model weather grounds the scene. The camera shows what is visible now; wildlife or movement is never guaranteed.',
    facts: [
      { label: 'Temperature', value: `${Math.round(namib.current.temperature_2m ?? 0)}°C`, kind: 'observed' },
      { label: 'Wind', value: `${Math.round(namib.current.wind_speed_10m ?? 0)} km/h`, kind: 'observed' },
      { label: 'Light', value: isDaylightNow(-23.65, 15.95, namib.current.is_day) ? 'Daylight now' : 'Dark now', kind: 'observed' },
      { label: 'Wildlife', value: 'Possible, never promised', kind: 'question' }
    ],
    sources: [src('NamibCam YouTube live stream', 'https://www.youtube.com/watch?v=ydYDqZQpim8'), src('Open-Meteo current weather', 'https://open-meteo.com/')],
    related: ['Desert weather', 'Night cameras', 'Climate contrast']
  });

  if (etna?.current) out.push({
    id: 'etna-live-volcano', template: 'geology', title: 'Mount Etna is being watched as the atmosphere moves around it', kicker: 'Live volcano camera', visual: 'fire', score: 91,
    freshness: 'live camera + current weather', mediaVideo: 'https://www.youtube.com/embed/JmKT_-IAUPc?rel=0&autoplay=1&mute=1&playsinline=1',
    location: { lat: 37.73, lon: 15.0, label: 'Mount Etna, Sicily' },
    summary: 'A real-time camera faces one of Europe’s most active volcanoes while current weather supplies wind, temperature and daylight context. A quiet frame is still meaningful: the camera does not prove eruption or calm by itself.',
    facts: [
      { label: 'Temperature', value: `${Math.round(etna.current.temperature_2m ?? 0)}°C`, kind: 'observed' },
      { label: 'Wind', value: `${Math.round(etna.current.wind_speed_10m ?? 0)} km/h from ${Math.round(etna.current.wind_direction_10m ?? 0)}°`, kind: 'observed' },
      { label: 'Light', value: isDaylightNow(37.73, 15.0, etna.current.is_day) ? 'Daylight now' : 'Dark now', kind: 'observed' },
      { label: 'Eruption status', value: 'Not inferred from camera alone', kind: 'question' }
    ],
    sources: [src('Mount Etna live camera', 'https://www.youtube.com/watch?v=JmKT_-IAUPc'), src('Open-Meteo current weather', 'https://open-meteo.com/')],
    related: ['Volcano weather', 'Ash and air quality', 'Seismic context']
  });

  const epic = Array.isArray(epicImages) && epicImages.length ? epicImages[0] : null;
  const epicFrames = Array.isArray(epicImages) ? epicImages.length : 0;
  if (epic?.image && epic?.date) {
    const epicDate = epic.date.slice(0, 10).replace(/-/g, '/');
    const epicUrl = `https://epic.gsfc.nasa.gov/archive/natural/${epicDate}/png/${epic.image}.png`;
    const epicAge = Date.now() - new Date(epic.date.replace(' ', 'T') + 'Z').getTime();
    out.push({
      id: `epic-earth-${epic.image}`, entityId: epic.image, occurredAt: epic.date, template: 'orbit', title: 'Earth, photographed whole from a million miles away', kicker: 'DSCOVR deep-space camera', visual: 'orbital', score: 87,
      freshness: ago(epic.date), mediaImage: epicUrl, mediaAlt: `Full-disk natural-color Earth from DSCOVR EPIC, captured ${epic.date} UTC`,
      location: { lat: Number(epic.centroid_coordinates?.lat ?? 0), lon: Number(epic.centroid_coordinates?.lon ?? 0), label: 'Sun-Earth L1 point · 1.5 million km sunward' },
      summary: `A spacecraft parked a million miles sunward photographs the entire sunlit face of Earth in one frame, roughly once every two hours. This is the most recent full-disk natural-color image — every cloud system, ocean and continent visible at once, ${Number.isFinite(epicAge) ? `${Math.round(epicAge / 3600000)}h` : 'some time'} after the shutter fired.`,
      facts: [
        { label: 'Distance from Earth', value: '~1.5 million km', kind: 'verified' },
        { label: 'Frames per day', value: `${epicFrames} today`, kind: 'observed' },
        { label: 'Perspective', value: 'Full sunlit disk in a single exposure', kind: 'verified' },
        { label: 'Why it lags', value: 'Deep-space downlink + ground processing delay', kind: 'interpretation' }
      ],
      sources: [src('NASA EPIC image archive', 'https://epic.gsfc.nasa.gov/'), src('DSCOVR mission', 'https://www.nesdis.noaa.gov/dscovr')],
      related: ['Satellite imagery', 'Orbital mechanics', 'The Sun-Earth connection']
    });
  }

  const padWxKey = (launches?.results ?? []).slice(0, 2).map((l: any) => `${parseFloat(l?.pad?.latitude) || 0},${parseFloat(l?.pad?.longitude) || 0}`).join('|');
  let padWx: Array<{ temp: number; wind: number; precip: number } | null> = [];
  try {
    const lats = (launches?.results ?? []).slice(0, 2).map((l: any) => parseFloat(l?.pad?.latitude) || 0).join(',');
    const lons = (launches?.results ?? []).slice(0, 2).map((l: any) => parseFloat(l?.pad?.longitude) || 0).join(',');
    if (lats) {
      const wx = await json<any>(`https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,precipitation,wind_speed_10m&wind_speed_unit=kmh`, undefined, 4000);
      const arr = Array.isArray(wx) ? wx : (wx ? [wx] : []);
      padWx = arr.map((w: any) => w?.current ? { temp: w.current.temperature_2m, wind: w.current.wind_speed_10m, precip: w.current.precipitation ?? 0 } : null);
    }
  } catch { /* pad weather optional */ }
  const ytId = (u?: string) => u ? (u.match(/(?:youtube\.com\/(?:watch\?v=|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/)?.[1]) : undefined;
  (launches?.results ?? []).slice(0, 2).forEach((launch: any, li: number) => {
    if (!launch) return;
    const netMs = launch.net ? new Date(launch.net).getTime() : NaN;
    const minsTo = isFinite(netMs) ? (netMs - Date.now()) / 60000 : Infinity;
    const vids: any[] = launch.vid_urls ?? launch.vidURLs ?? [];
    const yt = vids.map(v => ytId(typeof v === 'string' ? v : (v?.url ?? ''))).find(Boolean);
    const imminent = minsTo < 180 && minsTo > -120;
    const soon = minsTo < 1440;
    const score = 70 + (soon ? 10 : 0) + (imminent ? 18 : 0) - li * 8;
    const statusName = launch.status?.name ?? 'Unknown';
    const img = typeof launch.image === 'string' ? launch.image : (launch.image?.image_url ?? launch.image?.url);
    const tminus = !isFinite(netMs) ? 'TBD'
      : minsTo > 120 ? `T-minus ${Math.floor(minsTo / 60)}h ${Math.round(minsTo % 60)}m`
      : minsTo > 0 ? `T-minus ${Math.max(1, Math.round(minsTo))} minutes`
      : minsTo > -120 ? (/success|in flight/i.test(statusName) ? 'launched — confirmed' : /hold|scrub|fail|delay/i.test(statusName) ? 'delayed — no longer on published time' : 'past published time — awaiting confirmation')
      : 'window passed';
    out.push({ id: `launch-${launch.id}`, entityId: launch.id, occurredAt: launch.net, template: 'launch', title: launch.name, kicker: imminent ? 'Launching imminently — tune in live' : soon ? 'Launching soon' : 'Upcoming space mission', visual: 'launch', score, freshness: launch.net ? until(launch.net) : 'scheduled',
      ...(imminent && yt ? { mediaVideo: `https://www.youtube.com/embed/${yt}` } : {}),
      mediaImage: typeof img === 'string' && img.startsWith('http') ? img : undefined,
      mediaAlt: `${launch.name} — mission imagery`,
      location: { lat: parseFloat(launch.pad?.latitude) || 28.6, lon: parseFloat(launch.pad?.longitude) || -80.6, label: launch.pad?.location?.name ?? launch.pad?.name ?? 'Launch complex' },
      summary: imminent
        ? `${launch.name} is in its final countdown at ${launch.pad?.name ?? 'the pad'}. This is one of the few events on Earth you can watch happen live, exactly on schedule — the countdown is public, the stream is direct.${yt ? ' The live broadcast is embedded above.' : ''}`
        : `${launch.name} is scheduled from ${launch.pad?.name ?? 'a launch complex'}. Countdowns can change, so Elsewhere distinguishes the published schedule from confirmation.`,
      facts: [
        { label: 'Countdown', value: tminus, kind: 'verified' },
        ...(padWx[li] ? [{ label: 'Weather at the pad right now', value: `${Math.round(padWx[li]!.temp)}°C, wind ${Math.round(padWx[li]!.wind)} km/h${padWx[li]!.precip > 0 ? `, precipitation ${padWx[li]!.precip} mm` : ''} — measured, not forecast. Rockets do not fly through weather: high-altitude winds and lightning rules scrub launches, so the sky over the pad is part of the countdown`, kind: 'observed' as const }] : []),
        { label: 'Window', value: launch.net ? new Date(launch.net).toLocaleString() : 'TBD', kind: 'verified' },
        { label: 'Status', value: statusName, kind: 'verified' },
        { label: 'Provider', value: launch.launch_service_provider?.name ?? 'Unknown', kind: 'verified' },
        ...(launch.mission?.name ? [{ label: 'Mission', value: String(launch.mission.name).slice(0, 90), kind: 'verified' as const }] : []),
        ...((launches?.results ?? []).slice(0, 2).filter((o: any, oi: number) => oi !== li && o?.net && Math.abs(new Date(o.net).getTime() - netMs) < 12 * 3600000).map((o: any) => {
          const gapH = Math.abs(new Date(o.net).getTime() - netMs) / 3600000;
          return { label: 'Not alone', value: `${o.name ?? 'Another rocket'} launches ${gapH < 1 ? 'within the hour' : `${gapH.toFixed(1)} hours ${new Date(o.net).getTime() > netMs ? 'after' : 'before'}`} from ${o.pad?.location?.name ?? 'another pad'} — two countdowns on opposite parts of the planet at once`, kind: 'interpretation' as const };
        })),
      ], sources: [src('Launch Library 2', 'https://thespacedevs.com/llapi')], related: ['Mission trajectory', 'Weather constraints', 'Pad cameras'] });
  });

  const gdacsCamItems = parseGdacsItems(gdacsXml).filter((item: any) => Date.now() - new Date(item.published).getTime() < 1000 * 60 * 60 * 96);
  const camProximity = (camera: (typeof publicCameras)[number]) => {
    let best: { item: any; distance: number } | undefined;
    for (const item of gdacsCamItems) {
      const dLat = (item.lat - camera.lat) * 111;
      const dLon = (item.lon - camera.lon) * 111 * Math.cos(camera.lat * Math.PI / 180);
      const distance = Math.hypot(dLat, dLon);
      if (distance < 320 && (!best || distance < best.distance)) best = { item, distance };
    }
    return best;
  };

  const generatedCopy = (camera: { title: string; place: string; kind: string }) => ({
    template: (camera.kind === 'water' ? 'ocean' : camera.kind === 'volcano' ? 'geology' : 'atmosphere') as Discovery['template'],
    visual: (camera.kind === 'water' ? 'ocean' : camera.kind === 'aurora' ? 'aurora' : camera.kind === 'volcano' ? 'fire' : camera.kind === 'nature' || camera.kind === 'wildlife' ? 'aurora' : 'city') as Discovery['visual'],
    title: `${camera.title} — live now`,
    summary: `An authorized public live video camera at ${camera.place}, paired with current conditions in the same minute.`
  });
  featuredNow.forEach((camera, index) => {
    const copy = cameraCopy[camera.id] ?? generatedCopy(camera);
    const current = Array.isArray(cameraWeather) ? cameraWeather[index]?.current : null;
    const night = current ? !isDaylightNow(camera.lat, camera.lon, current.is_day) : false;
    const nightAdjustment = !current ? 0 : camera.kind === 'aurora' ? (night ? 5 : -16) : camera.kind === 'city' ? (night ? 2 : 0) : (night ? -14 : 0);
    const nearbyEvent = camProximity(camera);
    const eventBoost = nearbyEvent ? (nearbyEvent.item.eventType === 'VO' && camera.kind === 'volcano' ? 10 : 7) : 0;
    const eventContext = nearbyEvent
      ? ` GDACS is currently modeling ${nearbyEvent.item.eventType === 'VO' ? 'volcanic unrest' : nearbyEvent.item.eventType === 'WF' ? 'wildfire activity' : nearbyEvent.item.eventType === 'TC' ? 'a tropical cyclone' : nearbyEvent.item.eventType === 'FL' ? 'flooding' : nearbyEvent.item.eventType === 'EQ' ? 'earthquake impact' : 'a hazard'} within ${Math.round(nearbyEvent.distance)} km of this view — the camera is the ground truth.`
      : '';
    const timeContext = !current ? '' : night
      ? camera.kind === 'aurora'
        ? ' It is dark there right now — exactly when this camera matters.'
        : camera.kind === 'city'
          ? ' It is night there now — the city is lit up and working its other shift.'
          : ' It is night at the camera site, so expect darkness or infrared rather than scenery; that is honest live texture, not a broken feed.'
      : camera.kind === 'aurora'
        ? ' It is daylight there now, so the sky watch is quiet; aurora needs darkness.'
        : ' It is daylight there right now — the scene is fully visible.';
    out.push({
      id: `camera-${camera.id}`, template: copy.template, title: copy.title, kicker: 'Live look-in', visual: copy.visual,
      score: Math.min(92, camera.quality - 2) + nightAdjustment + eventBoost, freshness: 'live camera + current weather', mediaVideo: cameraEmbed(camera),
      location: { lat: camera.lat, lon: camera.lon, label: camera.place },
      summary: copy.summary + timeContext + eventContext,
      facts: [
        { label: 'Camera source', value: 'Authorized public YouTube embed', kind: 'verified' },
        { label: 'Temperature', value: current ? `${Math.round(current.temperature_2m)}°C` : 'Unavailable', kind: current ? 'observed' : 'question' },
        { label: 'Wind', value: current ? `${Math.round(current.wind_speed_10m)} km/h` : 'Unavailable', kind: current ? 'observed' : 'question' },
        { label: 'Light / cloud', value: current ? `${isDaylightNow(camera.lat, camera.lon, current.is_day) ? 'Daylight' : 'Dark'} · ${Math.round(current.cloud_cover ?? 0)}% cloud` : 'Unavailable', kind: current ? 'observed' : 'question' },
        { label: 'What the camera proves', value: 'Only its own visible frame', kind: 'interpretation' }
      ],
      sources: [src(`${camera.title} live camera`, `https://www.youtube.com/watch?v=${camera.youtubeId}`), src('Open-Meteo current weather', 'https://open-meteo.com/')],
      related: ['Nearby cameras', 'Historical comparison', 'Night lights']
    });
  });

  // --- The Keeling Curve, live: Mauna Loa has measured the atmosphere
  // continuously since 1958 — the longest direct instrument record of what
  // humanity is doing to the air itself.
  if (co2Csv) {
    const rows = co2Csv.split('\n').map(l => l.trim()).filter(l => l && /^\d{4}-\d{2}-\d{2},[\d.]/.test(l))
      .map(l => { const c = l.split(','); return { date: c[0], ppm: parseFloat(c[1]) }; })
      .filter(r => Number.isFinite(r.ppm) && r.ppm > 300);
    const latest = rows[rows.length - 1];
    if (latest) {
      const co2Series = rows.slice(-730).map(r => ({ t: new Date(r.date + 'T00:00:00Z').getTime(), v: r.ppm }));
      const co2Chart = buildSeriesChartSvg(`the Keeling Curve — last two years, now ${latest.ppm.toFixed(1)} ppm`, 'CO₂ parts per million', co2Series, '#77dd88');
      const latestMs = new Date(latest.date + 'T00:00:00Z').getTime();
      const yearAgoTarget = latestMs - 52 * 7 * 86400000;
      const yearAgo = rows.reduce((best, r) => Math.abs(yearAgoTarget - new Date(r.date + 'T00:00:00Z').getTime()) < Math.abs(yearAgoTarget - new Date(best.date + 'T00:00:00Z').getTime()) ? r : best, rows[0]);
      const rise = yearAgo && yearAgo !== latest ? latest.ppm - yearAgo.ppm : null;
      out.push({
        id: 'keeling-curve-live', template: 'atmosphere', title: `The atmosphere just measured ${latest.ppm.toFixed(2)} parts per million of CO₂ — the highest in millions of years`, kicker: 'Mauna Loa observatory — the longest measurement on Earth', visual: 'orbital', score: 74, freshness: `measured ${latest.date}`,
        mediaImage: co2Chart ?? undefined, mediaAlt: 'The Keeling Curve rendered from the live daily measurements — the seasonal sawtooth riding the relentless rise',
        location: { lat: 19.54, lon: -155.58, label: 'Mauna Loa Observatory, Hawaii' },
        summary: `On a Hawaiian volcano, far from any city's exhaust, an instrument has sampled the same air since 1958. It reads ${latest.ppm.toFixed(2)} ppm CO₂ right now${rise != null ? ` — up ${rise.toFixed(2)} ppm from one year ago, a rate of change far faster than anything in the ice-core record` : ''}. Pre-industrial air was 280 ppm. This is not a model or an estimate: it is the most continuous direct measurement of what humanity is doing to the atmosphere, and it has never once gone down.`,
        facts: [
          { label: 'Latest reading', value: `${latest.ppm.toFixed(2)} ppm — daily, ${latest.date}`, kind: 'observed' },
          ...(rise != null ? [{ label: 'One-year change', value: `+${rise.toFixed(2)} ppm`, kind: 'observed' as const }] : []),
          { label: 'Pre-industrial baseline', value: '280 ppm — measured from trapped ice-core air', kind: 'verified' },
          { label: 'Record length', value: 'Continuous since 1958 — the Keeling Curve', kind: 'verified' },
          { label: 'Why Mauna Loa', value: 'High altitude, mid-ocean — well-mixed air away from local sources, so the reading represents the global atmosphere', kind: 'interpretation' }
        ],
        sources: [src('NOAA GML Mauna Loa daily data', 'https://gml.noaa.gov/ccgg/trends/')],
        related: ['Carbon intensity', 'The measured planet', 'Extremes right now']
      });
    }
  }

  // --- The ground itself, drawn live: a seismometer's last 24 hours as a
  // drumplot. When a quake hits, you can literally see it in the trace —
  // the purest measured evidence the feed has.
  {
    const stations: Array<[string, string, number, number]> = [
      ['ANMO', 'Albuquerque, New Mexico', 34.95, -106.46],
      ['COLA', 'College, Alaska', 64.87, -147.86],
      ['MAJO', 'Matsushiro, Japan', 36.55, 138.2],
      ['PAB', 'San Pablo, Spain', 39.55, -4.35]
    ];
    const dayIdx = Math.floor(Date.now() / 86400000) % stations.length;
    const [sta, staName, staLat, staLon] = stations[dayIdx];
    const fmtD = (ms: number) => new Date(ms).toISOString().slice(0, 19);
    const drumUrl = `https://service.iris.edu/irisws/timeseriesplot/1/query?net=IU&sta=${sta}&loc=00&cha=BHZ&starttime=${fmtD(Date.now() - 86400000)}&endtime=${fmtD(Date.now())}&format=png&width=800`;
    const recentMag = q?.properties?.mag;
    const qLon = q?.geometry?.coordinates?.[0], qLat = q?.geometry?.coordinates?.[1];
    const distKm = Number.isFinite(qLat) ? Math.hypot((qLat - staLat) * 111, (qLon - staLon) * 111 * Math.cos(staLat * Math.PI / 180)) : 0;
    const travelMs = distKm / 3.7 * 1000 + 10 * 60000; // surface waves ~3.7 km/s + margin
    const ageMs = q?.properties?.time ? Date.now() - q.properties.time : Infinity;
    const quakeVisible = recentMag != null && recentMag >= 5.5 && ageMs < 24 * 3600000 && ageMs > travelMs;
    out.push({
      id: 'earth-humming-live', template: 'geology', title: quakeVisible ? `The M${recentMag.toFixed(1)} earthquake is literally visible in this seismometer trace from ${staName.split(',')[0]}` : `The ground at ${staName.split(',')[0]} is humming right now — read the last 24 hours of a seismometer`, kicker: 'IRIS seismic station — the Earth, drawn live', visual: 'seismic', score: quakeVisible ? 84 : 73, freshness: 'trace updating continuously',
      mediaImage: drumUrl, mediaAlt: `Live seismic drumplot from station ${sta}`,
      location: { lat: staLat, lon: staLon, label: `${staName} — IRIS station ${sta}` },
      summary: `A seismometer at ${staName} records the ground's vertical motion continuously, 40 times per second, and this image is its last 24 hours, stacked line by line.${quakeVisible ? ` The sharp spike you can pick out is the M${recentMag.toFixed(1)} earthquake's waves passing under this station: energy that traveled through the body of the Earth itself to get here.` : ' The background weave is the microseism — the constant hum of ocean waves beating on distant coastlines — and any sharp vertical spike is seismic waves arriving through the body of the planet.'} Nothing here is modeled.`,
      facts: [
        { label: 'Instrument', value: `Broadband seismometer ${sta} — part of the Global Seismographic Network`, kind: 'verified' },
        { label: 'Sampling', value: '40 measurements per second, 24/7/365', kind: 'verified' },
        { label: 'The constant hum', value: 'Ocean storms transfer energy into the seafloor — seismometers worldwide hear surf from thousands of km away', kind: 'interpretation' },
        ...(quakeVisible ? [{ label: 'Visible in the trace', value: `M${recentMag.toFixed(1)} — ${q.properties.place}`, kind: 'observed' as const }] : [])
      ],
      sources: [src('IRIS/EarthScope timeseries service', 'https://service.iris.edu/irisws/timeseriesplot/1/'), src('Global Seismographic Network', 'https://www.usgs.gov/programs/earthquake-hazards/monitoring/global-seismographic-network')],
      related: ['Seismic pulse', 'The measured planet', 'Significant earthquakes']
    });
  }

  // --- Humanity editing its collective memory, live. The Wikipedia recent-changes
  // stream is one of the few truly real-time windows into what humans are doing
  // en masse at this exact second.
  // --- Breaking-news detection through editing behavior: when many humans
  // suddenly edit the same article, something almost always just happened —
  // a death, a goal, a verdict, a disaster. The detector is behavioral, not
  // editorial: it notices attention, not importance.
  if (wikiPulse && wikiPulse.edits.length) {
    recordWikiEdits(wikiPulse.edits);
    const hot = hottestWikiArticle();
    if (hot && hot.count >= 5) {
      const perMin = (hot.count / hot.minutes).toFixed(1);
      const lang = hot.wiki.split('.')[0];
      out.push({
        id: 'wiki-hot-article', template: 'city', title: `The article "${hot.title.length > 55 ? hot.title.slice(0, 52) + '…' : hot.title}" is being edited ${perMin}× per minute — something is happening`, kicker: 'Behavioral breaking-news detection, live', visual: 'city', score: hot.count >= 12 ? 93 : 86, freshness: 'edit burst in progress',
        location: { lat: 0, lon: 0, label: 'The global Wikipedia network' },
        summary: `In the last ${hot.minutes} minutes, the ${lang}.wikipedia article "${hot.title}" has been edited ${hot.count} times by different humans — far above the background rate for any single article. Edit bursts like this are one of the fastest honest signals of breaking events on the internet: when someone notable dies, when a goal is scored, when a court rules, the first thing that happens is people race to update the record. It can also mean a dispute or a vandalism spree — the detector measures attention, not truth. Either way: a crowd is gathering around this fact right now.`,
        facts: [
          { label: 'Edits in window', value: `${hot.count} edits in ${hot.minutes} minutes (${lang}.wikipedia)`, kind: 'observed' },
          { label: 'Detection method', value: 'Rolling count across the live edit stream — no editorial judgment, pure behavior', kind: 'verified' },
          { label: 'What it usually means', value: 'Breaking news — a death, a result, a disaster. Sometimes an edit war or coordinated vandalism.', kind: 'interpretation' },
          { label: 'What it is not', value: 'Verification. The burst tells you the world is suddenly interested in this fact, not what is true about it.', kind: 'question' }
        ],
        sources: [src('Wikimedia live edit stream', 'https://stream.wikimedia.org/v2/stream/recentchange'), src(`"${hot.title}"`, `https://${hot.wiki}/wiki/${encodeURIComponent(hot.title.replace(/ /g, '_'))}`)],
        related: ['humanity-editing-now', 'The attention gap', 'crisis-attention-index']
      });
    }
  }

  if (wikiPulse && wikiPulse.edits.length >= 3) {
    const interesting = wikiPulse.edits.filter(e => e.wiki === 'en.wikipedia.org');
    const pool = interesting.length >= 2 ? interesting : wikiPulse.edits;
    const pick = pool[Math.floor(Date.now() / 60000) % pool.length];
    const langCount = new Set(wikiPulse.edits.map(e => e.wiki)).size;
    out.push({
      id: 'humanity-editing-now', template: 'city', title: `Someone just edited the Wikipedia article "${pick.title.length > 60 ? pick.title.slice(0, 57) + '…' : pick.title}" — one of ~${wikiPulse.rate} edits this minute`, kicker: 'Humanity, live — the knowledge pulse', visual: 'city', score: 76, freshness: 'sampled seconds ago', mediaImage: buildEditRainSvg(wikiPulse.rate), mediaAlt: 'Generative rain of live Wikipedia edits',
      location: { lat: 0, lon: 0, label: 'The global Wikipedia network' },
      summary: `Right now, all over the world, people are writing, correcting and arguing over humanity's shared reference work — roughly ${wikiPulse.rate} edits per minute across every language, measured by sampling the live stream just now. In the last few seconds the edits touched ${langCount} different language editions${pick.comment ? `; the most recent one carries the edit note "${pick.comment}"` : ''}. This is not traffic statistics — it is individual humans, at this exact moment, trying to get the record straight.`,
        facts: [
        { label: 'Measured edit rate', value: `~${wikiPulse.rate} edits/minute across all Wikipedias, sampled live`, kind: 'observed' },
        { label: 'Latest example', value: `"${pick.title}" — ${pick.wiki}`, kind: 'observed' },
        ...(pick.comment ? [{ label: 'What they changed', value: pick.comment, kind: 'observed' as const }] : []),
        { label: 'Languages active in seconds', value: String(langCount), kind: 'observed' },
        { label: 'Signal type', value: 'Human activity, not sensor data — the other half of a living planet', kind: 'interpretation' }
      ],
      sources: [src('Wikimedia recent changes stream', 'https://stream.wikimedia.org/v2/stream/recentchange'), ...(pick.url ? [src(`"${pick.title}"`, pick.url)] : [])],
      related: ['Radio Earth', 'The measured planet', 'Humanity day/night split']
    });
  }

  // --- An aircraft declaring an emergency, live. Squawk 7700 is the transponder
  // code a crew dials when something has gone seriously wrong — the most urgent
  // routine signal in the sky. Conditional: appears only while one is active.
  {
    const emergency = (squawk7700?.ac ?? []).filter((a: any) => Number.isFinite(a.lat) && Number.isFinite(a.lon));
    const radioOut = (squawk7600?.ac ?? []).filter((a: any) => Number.isFinite(a.lat) && Number.isFinite(a.lon));
    const shown = emergency[0] ?? radioOut[0];
    if (shown) {
      const is7700 = emergency.includes(shown);
      const callsign = String(shown.flight ?? shown.hex ?? 'unknown').trim();
      out.push({
        id: 'aircraft-emergency-now', template: 'atmosphere', title: is7700 ? `Aircraft ${callsign} is squawking 7700 — a general emergency — right now` : `Aircraft ${callsign} has lost radio contact — squawking 7600 right now`, kicker: 'Live transponder distress signal', visual: 'orbital', score: 91, freshness: 'transponder active now',
        location: { lat: shown.lat, lon: shown.lon, label: `${callsign} — airborne` },
        summary: `Somewhere above this point, a flight crew has just turned their transponder to ${is7700 ? '7700 — the international code for a general emergency' : '7600 — the code for radio failure'}. Every air traffic controller watching this airspace sees it highlighted instantly. The code itself does not say what is wrong — mechanical, medical, or otherwise — and most such events end in safe landings. What the public data honestly shows: a crew asking for priority, right now${Number.isFinite(Number(shown.alt_baro)) ? `, at ${Math.round(Number(shown.alt_baro) * 0.3048)} m` : ''}${shown.gs != null ? `, moving at ${Math.round(Number(shown.gs) * 1.852)} km/h` : ''}.`,
        facts: [
          { label: 'Squawk code', value: is7700 ? '7700 — general emergency' : '7600 — radio failure', kind: 'observed' },
          { label: 'Aircraft', value: `${callsign}${shown.t ? ` — type ${shown.t}` : ''}`, kind: 'observed' },
          Number.isFinite(Number(shown.alt_baro)) ? { label: 'Altitude', value: `${Math.round(Number(shown.alt_baro) * 0.3048)} m`, kind: 'observed' } : null,
          { label: 'What this does not tell us', value: 'The nature of the emergency — the code is a request for priority, not a diagnosis. Most end safely.', kind: 'interpretation' },
          { label: 'Network', value: `${(squawk7700?.total ?? 0) + (squawk7600?.total ?? 0)} aircraft currently squawking distress codes worldwide`, kind: 'observed' }
        ].filter(Boolean) as any,
        sources: [src('adsb.lol live transponder network', 'https://api.adsb.lol/')],
        related: ['Aircraft census', 'Empty-sky audit', 'The measured planet']
      });
    }
  }

  // --- Hazardous air event detection: when a major city's measured PM2.5
  // crosses into genuinely dangerous territory, that is a real-time event
  // affecting millions of lungs — not a statistic.
  {
    const airCities: Array<[string, number, number]> = [
      ['Delhi', 28.61, 77.21], ['Lahore', 31.55, 74.34], ['Beijing', 39.9, 116.4], ['Mumbai', 19.08, 72.88],
      ['Cairo', 30.04, 31.24], ['Lagos', 6.52, 3.38], ['Karachi', 24.86, 67.0], ['Dhaka', 33.72, 73.05],
      ['Istanbul', 41.01, 28.98], ['Singapore', 1.35, 103.82], ['London', 51.5, -0.13], ['Los Angeles', 34.05, -118.24]
    ];
    const rows = (Array.isArray(cityAirNow) ? cityAirNow : [cityAirNow]).filter(Boolean).map((r: any, idx: number) => {
      const pm = r?.current?.pm2_5;
      return Number.isFinite(pm) ? { city: airCities[idx]?.[0] ?? 'unknown', lat: airCities[idx]?.[1] ?? 0, lon: airCities[idx]?.[2] ?? 0, pm, aqi: Number.isFinite(r?.current?.us_aqi) ? r.current.us_aqi : null } : null;
    }).filter(Boolean) as Array<{ city: string; lat: number; lon: number; pm: number; aqi: number | null }>;
    const worst = [...rows].sort((a, b) => b.pm - a.pm)[0];
    if (worst && worst.pm >= 75) {
      const severity = worst.aqi != null
        ? worst.aqi > 300 ? 'hazardous — emergency conditions' : worst.aqi > 200 ? 'very unhealthy' : worst.aqi > 150 ? 'unhealthy' : worst.aqi > 100 ? 'unhealthy for sensitive groups' : 'moderate'
        : worst.pm >= 250 ? 'hazardous — emergency conditions' : worst.pm >= 150 ? 'very unhealthy' : worst.pm >= 100 ? 'unhealthy' : 'unhealthy for sensitive groups';
      const cleanest = [...rows].sort((a, b) => a.pm - b.pm)[0];
      const airChart = buildSeriesChartSvg(`fine particulate across 12 major cities, dirtiest → cleanest`, 'μg/m³ PM2.5', [...rows].sort((a, b) => b.pm - a.pm).map((r, idx) => ({ t: idx, v: r.pm })), '#cc88ff', `${rows.map(r => r.city.split(' ')[0]).join(' · ')} — modeled from monitoring networks, this hour`);
      out.push({
        id: 'air-emergency-now', template: 'city', title: `The air in ${worst.city} is ${severity} right now — ${Math.round(worst.pm)} μg/m³ of fine particulate`, kicker: 'Air emergency, measured live', visual: 'city', score: worst.pm >= 150 ? 90 : 82, freshness: 'measured this hour',
        location: { lat: worst.lat, lon: worst.lon, label: worst.city },
        mediaImage: airChart ?? undefined, mediaAlt: 'Particulate pollution across major cities right now — the ladder of what humanity is breathing',
        summary: `PM2.5 particles are small enough to pass from the lungs into the bloodstream. The WHO guideline for a 24-hour average is 15 μg/m³ — ${worst.city} is currently at ${Math.round(worst.pm)}, roughly ${Math.round(worst.pm / 15)}× that level, and millions of people are breathing it right now${cleanest ? `. At the same hour, ${cleanest.city} reads ${Math.round(cleanest.pm)} — the same species, the same moment, a ${Math.round(worst.pm / Math.max(1, cleanest.pm))}× difference in what enters their bloodstreams` : ''}.`,
        facts: [
          { label: 'PM2.5 now', value: `${Math.round(worst.pm)} μg/m³ — ${severity}`, kind: 'observed' },
          { label: 'WHO 24h guideline', value: '15 μg/m³', kind: 'verified' },
          ...(cleanest ? [{ label: 'Cleanest major city right now', value: `${cleanest.city} — ${Math.round(cleanest.pm)} μg/m³`, kind: 'observed' as const }] : []),
          { label: 'What PM2.5 does', value: 'Crosses from lung tissue into blood; linked to heart attacks, strokes, asthma — the deadliest widespread pollutant', kind: 'verified' },
          { label: 'Measurement note', value: 'Modeled from monitoring networks and satellite data, hourly', kind: 'interpretation' }
        ],
        sources: [src('Open-Meteo air quality (CAMS/monitor networks)', 'https://open-meteo.com/en/docs/air-quality-api')],
        related: ['The air divide', 'The measured planet', 'Extremes right now']
      });
    }
  }

  // --- Regional surge event: when MULTIPLE tide gauges along a coast run high
  // simultaneously, that is a regional-scale event — one gauge can be local
  // weather, four gauges in agreement is the ocean itself moving. Conditional.
  {
    const elevated = (tides ?? []).filter((t: TideAnomaly) => t.anomaly > 0.25);
    if (elevated.length >= 3) {
      const worst = [...elevated].sort((a, b) => b.anomaly - a.anomaly)[0];
      const names = elevated.map(t => t.name.split(',')[0]).slice(0, 4).join(', ');
      out.push({
        id: 'regional-surge-now', template: 'ocean', title: `The sea is running high along thousands of kilometers of coastline at once — ${elevated.length} tide gauges agree`, kicker: 'Regional surge — measured across a network', visual: 'ocean', score: 88 + Math.min(6, elevated.length), freshness: 'gauges reporting within the hour',
        location: { lat: worst.lat, lon: worst.lon, label: `${worst.name} — highest anomaly` },
        summary: `A single tide gauge running hot can be a local squall. But right now, ${elevated.length} independent gauges — ${names}${elevated.length > 4 ? ' and more' : ''} — all read significantly above the moon's prediction at the same time. That pattern means water is being piled against an entire region's coastline: a large-scale storm system is moving the ocean itself, and every gauge is feeling the same event from its own pier. ${worst.name.split(',')[0]} is highest at +${Math.round(worst.anomaly * 100)} cm. No model told us this — the network measured it.`,
        facts: [
          { label: 'Gauges elevated right now', value: `${elevated.length} stations above +25 cm anomaly`, kind: 'observed' },
          { label: 'Highest reading', value: `${worst.name} — +${Math.round(worst.anomaly * 100)} cm`, kind: 'observed' },
          { label: 'Why agreement matters', value: 'Independent instruments hundreds of km apart cancel out local noise — what remains is the regional event', kind: 'interpretation' },
          { label: 'Detection method', value: 'NOAA CO-OPS network scanned for simultaneous positive anomalies, measured vs astronomical prediction', kind: 'verified' }
        ],
        sources: [src('NOAA CO-OPS tide network', 'https://tidesandcurrents.noaa.gov/')],
        related: ['The measured planet', 'Coastal storm synthesis', 'Wildest water']
      });
    }
  }

  // --- Volcanic unrest convergence: a swarm of small quakes clustered under a
  // known volcano is how eruptions announce themselves weeks to hours ahead.
  // Conditional: only while a volcano is actually shaking.
  {
    const volcanoes: Array<[string, number, number]> = [
      ['Mount Etna', 37.75, 14.99], ['Kīlauea', 19.42, -155.29], ['Merapi', -7.54, 110.44],
      ['Fagradalsfjall', 63.9, -22.27], ['Popocatépetl', 19.02, -98.62], ['Sakurajima', 31.58, 130.66],
      ['Stromboli', 38.79, 15.21], ['Erebus', -77.53, 167.17]
    ];
    const dayAgo = Date.now() - 24 * 3600000;
    const swarm = volcanoes.map(([vname, vlat, vlon]) => {
      const near = (quakes?.features ?? []).filter((f: any) => {
        const [qlon, qlat] = f.geometry?.coordinates ?? [];
        return Number.isFinite(qlat) && (f.properties?.time ?? 0) > dayAgo && Math.hypot(qlat - vlat, qlon - vlon) < 1.2;
      });
      return { vname, vlat, vlon, count: near.length, biggest: near.reduce((m: number, f: any) => Math.max(m, f.properties?.mag ?? 0), 0) };
    }).filter(v => v.count >= 4).sort((a, b) => b.count - a.count)[0];
    if (swarm) {
      const swarmCameras: Record<string, string> = {
        'Mount Etna': 'JmKT_-IAUPc', 'Kīlauea': 'HggWKlZv9yk', 'Fagradalsfjall': 'qkSvU9j4kqM'
      };
      const swarmCamId = swarmCameras[swarm.vname];
      out.push({
        id: 'volcano-swarm-now', template: 'geology', title: `The ground under ${swarm.vname} has shaken ${swarm.count} times in the last 24 hours`, kicker: 'Volcanic unrest — measured seismic swarm', visual: 'fire', score: 86 + Math.min(8, swarm.count) + (swarmCamId ? 3 : 0), freshness: 'swarm ongoing',
        ...(swarmCamId ? { mediaVideo: `https://www.youtube.com/embed/${swarmCamId}?rel=0&autoplay=1&mute=1&playsinline=1`, mediaAlt: `Live camera on ${swarm.vname} — the crater right now` } : {}),
        location: { lat: swarm.vlat, lon: swarm.vlon, label: swarm.vname },
        summary: `Volcanoes rarely erupt silently. Magma moving underground fractures rock, and seismometers hear every crack. In the last 24 hours, ${swarm.count} earthquakes have been recorded within roughly 100 km of ${swarm.vname}${swarm.biggest ? `, the largest magnitude ${swarm.biggest.toFixed(1)}` : ''}. A swarm like this does not mean eruption is certain — most pass quietly — but this is precisely what the hours or weeks before an eruption look like. If a live camera exists for this volcano, this is the moment it matters.`,
        facts: [
          { label: 'Quakes in 24h within ~100 km', value: String(swarm.count), kind: 'observed' },
          ...(swarm.biggest ? [{ label: 'Largest so far', value: `M${swarm.biggest.toFixed(1)}`, kind: 'observed' as const }] : []),
          { label: 'What swarms mean', value: 'Magma or gas movement fracturing rock underground — necessary but not sufficient for eruption', kind: 'interpretation' },
          { label: 'Detection method', value: 'USGS global earthquake catalog scanned for spatial clustering under known volcanic centers', kind: 'verified' },
          ...(swarmCamId ? [{ label: 'The live view', value: 'Camera feed embedded above — if an eruption begins, this stream is where it will be seen first', kind: 'interpretation' as const }] : [])
        ],
        sources: [src('USGS earthquake catalog', 'https://earthquake.usgs.gov/')],
        related: ['Volcano consensus', 'Seismic pulse', 'The measured planet']
      });
    }
  }

  // --- The terminator: where dawn and dusk are happening right now (pure astronomy, always live) ---
  {
    const nowDate = new Date();
    const start = Date.UTC(nowDate.getUTCFullYear(), 0, 0);
    const dayOfYear = Math.floor((nowDate.getTime() - start) / 86400000);
    const utcHours = nowDate.getUTCHours() + nowDate.getUTCMinutes() / 60;
    const gamma = (2 * Math.PI / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);
    const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
    const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
    const subsolarLon = -((utcHours * 60 + eqtime) / 4 - 180);
    const norm = (lon: number) => ((lon + 540) % 360) - 180;
    const cities: Array<[string, number, number, number]> = [
      ['Tokyo', 35.68, 139.69, 37], ['Sydney', -33.87, 151.2, 5], ['Delhi', 28.6, 77.2, 33], ['Shanghai', 31.2, 121.5, 29],
      ['Lagos', 6.52, 3.37, 21], ['Cairo', 30.04, 31.23, 22], ['São Paulo', -23.55, -46.63, 22], ['Mexico City', 19.43, -99.13, 22],
      ['New York', 40.71, -74, 20], ['London', 51.5, -0.12, 15], ['Moscow', 55.75, 37.6, 13], ['Los Angeles', 34.05, -118.24, 13],
      ['Mumbai', 19.07, 72.87, 21], ['Istanbul', 41, 28.9, 16], ['Bangkok', 13.75, 100.5, 17], ['Nairobi', -1.29, 36.8, 11],
      ['Buenos Aires', -34.6, -58.4, 15], ['Paris', 48.85, 2.35, 13], ['Jakarta', -6.2, 106.8, 32], ['Manila', 14.6, 120.98, 25]
    ];
    const scored = cities.map(([name, lat, lon, pop]) => {
      const hourAngle = norm(lon - subsolarLon) * Math.PI / 180;
      const latR = lat * Math.PI / 180;
      const elev = Math.asin(Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(hourAngle)) * 180 / Math.PI;
      return { name, lat, lon, pop, elev, hourAngleDeg: norm(lon - subsolarLon) };
    });
    const dawn = scored.filter(c => c.hourAngleDeg < 0 && Math.abs(c.elev) < 6).sort((a, b) => Math.abs(a.elev) - Math.abs(b.elev))[0];
    const dusk = scored.filter(c => c.hourAngleDeg > 0 && Math.abs(c.elev) < 6).sort((a, b) => Math.abs(a.elev) - Math.abs(b.elev))[0];
    const pick = dawn ?? dusk;
    if (pick) {
      const isDawn = pick.hourAngleDeg < 0;
      const termSpeed = Math.round(1670 * Math.cos(Math.abs(pick.lat) * Math.PI / 180));
      out.push({
        id: `terminator-${isDawn ? 'dawn' : 'dusk'}`, template: 'atmosphere', title: `${isDawn ? 'Dawn' : 'Dusk'} is breaking over ${pick.name} right now`, kicker: 'The terminator, computed live',
        visual: 'orbital', score: 73, freshness: 'computed this minute',
        mediaImage: (() => {
          const series: Array<{ t: number; v: number }> = [];
          for (let h = -24; h <= 0; h += 0.5) {
            const tUtc = utcHours + h;
            const sl = -((tUtc * 60 + eqtime) / 4 - 180);
            const ha = norm(pick.lon - sl) * Math.PI / 180;
            const latR2 = pick.lat * Math.PI / 180;
            const el = Math.asin(Math.sin(latR2) * Math.sin(decl) + Math.cos(latR2) * Math.cos(decl) * Math.cos(ha)) * 180 / Math.PI;
            series.push({ t: Date.now() + h * 3600000, v: el });
          }
          return buildSeriesChartSvg(`the sun's arc over ${pick.name} — now ${pick.elev >= 0 ? '+' : ''}${pick.elev.toFixed(1)}°`, 'sun elevation, degrees above horizon', series, '#ffcc44', `the last 24 hours of the sun's arc, ending now — pure orbital geometry`) ?? undefined;
        })(),
        mediaAlt: 'The sun\u2019s elevation over this city across the day — computed from orbital geometry',
        location: { lat: pick.lat, lon: pick.lon, label: `${pick.name} — on the day-night line` },
        summary: `The line between day and night is sweeping across the planet at about ${termSpeed.toLocaleString()} km/h at this latitude, and right now it is crossing ${pick.name}. This is pure astronomy — no feed, no lag, just the clockwork the whole planet runs on.`,
        facts: [
          { label: 'Sun elevation', value: `${pick.elev >= 0 ? '+' : ''}${pick.elev.toFixed(1)}°`, kind: 'interpretation' },
          { label: 'Terminator speed', value: `~${termSpeed.toLocaleString()} km/h`, kind: 'interpretation' },
          { label: 'People in the metro', value: `~${pick.pop} million`, kind: 'interpretation' },
          { label: 'Basis', value: 'Solar position math — no upstream feed', kind: 'verified' }
        ],
        sources: [src('NOAA solar position algorithm', 'https://gml.noaa.gov/grad/solcalc/solareqns.PDF')],
        related: ['Night lights', 'City cameras', 'Air quality pulse']
      });
    }

    // --- Polar night / midnight sun: the seasonal extreme, computed live ---
    const settlements: Array<[string, number, number, string]> = [
      ['Longyearbyen, Svalbard', 78.22, 15.63, '~2,400 residents'],
      ['Utqiagvik, Alaska', 71.29, -156.79, '~4,900 residents'],
      ['Tromsø, Norway', 69.65, 18.96, '~78,000 residents'],
      ['McMurdo Station, Antarctica', -77.84, 166.67, '~1,000 residents'],
      ['Rothera Research Station, Antarctica', -67.57, -68.13, '~100 researchers'],
      ['Amundsen–Scott South Pole Station', -90, 0, '~150 researchers']
    ];
    const declDeg = decl * 180 / Math.PI;
    const elevationAt = (lat: number, hourAngleDeg: number) => {
      const latR = lat * Math.PI / 180;
      const ha = hourAngleDeg * Math.PI / 180;
      return Math.asin(Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(ha)) * 180 / Math.PI;
    };
    const polarNight: Array<{ name: string; lat: number; lon: number; who: string; noonElev: number }> = [];
    const midnightSun: Array<{ name: string; lat: number; lon: number; who: string; midnightElev: number }> = [];
    for (const [name, lat, lon, who] of settlements) {
      const noonElev = elevationAt(lat, 0);
      const midnightElev = elevationAt(lat, 180);
      if (noonElev < 0) polarNight.push({ name, lat, lon, who, noonElev });
      if (midnightElev > 0) midnightSun.push({ name, lat, lon, who, midnightElev });
    }
    const darkPick = polarNight.sort((a, b) => a.noonElev - b.noonElev)[0];
    const lightPick = midnightSun.sort((a, b) => b.midnightElev - a.midnightElev)[0];
    if (darkPick && lightPick) {
      const northern = darkPick.lat > 0;
      out.push({
        id: `polar-extremes-${northern ? 'north' : 'south'}`, template: 'atmosphere', title: `The sun never rises on ${darkPick.name.split(',')[0]} — and never sets on ${lightPick.name.split(',')[0]}`, kicker: 'The planet’s seasonal extreme, live',
        visual: 'aurora', score: 72, freshness: 'computed this minute',
        mediaImage: (() => {
          const series: Array<{ t: number; v: number }> = [];
          const utcH2 = new Date().getUTCHours() + new Date().getUTCMinutes() / 60;
          for (let h = -24; h <= 0; h += 0.5) {
            const sl = -(((utcH2 + h) * 60 + eqtime) / 4 - 180);
            const ha = norm(darkPick.lon - sl) * Math.PI / 180;
            const latR3 = darkPick.lat * Math.PI / 180;
            const el = Math.asin(Math.sin(latR3) * Math.sin(decl) + Math.cos(latR3) * Math.cos(decl) * Math.cos(ha)) * 180 / Math.PI;
            series.push({ t: Date.now() + h * 3600000, v: el });
          }
          return buildSeriesChartSvg(`the sun over ${darkPick.name.split(',')[0]} — 24 hours, never rising`, 'sun elevation, degrees (negative = below horizon)', series, '#8899ff', 'the whole day below zero — polar night, computed from orbital geometry') ?? undefined;
        })(),
        mediaAlt: 'The sun\u2019s elevation across a full polar day — flat below the horizon',
        location: { lat: darkPick.lat, lon: darkPick.lon, label: `${darkPick.name} — polar night` },
        summary: `At solar noon in ${darkPick.name}, the sun climbs to only ${darkPick.noonElev.toFixed(1)}° — below the horizon all day. At the same moment, in ${lightPick.name}, the sun is still ${lightPick.midnightElev.toFixed(1)}° above the horizon at midnight. One planet, two opposite sky-clocks, both computed from the same orbital geometry.`,
        facts: [
          { label: 'Noon sun — polar night', value: `${darkPick.noonElev.toFixed(1)}° below horizon`, kind: 'interpretation' },
          { label: 'Midnight sun — far side', value: `${lightPick.midnightElev.toFixed(1)}° above horizon`, kind: 'interpretation' },
          { label: 'Who lives it', value: `${darkPick.who} · ${lightPick.who}`, kind: 'interpretation' },
          { label: 'Solar declination now', value: `${declDeg.toFixed(1)}°`, kind: 'observed' },
          { label: 'Basis', value: 'Orbital geometry — no upstream feed', kind: 'verified' }
        ],
        sources: [src('NOAA solar position algorithm', 'https://gml.noaa.gov/grad/solcalc/solareqns.PDF')],
        related: ['Night lights', 'Aurora watch', 'Terminator']
      });
    }
  }

  // --- Airborne right now: the whole species, in the air ---
  {
    const aircraft = await getGlobalAircraft();
    if (aircraft.length > 1500) {
      const withAlt = aircraft.map(a => a.alt).filter(a => Number.isFinite(a) && a > 1000).sort((a, b) => a - b);
      const medianAlt = withAlt.length ? withAlt[Math.floor(withAlt.length / 2)] : 0;
      const centroidLat = aircraft.reduce((sum, a) => sum + a.lat, 0) / aircraft.length;
      const centroidLon = aircraft.reduce((sum, a) => sum + a.lon, 0) / aircraft.length;
      const soulsEstimate = Math.round(aircraft.length * 95 / 100000) / 10;
      out.push({
        id: 'airborne-now', template: 'atmosphere', title: `${aircraft.length.toLocaleString()} aircraft are airborne over Earth right now`, kicker: 'Live global ADS-B census',
        visual: 'orbital', score: 78, freshness: 'positions seconds old',
        location: { lat: centroidLat, lon: centroidLon, label: 'Centroid of global air traffic' },
        summary: `Every golden point on the globe is a real aircraft, measured by crowdsourced ground receivers within the last few seconds. At typical occupancy that is roughly ${soulsEstimate} million people currently off the ground — a floating city that assembles and dissolves every single day. The shimmer updates every minute.`,
        facts: [
          { label: 'Aircraft airborne', value: aircraft.length.toLocaleString(), kind: 'observed' },
          { label: 'Median altitude', value: `${Math.round(medianAlt * 3.28084 / 100) / 10}k ft`, kind: 'observed' },
          { label: 'Estimated people aloft', value: `~${soulsEstimate} million`, kind: 'interpretation' },
          { label: 'Coverage', value: 'Crowdsourced receivers — oceans and poles thin', kind: 'interpretation' }
        ],
        sources: [src('OpenSky Network live ADS-B', 'https://opensky-network.org/')],
        related: ['Empty-sky audit', 'Tokyo air corridor', 'Night lights']
      });
    }
  }


  // --- Military aircraft visible on public ADS-B right now. Most military
  // flights do not broadcast publicly — these are the ones that do: tankers,
  // trainers, transports. Unexpected but completely public data.
  if (milAircraft && Array.isArray(milAircraft.ac) && milAircraft.ac.length >= 5) {
    const tracked = milAircraft.ac.filter((a: any) => Number.isFinite(a.lat) && Number.isFinite(a.lon));
    if (tracked.length >= 5) {
      const types = new Map<string, number>();
      for (const a of tracked) { const t = String(a.t || 'unknown'); types.set(t, (types.get(t) || 0) + 1); }
      const topTypes = [...types.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4).filter(([t]) => t !== 'unknown');
      const tankers = tracked.filter((a: any) => /K35|K46|KC|K10/.test(String(a.t || '')));
      const pick = tracked[Math.floor(Date.now() / 120000) % tracked.length];
      const cs = String(pick.flight ?? pick.hex ?? 'unknown').trim();
      const typeNames: Record<string, string> = { K35R: 'KC-135R aerial refueling tanker', K46A: 'KC-46A Pegasus tanker', C30J: 'C-130J Hercules transport', C17: 'C-17 Globemaster transport', E6: 'E-6 Mercury — airborne nuclear command post' };
      const pickDesc = typeNames[String(pick.t)] ?? `${pick.t || 'military'} aircraft`;
      out.push({
        id: 'military-aircraft-visible', template: 'atmosphere', title: `${tracked.length} military aircraft are visible on public tracking right now — including ${tankers.length ? `${tankers.length} refueling tanker${tankers.length > 1 ? 's' : ''}` : 'transports and trainers'}`, kicker: 'Unexpected public data — the visible fraction of the military sky', visual: 'orbital', score: 82, freshness: 'sampled seconds ago', mediaImage: buildSkyMapSvg(tracked.map((a: any) => ({ lat: a.lat, lon: a.lon })), `${tracked.length} military aircraft broadcasting publicly right now`), mediaAlt: 'Live map of publicly broadcasting military aircraft',
        location: { lat: pick.lat, lon: pick.lon, label: `${cs} — airborne` },
        summary: `Most military flights keep their transponders off public networks. But at any given moment, a fraction do broadcast openly — and right now ${tracked.length} of them are visible worldwide on the same free public feed anyone can read: tankers orbiting refueling tracks, cargo transports crossing oceans, trainers drilling patterns. ${cs} — a ${pickDesc} — is one of them, currently at ${Number.isFinite(Number(pick.alt_baro)) ? Math.round(Number(pick.alt_baro) * 0.3048).toLocaleString() + ' m' : 'unreported altitude'}. What is visible here is precisely the part of military aviation that doesn't need to hide: routine logistics, not operations. That boundary — what shows up and what doesn't — is itself the interesting signal.`,
        facts: [
          { label: 'Visible military aircraft', value: `${tracked.length} broadcasting publicly right now`, kind: 'observed' },
          topTypes.length ? { label: 'Most common types visible', value: topTypes.map(([t, n]) => `${t}×${n}`).join(', '), kind: 'observed' } : null,
          tankers.length ? { label: 'Refueling tankers airborne', value: `${tankers.length} — tanker tracks often reveal where other aircraft are operating`, kind: 'interpretation' } : null,
          { label: 'What this is not', value: 'A complete picture. Aircraft on sensitive missions do not broadcast publicly — this is the routine, unclassified fraction.', kind: 'interpretation' },
          { label: 'Why it exists at all', value: 'Civilian safety rules require transponders in shared airspace — the data is a byproduct, not a leak.', kind: 'interpretation' }
        ].filter(Boolean) as any,
        sources: [src('adsb.lol public ADS-B network', 'https://adsb.lol')],
        related: ['aircraft-emergency-now', 'Aircraft aloft census', 'sunset']
      });
    }
  }

  // --- Humanity is redrawing the map, literally: OpenStreetMap's public
  // changeset stream. Volunteers worldwide editing roads, trails, buildings
  // right now — with their own comments. Unexpected but entirely public.
  if (osmFeed && Array.isArray(osmFeed.changesets) && osmFeed.changesets.length >= 20) {
    const recent = osmFeed.changesets.filter((c: any) => Number(c.changes_count) > 0 && Number.isFinite(c.min_lat) && Number.isFinite(c.min_lon));
    if (recent.length >= 5) {
      const totalChanges = recent.reduce((s: number, c: any) => s + Number(c.changes_count || 0), 0);
      // Open changesets (no closed_at) are being edited right now — only they
      // justify 'simultaneously'. Closed ones already finished.
      const openNow = recent.filter((c: any) => !c.closed_at);
      const editors = new Set(openNow.length ? openNow.map((c: any) => c.user) : recent.map((c: any) => c.user)).size;
      const simultaneous = openNow.length >= 2;
      // most interesting: biggest meaningful edit with a comment
      const pick = [...recent].sort((a: any, b: any) => (Number(b.changes_count) + ((b.tags?.comment ? 200 : 0))) - (Number(a.changes_count) + (a.tags?.comment ? 200 : 0)))[0];
      const lat = (Number(pick.min_lat) + Number(pick.max_lat)) / 2;
      const lon = (Number(pick.min_lon) + Number(pick.max_lon)) / 2;
      const comment = String(pick.tags?.comment ?? '').trim();
      const mapper = String(pick.user ?? 'a mapper');
      const spread = recent.map((c: any) => ({ lat: (Number(c.min_lat) + Number(c.max_lat)) / 2, lon: (Number(c.min_lon) + Number(c.max_lon)) / 2 }));
      out.push({
        id: 'osm-mapping-now', template: 'city', title: `${mapper} just redrew the map ${comment ? `— "${comment.slice(0, 80)}${comment.length > 80 ? '…' : ''}"` : `near ${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`}`, kicker: 'Humanity, live — the map being rewritten', visual: 'city', score: 74, freshness: pick.closed_at ? 'changeset just closed' : 'edit open right now', mediaImage: buildSkyMapSvg(spread, `${editors} volunteers editing the map right now`, '#7ddb6a'), mediaAlt: 'Live map of where OpenStreetMap is being edited right now',
        location: { lat, lon, label: `OpenStreetMap changeset #${pick.id}` },
        summary: `The map of the Earth is not finished — it is being rewritten right now, edit by edit, by volunteers. In the last few minutes ${editors} different mappers ${simultaneous ? 'are editing simultaneously — their changesets still open — having' : ''} published ${totalChanges.toLocaleString()} object changes visible in this sample alone: roads realigned, buildings traced, trails added, junctions fixed. ${mapper}'s latest edit ${comment ? `— described in their own words as "${comment.slice(0, 120)}" — ` : ''}touched ${Number(pick.changes_count).toLocaleString()} map objects. Most of these edits will matter to almost no one — a corrected footpath, a new bench — but together they are the most detailed map humanity has ever had, updating continuously in public.`,
        facts: [
          { label: 'Sampled changesets', value: `${recent.length} recent — ${totalChanges.toLocaleString()} object changes`, kind: 'observed' },
          { label: 'Distinct mappers in sample', value: simultaneous ? `${editors} people editing simultaneously right now` : `${editors} people published edits in the last few minutes`, kind: 'observed' },
          pick.changes_count >= 500 ? { label: 'Heavy edit in progress', value: `${Number(pick.changes_count).toLocaleString()} objects — usually a systematic import or a whole highway corridor`, kind: 'interpretation' } : null,
          { label: 'Why it exists', value: 'OpenStreetMap is the Wikipedia of maps — every edit public, immediate, and attributable. This feed is the planet being described by its inhabitants.', kind: 'interpretation' }
        ].filter(Boolean) as any,
        sources: [src('OpenStreetMap live changeset stream', 'https://www.openstreetmap.org/history')],
        related: ['humanity-editing-now', 'airborne-now', 'wildlife-pulse']
      });
    }
  }

  // --- Swell foreshadowing: long-period waves arriving under calm local
  // winds. Wave period is the distance signature — only a distant storm makes
  // 13+ second energy. The storm is still days away; the waves are here first.
  // Tomorrow's weather, measured today, in a data feed nobody watches.
  if (Array.isArray(buoys) && buoys.length) {
    const longSwell = (buoys as any[]).filter(b => (b.dominantPeriod ?? 0) >= 12.5 && b.waveHeight >= 1 && (b.windSpeed ?? 99) < 8);
    if (longSwell.length) {
      const b = longSwell.sort((x: any, y: any) => y.dominantPeriod - x.dominantPeriod)[0];
      const dirText = Number.isFinite(b.waveDir) ? ` from ${Math.round(b.waveDir)}°` : '';
      out.push({
        id: 'swell-foreshadow-now', template: 'ocean', title: `Waves with a ${b.dominantPeriod.toFixed(0)}-second period are arriving at ${b.name} — a storm that isn't in the news yet is already here`, kicker: 'Tomorrow’s weather, measured today', visual: 'ocean', score: 83, freshness: 'measured within the hour', mediaImage: (b.waveSeries?.length ?? 0) >= 12 ? buildSeriesChartSvg(`wave height — ${b.name}`, 'm', b.waveSeries, '#4a9eff') ?? undefined : undefined, mediaAlt: 'Wave height series at the buoy',
        location: { lat: b.lat, lon: b.lon, label: b.name },
        summary: `The wind at this buoy is calm — under ${Math.max(8, Math.round((b.windSpeed ?? 0) * 3.6))} km/h — yet the water is moving in slow, powerful ${b.dominantPeriod.toFixed(0)}-second rolls${dirText}. That mismatch is the whole story: local wind makes choppy, fast waves; only a distant storm, hundreds or thousands of kilometers away, can organize the ocean into long-period energy like this. The waves literally outran the weather that made them. The swell is the first physical arrival of a storm system that forecasts may not mention for another day or two — measured right now by a buoy almost nobody is watching.`,
        facts: [
          { label: 'Dominant wave period', value: `${b.dominantPeriod?.toFixed(1)} seconds — anything over ~12s means distant origin`, kind: 'observed' },
          { label: 'Wave height', value: `${b.waveHeight.toFixed(1)} m${!Number.isFinite(b.waveDelta3h) ? '' : (b.waveDelta3h as number) > 0.3 ? ' — building' : (b.waveDelta3h as number) < -0.3 ? ' — easing' : ' — steady'}`, kind: 'observed' },
          { label: 'Local wind', value: `${Math.round((b.windSpeed ?? 0) * 3.6)} km/h — too calm to be making these waves`, kind: 'observed' },
          { label: 'What this means', value: 'A storm system is out at sea right now, intense enough to send energy this far. Mariners read period before height for exactly this reason.', kind: 'interpretation' }
        ],
        sources: [src('NDBC buoy observations', `https://www.ndbc.noaa.gov/station_page.php?station=${b.id}`)],
        related: ['Wildest water', 'The measured planet', 'ocean']
      });
    }
  }

  // --- The silent buoy: absence as evidence. Instruments die exactly when
  // conditions get violent — the dropout is often the storm's own signature.
  if (silentBuoyReport.length) {
    const s = [...silentBuoyReport].sort((a, b) => b.lastWaveHeight - a.lastWaveHeight)[0];
    if (s.lastWaveHeight >= 2 && s.silentMin >= 150) {
      const hrs = (s.silentMin / 60).toFixed(1);
      out.push({
        id: 'silent-buoy-now', template: 'ocean', title: `A buoy in ${s.name} went silent ${hrs} hours ago — its final transmission reported ${s.lastWaveHeight.toFixed(1)} m seas`, kicker: 'Absence as evidence — the instrument dropout', visual: 'ocean', score: 84, freshness: `silent for ${hrs} hours`,
        location: { lat: s.lat, lon: s.lon, label: `${s.name} — no longer reporting` },
        summary: `Ocean buoys report every hour, like clockwork, for years. This one stopped — and the last thing it measured before going dark was ${s.lastWaveHeight.toFixed(1)}-meter seas${s.lastWind ? ` and ${Math.round(s.lastWind * 3.6)} km/h winds` : ''}. That pattern is sadly logical: instruments fail precisely when the ocean becomes most interesting, because the violence that makes data valuable is the same violence that tears sensors apart. The silence itself is a measurement — something out there is rough enough to kill a hardened ocean instrument. NOAA crews will eventually steam out and repair it; until then, there is a hole in the planet's nervous system exactly where the action is.`,
        facts: [
          { label: 'Final wave reading', value: `${s.lastWaveHeight.toFixed(1)} m — then nothing`, kind: 'observed' },
          { label: 'Silence duration', value: `${hrs} hours without a transmission`, kind: 'observed' },
          { label: 'Why silence matters', value: 'Buoys fail most often during storms — the data gap and the interesting event are usually the same event', kind: 'interpretation' },
          { label: 'What we cannot know', value: 'Whether the sensor failed, the hull capsized, or the mooring broke — only a repair crew will answer that', kind: 'question' }
        ],
        sources: [src('NDBC station status', `https://www.ndbc.noaa.gov/station_page.php?station=${s.id}`)],
        related: ['swell-foreshadow-now', 'The measured planet', 'Wildest water']
      });
    }
  }

  // --- The unwitnessed planet: strong earthquakes almost nobody felt. Most of
  // Earth's surface has no humans — the shaking is constant and unseen.
  {
    // Missing felt ≠ zero felt: USGS omits the field until reports aggregate.
    // A null count only means 'unfelt' once the quake is old enough that anyone
    // shaken would have reported by now (~6h). Younger nulls are disqualified.
    const unfelt = (quakes?.features ?? []).filter((f: any) => {
      const mag = f.properties?.mag ?? 0;
      const felt = f.properties?.felt;
      if (mag < 5 || !f.geometry?.coordinates) return false;
      if (Number.isFinite(felt)) return felt < 15;
      return (Date.now() - (f.properties?.time ?? 0)) > 6 * 3600000;
    });
    if (unfelt.length >= 1) {
      const big = unfelt.sort((a: any, b: any) => b.properties.mag - a.properties.mag)[0];
      const mag = big.properties.mag;
      if (mag >= 5.4 || unfelt.length >= 3) {
        const coords = big.geometry.coordinates;
        out.push({
          id: 'unwitnessed-earth-now', template: 'geology', title: `A magnitude ${mag.toFixed(1)} earthquake just happened near ${big.properties.place} — and essentially nobody felt it`, kicker: 'The unwitnessed planet', visual: 'seismic', score: 78, freshness: ago(big.properties.time),
          location: { lat: coords[1], lon: coords[0], label: big.properties.place },
          summary: `In the past 24 hours, ${unfelt.length} earthquake${unfelt.length > 1 ? 's' : ''} of magnitude 5 or stronger shook the Earth with fewer than 15 felt reports each — this one, magnitude ${mag.toFixed(1)}, is the largest. Not because they were small: a magnitude ${mag.toFixed(0)} releases more energy than the largest nuclear test ever conducted. Because almost nobody was there. Most of the planet's surface is ocean, desert, ice and empty land — the Earth's constant adjusting of its own crust happens almost entirely without witnesses. The seismometers see everything; the news sees only what happens near people. This is the honest background state of the planet: ringing constantly, mostly unheard.`,
          facts: [
            { label: 'Magnitude', value: mag.toFixed(1), kind: 'observed' },
            { label: 'Felt reports', value: `${big.properties.felt ?? 0} — instruments recorded it clearly; humans barely noticed`, kind: 'observed' },
            { label: 'Unwitnessed today', value: `${unfelt.length} quakes M5+ with almost no human reports in 24h`, kind: 'observed' },
            { label: 'Perspective', value: 'Earth releases thousands of significant earthquakes a year; only the ones near cities make the news. The shaking never stops — the attention is what varies.', kind: 'interpretation' }
          ],
          sources: [src('USGS earthquake catalog', 'https://earthquake.usgs.gov/')],
          related: ['seismic-drum-live', 'Aftershock pattern', 'quake-']
        });
      }
    }
  }

  // --- Tsunami watch: Japan's P2Pquake carries official tsunami assessment
  // with each significant earthquake. Conditional card when assessment is
  // anything but routine "None".
  if (Array.isArray(p2pquakeFeed) && p2pquakeFeed.length) {
    // Group bulletins by event: the same earthquake gets updated assessments,
    // and only the newest bulletin per event counts — when Japan clears an
    // assessment to 'None', the event is over even if an earlier bulletin said
    // 'Checking'. Array order is treated as newest-first.
    const byEvent = new Map<string, any>();
    for (const q of p2pquakeFeed) {
      const eq = q?.earthquake;
      if (!eq) continue;
      const key = `${eq.time}|${eq?.hypocenter?.name}`;
      if (!byEvent.has(key)) byEvent.set(key, q);
    }
    const latest = [...byEvent.values()].find((q: any) => {
      const t = q?.earthquake?.domesticTsunami;
      return t && t !== 'None' && t !== 'Unknown';
    });
    if (latest) {
      const eq = latest.earthquake;
      const when = latest.earthquake?.time ?? '';
      // JMA times are Japan local (UTC+9) — parse them as such or ages are
      // wrong by nine hours in either direction.
      const jstMs = (() => { const mm = when.replace(/\//g, '-').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(:\d{2})?)/); if (!mm) return NaN; const hms = mm[2].length === 5 ? mm[2] + ':00' : mm[2]; return new Date(`${mm[1]}T${hms}+09:00`).getTime(); })();
      const ageMin = when && Number.isFinite(jstMs) ? Math.round((Date.now() - jstMs) / 60000) : null;
      // P2Pquake uses sentinel values for unknown hypocenter data (latitude -200,
      // magnitude -1, empty name) — a card built on those is a broken pin at invalid
      // coordinates. Only publish when the epicenter is actually known.
      const hypoLat = eq?.hypocenter?.latitude;
      const hypoLon = eq?.hypocenter?.longitude;
      const hypoValid = Number.isFinite(hypoLat) && hypoLat >= -90 && hypoLat <= 90 && Number.isFinite(hypoLon) && hypoLon >= -180 && hypoLon <= 180;
      if ((ageMin == null || ageMin < 360) && hypoValid) {
        const level = eq.domesticTsunami;
        if (!(eq?.hypocenter?.magnitude >= 0)) eq.hypocenter.magnitude = undefined;
        if (!eq?.hypocenter?.name) eq.hypocenter.name = undefined;
        const levelText: Record<string, string> = { Warning: 'a tsunami WARNING is in effect', MajorWarning: 'a MAJOR tsunami warning is in effect', Watch: 'a tsunami advisory is in effect', Checking: 'authorities are checking for tsunami generation' };
        out.push({
          id: 'tsunami-watch-japan', template: 'ocean', title: `${levelText[level] ?? 'tsunami assessment active'} after a magnitude ${eq?.hypocenter?.magnitude ?? '?'} earthquake near ${eq?.hypocenter?.name ?? 'Japan'}`, kicker: 'Official tsunami assessment, live', visual: 'ocean', score: level === 'MajorWarning' ? 98 : 94, freshness: ageMin != null ? `${ageMin} minutes ago` : 'recent',
          location: { lat: eq?.hypocenter?.latitude ?? 35, lon: eq?.hypocenter?.longitude ?? 140, label: `${eq?.hypocenter?.name ?? 'Japan region'}` },
          summary: `Japan's meteorological system has assessed the magnitude ${eq?.hypocenter?.magnitude ?? '?'} earthquake at ${eq?.hypocenter?.name ?? 'an epicenter near Japan'} (depth ${eq?.hypocenter?.depth ?? '?'} km) and ${levelText[level] ?? 'issued a tsunami-related bulletin'}. Japan operates the densest tsunami detection network on Earth — a lesson written in 2011 — and its assessments propagate to the entire Pacific basin. ${level === 'Checking' ? 'The "checking" state itself is significant: instruments are being read right now to determine whether the seafloor displacement was vertical enough to move water.' : 'Coastal populations in the warning area are being told to move.'}`,
          facts: [
            { label: 'Assessment', value: `${eq.domesticTsunami}`, kind: 'observed' },
            { label: 'Earthquake', value: `M${eq?.hypocenter?.magnitude ?? '?'} at ${eq?.hypocenter?.depth ?? '?'} km depth`, kind: 'observed' },
            { label: 'Foreign tsunami risk', value: eq?.foreignTsunami ?? 'unknown', kind: 'observed' },
            { label: 'Why Japan', value: 'The densest seismic and tsunami instrument network on Earth, built after 2011 — the fastest official assessments anywhere.', kind: 'interpretation' }
          ],
          sources: [src('P2Pquake / JMA earthquake information', 'https://www.p2pquake.net/en/')],
          related: ['seismic-drum-live', 'sea-defies-moon', 'The measured planet']
        });
      }
    }
  }


  // --- The weight of the ocean, measured on the seafloor. DART bottom
  // pressure recorders: the tsunami early-warning network reading itself.
  if (Array.isArray(darts) && darts.length >= 2) {
    const deepest = [...darts].sort((a, b) => b.height - a.height)[0];
    const chartSeries = deepest.series.map(r => ({ t: r.t, v: r.v }));
    const chart = buildSeriesChartSvg('Water column height', 'm', chartSeries, '#4fc3f7', `seafloor pressure, converted — ${deepest.name}`);
    const range = Math.max(...deepest.series.map(r => r.v)) - Math.min(...deepest.series.map(r => r.v));
    out.push({
      id: 'dart-seafloor-live', template: 'ocean', title: `${Math.round(deepest.height).toLocaleString()} meters of ocean are pressing down on a sensor at ${deepest.name.split('—')[0].trim()} right now`, kicker: 'The tsunami early-warning network, reading itself', visual: 'ocean', score: 83, freshness: `seafloor reading ${deepest.ageMin} minutes old`,
      location: { lat: deepest.lat, lon: deepest.lon, label: deepest.name },
      mediaImage: chart ?? undefined, mediaAlt: 'Live trace of the water column height above a seafloor pressure sensor',
      summary: `Bolted to the Pacific seafloor, a bottom pressure recorder is measuring the weight of ${Math.round(deepest.height).toLocaleString()} meters of water overhead — to centimeter precision — and beaming it up through a surface buoy by acoustic link, right now. This is a DART station: the hardware that detects tsunamis in the open ocean long before they reach a coast. In calm times like these it quietly traces the tide (the column breathes by ${range < 1 ? 'less than a meter' : `about ${range.toFixed(1)} meters`} across this record); in a tsunami it would feel the wave pass overhead as a few centimeters of extra weight — small in the deep ocean, devastating when the wave shoals. ${darts.length} of these stations are reporting live right now.`,
      facts: [
        { label: 'Water column overhead', value: `${deepest.height.toFixed(1)} m of ocean pressing on the sensor`, kind: 'observed' },
        { label: 'Tidal breathing in this record', value: `${range.toFixed(2)} m across the measured series`, kind: 'observed' },
        { label: 'Stations reporting', value: `${darts.length} DART bottom pressure recorders live`, kind: 'observed' },
        { label: 'How it talks', value: 'Seafloor sensor → acoustic link → surface buoy → satellite — a chain through 5km of dark water', kind: 'verified' },
        { label: 'What a tsunami looks like here', value: 'Centimeters of deviation in minutes — this network exists to catch exactly that', kind: 'interpretation' }
      ],
      sources: [src('NOAA DART network', 'https://www.ndbc.noaa.gov/dart.shtml'), src(`Station ${deepest.id} data`, `https://www.ndbc.noaa.gov/station_page.php?station=${deepest.id}`)],
      related: ['sea-defies-moon', 'ocean-measured-now', 'tsunami-watch-japan', 'The measured planet']
    });
  }

  // --- What changed on Earth: the feed diffed against itself an hour ago.
  // The temporal insight layer — events are nouns, but change is the verb.
  {
    snapshotFeed(out.map(c => ({ id: c.id, title: c.title, score: c.score })));
    const nowT = Date.now();
    const reference = [...feedSnapshots].reverse().find(s => nowT - s.t >= 45 * 60000 && nowT - s.t <= 5 * 3600000)
        ?? (feedSnapshots.length >= 3 ? [...feedSnapshots].reverse().find(s => nowT - s.t >= 15 * 60000) : undefined);
    if (reference && reference.ids.length > 10) {
      const minutes = Math.round((nowT - reference.t) / 60000);
      const refIds = new Set(reference.ids.map(r => r.id));
      const nowIds = new Set(out.map(c => c.id));
      const appeared = out.filter(c => !refIds.has(c.id) && !isRotationalId(c.id)).sort((a, b) => b.score - a.score);
      const resolved = reference.ids.filter(r => !nowIds.has(r.id) && !isRotationalId(r.id));
      // measurement movers from instrument history
      const movers: Array<{ key: string; delta: number; hours: number }> = [];
      for (const key of Object.keys(instrumentHistory)) {
        const d = deltaSince(key, minutes / 60);
        if (d && Number.isFinite(d.delta) && Math.abs(d.hours - minutes / 60) < 1.5) movers.push({ key, ...d });
      }
      const waveMovers = movers.filter(m => m.key.includes('waves')).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
      const presMovers = movers.filter(m => m.key.includes('pressure')).sort((a, b) => a.delta - b.delta);
      const lines: string[] = [];
      if (appeared.length) lines.push(`${appeared.length} new event${appeared.length > 1 ? 's' : ''} entered the record — led by "${appeared[0].title.split('—')[0].trim().slice(0, 70)}"`);
      if (resolved.length) lines.push(`${resolved.length} event${resolved.length > 1 ? 's' : ''} faded from the live record`);
      if (waveMovers.length && Math.abs(waveMovers[0].delta) >= 0.4) lines.push(`seas at the fastest-changing buoy ${waveMovers[0].delta > 0 ? 'built' : 'dropped'} ${Math.abs(waveMovers[0].delta).toFixed(1)} m`);
      if (presMovers.length && Math.abs(presMovers[0].delta) >= 1.5) lines.push(`pressure ${presMovers[0].delta < 0 ? 'fell' : 'rose'} ${Math.abs(presMovers[0].delta).toFixed(1)} hPa at the fastest-changing barometer`);
      if (lines.length) {
        out.push({
          id: 'earth-delta-hour', template: 'atmosphere', title: `The last ${minutes >= 90 ? Math.round(minutes / 60) + ' hours' : minutes + ' minutes'} on Earth, diffed: ${lines[0].charAt(0).toLowerCase() + lines[0].slice(1)}`, kicker: 'The planet as a diff — what actually changed', visual: 'storm', score: 81, freshness: `compared against ${minutes} minutes ago`,
          location: { lat: appeared[0]?.location.lat ?? 0, lon: appeared[0]?.location.lon ?? 0, label: appeared[0]?.location.label ?? 'Global' },
          summary: `Most news tells you what is happening. This tells you what CHANGED — the feed compared against itself ${minutes} minutes ago, instrument deltas included. ${lines.join('; ')}. Change is the truest signal of a living planet: a static extreme is climate, but a delta is an event.`,
          facts: [
            appeared.length ? { label: 'New events', value: appeared.slice(0, 3).map(a => a.title.split('—')[0].trim().slice(0, 55)).join(' · '), kind: 'observed' } : null,
            resolved.length ? { label: 'Resolved or faded', value: `${resolved.length} — including "${resolved[0].title.split('—')[0].trim().slice(0, 50)}"`, kind: 'observed' } : null,
            waveMovers.length ? { label: 'Fastest seas change', value: `${waveMovers[0].delta > 0 ? '+' : ''}${waveMovers[0].delta.toFixed(1)} m at ${waveMovers[0].key.split('-')[1]} over the window`, kind: 'observed' } : null,
            presMovers.length ? { label: 'Fastest pressure change', value: `${presMovers[0].delta > 0 ? '+' : ''}${presMovers[0].delta.toFixed(1)} hPa`, kind: 'observed' } : null,
            { label: 'Method', value: 'Feed snapshots persisted continuously; rotational cards (radio, cameras) excluded so only real planetary change surfaces', kind: 'verified' }
          ].filter(Boolean) as any,
          sources: [src('Elsewhere continuous feed memory', 'https://github.com/mkosoy/Discover')],
          related: ['measured-planet-live', 'most-unusual-measurement', 'coastal-storm-synthesis']
        });
      }
    }
  }


  // --- The continental water pulse: major rivers measured at physical gauges.
  if (Array.isArray(rivers) && (rivers as any[]).length >= 2) {
    const rr = rivers as any[];
    const withZ = rr.map(r => ({ ...r, z: noveltyZ(r.series) })).filter(r => r.z != null);
    const mostUnusual = withZ.sort((a, b) => Math.abs(b.z!) - Math.abs(a.z!))[0];
    const totalCfs = rr.reduce((a, r) => a + r.latest, 0);
    const totalM3s = Math.round(totalCfs * 0.0283);
    const biggest = [...rr].sort((a, b) => b.latest - a.latest)[0];
    const chart = buildSeriesChartSvg(`${biggest.label.split(' at ')[0]} discharge`, 'cubic feet per second, measured', biggest.series, '#5cc8ff', `USGS gauge ${biggest.site} — physical measurement, not model`);
    const isSurging = mostUnusual && Math.abs(mostUnusual.z!) >= 2.2;
    out.push({
      id: 'river-pulse-live', template: 'ocean', title: isSurging ? `The ${mostUnusual.label.split(' at ')[0]} is ${mostUnusual.z! > 0 ? 'surging' : 'running unusually low'} — ${Math.abs(mostUnusual.z!).toFixed(1)} standard deviations off its own baseline` : `Four of America's great rivers are carrying about ${totalM3s.toLocaleString()} cubic meters per second right now`, kicker: 'Continental water, measured at physical gauges', visual: 'ocean', score: isSurging ? 88 : 75, freshness: `gauged ${biggest.ageMin} minutes ago`,
      location: { lat: biggest.lat, lon: biggest.lon, label: biggest.label },
      mediaImage: chart ?? undefined, mediaAlt: 'Measured river discharge over the last 12 hours',
      summary: `Every fifteen minutes, automated gauges in the USGS network measure how much water the continents are actually moving — stage height converted to discharge by physically surveyed rating curves. Right now: ${rr.map(r => `${r.label.split(' at ')[0]} ${Math.round(r.latest * 0.0283).toLocaleString()} m³/s`).join(', ')}. ${isSurging ? `The ${mostUnusual.label.split(' at ')[0]} stands out statistically: its current flow is ${Math.abs(mostUnusual.z!).toFixed(1)} standard deviations ${mostUnusual.z! > 0 ? 'above' : 'below'} its own trailing 12 hours — the kind of signature that follows heavy rain upstream or a dam release.` : 'No river is currently surprising its own baseline — the continental water cycle is in an ordinary mood tonight. These gauges are the same instruments that issue flood warnings.'}`,
      facts: [
        { label: 'Combined measured flow', value: `~${totalM3s.toLocaleString()} m³/s across ${rr.length} major rivers`, kind: 'observed' },
        ...rr.slice(0, 4).map(r => ({ label: r.label.split(' at ')[0], value: `${Math.round(r.latest * 0.0283).toLocaleString()} m³/s${r.z != null && Math.abs(r.z) >= 1.5 ? ` — z ${r.z > 0 ? '+' : ''}${r.z.toFixed(1)}` : ''}`, kind: 'observed' as const })),
        { label: 'How it is measured', value: 'Physical gauge — stage height through surveyed rating curves, every 15 minutes', kind: 'verified' },
        { label: 'Why it matters', value: 'Rivers are the continents\' hydrological pulse: floods, droughts and dam operations all write themselves here first', kind: 'interpretation' }
      ],
      sources: [src('USGS Water Services', 'https://waterservices.usgs.gov/')],
      related: ['sea-defies-moon', 'dart-seafloor-live', 'ocean-measured-now', 'The measured planet']
    });
  }


  // --- The Deep Space Network, live: which giant antennas are talking to which
  // spacecraft right now, and how long the light takes. The farthest human
  // voices, measured. This data should feel classified — it is a public XML file.
  if (dsnXml && typeof dsnXml === 'string' && dsnXml.includes('<dish')) {
    const craftNames: Record<string, string> = {
      VGR1: 'Voyager 1', VGR2: 'Voyager 2', JWST: 'the James Webb Space Telescope', NHPC: 'New Horizons',
      MRO: 'Mars Reconnaissance Orbiter', MSL: 'the Curiosity rover', MVN: 'MAVEN', TGO: 'the Trace Gas Orbiter',
      EMM: "the UAE's Hope Mars probe", KPLO: "Korea's Danuri lunar orbiter", LUCY: 'Lucy, outbound to the asteroids',
      PSYC: 'Psyche', ORX: 'OSIRIS-REx', MMX: "Japan's Martian Moons explorer", JUICE: "ESA's JUICE, en route to Jupiter",
      PARKER: 'Parker Solar Probe', PSP: 'Parker Solar Probe', ESCG: 'an ESA spacecraft', GAIA: 'Gaia', SOHO: 'the SOHO solar observatory', ACE: 'ACE',
      MMS1: 'the MMS magnetospheric constellation', MMS2: 'the MMS constellation', MMS3: 'the MMS constellation', MMS4: 'the MMS constellation',
      THEMIS: 'THEMIS', THB: 'a THEMIS probe', THC: 'a THEMIS probe', STA: 'STEREO-Ahead', STB: 'STEREO-Behind', DSCOVR: 'DSCOVR at L1', WIND: 'Wind at L1', IBEX: 'IBEX',
      MOM: "India's Mars Orbiter", CHDR: "India's Chandrayaan", CY3: 'Chandrayaan-3', SOLR: 'Solar Orbiter', SOLO: 'Solar Orbiter', BEPICOLOMBO: 'BepiColombo en route to Mercury', BEPIC: 'BepiColombo en route to Mercury'
    };
    const stations: Record<string, { name: string; lat: number; lon: number }> = {
      gdscc: { name: 'Goldstone, California', lat: 35.4, lon: -116.9 },
      mdscc: { name: 'Madrid, Spain', lat: 40.4, lon: -4.2 },
      cdscc: { name: 'Canberra, Australia', lat: -35.4, lon: 148.98 }
    };
    // Parse per dish block: a <target> line exists even when the dish is idle
    // or the link is down (stale target). A spacecraft only counts as being
    // heard when that same dish carries an active downSignal for it.
    const links: Array<{ dish: string; station: string; craft: string; craftRaw: string; rtlt: number; el: number }> = [];
    let currentStation = 'dsn';
    let dishName = ''; let dishEl = 0; let buf: string[] = [];
    const flushDish = () => {
      if (!dishName || !buf.length) return;
      const activeCraft = new Set<string>();
      for (const l of buf) {
        const sig = l.match(/<downSignal([^>]*)\/?>/);
        if (sig && /active="true"/.test(sig[1])) {
          const sc = sig[1].match(/spacecraft="([\w]+)"/);
          if (sc) activeCraft.add(sc[1]);
        }
      }
      for (const l of buf) {
        const tgtM = l.match(/<target name="([\w]+)"[^>]*rtlt="([\d.-]*)"/);
        if (!tgtM) continue;
        const craftRaw = tgtM[1];
        if (craftRaw === 'DSN') continue;
        const rtlt = Number(tgtM[2]);
        if (!activeCraft.has(craftRaw) || !Number.isFinite(rtlt) || rtlt <= 0) continue;
        links.push({ dish: dishName, station: currentStation, craft: craftNames[craftRaw] ?? craftRaw, craftRaw, rtlt, el: dishEl });
      }
    };
    for (const line of dsnXml.split('\n')) {
      const st = line.match(/<station name="(\w+)"/);
      if (st) { flushDish(); dishName = ''; buf = []; currentStation = st[1]; }
      const dishM = line.match(/<dish name="([\w]+)"[^>]*elevationAngle="([\d.-]*)"/);
      if (dishM) {
        flushDish();
        dishName = dishM[1]; dishEl = Number(dishM[2] || 0); buf = [];
      }
      buf.push(line);
    }
    flushDish();
    // dedupe: one link per craft
    const seen = new Set<string>();
    const uniqueLinks = links.filter(l => { if (seen.has(l.craftRaw)) return false; seen.add(l.craftRaw); return true; });
    if (uniqueLinks.length >= 3) {
      const farthest = [...uniqueLinks].sort((a, b) => b.rtlt - a.rtlt)[0];
      const oneWayHrs = farthest.rtlt / 2 / 3600;
      const stInfo = stations[farthest.station] ?? { name: 'a DSN complex', lat: 35, lon: -116 };
      const fmtRtlt = (s: number) => s / 2 < 120 ? `${(s / 2).toFixed(1)} seconds` : s / 2 < 7200 ? `${Math.round(s / 2 / 60)} minutes` : `${(s / 2 / 3600).toFixed(1)} hours`;
      // light-time ladder SVG — log-scale bars of one-way light time
      const ladder = [...uniqueLinks].sort((a, b) => a.rtlt - b.rtlt).slice(0, 7);
      const maxLog = Math.log10(farthest.rtlt / 2);
      const bars = ladder.map((l, i) => {
        const w = Math.max(4, (Math.log10(Math.max(1, l.rtlt / 2)) / maxLog) * 430);
        const y = 62 + i * 34;
        return `<text x="14" y="${y + 13}" fill="#a8c8e8" font-family="monospace" font-size="11">${l.craft.slice(0, 26).replace(/&/g, '&amp;')}</text><rect x="230" y="${y}" width="${w.toFixed(0)}" height="18" rx="3" fill="#3d8bfd" opacity="${(0.55 + i * 0.06).toFixed(2)}"><animate attributeName="opacity" values="${(0.55 + i * 0.06).toFixed(2)};${(0.35 + i * 0.06).toFixed(2)};${(0.55 + i * 0.06).toFixed(2)}" dur="${(2 + i * 0.5).toFixed(1)}s" repeatCount="indefinite"/></rect><text x="${236 + w}" y="${y + 13}" fill="#ffd166" font-family="monospace" font-size="10.5">${fmtRtlt(l.rtlt)}</text>`;
      }).join('');
      const ladderSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#04070f"/>${Array.from({ length: 40 }, (_, i) => `<circle cx="${(i * 149 % 640)}" cy="${(i * 89 % 360)}" r="${(i % 3) * 0.4 + 0.4}" fill="#fff" opacity="0.25"/>`).join('')}<text x="14" y="34" fill="#cfe8ff" font-family="monospace" font-size="15" font-weight="bold">How long light takes to reach each craft — right now</text>${bars}<text x="14" y="348" fill="#4a6a8a" font-family="monospace" font-size="10">live round-trip light time from the Deep Space Network · bar length logarithmic</text></svg>`;
      out.push({
        id: 'deep-space-network-live', template: 'orbit', title: `The big dish at ${stInfo.name} is listening to ${farthest.craft} right now — its whisper takes ${fmtRtlt(farthest.rtlt)} to arrive`, kicker: 'The farthest human voices, live', visual: 'orbital', score: 88, freshness: 'antenna telemetry live',
        location: { lat: stInfo.lat, lon: stInfo.lon, label: `${farthest.dish} — ${stInfo.name}` },
        mediaImage: svgUri(ladderSvg), mediaAlt: 'Light-time ladder — how long signals take to reach each spacecraft being tracked right now',
        summary: `Right now, across three giant antenna complexes — Goldstone in California, Madrid, and Canberra — the Deep Space Network is in contact with ${uniqueLinks.length} spacecraft. Antenna ${farthest.dish} at ${stInfo.name} is pointed at elevation ${Math.round(farthest.el)}°, listening to ${farthest.craft}. The signal arriving at this moment left the spacecraft ${fmtRtlt(farthest.rtlt)} ago — even at light speed. ${farthest.craftRaw.startsWith('VGR') ? 'Voyager is so far away that the conversation is not a conversation: every answer arrives a day late, carrying a whisper measured in billionths of a watt — the signal power of a refrigerator light bulb spread across the entire solar system.' : 'Each of these links is a thread of radio waves thinner than a whisper, decoded from noise itself.'} Also being heard right now: ${uniqueLinks.filter(l => l.craftRaw !== farthest.craftRaw).slice(0, 3).map(l => l.craft).join(', ')}.`,
        facts: [
          { label: 'Now hearing', value: uniqueLinks.slice(0, 5).map(l => `${l.craft} (${fmtRtlt(l.rtlt)} one-way)`).join(' · '), kind: 'observed' },
          { label: 'Antenna pointing', value: `${farthest.dish} at ${Math.round(farthest.el)}° elevation — physically aimed at the craft right now`, kind: 'observed' },
          { label: 'One-way light time', value: fmtRtlt(farthest.rtlt) + ` to ${farthest.craft}`, kind: 'observed' },
          { label: 'Why this is public', value: 'NASA publishes live DSN link status openly — the most distant infrastructure humanity operates, readable by anyone', kind: 'verified' }
        ],
        sources: [src('NASA DSN Now', 'https://eyes.nasa.gov/dsn/dsn.html')],
        related: ['humans-in-space', 'iss-over-earth', 'point-nemo-iss']
      });
    }
  }


  // --- The planet's pressure skeleton: where the deepest low and strongest
  // high sit right now. Pressure gradients are the engine of all wind — this
  // is the atmosphere's infrastructure read directly.
  {
    const rows: any[] = Array.isArray(extremesRaw) ? extremesRaw : extremesRaw ? [extremesRaw] : [];
    const sites = extremeSites;

    const readings = rows.map((row, i) => ({ name: sites[i]?.[0] ?? `zone ${i}`, lat: sites[i]?.[1] ?? 0, lon: sites[i]?.[2] ?? 0, p: row?.current?.pressure_msl })).filter(r => Number.isFinite(r.p));
    if (readings.length >= 10) {
      const lowest = [...readings].sort((a, b) => a.p - b.p)[0];
      const highest = [...readings].sort((a, b) => b.p - a.p)[0];
      const gradient = highest.p - lowest.p;
      const isDeep = lowest.p < 985;
      const ladderSeries = [...readings].sort((a, b) => a.p - b.p).map((r, i) => ({ t: i, v: r.p }));
      const chart = buildSeriesChartSvg('The planet\'s pressure skeleton — 24 zones, deepest to strongest', 'hPa at sea level', ladderSeries, '#c792ea', `${lowest.name} ${Math.round(lowest.p)} ↔ ${highest.name} ${Math.round(highest.p)}`);
      out.push({
        id: 'pressure-skeleton-now', template: 'atmosphere', title: isDeep ? `A deep low is spinning over ${lowest.name} right now — ${Math.round(lowest.p)} hPa, and air is flowing toward it` : `The atmosphere's engine right now: ${Math.round(gradient)} hPa of pressure difference across the planet`, kicker: 'The pressure skeleton of the atmosphere', visual: 'storm', score: isDeep ? 84 : 74, freshness: 'current model hour',
        location: { lat: lowest.lat, lon: lowest.lon, label: lowest.name },
        mediaImage: chart ?? undefined, mediaAlt: 'Pressure readings across 24 planetary zones, sorted',
        summary: `Wind is not a thing in itself — it is air flowing down pressure differences. Right now the deepest low in the planetary scan is over ${lowest.name} at ${Math.round(lowest.p)} hPa; the strongest high sits over ${highest.name} at ${Math.round(highest.p)} hPa. Between them, ${Math.round(gradient)} hPa of imbalance is quietly driving every wind on Earth tonight. ${isDeep ? `A reading below 985 hPa means a genuinely powerful cyclone — the kind with a name or one that should have one.` : 'No monster cyclone tonight — but the machine never stops.'} The Southern Ocean lows run almost continuously; the Siberian high rules winter continents. Watching this skeleton shift is watching weather before it becomes weather.`,
        facts: [
          { label: 'Deepest low', value: `${lowest.name} — ${lowest.p.toFixed(0)} hPa`, kind: 'interpretation' },
          { label: 'Strongest high', value: `${highest.name} — ${highest.p.toFixed(0)} hPa`, kind: 'interpretation' },
          { label: 'Planetary imbalance', value: `${gradient.toFixed(0)} hPa — the total pressure difference driving tonight\'s winds`, kind: 'interpretation' },
          { label: 'Reference points', value: 'Mean sea-level pressure is 1013 hPa; hurricanes reach below 950; the Siberian high can exceed 1040', kind: 'verified' },
          { label: 'Basis', value: `${readings.length}-zone batched model pass — synoptic-scale, so real cyclones read accurately`, kind: 'verified' }
        ],
        sources: [src('Open-Meteo global weather model', 'https://open-meteo.com/')],
        related: ['storm-deepening-now', 'wildest-water-live', 'earth-extremes-now']
      });
    }
  }

  // --- Crisis cartography: when volunteers worldwide converge on one small
  // patch of the map, something happened there. Disaster-response mapping
  // (HOT activations) is invisible in the news for days — but the edit stream
  // sees the crowd arrive in real time.
  if (osmFeed?.changesets?.length && Array.isArray(eonet?.events) && eonet.events.length) {
    const disasters = eonet.events.filter((e: any) => {
      const cat = String(e?.categories?.[0]?.title ?? '').toLowerCase();
      return /wildfire|flood|severe storm|cyclone|volcano|landslide|earthquake/.test(cat) && !/prescribed|\bRX\b/i.test(e?.title ?? '');
    }).map((e: any) => {
      const g = Array.isArray(e?.geometry) ? e.geometry[e.geometry.length - 1] : null;
      return { id: e.id, title: e.title, cat: e?.categories?.[0]?.title ?? 'event', lat: g?.coordinates?.[1], lon: g?.coordinates?.[0] };
    }).filter((d: any) => Number.isFinite(d.lat) && Number.isFinite(d.lon));
    let best: any = null;
    for (const d of disasters) {
      const hits = osmFeed.changesets.filter((c: any) => {
        if (!Number.isFinite(Number(c.min_lat))) return false;
        const clat = (Number(c.min_lat) + Number(c.max_lat)) / 2;
        const clon = (Number(c.min_lon) + Number(c.max_lon)) / 2;
        if (Number(c.changes_count) <= 0) return false;
        const dlat = (clat - d.lat) * 111;
        const dlon = (clon - d.lon) * 111 * Math.cos((d.lat * Math.PI) / 180);
        return Math.hypot(dlat, dlon) <= 110;
      });
      const users = new Set(hits.map((c: any) => c.user));
      if (hits.length >= 4 && users.size >= 3 && (!best || hits.length > best.hits.length)) best = { d, hits, users };
    }
    if (best) {
      const d = best.d;
      out.push({
        id: 'crisis-cartography-now', template: 'city', title: `Volunteers worldwide are converging on the map of ${d.title} — crisis cartography in real time`, kicker: 'The crowd knows something — disaster-response mapping', visual: 'city', score: 83, freshness: 'edits minutes old', mediaImage: buildSkyMapSvg(best.hits.map((c: any) => ({ lat: (Number(c.min_lat) + Number(c.max_lat)) / 2, lon: (Number(c.min_lon) + Number(c.max_lon)) / 2 })), 'crisis mapping convergence', '#ff9f43') ?? undefined,
        location: { lat: d.lat, lon: d.lon, label: d.title },
        summary: `Individually, each of these edits is nothing — a road traced here, a building outline there. But in the last few minutes, ${best.hits.length} of the 100 most recent edits to the world map landed within about a hundred kilometers of the same place: ${d.title}, an active ${d.cat.toLowerCase()}. This pattern has a name: crisis mapping. When disaster strikes, volunteers organized through networks like the Humanitarian OpenStreetMap Team trace buildings and roads from satellite imagery so first responders have a usable map — often before the news has fully caught up. Individually invisible, collectively unmistakable: the crowd is telling you where to look.`,
        facts: [
          { label: 'The convergence', value: `${best.hits.length} of the 100 most recent global edits fall within ~110 km of ${d.title}, from ${best.users.size} distinct mappers — an unusual concentration for one small region`, kind: 'observed' },
          { label: 'The event', value: `${d.title} — active ${d.cat.toLowerCase()} tracked by NASA EONET`, kind: 'verified' },
          { label: 'Why this happens', value: 'Crisis-mapping activations redirect hundreds of volunteer mappers to a disaster zone within hours — the edits arrive before most coverage', kind: 'interpretation' },
          { label: 'Caveat', value: 'The edit stream is a sample of the newest 100 changesets — concentration is suggestive, not proof of an organized activation', kind: 'interpretation' }
        ],
        sources: [src('OpenStreetMap live edit stream', 'https://www.openstreetmap.org/api/0.6/changesets.json'), src('NASA EONET event tracking', 'https://eonet.gsfc.nasa.gov/'), src('Humanitarian OpenStreetMap Team', 'https://www.hotosm.org/')],
        related: ['osm-mapping-now', 'planet-emergency-board', `eonet-${d.id}`]
      });
    }
  }

  // --- The ocean, audible: live hydrophones in the Salish Sea. A public
  // network of underwater microphones exists so anyone can listen for orca
  // calls — ships, currents, rain on the surface, sometimes whales.
  if (orcaFeeds && Array.isArray(orcaFeeds.data) && orcaFeeds.data.length >= 3) {
    const nodes = orcaFeeds.data.filter((f: any) => f?.attributes?.node_name && f?.attributes?.location_point?.coordinates);
    if (nodes.length >= 3) {
      const pickIdx = Math.floor(Date.now() / 300000) % nodes.length;
      const node = nodes[pickIdx];
      const an = node.attributes;
      const nodeName = String(an.node_name);
      try {
        const latestTxt = await text(`https://s3-us-west-2.amazonaws.com/audio-orcasound-net/${nodeName}/latest.txt`);
        const tsDir = (latestTxt ?? '').trim();
        if (tsDir && /^\d{6,}$/.test(tsDir)) {
          const streamUrl = `https://s3-us-west-2.amazonaws.com/audio-orcasound-net/${nodeName}/hls/${tsDir}/live.m3u8`;
          const [lon, lat] = an.location_point.coordinates;
          const displayName = String(an.name ?? nodeName).replace(/^Beach Camp at /, '');
          // Whale detection within 6h transforms the card: it becomes a whale alert.
          const whaleDet = Array.isArray((orcaDetections as any)?.data) ? (orcaDetections as any).data.find((d: any) => /whale|orca|srkw|killer|humpback/i.test(String(d?.attributes?.category ?? '') + String(d?.attributes?.description ?? '')) && Date.now() - new Date(d?.attributes?.timestamp ?? 0).getTime() < 6 * 3600000) : null;
          const whaleRecent = Boolean(whaleDet);
          // Species honesty: the detection descriptions name what was actually heard —
          // humpbacks are not orcas, and the alert must say which.
          const whaleSpecies = whaleDet ? (/humpback/i.test(String(whaleDet.attributes?.description ?? '')) ? 'Humpback whales' : /srkw|killer|orca/i.test(String(whaleDet.attributes?.description ?? '') + String(whaleDet.attributes?.category ?? '')) ? 'Orcas' : 'Whales') : 'Whales';
          out.push({
            id: 'ocean-listening-live', template: 'ocean', title: whaleRecent ? `${whaleSpecies} were heard in the Salish Sea in the last few hours — the hydrophones are live right now` : `A hydrophone in the Salish Sea is streaming the underwater world right now — ships, currents, maybe orcas`, kicker: whaleRecent ? 'Whale alert — live hydrophone network' : 'The ocean, audible — live hydrophone', visual: 'ocean', score: whaleRecent ? 91 : 82, freshness: 'audio segments seconds old', mediaAudio: streamUrl,
            location: { lat, lon, label: `${displayName} hydrophone — Salish Sea` },
            summary: `Under the water off ${displayName}, a microphone is listening to everything the ocean does: the low drone of ship propellers, rain hitting the surface, currents moving over rock — and sometimes the clicks and calls of orcas, which is why this network exists at all. The Salish Sea is home to the endangered Southern Resident killer whales — fewer than 75 remain — and researchers, volunteers and machines listen for their calls here around the clock. Right now, this audio is seconds old. Most of the time it is the weather and the ships; occasionally it is the whales themselves. Either way it is the actual sound of the ocean, live, in a way almost nobody realizes is publicly available.`,
            facts: [
              ...((() => {
                const dets = Array.isArray((orcaDetections as any)?.data) ? (orcaDetections as any).data : [];
                const recent = dets.filter((d: any) => Date.now() - new Date(d?.attributes?.timestamp ?? 0).getTime() < 6 * 3600000);
                const whale = recent.find((d: any) => /whale|orca|srkw|killer/i.test(String(d?.attributes?.category ?? '') + String(d?.attributes?.description ?? '')));
                const latest = recent[0];
                const rows: any[] = [];
                if (whale) rows.push({ label: 'Whales heard recently', value: `"${String(whale.attributes.description ?? 'cetacean detection').slice(0, 90)}" — tagged ${ago(new Date(whale.attributes.timestamp).getTime())}`, kind: 'observed' });
                if (latest) rows.push({ label: 'Listeners just tagged', value: `"${String(latest.attributes.description ?? latest.attributes.category).slice(0, 90)}" — ${ago(new Date(latest.attributes.timestamp).getTime())}, ${latest.attributes.listener_count ?? 0} listening then`, kind: 'observed' });
                if (recent.length) rows.push({ label: 'Human ears on the water', value: `${recent.length} acoustic events tagged by listeners in the last 6 hours — a crowdsourced acoustic watch of the sea`, kind: 'verified' });
                return rows;
              })()),
              { label: 'What you are hearing', value: `Live underwater audio at ${displayName} — segments recorded seconds ago`, kind: 'observed' },
              { label: 'Why it exists', value: 'Early detection of Southern Resident orca calls — fewer than 75 of these whales remain; the network listens so response can be fast', kind: 'verified' },
              { label: 'The network', value: `${nodes.length} hydrophone nodes across the Salish Sea, all public`, kind: 'observed' },
              { label: 'What ships sound like', value: 'A low diesel drone that can dominate for hours — ocean noise pollution is itself one of the things being studied', kind: 'interpretation' },
              ...((() => {
                // Cross-instrument: if a nearby buoy is measuring storm seas, the
                // hydrophone is literally recording the same storm — sound and measurement.
                if (!Array.isArray(buoys)) return [];
                const near = buoys.filter((b: any) => b?.waveHeight != null && Math.hypot((b.lat - lat) * 111, (b.lon - lon) * 88) < 600).sort((a: any, b2: any) => (b2.waveHeight ?? 0) - (a.waveHeight ?? 0))[0];
                if (near && near.waveHeight >= 2.8) return [{ label: 'The storm in the sound', value: `The ${near.name} buoy is measuring ${Number(near.waveHeight).toFixed(1)} m seas nearby right now — the hiss and rumble in this audio is partly that storm. Two independent instruments, one event.`, kind: 'interpretation' as const }];
                return [];
              })())
            ],
            sources: [src('Orcasound live hydrophone network', 'https://live.orcasound.net')],
            related: ['radio-', 'Wildest water', 'ocean-measured-now']
          });
        }
      } catch { /* node offline — absence is fine */ }
    }
  }

  // --- The polar day watch: Australian Antarctic station webcams in perpetual
  // daylight. In late November the sun has not set on these stations for weeks
  // and will not set again until February — anyone on Earth can look.
  {
    const stations: Array<{ key: string; name: string; lat: number; lon: number; html: string | null }> = [
      { key: 'mawson', name: 'Mawson', lat: -67.6, lon: 62.87, html: antMawsonHtml as string | null },
      { key: 'davis', name: 'Davis', lat: -68.58, lon: 77.97, html: antDavisHtml as string | null },
      { key: 'casey', name: 'Casey', lat: -66.28, lon: 110.53, html: antCaseyHtml as string | null }
    ];
    const cams: Array<{ name: string; lat: number; lon: number; url: string; ageMin: number }> = [];
    for (const st of stations) {
      if (!st.html) continue;
      const m = st.html.match(/images\.antarctica\.gov\.au\/webcams\/[a-z-]+\/(\d{4})\/(\d{2})\/(\d{2})\/[A-Z](\d{2})(\d{2})(\d{2})(\d{2})(\d{2})s\.jpg/);
      if (!m) continue;
      const ts = Date.UTC(2000 + Number(m[4]), Number(m[5]) - 1, Number(m[6]), Number(m[7]), Number(m[8]));
      const ageMin = (Date.now() - ts) / 60000;
      if (ageMin < 0 || ageMin > 240) continue;
      cams.push({ name: st.name, lat: st.lat, lon: st.lon, url: 'https://' + m[0], ageMin: Math.round(ageMin) });
    }
    if (cams.length) {
      cams.sort((a, b) => a.ageMin - b.ageMin);
      const cam = cams[0];
      out.push({
        id: 'antarctic-polar-day-live', template: 'city', title: `The sun will not set at ${cam.name} Station for months — and the webcam is lit right now`, kicker: 'Polar day — the bottom of the world, live', visual: 'aurora', score: 85, freshness: `frame ${cam.ageMin} min old`, mediaImage: cam.url, mediaAlt: `Latest webcam frame from ${cam.name} Station, Antarctica`,
        location: { lat: cam.lat, lon: cam.lon, label: `${cam.name} Station, Antarctica` },
        summary: `It is late November in Antarctica, which means the sun does not set. At ${cam.name} Station it has been daylight continuously since late October, and the sun will not dip below the horizon again until February — the station webcam, updating about every fifteen minutes, shows a world permanently lit. While the Arctic endures polar night and the aurora-watchers look north, the bottom of the planet is in the opposite season entirely: the same axial tilt that darkens the north floods the south with constant sun. The frame you are looking at was captured ${cam.ageMin} minutes ago by a camera on one of the most remote human outposts on Earth — and it is simply public, there for anyone.`,
        facts: [
          { label: 'The frame', value: `Webcam at ${cam.name} Station — captured ${ago(Date.now() - cam.ageMin * 60000)}, updates roughly every 15 minutes`, kind: 'observed' },
          { label: 'The season', value: 'Polar day — continuous daylight since late October; the sun will not set again until February', kind: 'verified' },
          { label: 'The split-screen planet', value: 'The same axial tilt producing endless day here is producing polar night in the Arctic — the two poles are in opposite seasons at once', kind: 'interpretation' },
          { label: 'Who is there', value: `${cam.name} hosts a small overwintering research crew — one of the most isolated human communities on Earth`, kind: 'verified' },
          { label: 'Other windows', value: `${cams.length} Antarctic station cameras currently live: ${cams.map(c => c.name).join(', ')}`, kind: 'observed' }
        ],
        sources: [src('Australian Antarctic Program webcams', 'https://www.antarctica.gov.au/antarctic-operations/webcams/')],
        related: ['aurora', 'extremes', 'terminator']
      });
    }
  }

  // --- Cosmic rays, counted minute by minute: neutron monitors on remote
  // islands and ice sheets measure debris of supernovae hitting the atmosphere
  // — and their dips confirm solar storms independently of the satellites.
  {
    // Units are ambiguous upstream, so interpret empirically: parse the full 24h series.
    // When the series is already a percentage anomaly (mean ~0), the raw value is the
    // deviation; otherwise compute deviation from the series' own mean.
    const parseNm = (html: string | null): { dev: number; ageMin: number; raw: number } | null => {
      if (!html) return null;
      const rows = html.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2};\s*-?\d+\.\d+/g);
      if (!rows || rows.length < 60) return null;
      const vals: Array<{ t: number; v: number }> = [];
      for (const row of rows) {
        const m = row.match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2});\s*(-?\d+\.\d+)/);
        if (!m) continue;
        vals.push({ t: Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])), v: Number(m[7]) });
      }
      if (vals.length < 60) return null;
      const last = vals[vals.length - 1];
      const ageMin = (Date.now() - last.t) / 60000;
      if (ageMin < 0 || ageMin > 90) return null;
      const mean = vals.reduce((s, x) => s + x.v, 0) / vals.length;
      const dev = Math.abs(mean) < 3 ? last.v : ((last.v - mean) / Math.abs(mean)) * 100;
      return { dev: Math.round(dev * 100) / 100, ageMin: Math.round(ageMin), raw: last.v };
    };
    const kerg = parseNm(nmKergHtml as string | null);
    const sopo = parseNm(nmSopoHtml as string | null);
    const readings = [
      kerg ? { name: 'Kerguelen Island — sub-Antarctic Indian Ocean', lat: -49.35, lon: 70.26, ...kerg } : null,
      sopo ? { name: 'the South Pole', lat: -90, lon: 0, ...sopo } : null
    ].filter(Boolean) as Array<{ name: string; lat: number; lon: number; dev: number; ageMin: number }>;
    if (readings.length) {
      const r = readings[0];
      const kpNow = Array.isArray(kp) && kp.length > 1 ? Number(kp[kp.length - 1]?.[1] ?? 0) : null;
      const bothDrop = readings.length >= 2 && Math.abs(readings[0].dev - readings[1].dev) < 1.5;
      const story = r.dev <= -2.5
        ? `something is shielding the planet right now — a Forbush decrease: when a coronal mass ejection sweeps past Earth, its magnetic field pushes cosmic rays aside and monitors worldwide dip together. The satellites we track see the solar wind directly; these ground stations confirm it from an entirely independent direction.`
        : r.dev >= 1.5
          ? `the flux is running high — which usually means the Sun's magnetic shielding is weak right now, letting more of the galaxy in.`
          : `the flux is near its quiet baseline — the galaxy's steady rain, undisturbed for now.`;
      out.push({
        id: 'cosmic-rays-falling-now', template: 'atmosphere', title: `Debris of dead stars is hitting the atmosphere right now — and a detector ${r.name.includes('Kerguelen') ? 'on a sub-Antarctic island' : 'at ' + r.name} is counting it, minute by minute`, kicker: 'Cosmic rays, live — the galaxy raining on Earth', visual: 'aurora', score: 80, freshness: `reading ${r.ageMin} min old`,
        location: { lat: r.lat, lon: r.lon, label: `Neutron monitor — ${r.name}` },
        summary: `Every second, thousands of particles accelerated by ancient supernovae and other violent events far outside the solar system slam into Earth's atmosphere. They shatter atoms in the air, producing showers of neutrons — and a small network of neutron monitors, in places like ${r.name}, counts those showers minute by minute. The count is public and minutes old: right now the flux at ${r.name} reads ${r.dev >= 0 ? '+' : ''}${r.dev}% against its own 24-hour baseline. ${story} Almost nobody knows this instrument network exists — yet it is one of the oldest continuous measurements of the space environment, running since the 1950s.`,
        facts: [
          { label: 'Right now', value: `${r.dev >= 0 ? '+' : ''}${r.dev}% vs its own 24h baseline at ${r.name} — reading ${ago(Date.now() - r.ageMin * 60000)}`, kind: 'observed' },
          ...(readings.length >= 2 ? [{ label: 'Independent confirmation', value: `${readings[1].name} reads ${readings[1].dev >= 0 ? '+' : ''}${readings[1].dev}% — ${bothDrop ? 'the two stations move together, meaning the cause is planetary-scale, not local' : 'diverging from the other station at the moment'}`, kind: 'observed' as const }] : []),
          { label: 'What is being counted', value: 'Neutrons from air showers — debris of cosmic rays (mostly protons accelerated by supernovae) smashing into the upper atmosphere', kind: 'verified' },
          { label: 'The space-weather link', value: `When solar eruptions sweep past Earth they push cosmic rays aside — the monitors dip (a Forbush decrease). Current geomagnetic Kp index: ${kpNow ?? 'unavailable'}`, kind: 'interpretation' },
          { label: 'The instrument', value: 'The worldwide neutron monitor network has run continuously since the 1950s — one of the longest space-environment records in existence', kind: 'verified' }
        ],
        sources: [src('Neutron Monitor Database (NMDB)', 'https://www.nmdb.eu/')],
        related: ['solar wind', 'aurora', 'Space weather', 'antarctic-polar-day-live']
      });
    }
  }

  // --- The stratosphere, instrumented: weather balloons in flight right now,
  // tracked by amateur radio operators worldwide — every forecast on Earth
  // starts with these measurements.
  if (sondesNow && typeof sondesNow === 'object') {
    const active: Array<{ serial: string; lat: number; lon: number; alt: number; temp: number | null; velV: number | null; subtype: string; ageMin: number; uploader: string }> = [];
    for (const [serial, v] of Object.entries(sondesNow as Record<string, any>)) {
      if (!v || typeof v !== 'object' || !v.datetime || v.lat == null || v.lon == null) continue;
      const t = new Date(String(v.datetime).replace('Z', '+00:00')).getTime();
      if (!Number.isFinite(t)) continue;
      const ageMin = (Date.now() - t) / 60000;
      if (ageMin < 0 || ageMin > 180) continue;
      const velVRaw = v.vel_v != null ? Number(v.vel_v) : null;
      // Telemetry glitches are common in crowd-sourced reception — ascent rates beyond
      // ±20 m/s or altitudes above 45 km on routine radiosondes are almost always corrupt frames.
      const velV = velVRaw != null && Math.abs(velVRaw) <= 20 ? velVRaw : null;
      const alt = Number(v.alt ?? 0);
      if (alt > 45000) continue;
      active.push({
        serial, lat: Number(v.lat), lon: Number(v.lon), alt,
        temp: v.temp != null && Number(v.temp) > -100 && Number(v.temp) < 60 ? Number(v.temp) : null, velV,
        subtype: String(v.subtype ?? v.type ?? 'sonde'), ageMin: Math.round(ageMin), uploader: String(v.uploader_callsign ?? '')
      });
    }
    if (active.length >= 8) {
      active.sort((a, b) => b.alt - a.alt);
      const top = active[0];
      const rising = active.filter(s => s.velV != null && s.velV > 1).length;
      const strato = active.filter(s => s.alt > 18000).length;
      out.push({
        id: 'weather-balloons-aloft-now', template: 'atmosphere', title: `${active.length} instrument packages are floating through the atmosphere right now — and amateur radio operators are catching their data`, kicker: 'The stratosphere, instrumented — live', visual: 'storm', score: 82, freshness: `positions minutes old`, mediaImage: buildSkyMapSvg(active.slice(0, 120).map(s => ({ lat: s.lat, lon: s.lon })), 'weather balloons aloft right now', '#7fd4ff') ?? undefined,
        location: { lat: top.lat, lon: top.lon, label: `Highest right now: ${(top.alt / 1000).toFixed(1)} km up` },
        summary: `Twice a day, at 00:00 and 12:00 UTC, hundreds of weather stations worldwide launch balloons carrying instrument packages into the stratosphere — the measurements they radio down are the raw input of essentially every weather forecast on Earth. Right now ${active.length} of them are still aloft and transmitting. But here is the part almost nobody knows: much of this telemetry is being received not by government agencies but by volunteers — hundreds of amateur radio operators run rooftop receivers that catch the balloons' whispered data and pipe it into a public map, minute by minute. The highest one flying at this moment is at ${(top.alt / 1000).toFixed(1)} km${top.temp != null ? `, where it is measuring ${top.temp}°C` : ''} — well into the stratosphere, above almost all weather, higher than any aircraft.`,
        facts: [
          { label: 'Aloft right now', value: `${active.length} sondes transmitting — ${strato} of them above 18 km, deep in the stratosphere`, kind: 'observed' },
          { label: 'The highest', value: `${(top.alt / 1000).toFixed(1)} km altitude${top.temp != null ? `, measuring ${top.temp}°C` : ''}${top.velV != null && top.velV > 1 ? `, still rising at ${top.velV.toFixed(1)} m/s` : ''} — a ${top.subtype}`, kind: 'observed' },
          { label: 'Still climbing', value: `${rising} balloons actively ascending — launched within the last couple of hours`, kind: 'observed' },
          { label: 'The human network', value: 'Hundreds of amateur radio operators receive this telemetry on rooftop antennas and share it publicly in real time', kind: 'verified' },
          { label: 'Why it matters', value: 'Radiosonde measurements are the backbone of every numerical weather forecast — the models eat exactly this data', kind: 'verified' },
          ...((() => {
            const utcH = new Date().getUTCHours();
            const minsSince = ((utcH % 12) * 60 + new Date().getUTCMinutes());
            return minsSince < 150 ? [{ label: 'The synoptic hour', value: `It is within ${minsSince < 90 ? '90 minutes' : 'two and a half hours'} of a coordinated global launch time (${utcH < 12 ? '00:00' : '12:00'} UTC) — stations worldwide release together so the atmosphere gets a simultaneous snapshot. The wave you see aloft is that ritual.`, kind: 'interpretation' as const }] : [];
          })())
        ],
        sources: [src('SondeHub live balloon tracking', 'https://sondehub.org/')],
        related: ['extremes', 'Radio Earth', 'aurora']
      });
    }
  }

  // --- Absence as insight: the Southern Ocean instrument hole. Plot every
  // direct ocean instrument we track and the map itself tells the story —
  // the stormiest ocean on Earth is barely measured.
  if (Array.isArray(buoys) && buoys.length >= 5) {
    const allPts = buoys.map((b: any) => ({ lat: b.lat, lon: b.lon }));
    const southern = buoys.filter((b: any) => b.lat < -30).length;
    const coverage = `${allPts.length} buoys tracked; ${southern} south of 30°S`;
    out.push({
      id: 'southern-ocean-hole', template: 'ocean', title: `The stormiest ocean on Earth is almost entirely unmeasured — the instruments themselves reveal the hole`, kicker: 'An absence of data — the Southern Ocean blind spot', visual: 'ocean', score: 77, freshness: 'structural — always true right now', mediaImage: buildSkyMapSvg(allPts, 'every direct ocean instrument — notice the hole', '#5fa8ff') ?? undefined,
      location: { lat: -52, lon: 0, label: 'The Southern Ocean — the hole in the map' },
      summary: `Look at the map above: every dot is a buoy or sensor directly measuring the ocean, and the pattern is unmistakable — the Northern Hemisphere is dense with instruments, while the entire Southern Ocean is nearly empty. This is the stormiest water on Earth: an unbroken ring of ocean around Antarctica where the wind never hits land, producing the largest average waves on the planet and the engine room of global ocean circulation. Yet almost nothing measures it directly. What we know comes mostly from satellites looking down and the occasional research vessel — a few drifting floats in an ocean that encircles a continent. Every measurement that does come out of it is precious precisely because of how absent everything else is.`,
      facts: [
        { label: 'The evidence', value: coverage + ' — the visual hole south of the roaring forties is the story', kind: 'observed' },
        { label: 'Why it matters', value: 'The Southern Ocean absorbs more heat and carbon than any other — and it is the least directly observed major ocean', kind: 'verified' },
        { label: 'Why the hole exists', value: 'No land, no shipping lanes worth serving, brutal conditions that destroy instruments — nobody is there to maintain them', kind: 'interpretation' },
        { label: 'What fills the gap', value: 'Satellite altimetry, a sparse fleet of autonomous Argo floats, and a handful of research expeditions per year', kind: 'verified' },

      ],
      sources: [src('NOAA buoy network', 'https://www.ndbc.noaa.gov/'), src('Argo float program', 'https://argo.ucsd.edu/')],
      related: ['Wildest water', 'ocean-measured-now', 'antarctic-polar-day-live']
    });
  }

  // --- The only free window onto the world's ships: Finland publishes every
  // vessel position in its waters in real time — data that is paywalled
  // everywhere else on Earth.
  if (finShips && Array.isArray((finShips as any).features)) {
    const feats = (finShips as any).features as any[];
    const nowMs = Date.now();
    const live = feats.filter(f => {
      const ts = f?.properties?.timestampExternal ?? 0;
      return ts && (nowMs - ts) / 60000 < 30 && f?.geometry?.coordinates?.length >= 2;
    });
    if (live.length >= 50) {
      const plausible = live.filter(f => (f.properties?.sog ?? 0) <= 55);
      const fastest = [...plausible].sort((a, b) => (b.properties?.sog ?? 0) - (a.properties?.sog ?? 0))[0];
      const moving = live.filter(f => { const sog = f.properties?.sog ?? 0; return sog > 3 && sog <= 55; }).length;
      const pts = live.map(f => ({ lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }));
      out.push({
        id: 'ships-finnish-window', template: 'ocean', title: `${live.length} ships are broadcasting their positions in northern European waters right now — the only place on Earth this data is free`, kicker: 'Every ship, live — a transparency anomaly', visual: 'ocean', score: 76, freshness: 'positions minutes old', mediaImage: buildSkyMapSvg(pts, 'live ship positions — Finnish AIS publication', '#64d8ff') ?? undefined,
        location: { lat: 60.2, lon: 24, label: 'The Baltic approaches — Gulf of Finland' },
        summary: `Almost everywhere on Earth, real-time ship positions are a commercial product — vessel tracking is a paid industry built on data crews are required to broadcast for safety. Except here. Finland's transport agency publishes the raw positions of every vessel in its waters, free, updated within minutes, no key, no account. Right now ${live.length} ships are on the map — ${moving} of them underway and moving. This is the edge of the ice season: within weeks these same waters will need icebreaker convoys, and the same public feed will show them forming. One small country's open-data law gives anyone on Earth a window into how the sea actually gets used.`,
        facts: [
          { label: 'In the feed right now', value: `${live.length} vessels with positions less than 30 minutes old — all plotted above, ${moving} actively underway`, kind: 'observed' },
          ...(fastest?.properties?.sog ? [{ label: 'The fastest', value: `A vessel making ${Number(fastest.properties.sog).toFixed(1)} knots in the Gulf of Finland right now`, kind: 'observed' as const }] : []),
          { label: 'Why this is unusual', value: 'Ship positions are broadcast for collision avoidance — but nearly everywhere, aggregating them is a paid service. Finland simply publishes the feed.', kind: 'interpretation' },
          { label: 'The season ahead', value: 'The Baltic freezes every winter — icebreaker operations and convoy formation will be visible on this same feed within weeks', kind: 'verified' }
        ],
        sources: [src('Fintraffic marine traffic API', 'https://meri.digitraffic.fi/')],
        related: ['Wildest water', 'ocean-measured-now', 'southern-ocean-hole']
      });
    }
  }

  // --- Vertical slice: when a radiosonde ascends through the same storm a buoy
  // is measuring at the surface, one event is being measured from the sea to
  // the stratosphere. Neither alone tells the story; together they are a slice
  // through a living weather system.
  if (sondesNow && Array.isArray(buoys) && buoys.length) {
    const stormy = buoys.filter((b: any) => (b.pressureDelta3h != null && b.pressureDelta3h <= -1.5) || (b.waveHeight != null && b.waveHeight >= 3.5 && b.windSpeed != null && b.windSpeed >= 12));
    if (stormy.length) {
      let sliceHit: { sonde: any; buoy: any; distKm: number } | null = null;
      for (const [serial, v] of Object.entries(sondesNow as Record<string, any>)) {
        if (!v || typeof v !== 'object' || !v.datetime || v.lat == null || v.lon == null || !v.alt) continue;
        const t = new Date(String(v.datetime).replace('Z', '+00:00')).getTime();
        if (!Number.isFinite(t) || (Date.now() - t) / 60000 > 120) continue;
        const alt = Number(v.alt);
        if (alt < 3000 || alt > 45000) continue;
        const vv = v.vel_v != null ? Number(v.vel_v) : null;
        if (vv == null || vv <= 0.5 || vv > 20) continue; // card claims an ascent — descending/unknown frames disqualify
        for (const b of stormy) {
          const dlat = (Number(v.lat) - b.lat) * 111;
          const dlon = (Number(v.lon) - b.lon) * 111 * Math.cos(b.lat * Math.PI / 180);
          const dist = Math.hypot(dlat, dlon);
          if (dist < 350 && (!sliceHit || dist < sliceHit.distKm)) sliceHit = { sonde: { serial, lat: Number(v.lat), lon: Number(v.lon), alt, temp: v.temp ?? null }, buoy: b, distKm: Math.round(dist) };
        }
      }
      if (sliceHit) {
        const s = sliceHit.sonde, b = sliceHit.buoy;
        out.push({
          id: 'storm-vertical-slice', template: 'atmosphere', title: `A weather balloon is climbing through the same storm a buoy is measuring at the surface — one event, measured from sea to stratosphere`, kicker: 'Vertical slice through a living storm', visual: 'storm', score: 86, freshness: 'both instruments live',
          location: { lat: s.lat, lon: s.lon, label: `${(s.alt / 1000).toFixed(1)} km up, ${sliceHit.distKm} km from the buoy` },
          summary: `Two instruments neither of which knows the other exists are measuring the same storm right now. At the surface, the ${b.name} is recording ${b.pressureDelta3h != null && b.pressureDelta3h <= -1.5 ? `pressure falling ${Math.abs(b.pressureDelta3h).toFixed(1)} millibars in 3 hours` : `${Number(b.waveHeight).toFixed(1)} m seas`}. And ${sliceHit.distKm} km away, a radiosonde is ascending through the same system — currently at ${(s.alt / 1000).toFixed(1)} km altitude${s.temp != null ? `, measuring ${Number(s.temp)}°C` : ''}. The buoy sees what the storm does to the ocean; the balloon sees what it is made of inside. Alone, each is a number. Together they are a vertical slice through a living weather system — the same atmospheric event caught from the sea surface to the stratosphere, in public, in real time.`,
          facts: [
            { label: 'From below', value: `${b.name}: ${b.pressureDelta3h != null && b.pressureDelta3h <= -1.5 ? `pressure falling ${Math.abs(b.pressureDelta3h).toFixed(1)} hPa/3h` : `${Number(b.waveHeight).toFixed(1)} m waves`}`, kind: 'observed' },
            { label: 'From inside', value: `Radiosonde at ${(s.alt / 1000).toFixed(1)} km${s.temp != null ? ` reading ${Number(s.temp)}°C` : ''}, ${sliceHit.distKm} km from the buoy`, kind: 'observed' },
            { label: 'Why this matters', value: 'Surface instruments and upper-air soundings are separate networks run for separate purposes — catching them measuring the same event simultaneously is the whole-system view', kind: 'interpretation' }
          ],
          sources: [src('SondeHub live balloon tracking', 'https://sondehub.org/'), src('NOAA buoy network', 'https://www.ndbc.noaa.gov/')],
          related: ['weather-balloons-aloft-now', 'Wildest water', 'storm-deepening']
        });
      }
    }
  }

  // --- Orbital coincidence: the ISS passing over an active disaster. The crew
  // is closer to it than anyone on the ground in most directions — and they can
  // see it with naked eyes.
  if (iss && Number.isFinite(iss.latitude) && Array.isArray(eonet?.events)) {
    const severe = eonet.events.filter((e: any) => {
      const cat = (e.categories?.[0]?.title ?? '').toLowerCase();
      if (/prescribed|\bRX\b/i.test(e.title ?? '')) return false; // prescribed burns are land management, not disasters
      return /wildfire|severe storm|volcano|flood/.test(cat) && e.geometry?.length;
    });
    let bestFly: any = null; let bestDist = 1e9;
    for (const e of severe) {
      const geo = e.geometry[e.geometry.length - 1];
      const coords = geo?.coordinates;
      if (!coords) continue;
      const [elon, elat] = Array.isArray(coords[0]) ? [coords[0][0], coords[0][1]] : [coords[0], coords[1]];
      const d = kmBetween({ lat: iss.latitude, lon: iss.longitude }, { lat: elat, lon: elon });
      if (d < bestDist) { bestDist = d; bestFly = { e, elat, elon }; }
    }
    if (bestFly && bestDist < 900) {
      const evName = bestFly.e.title ?? 'an active event';
      out.push({
        id: 'iss-over-disaster-now', template: 'orbit', title: `The ISS is swinging ${Math.round(Math.hypot(bestDist, 420))} km past ${evName.length > 60 ? evName.slice(0, 57) + '…' : evName} — the crew can see it out the window`, kicker: 'Orbital coincidence, live', visual: 'orbital', score: 82, freshness: 'orbital position seconds old',
        location: { lat: bestFly.elat, lon: bestFly.elon, label: evName },
        summary: `Right now the International Space Station's ground track passes within ${Math.round(bestDist)} km of ${evName} — adding the 420 km of altitude, the straight-line distance at closest approach is about ${Math.round(Math.hypot(bestDist, 420))} km. At 420 km altitude, the crew is closer to this event than most humans on the ground — and with their own eyes they can see what satellites measure: smoke columns, storm spirals, eruption plumes. Astronauts routinely photograph disasters from the cupola; some of the best wildfire and hurricane imagery in existence is handheld Nikon shots through that window. A coincidence of orbits and events — but a real one, happening overhead right now.`,
        facts: [
          { label: 'Ground-track distance', value: `${Math.round(bestDist)} km horizontally — how close the orbit's ground line comes`, kind: 'observed' },
          { label: 'True slant distance', value: `~${Math.round(Math.hypot(bestDist, 420))} km including the 420 km of altitude — the honest straight-line number`, kind: 'observed' },
          { label: 'The event', value: `${evName} — tracked by NASA EONET`, kind: 'observed' },
          { label: 'Orbital speed', value: '7.66 km/s — the pass lasts minutes, then the geometry is gone', kind: 'observed' },
          { label: 'Crew visibility', value: 'Naked-eye + handheld cameras — astronaut photography of disasters is a real scientific archive', kind: 'interpretation' }
        ],
        sources: [src('NASA EONET event tracking', 'https://eonet.gsfc.nasa.gov/'), src('ISS live position', 'http://open-notify.org/')],
        related: ['iss-over-earth', 'point-nemo-iss', 'deep-space-network-live']
      });
    }
  }

  // --- News-awareness: is each live signal being talked about? Google News
  // top stories, keyless RSS. Cards the news hasn't noticed yet are the
  // underreported gems — the entire point of the product.
  if (newsXml && typeof newsXml === 'string') {
    const STOP = new Set(['the','a','an','and','or','of','in','on','at','to','for','with','after','over','amid','says','say','new','now','live','right','earth','measured','being','what','why','how','is','are','was','were','has','have','its','it','this','that','these','those','from','into','their','they','them','his','her','she','him','you','your','but','not','will','would','could','than','then','when','where','which','while','about','against','between','under','more','most','first','second','just','like','some','any','all','who','whom','whose','been','being','does','doing','done','make','makes','made','take','takes','get','gets','got','one','two','three','year','years','day','days','time','times','people','world','report','reports','according','update','updates','watch','video','photos','earthquake','earthquakes','magnitude','quake','quakes','storm','storms','ocean','oceans','wave','waves','buoy','solar','flare','flares','hits','hit','area','kills','injures','major','significant','deep','spinning','visible','literally']);
    const items = [...newsXml.matchAll(/<item>[\s\S]*?<title>([^<]+)<\/title>/g)].map(m => m[1].replace(/\s+-\s+[^-]+$/, '')).slice(0, 40);
    const headlineSets = items.map(h => new Set(h.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !STOP.has(w))));
    for (const card of out) {
      const cardText = `${card.title} ${card.location?.label ?? ''}`.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
      const cardWords = new Set(cardText.split(/\s+/).filter(w => w.length >= 4 && !STOP.has(w)));
      // Proper nouns from the original casing — capitalized multi-letter words
      // (francisco, kilauea, vancouver). A single proper-name overlap with a
      // headline is strong evidence of coverage; generic words never suffice alone.
      const geoGeneric = new Set(['atlantic', 'pacific', 'southern', 'northern', 'indian', 'arctic', 'antarctic', 'eastern', 'western', 'central', 'america', 'american', 'north', 'south', 'east', 'west', 'california']);
      const properNouns = new Set(
        `${card.title} ${card.location?.label ?? ''}`.split(/[^A-Za-z]+/)
          .filter((w, i) => w.length >= 6 && /^[A-Z]/.test(w) && i > 0)
          .map(w => w.toLowerCase())
          .filter(w => !geoGeneric.has(w))
      );
      let inNews = false;
      for (const hs of headlineSets) {
        let overlap = 0;
        let properHit = false;
        for (const w of cardWords) if (hs.has(w)) overlap++;
        for (const p of properNouns) if (hs.has(p)) { properHit = true; break; }
        if (overlap >= 2 || (properHit && overlap >= 1)) { inNews = true; break; }
      }
      (card as any).inNews = inNews;
    }
    // The purest version of the product thesis: editors racing to update an
    // article while no headline mentions it yet — the news before the news.
    const wikiHot = out.find(d => d.id === 'wiki-hot-article') as any;
    if (wikiHot && wikiHot.inNews === false) {
      wikiHot.score = Math.max(wikiHot.score, 95);
      wikiHot.kicker = 'Breaking before the news — no headlines yet';
      wikiHot.facts = [{ label: 'News coverage', value: 'None detected yet — the crowd is ahead of the media on this one', kind: 'observed' }, ...wikiHot.facts];
    }
  }

  // --- Cataclysm tier: genuinely major planetary events right now, witness-verified.
  // Detection at source, never inferred from noise: M6+ earthquakes in the last 48h,
  // hurricane-force cyclones near coastlines. Live cameras within range become witness views.
  {
    const witnessCamsFor = (lat: number, lon: number, rangeKm: number) => publicCameras
      .map(c => {
        const dLat = (c.lat - lat) * 111;
        const dLon = (c.lon - lon) * 111 * Math.cos(lat * Math.PI / 180);
        return { c, dist: Math.hypot(dLat, dLon) };
      })
      .filter(x => x.dist < rangeKm && x.c.youtubeId)
      .sort((a, b) => a.dist - b.dist);

    const cataclysmCards: Discovery[] = [];
    const sigQuakes = (quakes?.features ?? []).filter((f: any) => {
      const mag = f.properties?.mag ?? 0;
      const age = Date.now() - (f.properties?.time ?? 0);
      return mag >= 6 && age < 48 * 3600000 && age > 0;
    });
    for (const f of sigQuakes.slice(0, 3)) {
      const [lon, lat, depth] = f.geometry?.coordinates ?? [0, 0, 0];
      const mag = f.properties.mag;
      const place = f.properties.place ?? 'unknown region';
      const ageMin = Math.round((Date.now() - f.properties.time) / 60000);
      const witnesses = witnessCamsFor(lat, lon, 800);
      const existing = out.find(d => d.location && Math.abs(d.location.lat - lat) < 1.2 && Math.abs(d.location.lon - lon) < 1.2 && /quake|seismic|earthquake/i.test(d.id + d.title) && (!d.occurredAt || Math.abs(new Date(d.occurredAt).getTime() - f.properties.time) < 12 * 3600000));
      const witnessFact = witnesses.length ? [{
        label: 'Witness views', value: `${witnesses.length} live camera${witnesses.length > 1 ? 's' : ''} within 800 km of the epicenter — the closest is ${witnesses[0].c.title}, ${Math.round(witnesses[0].dist)} km away. This is as close to being there as public video gets`, kind: 'observed' as const
      }] : [];
      if (existing) {
        (existing as any).cataclysm = true;
        existing.score = Math.max(existing.score, 94);
        existing.kicker = mag >= 7 ? 'CATACLYSM — major earthquake' : 'Major earthquake — cataclysm tier';
        if (!existing.mediaVideo && witnesses[0]?.c.youtubeId) existing.mediaVideo = cameraEmbed(witnesses[0].c);
        existing.facts = [...witnessFact, ...existing.facts.filter(f2 => f2.label !== 'Witness views')];
      } else {
        cataclysmCards.push({
          cataclysm: true,
          id: `cataclysm-quake-${f.id}`, entityId: f.id, occurredAt: new Date(f.properties.time).toISOString(), template: 'geology', title: `M${mag.toFixed(1)} earthquake — ${place}`, kicker: mag >= 7 ? 'CATACLYSM — major earthquake' : 'Major earthquake — cataclysm tier', visual: 'seismic', score: mag >= 7 ? 99 : 95, freshness: ageMin < 60 ? `${ageMin} minutes since rupture` : `${Math.round(ageMin / 60)}h since rupture`,
          ...(witnesses[0]?.c.youtubeId ? { mediaVideo: cameraEmbed(witnesses[0].c) } : {}),
          location: { lat, lon, label: place },
          summary: `A magnitude ${mag.toFixed(1)} earthquake ruptured ${depth ? `at ${Math.round(depth)} km depth ` : ''}${ageMin < 120 ? 'just now' : 'in the last two days'}${f.properties.tsunami ? ' — tsunami information is active for this event' : ''}. ${witnesses.length ? `Live cameras in the region are the witness view — the feed above is real, current, and near the epicenter.` : 'No public camera close enough to witness it directly — the seismic record is the evidence.'}`,
          facts: [
            { label: 'Magnitude', value: `M${mag.toFixed(1)}${mag >= 7 ? ' — major, destructive potential' : mag >= 6.5 ? ' — strong, damage likely near epicenter' : ' — strong'}`, kind: 'verified' },
            { label: 'Depth', value: `${Math.round(depth)} km${depth < 70 ? ' — shallow, stronger shaking' : ''}`, kind: 'verified' },
            ...(f.properties.felt ? [{ label: 'Felt reports', value: `${f.properties.felt} people reported shaking to USGS`, kind: 'verified' as const }] : []),
            ...(f.properties.tsunami ? [{ label: 'Tsunami', value: 'Tsunami information active — check official warnings', kind: 'verified' as const }] : []),
            ...(f.properties.alert ? [{ label: 'USGS impact alert', value: `${String(f.properties.alert).toUpperCase()} — USGS estimated-impact level`, kind: 'verified' as const }] : []),
            ...witnessFact,
          ],
          sources: [src('USGS earthquake catalog', 'https://earthquake.usgs.gov/')],
          related: ['seismic-pulse-week', 'unwitnessed-earth-now'],
        } as Discovery);
      }
    }

    // Hurricane-force cyclones — upgrade existing cyclone cards to cataclysm tier when at strength near land.
    for (const card of out) {
      if (!card.id.startsWith('cyclone-')) continue;
      const windFact = card.facts.find(f2 => /wind/i.test(f2.label));
      const windMph = windFact ? parseFloat(String(windFact.value)) : 0;
      if (windMph >= 75) {
        (card as any).cataclysm = true;
        card.score = Math.max(card.score, 96);
        card.kicker = 'CATACLYSM — hurricane at strength';
        const witnesses = witnessCamsFor(card.location.lat, card.location.lon, 700);
        if (!card.mediaVideo && witnesses[0]?.c.youtubeId) {
          card.mediaVideo = cameraEmbed(witnesses[0].c);
          card.facts = [{ label: 'Witness views', value: `${witnesses[0].c.title} is live ${Math.round(witnesses[0].dist)} km from the storm center — watch the landfall conditions directly`, kind: 'observed' }, ...card.facts];
        }
      }
    }

    // Extreme volcanic swarms — crisis-level unrest under a monitored volcano earns cataclysm tier with crater witness cams.
    for (const card of out) {
      if (!['volcano-swarm-now', 'volcano-unrest-live'].includes(card.id)) continue;
      const countFact = card.facts.find(f2 => /quake|shaken|events/i.test(f2.label + ' ' + String(f2.value)));
      const countMatch = card.title.match(/shaken (\d+) times/) ?? String(countFact?.value ?? '').match(/(\d+)/);
      const quakeCount = countMatch ? parseInt(countMatch[1], 10) : 0;
      if (quakeCount >= 40) {
        (card as any).cataclysm = true;
        card.score = Math.max(card.score, 94);
        card.kicker = 'CATACLYSM WATCH — volcanic crisis unfolding';
        if (!card.mediaVideo && card.location) {
          const witnesses = witnessCamsFor(card.location.lat, card.location.lon, 250);
          if (witnesses[0]?.c.youtubeId) {
            card.mediaVideo = cameraEmbed(witnesses[0].c);
            card.facts = [{ label: 'Witness views', value: `${witnesses[0].c.title} is watching the volcano live — ${Math.round(witnesses[0].dist)} km away`, kind: 'observed' }, ...card.facts];
          }
        }
      }
    }

    if (cataclysmCards.length) out.push(...cataclysmCards);
  }

  return connectDiscoveries(out.sort((a, b) => b.score - a.score)).map(d => ({ ...d, retrieved } as Discovery));
}

const adsbAuditCache: { at: number; rows: Array<{ zone: string; lat: number; lon: number; count: number | null; kind: 'conflict' | 'control' }> } = { at: 0, rows: [] };

async function adsbSkyAudit() {
  if (Date.now() - adsbAuditCache.at < 1000 * 60 * 8 && adsbAuditCache.rows.length) return adsbAuditCache.rows;
  const zones: Array<[string, number, number, 'conflict' | 'control']> = [
    ['Ukraine', 49.2, 31.4, 'conflict'], ['Sudan', 15.5, 32.5, 'conflict'], ['Syria', 34.8, 38.9, 'conflict'],
    ['Yemen', 15.35, 44.2, 'conflict'], ['North Korea', 39.5, 125.8, 'conflict'], ['Myanmar', 19.8, 96.2, 'conflict'],
    ['Poland', 52.1, 19.4, 'control'], ['Egypt', 30.0, 31.2, 'control'], ['Japan', 35.7, 139.7, 'control'], ['Germany', 51.1, 10.4, 'control']
  ];
  const rows: typeof adsbAuditCache.rows = [];
  for (const [zone, lat, lon, kind] of zones) {
    const data = await json<any>(`https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/250`, undefined, 5000);
    rows.push({ zone, lat, lon, kind, count: data ? Number(data.total ?? data.ac?.length ?? 0) : null });
    await new Promise(resolve => setTimeout(resolve, 1200));
  }
  if (rows.some(r => r.count != null)) { adsbAuditCache.at = Date.now(); adsbAuditCache.rows = rows; return rows; }
  return adsbAuditCache.rows.length ? adsbAuditCache.rows : rows;
}

// Shared global air-traffic snapshot — used by both the /api/sky layer and the airborne-now card.
const skyCache: { at: number; positions: Array<{ lat: number; lon: number; alt: number }> } = { at: 0, positions: [] };
export async function getGlobalAircraft() {
  if (Date.now() - skyCache.at < 60000 && skyCache.positions.length) return skyCache.positions;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch('https://opensky-network.org/api/states/all', { signal: controller.signal, cache: 'no-store' } as any);
    clearTimeout(timer);
    if (!res.ok) return skyCache.positions;
    const data = await res.json();
    const positions = (data.states ?? [])
      .filter((row: any[]) => Number.isFinite(row?.[5]) && Number.isFinite(row?.[6]) && row?.[8] !== true)
      .map((row: any[]) => ({ lat: row[6], lon: row[5], alt: row[7] ?? row[13] ?? 0 }));
    if (positions.length > 500) { skyCache.at = Date.now(); skyCache.positions = positions; }
  } catch { /* keep stale */ }
  return skyCache.positions;
}

export async function getInvestigations(): Promise<Investigation[]> {
  const ukraineCities = '50.45,49.99,48.46,46.48,49.84';
  const ukraineLons = '30.52,36.23,35.04,30.72,24.03';
  const currentYear = new Date().getFullYear();
  const [quake, allQuakes, hdx, ukraineNews, googleNewsXml, ukraineWeather, fts, unhcr, eonet, sudanNewsXml, sudanWeather, sudanFts, sudanUnhcr, sudanHdx, ukraineAirspace, polandAirspace, romaniaAirspace, germanyAirspace, volcanoXml, myanmarNewsXml, haitiNewsXml, drcNewsXml, yemenNewsXml, myanmarUnhcr, haitiUnhcr, drcUnhcr, yemenUnhcr, upcomingLaunches, kpIndexRaw, plasmaRaw, xrayRaw, cityAir, gdacsBoardXml, invBuoys, invTides, invDarts, invRivers] = await Promise.all([
    json<any>('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson'),
    json<any>('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_week.geojson'),
    json<any>('https://data.humdata.org/api/3/action/package_search?q=ukraine&rows=12'),
    json<any>('https://api.gdeltproject.org/api/v2/doc/doc?query=ukraine%20conflict&mode=ArtList&maxrecords=30&format=json&timespan=24h', undefined, 1800),
    text('https://news.google.com/rss/search?q=Ukraine%20conflict%20when%3A1d&hl=en-US&gl=US&ceid=US%3Aen'),
    json<any>(`https://api.open-meteo.com/v1/forecast?latitude=${ukraineCities}&longitude=${ukraineLons}&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&timezone=Europe%2FKyiv`),
    json<any>(`https://api.hpc.tools/v1/public/fts/flow?countryISO3=UKR&year=${currentYear}`),
    json<any>('https://api.unhcr.org/population/v1/population/?coo=UKR&limit=100'),
    json<any>('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=6'),
    text('https://news.google.com/rss/search?q=Sudan%20conflict%20when%3A1d&hl=en-US&gl=US&ceid=US%3Aen'),
    json<any>('https://api.open-meteo.com/v1/forecast?latitude=15.50,13.63,12.05,19.62,15.45&longitude=32.56,25.35,24.88,37.22,36.40&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&timezone=Africa%2FKhartoum'),
    json<any>(`https://api.hpc.tools/v1/public/fts/flow?countryISO3=SDN&year=${currentYear}`),
    json<any>('https://api.unhcr.org/population/v1/population/?coo=SUD&limit=100'),
    json<any>('https://data.humdata.org/api/3/action/package_search?q=sudan%20AND%20NOT%20%22South%20Sudan%22&rows=12'),
    json<any>('https://api.adsb.lol/v2/lat/49.2/lon/31.4/dist/250'),
    json<any>('https://api.adsb.lol/v2/lat/52.1/lon/19.4/dist/250'),
    json<any>('https://api.adsb.lol/v2/lat/45.9/lon/24.9/dist/250'),
    json<any>('https://api.adsb.lol/v2/lat/51.1/lon/10.4/dist/250'),
    text('https://volcano.si.edu/news/WeeklyVolcanoRSS.xml'),
    text('https://news.google.com/rss/search?q=Myanmar%20conflict%20when%3A1d&hl=en-US&gl=US&ceid=US%3Aen'),
    text('https://news.google.com/rss/search?q=Haiti%20crisis%20when%3A1d&hl=en-US&gl=US&ceid=US%3Aen'),
    text('https://news.google.com/rss/search?q=Congo%20conflict%20when%3A1d&hl=en-US&gl=US&ceid=US%3Aen'),
    text('https://news.google.com/rss/search?q=Yemen%20war%20when%3A1d&hl=en-US&gl=US&ceid=US%3Aen'),
    json<any>('https://api.unhcr.org/population/v1/population/?coo=MMR&limit=100'),
    json<any>('https://api.unhcr.org/population/v1/population/?coo=HTI&limit=100'),
    json<any>('https://api.unhcr.org/population/v1/population/?coo=COD&limit=100'),
    json<any>('https://api.unhcr.org/population/v1/population/?coo=YEM&limit=100'),
    upcomingLaunchesJson(),
    json<any>('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'),
    json<any[]>('https://services.swpc.noaa.gov/json/ace/swepam/ace_swepam_1h.json'),
    json<any[]>('https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json'),
    json<any>('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=28.6,31.5,39.9,19.07,30.04,6.52,19.43,34.05,51.5,35.68,-33.87,-33.92,-23.55,55.75,40.71,1.35&longitude=77.2,74.3,116.4,72.87,31.23,3.37,-99.13,-118.24,-0.12,139.69,151.2,18.42,-46.63,37.6,-74,103.8&current=pm2_5,us_aqi&timezone=auto'),
    text('https://www.gdacs.org/xml/rss.xml'),
    buoyObservations(),
    tideAnomalies()
  ,
    dartObservations(),
    riverNonBlocking()
  ]);
  const q = quake?.features?.[0];
  const evt = eonet?.events?.[0];
  const evtLat = evt?.geometry?.at(-1)?.coordinates?.[1] ?? 0;
  const evtLon = evt?.geometry?.at(-1)?.coordinates?.[0] ?? 0;
  const evtCategory = evt?.categories?.[0]?.title ?? 'natural event';
  const [quakeNewsXml, quakeWeather, eventNewsXml, eventWeather] = await Promise.all([
    q ? text(`https://news.google.com/rss/search?q=${encodeURIComponent(`${q.properties.place} earthquake when:2d`)}&hl=en-US&gl=US&ceid=US%3Aen`) : Promise.resolve(null),
    q ? json<any>(`https://api.open-meteo.com/v1/forecast?latitude=${q.geometry.coordinates[1]}&longitude=${q.geometry.coordinates[0]}&current=temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m&timezone=auto`) : Promise.resolve(null),
    evt ? text(`https://news.google.com/rss/search?q=${encodeURIComponent(`${evt.title} ${evtCategory} when:2d`)}&hl=en-US&gl=US&ceid=US%3Aen`) : Promise.resolve(null),
    evt ? json<any>(`https://api.open-meteo.com/v1/forecast?latitude=${evtLat}&longitude=${evtLon}&current=temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m&timezone=auto`) : Promise.resolve(null)
  ]);
  const quakeArticles = parseGoogleNews(quakeNewsXml);
  const eventArticles = parseGoogleNews(eventNewsXml);
  const eventDomains = new Set(eventArticles.map((article: any) => article.domain).filter(Boolean));
  const eventArticleTimes = eventArticles.map((article: any) => newsTime(article.seendate)).filter(Number.isFinite);
  const eventLatestCoverage = eventArticleTimes.length ? ago(Math.max(...eventArticleTimes)) : 'unknown';
  const currentEventWeather = eventWeather?.current;
  const quakeArticleTimes = quakeArticles.map((article: any) => newsTime(article.seendate)).filter(Number.isFinite);
  const quakeLatestCoverage = quakeArticleTimes.length ? ago(Math.max(...quakeArticleTimes)) : 'unknown';
  const regionalQuakes = q ? (allQuakes?.features ?? [])
    .map((feature: any) => ({
      feature,
      time: Number(feature.properties?.time ?? 0),
      distance: distanceKm(q.geometry.coordinates[1], q.geometry.coordinates[0], feature.geometry?.coordinates?.[1], feature.geometry?.coordinates?.[0])
    }))
    .filter((row: any) => Number.isFinite(row.distance) && row.distance <= 300) : [];
  const aftershocks = q ? regionalQuakes.filter((row: any) => row.time > q.properties.time && row.feature.id !== q.id) : [];
  const priorDayCount = q ? regionalQuakes.filter((row: any) => row.time < q.properties.time && q.properties.time - row.time < 86400000).length : 0;
  const largestAftershock = aftershocks.sort((a: any, b: any) => Number(b.feature.properties?.mag ?? 0) - Number(a.feature.properties?.mag ?? 0))[0];
  const hoursSinceQuake = q ? Math.max(1, (Date.now() - Number(q.properties.time)) / 3600000) : 1;
  const out: Investigation[] = [];
  const cityNames = ['Kyiv', 'Kharkiv', 'Dnipro', 'Odesa', 'Lviv'];
  const weatherRows = Array.isArray(ukraineWeather) ? ukraineWeather : ukraineWeather ? [ukraineWeather] : [];
  const cityWeather = weatherRows.map((row: any, i: number) => ({ city: cityNames[i] ?? `Point ${i + 1}`, current: row.current })).filter((row: any) => row.current);
  const gdeltArticles = ukraineNews?.articles ?? [];
  const googleArticles = parseGoogleNews(googleNewsXml);
  const articles = gdeltArticles.length ? gdeltArticles : googleArticles;
  const attentionSource = gdeltArticles.length ? 'GDELT' : googleArticles.length ? 'Google News RSS' : 'unavailable';
  const countries = new Set(articles.map((a: any) => a.sourcecountry).filter(Boolean));
  const languages = new Set(articles.map((a: any) => a.language).filter(Boolean));
  const domains = new Set(articles.map((a: any) => a.domain).filter(Boolean));
  const articleTimes = articles.map((article: any) => newsTime(article.seendate)).filter(Number.isFinite);
  const latestArticleTime = articleTimes.length ? Math.max(...articleTimes) : NaN;
  const latestCoverage = Number.isFinite(latestArticleTime) ? ago(latestArticleTime) : 'unknown';
  const lastHourCoverage = articleTimes.filter((time: number) => Date.now() - time < 1000 * 60 * 70).length;
  const military = articles.filter((a: any) => /strike|missile|drone|attack|front|war|air raid|defen[cs]e/i.test(a.title ?? '')).length;
  const diplomacy = articles.filter((a: any) => /peace|talks|ceasefire|aid|funding|minister|negotiat/i.test(a.title ?? '')).length;
  const ukraineStories = storyClusters(articles);
  const coldest = cityWeather.reduce((a: any, b: any) => !a || b.current.apparent_temperature < a.current.apparent_temperature ? b : a, null);
  const windiest = cityWeather.reduce((a: any, b: any) => !a || b.current.wind_speed_10m > a.current.wind_speed_10m ? b : a, null);
  const funding = fts?.data?.incoming?.fundingTotal ?? 0;
  const pledges = fts?.data?.incoming?.pledgeTotal ?? 0;
  const flowCount = fts?.data?.incoming?.flowCount ?? 0;
  const displacementRows = unhcr?.items ?? [];
  const latestDisplacement = displacementRows.reduce((a: any, b: any) => Number(b.year) > Number(a?.year ?? 0) ? b : a, displacementRows[0]);
  const priorDisplacement = latestDisplacement ? displacementRows.find((row: any) => Number(row.year) === Number(latestDisplacement.year) - 1) : null;
  const num = (value: any) => Number(value) || 0;
  const idpNow = num(latestDisplacement?.idps);
  const idpBefore = num(priorDisplacement?.idps);
  const refugeesNow = num(latestDisplacement?.refugees);
  const idpDelta = idpNow - idpBefore;
  const datasets = hdx?.result?.results ?? [];
  const datasetCount = hdx?.result?.count ?? datasets.length ?? 0;
  const freshDatasets = datasets.filter((d: any) => Date.now() - new Date(d.metadata_modified ?? 0).getTime() < 1000 * 60 * 60 * 24 * 30).length;
  const airspaceSamples = [
    { label: 'Ukraine-centered', data: ukraineAirspace },
    { label: 'Poland-centered', data: polandAirspace },
    { label: 'Romania-centered', data: romaniaAirspace },
    { label: 'Germany-centered', data: germanyAirspace }
  ].map(sample => ({ ...sample, count: sample.data ? Number(sample.data.total ?? sample.data.ac?.length ?? 0) : null }));
  const ukraineAircraft = airspaceSamples[0]?.count;
  const neighboringAircraft = airspaceSamples.slice(1).map(sample => sample.count).filter((count): count is number => count != null);
  const maxNeighboringAircraft = neighboringAircraft.length ? Math.max(...neighboringAircraft) : null;
  const airspaceContrast = ukraineAircraft != null && maxNeighboringAircraft != null && maxNeighboringAircraft > 0 ? maxNeighboringAircraft - ukraineAircraft : null;

  if (cityWeather.length || articles.length || funding) {
    const coldStress = coldest && coldest.current.apparent_temperature <= 0;
    const attentionBreadth = gdeltArticles.length ? countries.size : domains.size;
    const evidenceStrength = [cityWeather.length >= 4, articles.length >= 8, funding > 0, datasetCount > 100].filter(Boolean).length;
    out.unshift({
      id: 'ukraine-live-signal',
      title: ukraineAircraft != null && maxNeighboringAircraft != null && maxNeighboringAircraft - ukraineAircraft > 50 ? 'Ukraine: a silent sky that says everything' : 'Ukraine: cold cities, watched skies, and a war the world is funding',
      dek: 'The most eloquent data point is absence: civil aircraft simply do not cross Ukraine while neighbors\' skies are full. Around that silence, the live public record shows a country enduring cold, displacement and constant global attention — measured here, right now, across eight independent sources.',
      mediaImage: worldviewSnapshot(49.2, 31.4, 10, 22),
      mediaAlt: 'NASA MODIS latest available true-color satellite swath over Ukraine and surrounding regions',
      status: evidenceStrength >= 3 ? 'developing' : 'uncertain',
      location: { lat: 49.2, lon: 31.4, label: 'Ukraine, country-level synthesis' },
      updatedAt: now(),
      confidence: 42 + evidenceStrength * 11,
      metrics: [
        { label: 'Coldest feels-like', value: coldest ? `${Math.round(coldest.current.apparent_temperature)}°C` : '—', delta: coldest ? coldest.city : '5-city grid' },
        { label: 'Attention breadth', value: articles.length ? (gdeltArticles.length ? `${attentionBreadth} countries` : `${domains.size} outlets`) : 'unavailable', delta: articles.length ? `${articles.length} ${attentionSource} items / 24h · latest ${latestCoverage}` : 'attention sources unavailable' },
        { label: 'Narrative independence', value: articles.length ? `${ukraineStories.independent} story clusters` : 'unavailable', delta: articles.length ? `${ukraineStories.repeated} duplicate/repeated items` : 'headline clustering unavailable' },
        { label: 'Attention mix', value: articles.length ? `${military} conflict` : 'unavailable', delta: articles.length ? `${diplomacy} diplomacy · rough title analysis` : 'headline mix unavailable' },
        { label: 'Public aircraft contrast', value: ukraineAircraft != null ? `${ukraineAircraft} Ukraine-centered` : 'unavailable', delta: maxNeighboringAircraft != null ? `vs up to ${maxNeighboringAircraft} in neighboring 250 km samples` : 'comparison feed unavailable' },
        { label: 'Humanitarian funding', value: funding ? `$${(funding / 1e9).toFixed(2)}B` : '—', delta: `${flowCount} FTS flows in ${currentYear}` },
        { label: 'Displaced people', value: idpNow ? `${(idpNow / 1e6).toFixed(1)}M IDPs` : '—', delta: latestDisplacement ? `${(refugeesNow / 1e6).toFixed(1)}M refugees abroad · ${latestDisplacement.year}` : 'UNHCR' },
        { label: 'Public datasets', value: String(datasetCount), delta: `${freshDatasets} updated in sample / 30d` }
      ],
      evidence: [
        { kind: 'observed', text: 'NASA MODIS true-color imagery supplies the latest available daylight satellite-swath context for Ukraine. Cloud, snow and orbital gaps mean it is not continuous surveillance and cannot verify military activity or local damage.', source: 'https://worldview.earthdata.nasa.gov/' },
        { kind: 'observed', text: `Across a five-city Open-Meteo grid, ${coldest?.city ?? 'the coldest sampled city'} currently feels like ${coldest ? Math.round(coldest.current.apparent_temperature) : '—'}°C; ${windiest?.city ?? 'the windiest sampled city'} has ${windiest ? Math.round(windiest.current.wind_speed_10m) : '—'} km/h winds. This is current weather, not a damage report.` },
        { kind: 'observed', text: articles.length ? `${articles.length} recent Ukraine-related items came from ${domains.size} outlets/domains${gdeltArticles.length ? ` in ${countries.size} source countries and ${languages.size} languages` : ''} via ${attentionSource}. Rough title analysis: ${military} conflict-related and ${diplomacy} diplomacy/aid-related mentions; ${lastHourCoverage} items appear within roughly the latest hour.` : 'Both attention samples were unavailable at retrieval time, so no claim is made about current article volume.', source: gdeltArticles.length ? 'https://www.gdeltproject.org/' : 'https://news.google.com/' },
        { kind: 'observed', text: ukraineAircraft != null ? `Public ADS-B aggregation returned ${ukraineAircraft} aircraft transponders within a 250 km sample centered on Ukraine, compared with ${airspaceSamples.slice(1).filter(sample => sample.count != null).map(sample => `${sample.count} in the ${sample.label.toLowerCase()} sample`).join(', ') || 'no available neighboring comparisons'}. These are coarse aggregate counts only; they do not identify aircraft, military activity, routing or precise positions.` : 'Public ADS-B aggregation was unavailable for the Ukraine-centered sample, so no airspace contrast is claimed.', source: 'https://api.adsb.lol/' },
        { kind: 'interpretation', text: airspaceContrast != null ? `A ${airspaceContrast}-aircraft gap between the Ukraine-centered sample and the busiest neighboring comparison is consistent with restricted or avoided civil airspace, but crowdsourced receiver coverage, overlapping circles, non-transponding aircraft and time-of-day effects mean it is corroborating context rather than proof of risk or operations.` : 'The aircraft comparison cannot support an inference because one or more ADS-B samples were unavailable.', source: 'https://api.adsb.lol/' },
        { kind: 'interpretation', text: articles.length ? `Headline clustering separates the attention sample into about ${ukraineStories.independent} distinct story clusters; ${ukraineStories.repeated} items look like repetition or wire-copy amplification. The largest cluster has ${ukraineStories.largest.length} items, so breadth should not be mistaken for independent corroboration.` : 'Narrative independence cannot be estimated because the attention sample is unavailable.' },
        { kind: 'verified', text: `OCHA FTS reports $${(funding / 1e9).toFixed(2)}B in ${currentYear} incoming humanitarian funding for Ukraine across ${flowCount} flows, plus $${(pledges / 1e6).toFixed(0)}M in pledges.`, source: 'https://fts.unocha.org/' },
        { kind: 'verified', text: latestDisplacement ? `UNHCR population statistics for origin-country Ukraine list ${idpNow.toLocaleString()} internally displaced people and ${refugeesNow.toLocaleString()} refugees abroad in ${latestDisplacement.year}; IDPs are ${idpDelta >= 0 ? 'up' : 'down'} ${Math.abs(idpDelta).toLocaleString()} versus ${Number(latestDisplacement.year) - 1}. These are stock estimates and can reflect methodological revisions, not just movement.` : 'UNHCR displacement data was unavailable at retrieval time.', source: 'https://www.unhcr.org/refugee-statistics/' },
        { kind: 'verified', text: `HDX indexes ${datasetCount} Ukraine-related datasets; ${freshDatasets} in the sampled first page were modified within the last 30 days. Dataset availability is not the same as field verification.`, source: 'https://data.humdata.org/' },
        { kind: 'interpretation', text: coldStress ? 'Sub-zero feels-like conditions make heating, grid resilience, shelter and transport disruption especially consequential; however, these public feeds do not prove outages or localized harm.' : 'Current sampled weather does not indicate exceptional cold stress countrywide; attention and humanitarian data still matter independently.' },
        { kind: 'interpretation', text: articles.length ? (attentionBreadth >= 8 ? 'Broad international attention increases the chance that major developments are independently corroborated, but volume also creates repetition and noise. Source diversity is stronger evidence than raw article count.' : 'Limited international attention makes corroboration weaker; absence of coverage should not be read as absence of events.') : 'Because the attention sample is unavailable, the investigation relies more heavily on direct weather, funding and dataset observations.' },
        { kind: 'interpretation', text: articles.length && idpNow ? `The scale of displacement (${(idpNow / 1e6).toFixed(1)}M IDPs) is structural regardless of whether today’s ${articles.length}-article attention sample is large or small. News volume measures attention cycles, not humanitarian magnitude.` : 'Humanitarian magnitude cannot be inferred from news volume; displacement statistics and current attention measure different things.' },
        { kind: 'question', text: 'What independent, appropriately aggregated evidence about power availability, heating access, displacement and civilian harm would corroborate or contradict the apparent level of stress?' },
        { kind: 'question', text: 'Which stories are being repeated across outlets, and which are independently observed? Elsewhere does not treat republished narratives as separate evidence.' }
      ],
      visuals: airspaceSamples.filter((sample): sample is typeof sample & { count: number } => sample.count != null).map(sample => ({
        label: sample.label.replace('-centered', ''), value: sample.count, display: `${sample.count} aircraft`, highlight: sample.label.startsWith('Ukraine')
      })),
      visualTitle: 'Live public aircraft comparison',
      visualCaption: 'coarse 250 km aggregate samples',
      pulses: attentionCadence(articles),
      pulseTitle: '24h attention cadence',
      pulseCaption: `${attentionSource} sample counts per 2h, oldest → latest; capped samples show shape, not total volume`,
      sources: [
        { label: 'Open-Meteo current weather', url: 'https://open-meteo.com/' },
        { label: `${attentionSource} 24h Ukraine attention sample`, url: gdeltArticles.length ? 'https://www.gdeltproject.org/' : 'https://news.google.com/' },
        { label: 'NASA Worldview MODIS satellite imagery', url: 'https://worldview.earthdata.nasa.gov/' },
        { label: 'adsb.lol open ADS-B aggregation', url: 'https://api.adsb.lol/' },
        { label: 'OCHA Financial Tracking Service', url: 'https://fts.unocha.org/' },
        { label: 'Humanitarian Data Exchange', url: 'https://data.humdata.org/' },
        { label: 'UNHCR Refugee Data Finder', url: 'https://www.unhcr.org/refugee-statistics/' }
      ]
    });
  }

  const sudanCities = ['Khartoum', 'El Fasher', 'Nyala', 'Port Sudan', 'Kassala'];
  const sudanRows = Array.isArray(sudanWeather) ? sudanWeather : sudanWeather ? [sudanWeather] : [];
  const sudanCityWeather = sudanRows.map((row: any, i: number) => ({ city: sudanCities[i] ?? `Point ${i + 1}`, current: row.current })).filter((row: any) => row.current);
  const sudanArticles = parseGoogleNews(sudanNewsXml).filter((article: any) => {
    const title = article.title ?? '';
    return /sudan/i.test(title) && !/south sudan/i.test(title) && /war|conflict|rsf|army|saf|attack|strike|violence|aid|humanitarian|ceasefire|peace|dialogue|mediation|diplomat|security council|chemical weapons|troops|arms|displace|hunger|famine|refugee/i.test(title);
  });
  const sudanDomains = new Set(sudanArticles.map((a: any) => a.domain).filter(Boolean));
  const sudanArticleTimes = sudanArticles.map((article: any) => newsTime(article.seendate)).filter(Number.isFinite);
  const sudanLatestCoverage = sudanArticleTimes.length ? ago(Math.max(...sudanArticleTimes)) : 'unknown';
  const sudanMilitary = sudanArticles.filter((a: any) => /strike|missile|drone|attack|front|war|violence|rsf|army|defen[cs]e/i.test(a.title ?? '')).length;
  const sudanDiplomacy = sudanArticles.filter((a: any) => /peace|talks|ceasefire|aid|funding|minister|negotiat|humanitarian/i.test(a.title ?? '')).length;
  const sudanStories = storyClusters(sudanArticles);
  const hottestSudan = sudanCityWeather.reduce((a: any, b: any) => !a || b.current.apparent_temperature > a.current.apparent_temperature ? b : a, null);
  const windiestSudan = sudanCityWeather.reduce((a: any, b: any) => !a || b.current.wind_speed_10m > a.current.wind_speed_10m ? b : a, null);
  const sudanFunding = sudanFts?.data?.incoming?.fundingTotal ?? 0;
  const sudanFlowCount = sudanFts?.data?.incoming?.flowCount ?? 0;
  const sudanDisplacementRows = sudanUnhcr?.items ?? [];
  const latestSudanDisplacement = sudanDisplacementRows.reduce((a: any, b: any) => Number(b.year) > Number(a?.year ?? 0) ? b : a, sudanDisplacementRows[0]);
  const priorSudanDisplacement = latestSudanDisplacement ? sudanDisplacementRows.find((row: any) => Number(row.year) === Number(latestSudanDisplacement.year) - 1) : null;
  const sudanIdps = num(latestSudanDisplacement?.idps);
  const sudanPriorIdps = num(priorSudanDisplacement?.idps);
  const sudanRefugees = num(latestSudanDisplacement?.refugees);
  const sudanIdpDelta = sudanIdps - sudanPriorIdps;
  const sudanDatasets = sudanHdx?.result?.results ?? [];
  const sudanDatasetCount = sudanHdx?.result?.count ?? sudanDatasets.length ?? 0;
  const sudanFreshDatasets = sudanDatasets.filter((d: any) => Date.now() - new Date(d.metadata_modified ?? 0).getTime() < 1000 * 60 * 60 * 24 * 30).length;
  const sudanFundingPerIdp = sudanFunding && sudanIdps ? sudanFunding / sudanIdps : 0;
  const comparableAttentionSamples = !gdeltArticles.length && articles.length > 0 && articles.length < 100 && sudanArticles.length > 0 && sudanArticles.length < 100;
  const ukraineAttentionPerMillion = comparableAttentionSamples && idpNow ? articles.length / (idpNow / 1e6) : NaN;
  const sudanAttentionPerMillion = sudanArticles.length && sudanIdps ? sudanArticles.length / (sudanIdps / 1e6) : NaN;
  const attentionContrast = Number.isFinite(ukraineAttentionPerMillion) && Number.isFinite(sudanAttentionPerMillion) && sudanAttentionPerMillion > 0 ? ukraineAttentionPerMillion / sudanAttentionPerMillion : NaN;
  const attentionVisuals = [
    { label: 'Ukraine', value: ukraineAttentionPerMillion },
    { label: 'Sudan', value: sudanAttentionPerMillion, highlight: true }
  ].filter(row => Number.isFinite(row.value)).map(row => ({ ...row, value: Number(row.value), display: `${Number(row.value).toFixed(1)} items` }));

  if (sudanCityWeather.length || sudanArticles.length || sudanFunding) {
    const evidenceStrength = [sudanCityWeather.length >= 4, sudanArticles.length >= 8, sudanFunding > 0, sudanIdps > 0, sudanDatasetCount > 100].filter(Boolean).length;
    out.push({
      id: 'sudan-attention-gap',
      title: 'Sudan: a vast displacement crisis moving through a thin attention window',
      dek: 'A non-tactical humanitarian signal comparing current heat and weather exposure, one-day global attention, funding flow and UNHCR displacement scale. It is designed to reveal attention gaps rather than track battlefield positions.',
      mediaImage: worldviewSnapshot(15.6, 30.4, 14, 20),
      mediaAlt: 'NASA MODIS latest available true-color satellite swath over Sudan and surrounding regions',
      status: evidenceStrength >= 4 ? 'developing' : 'uncertain',
      location: { lat: 15.6, lon: 30.4, label: 'Sudan, country-level synthesis' },
      updatedAt: now(),
      confidence: 44 + evidenceStrength * 9,
      metrics: [
        { label: 'Hottest feels-like', value: hottestSudan ? `${Math.round(hottestSudan.current.apparent_temperature)}°C` : '—', delta: hottestSudan ? hottestSudan.city : '5-city grid' },
        { label: 'Attention breadth', value: sudanArticles.length ? `${sudanDomains.size} outlets` : 'unavailable', delta: sudanArticles.length ? `${sudanArticles.length} Google News items / 24h · latest ${sudanLatestCoverage}` : 'attention unavailable' },
        { label: 'Narrative independence', value: sudanArticles.length ? `${sudanStories.independent} story clusters` : 'unavailable', delta: sudanArticles.length ? `${sudanStories.repeated} duplicate/repeated items` : 'headline clustering unavailable' },
        { label: 'Attention mix', value: sudanArticles.length ? `${sudanMilitary} conflict` : 'unavailable', delta: sudanArticles.length ? `${sudanDiplomacy} diplomacy · rough title analysis` : 'headline mix unavailable' },
        { label: 'Humanitarian funding', value: sudanFunding ? `$${(sudanFunding / 1e9).toFixed(2)}B` : '—', delta: `${sudanFlowCount} FTS flows in ${currentYear}` },
        { label: 'Displaced people', value: sudanIdps ? `${(sudanIdps / 1e6).toFixed(1)}M IDPs` : '—', delta: latestSudanDisplacement ? `${(sudanRefugees / 1e6).toFixed(1)}M refugees abroad · ${latestSudanDisplacement.year}` : 'UNHCR' },
        { label: 'Funding per IDP', value: sudanFundingPerIdp ? `$${Math.round(sudanFundingPerIdp)}` : '—', delta: 'rough ratio, not allocation' },
        { label: 'Attention / million IDPs', value: Number.isFinite(sudanAttentionPerMillion) ? sudanAttentionPerMillion.toFixed(1) : '—', delta: Number.isFinite(ukraineAttentionPerMillion) ? `Ukraine sample ${ukraineAttentionPerMillion.toFixed(1)}` : 'comparison unavailable' }
      ],
      evidence: [
        { kind: 'observed', text: 'NASA MODIS true-color imagery supplies latest-available daylight satellite-swath context for Sudan. Cloud, dust and orbital gaps mean it is visual environmental context, not continuous monitoring or verification of local conditions.', source: 'https://worldview.earthdata.nasa.gov/' },
        { kind: 'observed', text: `Across the sampled Sudan grid, ${hottestSudan?.city ?? 'the hottest sampled city'} currently feels like ${hottestSudan ? Math.round(hottestSudan.current.apparent_temperature) : '—'}°C; ${windiestSudan?.city ?? 'the windiest sampled city'} has ${windiestSudan ? Math.round(windiestSudan.current.wind_speed_10m) : '—'} km/h winds. This is current environmental exposure, not a damage report.` },
        { kind: 'observed', text: sudanArticles.length ? `${sudanArticles.length} recent Sudan-conflict-related items came from ${sudanDomains.size} outlets/domains via Google News RSS. Rough title analysis: ${sudanMilitary} conflict-related and ${sudanDiplomacy} diplomacy/aid-related mentions; latest item is ${sudanLatestCoverage}.` : 'The Sudan attention sample was unavailable at retrieval time, so no claim is made about current article volume.', source: 'https://news.google.com/' },
        { kind: 'interpretation', text: sudanArticles.length ? `Headline clustering separates the Sudan sample into about ${sudanStories.independent} distinct story clusters; ${sudanStories.repeated} items look like repetition or wire-copy amplification. The largest cluster has ${sudanStories.largest.length} items, so outlet count is not the same as independent corroboration.` : 'Narrative independence cannot be estimated because the Sudan attention sample is unavailable.' },
        { kind: 'verified', text: `OCHA FTS reports $${(sudanFunding / 1e9).toFixed(2)}B in ${currentYear} incoming humanitarian funding for Sudan across ${sudanFlowCount} flows.`, source: 'https://fts.unocha.org/' },
        { kind: 'verified', text: latestSudanDisplacement ? `UNHCR population statistics for origin-country Sudan list ${sudanIdps.toLocaleString()} internally displaced people and ${sudanRefugees.toLocaleString()} refugees abroad in ${latestSudanDisplacement.year}; IDPs are ${sudanIdpDelta >= 0 ? 'up' : 'down'} ${Math.abs(sudanIdpDelta).toLocaleString()} versus ${Number(latestSudanDisplacement.year) - 1}. These are stock estimates and can reflect methodological revisions, not just movement.` : 'UNHCR displacement data was unavailable at retrieval time.', source: 'https://www.unhcr.org/refugee-statistics/' },
        { kind: 'verified', text: `HDX indexes ${sudanDatasetCount} Sudan-related datasets; ${sudanFreshDatasets} in the sampled first page were modified within the last 30 days. Dataset availability is not the same as field verification.`, source: 'https://data.humdata.org/' },
        { kind: 'interpretation', text: hottestSudan && hottestSudan.current.apparent_temperature >= 38 ? 'Extreme feels-like heat makes displacement, water access, shelter and transport more dangerous; these public feeds do not prove conditions in any specific camp or city.' : 'Current sampled heat is important context but not extreme across the whole grid; humanitarian exposure still depends on shelter, water and security conditions.' },
        { kind: 'interpretation', text: sudanArticles.length && sudanIdps ? `The central signal is asymmetry: ${(sudanIdps / 1e6).toFixed(1)}M IDPs are represented through a 24-hour sample of only ${sudanArticles.length} attention items${Number.isFinite(attentionContrast) ? `, about ${attentionContrast.toFixed(1)}× less attention per million IDPs than Ukraine in today’s samples` : ''}. That does not mean events are absent; it means the global public record may be thin relative to human scale.` : 'News volume and displacement measure different things, so a small attention sample cannot be treated as evidence of low humanitarian severity.' },
        { kind: 'interpretation', text: sudanFundingPerIdp ? `Dividing total FTS funding by IDPs gives roughly $${Math.round(sudanFundingPerIdp)} per displaced person, but this is only a scale comparison: FTS funding is not allocated exclusively or evenly to IDPs.` : 'Funding per displaced person cannot be calculated because one of the inputs is unavailable.' },
        { kind: 'question', text: 'Which local, appropriately aggregated sources could corroborate access to water, food, health care and safe movement without exposing vulnerable people or tactical positions?' },
        { kind: 'question', text: 'How much coverage is independent reporting versus repetition of the same wire copy or institutional statements?' }
      ],
      visuals: attentionVisuals.length > 1 ? attentionVisuals : undefined,
      visualTitle: 'Attention per million displaced people',
      visualCaption: '24h attention sample divided by UNHCR IDP stock estimates',
      pulses: attentionCadence(sudanArticles),
      pulseTitle: '24h attention cadence',
      pulseCaption: 'Google News sample counts per 2h, oldest → latest; capped samples show shape, not total volume',
      sources: [
        { label: 'NASA Worldview MODIS satellite imagery', url: 'https://worldview.earthdata.nasa.gov/' },
        { label: 'Open-Meteo current weather', url: 'https://open-meteo.com/' },
        { label: 'Google News RSS 24h Sudan attention sample', url: 'https://news.google.com/' },
        { label: 'OCHA Financial Tracking Service', url: 'https://fts.unocha.org/' },
        { label: 'Humanitarian Data Exchange', url: 'https://data.humdata.org/' },
        { label: 'UNHCR Refugee Data Finder', url: 'https://www.unhcr.org/refugee-statistics/' }
      ]
    });
  }

  if (q) {
    const [lon, lat, depth] = q.geometry.coordinates;
    const currentQuakeWeather = quakeWeather?.current;
    const quakeImagery = earthImagery(lat, lon);
    out.push({
      id: 'seismic-ripple',
      title: 'What follows a significant earthquake?',
      dek: 'An evidence-first reconstruction combining the mainshock, later seismic sequence, current environmental exposure, satellite context and attention gaps.',
      mediaImage: quakeImagery.url,
      mediaAlt: `${quakeImagery.altPrefix} around ${q.properties.place}`,
      status: 'uncertain',
      location: { lat, lon, label: q.properties.place },
      updatedAt: new Date(q.properties.time).toISOString(),
      confidence: 58,
      metrics: [
        { label: 'Magnitude', value: q.properties.mag?.toFixed(1) ?? '—', delta: `${Math.round(depth)} km deep` },
        { label: 'Later nearby events', value: String(aftershocks.length), delta: `within 300 km since mainshock` },
        { label: 'Largest later event', value: largestAftershock ? `M${Number(largestAftershock.feature.properties?.mag ?? 0).toFixed(1)}` : 'None in catalog', delta: largestAftershock ? ago(largestAftershock.time) : 'USGS all-week catalog' },
        { label: 'Prior day nearby', value: String(priorDayCount), delta: 'context, not a baseline model' },
        { label: 'Attention sample', value: String(quakeArticles.length), delta: quakeArticles.length ? `latest ${quakeLatestCoverage}` : 'Google News unavailable' },
        { label: 'Felt reports', value: String(q.properties.felt ?? 0), delta: 'USGS crowd reports' }
      ],
      evidence: [
        { kind: 'observed', text: `${quakeImagery.nearRealtime ? 'NOAA GOES GeoColor sector imagery provides near-real-time visual context for the broad region' : 'NASA MODIS imagery provides latest-available visual context for the broad region'}; clouds, timing and resolution mean it does not verify damage from this earthquake.`, source: quakeImagery.nearRealtime ? 'https://www.star.nesdis.noaa.gov/GOES/' : 'https://worldview.earthdata.nasa.gov/' },
        { kind: 'observed', text: `USGS recorded magnitude ${q.properties.mag?.toFixed(1)} at ${Math.round(depth)} km depth near ${q.properties.place}.`, source: q.properties.url },
        { kind: 'observed', text: `The USGS all-week catalog currently lists ${aftershocks.length} later earthquakes within 300 km of the mainshock, about ${(aftershocks.length / hoursSinceQuake).toFixed(1)}/hour since the event; ${priorDayCount} cataloged events occurred in the same broad region during the prior 24h. Catalog completeness varies by magnitude and network coverage.`, source: 'https://earthquake.usgs.gov/earthquakes/feed/' },
        largestAftershock ? { kind: 'observed', text: `The largest later nearby catalog event is magnitude ${Number(largestAftershock.feature.properties?.mag ?? 0).toFixed(1)}, ${ago(largestAftershock.time)}, roughly ${Math.round(largestAftershock.distance)} km from the mainshock.` } : { kind: 'verified', text: 'No larger later nearby event appears in the current USGS all-week catalog; absence in a short catalog window is not evidence that seismic risk has ended.' },
        currentQuakeWeather ? { kind: 'observed', text: `Current modeled conditions near the epicenter are ${Math.round(currentQuakeWeather.temperature_2m)}°C with ${Math.round(currentQuakeWeather.cloud_cover)}% cloud cover, ${Number(currentQuakeWeather.precipitation ?? 0).toFixed(1)} mm precipitation and ${Math.round(currentQuakeWeather.wind_speed_10m)} km/h winds. Weather can complicate exposure and response, but this does not verify impacts.`, source: 'https://open-meteo.com/' } : { kind: 'question', text: 'Current weather near the epicenter was unavailable, so environmental response conditions cannot be assessed.' },
        { kind: 'observed', text: quakeArticles.length ? `A two-day Google News sample returned ${quakeArticles.length} items related to this earthquake/place, latest ${quakeLatestCoverage}. This measures public attention, not the scale of damage or need.` : 'The two-day public attention sample was unavailable or empty, so no conclusion is drawn about media coverage.', source: 'https://news.google.com/' },
        { kind: 'interpretation', text: 'The later-event sequence is descriptive evidence of what has already been cataloged. It is not a forecast, and a quiet interval does not establish that risk has passed.' },
        { kind: 'interpretation', text: 'Humanitarian consequence cannot be inferred from magnitude alone; depth, exposure, building stock, weather, terrain, reporting lag and vulnerability matter.' },
        { kind: 'question', text: 'What independent evidence would show whether infrastructure, shelter, lifeline services or access are deteriorating?' }
      ],
      pulses: attentionCadence(quakeArticles, 48),
      pulseTitle: '48h attention cadence',
      pulseCaption: 'Google News sample counts per 4h, oldest → latest; sparse samples show shape, not total volume',
      sources: [
        { label: quakeImagery.sourceLabel, url: quakeImagery.nearRealtime ? 'https://www.star.nesdis.noaa.gov/GOES/' : 'https://worldview.earthdata.nasa.gov/' },
        { label: 'USGS significant earthquakes', url: 'https://earthquake.usgs.gov/' },
        { label: 'USGS all-week earthquake catalog', url: 'https://earthquake.usgs.gov/earthquakes/feed/' },
        { label: 'Google News earthquake attention sample', url: 'https://news.google.com/' },
        { label: 'Open-Meteo current weather', url: 'https://open-meteo.com/' },
        { label: 'Humanitarian Data Exchange', url: 'https://data.humdata.org/' }
      ]
    });
  }
  const investigationEventImagery = earthImagery(evtLat, evtLon);
  if (evt) out.push({
    id: 'event-attention-gap',
    title: 'Which natural events are being missed?',
    dek: 'A NASA event observation is compared with current environmental conditions and event-specific public attention to surface stories that may be under-covered.',
    status: 'uncertain',
    location: { lat: evtLat, lon: evtLon, label: evt.title },
    mediaImage: investigationEventImagery.url,
    mediaAlt: `${investigationEventImagery.altPrefix} around ${evt.title}`,
    updatedAt: evt.geometry?.at(-1)?.date ?? now(),
    confidence: 54,
    metrics: [
      { label: 'Open events', value: String(eonet?.events?.length ?? 0), delta: 'NASA EONET sample' },
      { label: 'Event attention', value: String(eventArticles.length), delta: eventArticles.length ? `latest ${eventLatestCoverage}` : 'Google News unavailable' },
      { label: 'Attention breadth', value: eventArticles.length ? `${eventDomains.size} outlets` : '—', delta: 'event-specific 48h sample' },
      { label: 'Precipitation', value: currentEventWeather ? `${Number(currentEventWeather.precipitation ?? 0).toFixed(1)} mm` : '—', delta: currentEventWeather ? `${Math.round(currentEventWeather.cloud_cover)}% cloud cover` : 'weather unavailable' },
      { label: 'Last geometry', value: evt.geometry?.at(-1)?.date ? ago(evt.geometry.at(-1).date) : '—', delta: evtCategory }
    ],
    evidence: [
      { kind: 'observed', text: `${investigationEventImagery.nearRealtime ? 'NOAA GOES GeoColor sector imagery supplies near-real-time visual context around the event' : 'NASA MODIS imagery supplies latest-available visual context around the event'}; clouds, orbital gaps and resolution mean it is corroborating context rather than proof of current conditions.`, source: investigationEventImagery.nearRealtime ? 'https://www.star.nesdis.noaa.gov/GOES/' : 'https://worldview.earthdata.nasa.gov/' },
      { kind: 'observed', text: `NASA EONET is tracking ${evt.title} as an open ${evtCategory.toLowerCase()} event; latest geometry is ${evt.geometry?.at(-1)?.date ? ago(evt.geometry.at(-1).date) : 'unknown'}.`, source: evt.link ?? 'https://eonet.gsfc.nasa.gov/' },
      currentEventWeather ? { kind: 'observed', text: `Current modeled conditions near the event are ${Math.round(currentEventWeather.temperature_2m)}°C with ${Number(currentEventWeather.precipitation ?? 0).toFixed(1)} mm precipitation, ${Math.round(currentEventWeather.cloud_cover)}% cloud cover and ${Math.round(currentEventWeather.wind_speed_10m)} km/h winds. This frames exposure and observing conditions but does not verify impacts.`, source: 'https://open-meteo.com/' } : { kind: 'question', text: 'Current weather near the event was unavailable, so environmental exposure cannot be assessed.' },
      { kind: 'observed', text: eventArticles.length ? `An event-specific two-day Google News sample returned ${eventArticles.length} items across ${eventDomains.size} outlets/domains, latest ${eventLatestCoverage}. The sample measures attention rather than severity or human consequence.` : 'The event-specific two-day public attention sample was unavailable or empty, so no conclusion is drawn about media coverage.', source: 'https://news.google.com/' },
      { kind: 'interpretation', text: 'Low media attention does not imply low consequence; it creates a research question worth investigating. Likewise, high attention does not itself verify conditions on the ground.' },
      { kind: 'question', text: 'Can satellite imagery, weather observations, local agencies or humanitarian reports corroborate change on the ground without overstating what the public record proves?' }
    ],
    pulses: attentionCadence(eventArticles, 48),
    pulseTitle: '48h attention cadence',
    pulseCaption: 'Google News sample counts per 4h, oldest → latest; sparse samples show shape, not total volume',
    sources: [
      { label: investigationEventImagery.sourceLabel, url: investigationEventImagery.nearRealtime ? 'https://www.star.nesdis.noaa.gov/GOES/' : 'https://worldview.earthdata.nasa.gov/' },
      { label: 'NASA EONET', url: 'https://eonet.gsfc.nasa.gov/' },
      { label: 'Google News event attention sample', url: 'https://news.google.com/' },
      { label: 'Open-Meteo current weather', url: 'https://open-meteo.com/' }
    ]
  });

  // --- Volcano unrest: what is erupting right now, cross-linked with live cameras ---
  const normName = (value: string) => value.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
  const volcanoItems = volcanoXml ? [...volcanoXml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(match => {
    const block = match[1];
    const title = xmlValue(block, 'title');
    const parsed = title.match(/^(.*?)\s*\((.*?)\)\s*-\s*Report for .*?\s*-\s*(.*)$/);
    const point = xmlValue(block, 'georss:point').trim().split(/\s+/).map(Number);
    return {
      name: parsed?.[1]?.trim() ?? title,
      country: parsed?.[2]?.trim() ?? 'Unknown',
      status: parsed?.[3]?.trim() ?? 'Activity',
      lat: point[0], lon: point[1],
      link: xmlValue(block, 'link'),
      description: xmlValue(block, 'description').replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260)
    };
  }).filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lon)) : [];
  const volcanoWithCameras = volcanoItems.map(item => {
    const key = normName(item.name).split(' ')[0];
    const camera = key.length > 3 ? publicCameras.find(cam => normName(`${cam.title} ${cam.place}`).includes(key)) : undefined;
    return { ...item, camera };
  });
  const newVolcanoActivity = volcanoItems.filter(item => /new/i.test(item.status));
  const eruptingNow = volcanoItems.filter(item => /eruptive/i.test(item.status));
  const volcanoCountries = new Set(volcanoItems.map(item => item.country));
  const cameraLinked = volcanoWithCameras.filter(item => item.camera);
  const volcanoVisuals = [
    { label: 'New eruptive activity', value: newVolcanoActivity.filter(item => /eruptive/i.test(item.status)).length },
    { label: 'New unrest', value: newVolcanoActivity.filter(item => /unrest/i.test(item.status)).length },
    { label: 'Continuing eruptions', value: volcanoItems.filter(item => /continuing eruptive/i.test(item.status)).length },
    { label: 'Continuing unrest', value: volcanoItems.filter(item => /continuing unrest/i.test(item.status)).length }
  ].filter(row => row.value > 0).map(row => ({ ...row, display: `${row.value} volcanoes`, highlight: /new eruptive/i.test(row.label) }));

  if (volcanoItems.length >= 5) {
    const notable = volcanoWithCameras.filter(item => /new eruptive/i.test(item.status)).slice(0, 3);
    out.push({
      id: 'volcano-unrest-live',
      title: `${volcanoItems.length} volcanoes are actively erupting or stirring right now`,
      dek: 'The Smithsonian/USGS Weekly Volcanic Activity Report is a real-time-adjacent global consensus feed most people never see. Elsewhere cross-links it with live public volcano cameras so eruptions are not just text on a list.',
      status: 'developing',
      location: { lat: volcanoItems[0].lat, lon: volcanoItems[0].lon, label: `${volcanoItems[0].name}, ${volcanoItems[0].country}` },
      updatedAt: now(),
      confidence: 88,
      metrics: [
        { label: 'Active this week', value: String(volcanoItems.length), delta: `across ${volcanoCountries.size} countries` },
        { label: 'New eruptive activity', value: String(newVolcanoActivity.filter(item => /eruptive/i.test(item.status)).length), delta: 'started or escalated this week' },
        { label: 'Continuing eruptions', value: String(eruptingNow.filter(item => /continuing/i.test(item.status)).length), delta: 'in progress right now' },
        { label: 'Live camera links', value: String(cameraLinked.length), delta: cameraLinked.length ? cameraLinked.map(item => item.name).slice(0, 3).join(', ') : 'no direct camera match' }
      ],
      evidence: [
        { kind: 'observed', text: `The Smithsonian/USGS Weekly Volcanic Activity Report currently lists ${volcanoItems.length} volcanoes with new or continuing activity across ${volcanoCountries.size} countries. This is the authoritative global consensus feed, synthesized weekly by observatories.`, source: 'https://volcano.si.edu/news/weeklyvolcano.cfm' },
        ...(notable.length ? notable.map(item => ({ kind: 'observed' as const, text: `${item.name} (${item.country}) — ${item.status.toLowerCase()}. ${item.description || 'Details in the weekly report.'}`, source: item.link || 'https://volcano.si.edu/' })) : [{ kind: 'observed' as const, text: volcanoItems[0].description ? `${volcanoItems[0].name}: ${volcanoItems[0].description}` : 'No new eruptive activity escalated this week; activity is continuing at background erupting volcanoes.' }]),
        { kind: 'verified', text: cameraLinked.length ? `${cameraLinked.length} of these volcanoes have live public cameras in the Elsewhere registry: ${cameraLinked.map(item => `${item.name} (${item.camera?.sourceName ?? 'public camera'})`).join(', ')}. Watching a camera frame is direct visual evidence of what is visible — though a quiet frame never proves a volcano is quiet.` : 'None of the currently active volcanoes matched a live camera in the Elsewhere registry; most erupting volcanoes on Earth have no public live look-in at all.', source: 'https://volcano.si.edu/' },
        { kind: 'interpretation', text: 'Volcanic unrest is the norm, not the exception: at any given moment dozens of volcanoes are erupting. What is rare is not eruption but attention — most of these events will never appear in any news feed because they happen far from cities and cameras.' },
        { kind: 'interpretation', text: 'New unrest is not a prediction of eruption. Observatories report seismicity, gas and deformation changes; most unrest episodes never escalate, and escalation timescales range from hours to years.' },
        { kind: 'question', text: 'Which of these volcanoes have populations or flight paths in their hazard footprint — and which are being watched only by satellites because nobody lives close enough to care?' }
      ],
      visuals: volcanoVisuals.length ? volcanoVisuals : undefined,
      visualTitle: 'Global volcanic activity right now',
      visualCaption: 'Smithsonian/USGS weekly consensus feed',
      liveLinks: [
        { label: 'Watch Etna live', discoveryId: 'etna-live-volcano' },
        { label: 'Watch Kīlauea live', discoveryId: 'camera-kilauea-crater' },
        { label: 'Watch Iceland live', discoveryId: 'camera-iceland-volcano-watch' }
      ],
      sources: [
        { label: 'Smithsonian/USGS Weekly Volcanic Activity Report', url: 'https://volcano.si.edu/news/weeklyvolcano.cfm' },
        { label: 'Elsewhere live volcano cameras', url: 'https://volcano.si.edu/' }
      ]
    });
  }

  // --- Crisis attention index: who gets attention per million displaced? ---
  const latestIdps = (rows: any) => {
    const items = rows?.items ?? [];
    const latest = items.reduce((a: any, b: any) => Number(b.year) > Number(a?.year ?? 0) ? b : a, items[0]);
    return num(latest?.idps);
  };
  const crisisRows = [
    { label: 'Ukraine', articles, idps: idpNow, lat: 49.2, lon: 31.4 },
    { label: 'Sudan', articles: sudanArticles, idps: sudanIdps, lat: 15.6, lon: 30.4 },
    { label: 'Myanmar', articles: parseGoogleNews(myanmarNewsXml), idps: latestIdps(myanmarUnhcr), lat: 19.7, lon: 96.2 },
    { label: 'Haiti', articles: parseGoogleNews(haitiNewsXml), idps: latestIdps(haitiUnhcr), lat: 18.97, lon: -72.3 },
    { label: 'DR Congo', articles: parseGoogleNews(drcNewsXml), idps: latestIdps(drcUnhcr), lat: -2.9, lon: 23.7 },
    { label: 'Yemen', articles: parseGoogleNews(yemenNewsXml), idps: latestIdps(yemenUnhcr), lat: 15.5, lon: 47.6 }
  ].map(row => ({ ...row, attention: row.articles.length, perMillion: row.idps ? row.articles.length / (row.idps / 1e6) : NaN }));
  const rankedCrises = crisisRows.filter(row => Number.isFinite(row.perMillion)).sort((a, b) => b.perMillion - a.perMillion);
  const mostWatched = rankedCrises[0];
  const leastWatched = rankedCrises[rankedCrises.length - 1];
  const neglectRatio = mostWatched && leastWatched ? (leastWatched.perMillion > 0 ? mostWatched.perMillion / leastWatched.perMillion : (mostWatched.perMillion > 0 ? Infinity : NaN)) : NaN;

  if (rankedCrises.length >= 3) {
    out.push({
      id: 'crisis-attention-index',
      title: 'The attention gap: which crises the world is actually watching',
      dek: `Six simultaneous crises, one measurement: how much coverage does each displaced person get? ${neglectRatio === Infinity ? `Today ${leastWatched?.label ?? 'one crisis'} — with ${leastWatched?.idps ? (leastWatched.idps / 1e6).toFixed(1) + ' million displaced people' : 'millions displaced'} — registered essentially zero conflict coverage in the 24-hour sample while ${mostWatched?.label ?? 'another'} dominated attention` : `Today ${mostWatched?.label ?? 'one crisis'} receives roughly ${Number.isFinite(neglectRatio) ? neglectRatio.toFixed(0) : '—'}× more attention per million displaced people than ${leastWatched?.label ?? 'another'}`} — not because it is bigger, but because attention follows its own logic.`,
      status: 'developing',
      location: { lat: leastWatched?.lat ?? 15, lon: leastWatched?.lon ?? 30, label: `${leastWatched?.label ?? 'Least-watched crisis'} — least attention per displaced person` },
      updatedAt: now(),
      confidence: 71,
      metrics: [
        { label: 'Most watched', value: mostWatched?.label ?? '—', delta: `${mostWatched?.perMillion.toFixed(1) ?? '—'} items / million IDPs` },
        { label: 'Least watched', value: leastWatched?.label ?? '—', delta: `${leastWatched?.perMillion.toFixed(1) ?? '—'} items / million IDPs` },
        { label: 'Neglect ratio', value: neglectRatio === Infinity ? 'off the scale' : Number.isFinite(neglectRatio) ? `${neglectRatio.toFixed(0)}×` : '—', delta: 'most vs least attention per displaced' },
        { label: 'Crises compared', value: String(rankedCrises.length), delta: 'same method, same hour' }
      ],
      evidence: [
        { kind: 'observed', text: `In the same hour, 24-hour Google News samples were taken for six crises using identical queries and divided by UNHCR internally-displaced stock estimates. Results span from ${mostWatched?.perMillion.toFixed(1) ?? '—'} attention items per million displaced in ${mostWatched?.label ?? '—'} down to ${leastWatched?.perMillion.toFixed(1) ?? '—'} in ${leastWatched?.label ?? '—'}.`, source: 'https://news.google.com/' },
        ...rankedCrises.slice(0, 4).map(row => ({ kind: 'observed' as const, text: `${row.label}: ${row.attention} attention items in the 24h sample, ${row.idps ? (row.idps / 1e6).toFixed(1) + 'M' : 'unknown'} IDPs → ${row.perMillion.toFixed(1)} items per million displaced.`, source: 'https://www.unhcr.org/refugee-statistics/' })),
        { kind: 'interpretation', text: 'Attention is not proportional to human scale. It correlates instead with language, wire-service infrastructure, geopolitical interest, media-market size and novelty. A crisis can be enormous and nearly invisible at the same time.' },
        { kind: 'interpretation', text: 'This index compares English-edition Google News samples, which systematically under-count coverage in non-English media. Samples are capped and measure the public record, not reality. Displacement stocks are annual estimates, so treat exact ratios as approximate — the order-of-magnitude gaps are the signal.' },
        { kind: 'question', text: 'What would humanitarian funding look like if it followed displacement rather than attention? FTS data suggests it already partially does — attention is not the only lever that moves money.' },
        { kind: 'question', text: 'Which crises are invisible even in their own languages? This English-edition sample cannot answer that — it is itself evidence of the attention structure it measures.' }
      ],
      visuals: rankedCrises.map(row => ({ label: row.label, value: row.perMillion, display: `${row.perMillion.toFixed(1)}/M`, highlight: row.label === leastWatched?.label })),
      visualTitle: 'Attention items per million displaced people',
      visualCaption: 'identical 24h Google News samples ÷ UNHCR IDP estimates',
      sources: [
        { label: 'Google News RSS attention samples', url: 'https://news.google.com/' },
        { label: 'UNHCR Refugee Data Finder', url: 'https://www.unhcr.org/refugee-statistics/' }
      ]
    });
  }

  // --- Seismic pulse: the earth's week in energy ---
  const weekQuakes = (allQuakes?.features ?? []).filter((feature: any) => Number(feature.properties?.mag ?? 0) >= 4.5 && Number.isFinite(feature.geometry?.coordinates?.[0]));
  if (weekQuakes.length >= 20) {
    const energy = (mag: number) => Math.pow(10, 1.5 * mag);
    const totalEnergy = weekQuakes.reduce((sum: number, feature: any) => sum + energy(feature.properties.mag), 0);
    const sortedByEnergy = [...weekQuakes].sort((a: any, b: any) => b.properties.mag - a.properties.mag);
    const largest = sortedByEnergy[0];
    const top3Share = sortedByEnergy.slice(0, 3).reduce((sum: number, feature: any) => sum + energy(feature.properties.mag), 0) / totalEnergy * 100;
    const deepest = [...weekQuakes].sort((a: any, b: any) => Number(b.geometry.coordinates[2] ?? 0) - Number(a.geometry.coordinates[2] ?? 0))[0];
    const bins = Array(12).fill(0);
    const weekMs = 7 * 86400000;
    for (const feature of weekQuakes) {
      const ageMs = Date.now() - Number(feature.properties.time);
      const bin = Math.min(11, Math.floor((weekMs - ageMs) / (weekMs / 12)));
      if (bin >= 0) bins[bin] += 1;
    }
    const nearLargest = weekQuakes.filter((feature: any) => feature.id !== largest.id && distanceKm(largest.geometry.coordinates[1], largest.geometry.coordinates[0], feature.geometry.coordinates[1], feature.geometry.coordinates[0]) <= 300);
    const [qLon, qLat] = largest.geometry.coordinates;
    out.push({
      id: 'seismic-pulse-week',
      title: `The earth rang ${weekQuakes.length} times this week — ${top3Share.toFixed(0)}% of the energy came from just 3 events`,
      dek: 'A planetary audit of the complete USGS earthquake catalog: not just the biggest event, but where the week\'s seismic energy actually concentrated, how deep it happened, and whether the planet is quiet or restless right now.',
      status: 'developing',
      location: { lat: qLat, lon: qLon, label: largest.properties.place },
      mediaImage: worldviewSnapshot(qLat, qLon, 9, 18),
      mediaAlt: `NASA MODIS latest available imagery near ${largest.properties.place}`,
      updatedAt: now(),
      confidence: 82,
      metrics: [
        { label: 'M4.5+ events', value: String(weekQuakes.length), delta: 'complete USGS catalog, 7 days' },
        { label: 'Largest', value: `M${largest.properties.mag.toFixed(1)}`, delta: largest.properties.place?.split(',').pop()?.trim() ?? 'global' },
        { label: 'Top-3 energy share', value: `${top3Share.toFixed(0)}%`, delta: 'of the week\'s seismic moment' },
        { label: 'Deepest', value: `${Math.round(Number(deepest.geometry.coordinates[2] ?? 0))} km`, delta: `M${deepest.properties.mag.toFixed(1)} ${deepest.properties.place?.split(',').pop()?.trim() ?? ''}` },
        { label: 'Near largest event', value: String(nearLargest.length), delta: 'within 300 km this week' }
      ],
      evidence: [
        { kind: 'observed', text: `The complete USGS catalog lists ${weekQuakes.length} earthquakes of magnitude 4.5 or greater in the past 7 days — not a sample, the full global record.`, source: 'https://earthquake.usgs.gov/earthquakes/feed/' },
        { kind: 'observed', text: `The largest was M${largest.properties.mag.toFixed(1)} near ${largest.properties.place}. Because seismic energy scales by about 32× per magnitude unit, the three largest events account for ${top3Share.toFixed(0)}% of the entire week's seismic moment release — the thousands of smaller quakes combined barely register energetically.`, source: largest.properties.url },
        { kind: 'observed', text: `The deepest major event this week was M${deepest.properties.mag.toFixed(1)} at ${Math.round(Number(deepest.geometry.coordinates[2] ?? 0))} km depth near ${deepest.properties.place}. Deep-focus earthquakes reveal slabs of oceanic crust still sinking into the mantle — they are direct evidence of plate tectonics in motion.`, source: 'https://earthquake.usgs.gov/' },
        { kind: 'observed', text: `${nearLargest.length} cataloged events this week occurred within 300 km of the largest shock${nearLargest.length > 8 ? ' — a clustered sequence rather than an isolated event' : nearLargest.length > 2 ? ' — moderate regional activity' : ' — it struck in relative isolation'}.`, source: 'https://earthquake.usgs.gov/earthquakes/feed/' },
        { kind: 'interpretation', text: 'Global seismicity never stops. The background rate is remarkably steady over years, so the interesting questions are spatial: whether energy is concentrating along one plate boundary, whether deep or shallow events dominate, and whether a large event was isolated or part of an active sequence.' },
        { kind: 'interpretation', text: 'Magnitude distribution follows a power law — small quakes vastly outnumber large ones, but energy concentrates in the few largest. That is why a single M7 can outweigh a thousand M4s, and why magnitude statistics mislead anyone counting only event counts.' },
        { kind: 'question', text: 'Is any plate boundary segment unusually quiet right now? Seismic gaps — locked segments that have not released energy — are where hazard accumulates, but catalogs cannot measure strain directly.' }
      ],
      pulses: [{ label: 'M4.5+ events per ~14h', values: bins, display: `${weekQuakes.length} total` }],
      pulseTitle: '7-day seismic cadence',
      pulseCaption: 'complete catalog binned oldest → latest',
      liveLinks: largest?.id ? [{ label: `See the largest event — M${largest.properties.mag.toFixed(1)} — on the living globe`, discoveryId: `quake-${largest.id}`, lat: largest.geometry?.coordinates?.[1], lon: largest.geometry?.coordinates?.[0], placeLabel: largest.properties?.place }] : undefined,
      sources: [
        { label: 'USGS all-week earthquake catalog', url: 'https://earthquake.usgs.gov/earthquakes/feed/' },
        { label: 'USGS significant earthquakes', url: 'https://earthquake.usgs.gov/' }
      ]
    });
  }


  // --- Orbital cadence: humanity's launch tempo ---
  const launches = upcomingLaunches?.results ?? [];
  if (launches.length >= 8) {
    const nowMs = Date.now();
    const in14d = launches.filter((l: any) => new Date(l.net).getTime() - nowMs < 14 * 86400000);
    const providers = new Map<string, number>();
    const pads = new Map<string, number>();
    const countries = new Map<string, number>();
    for (const l of in14d) {
      const provider = l.launch_service_provider?.name ?? 'Unknown';
      providers.set(provider, (providers.get(provider) ?? 0) + 1);
      const pad = l.pad?.location?.name ?? l.pad?.name ?? 'Unknown pad';
      pads.set(pad, (pads.get(pad) ?? 0) + 1);
      const country = l.pad?.country_code ?? '??';
      countries.set(country, (countries.get(country) ?? 0) + 1);
    }
    const next = [...launches].sort((a: any, b: any) => new Date(a.net).getTime() - new Date(b.net).getTime())[0];
    const topProvider = [...providers.entries()].sort((a, b) => b[1] - a[1])[0];
    const topPad = [...pads.entries()].sort((a, b) => b[1] - a[1])[0];
    const hoursToNext = next ? (new Date(next.net).getTime() - nowMs) / 3600000 : NaN;
    const cadenceDays = in14d.length ? 14 / in14d.length : NaN;
    const countryRows = [...countries.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value, display: `${value} launch${value === 1 ? '' : 'es'}`, highlight: value === Math.max(...countries.values()) }));
    out.push({
      id: 'orbital-cadence',
      title: `Humanity is throwing something into space every ${Number.isFinite(cadenceDays) ? cadenceDays.toFixed(1) : '—'} days right now`,
      dek: `${in14d.length} orbital launches are publicly scheduled for the next two weeks across ${countries.size} countries. Space access has quietly shifted from rare spectacle to industrial rhythm — most people simply never see the schedule.`,
      status: 'developing',
      location: { lat: Number(next?.pad?.latitude ?? 28.6), lon: Number(next?.pad?.longitude ?? -80.6), label: next?.pad?.location?.name ?? 'Next launch complex' },
      updatedAt: now(),
      confidence: 84,
      metrics: [
        { label: 'Next 14 days', value: String(in14d.length), delta: `across ${countries.size} countries` },
        { label: 'Tempo', value: Number.isFinite(cadenceDays) ? `1 per ${cadenceDays.toFixed(1)}d` : '—', delta: 'scheduled orbital launches' },
        { label: 'Next launch', value: Number.isFinite(hoursToNext) ? (hoursToNext < 48 ? `${Math.max(0, Math.round(hoursToNext))}h` : `${(hoursToNext / 24).toFixed(1)}d`) : '—', delta: next ? next.name.split('|')[0].trim().slice(0, 34) : '—' },
        { label: 'Busiest provider', value: topProvider?.[0]?.split(' ').slice(0, 3).join(' ') ?? '—', delta: `${topProvider?.[1] ?? 0} of ${in14d.length} scheduled` },
        { label: 'Busiest pad', value: topPad?.[0]?.split(',')[0]?.slice(0, 26) ?? '—', delta: `${topPad?.[1] ?? 0} launches scheduled` }
      ],
      evidence: [
        { kind: 'observed', text: `The Launch Library public schedule lists ${in14d.length} orbital launches with published dates in the next 14 days, operated by ${providers.size} distinct launch providers from ${pads.size} launch complexes in ${countries.size} countries.`, source: 'https://thespacedevs.com/' },
        { kind: 'observed', text: next ? `Next up: ${next.name}, scheduled ${new Date(next.net).toUTCString().slice(0, 16)} UTC from ${next.pad?.name ?? 'an unspecified pad'}. Schedules slip constantly — this is the published plan, not a countdown commitment.` : 'No next launch could be resolved from the schedule.', source: 'https://thespacedevs.com/' },
        { kind: 'verified', text: `${topProvider?.[0] ?? 'One provider'} alone accounts for ${topProvider?.[1] ?? 0} of the ${in14d.length} scheduled launches — a concentration that would have been unimaginable when spaceflight was exclusively national.`, source: 'https://thespacedevs.com/' },
        { kind: 'interpretation', text: 'The normalization of spaceflight is one of the biggest quiet stories on Earth: a launch every couple of days means most flights now pass without any coverage at all. What was once a global spectacle is now infrastructure — like shipping, but vertical.' },
        { kind: 'interpretation', text: 'Published schedules overstate what will actually fly on time. Scrubs, weather and range conflicts mean realized cadence is usually lower than scheduled cadence; treat this as intent, not outcome.' },
        { kind: 'question', text: 'How much of this traffic is national prestige, commercial constellation deployment, or military? The public schedule rarely says — payload classification is itself a signal.' }
      ],
      visuals: countryRows.length ? countryRows : undefined,
      visualTitle: 'Scheduled launches by country, next 14 days',
      visualCaption: 'public schedule intent, not flown reality',
      sources: [{ label: 'The Space Devs Launch Library', url: 'https://thespacedevs.com/' }]
    });
  }

  // --- Space weather: the Sun's current pressure on Earth ---
  const kpRows = Array.isArray(kpIndexRaw) ? kpIndexRaw.map((row: any) => ({ time: row.time_tag ?? row[0], kp: Number(row.Kp ?? row[1]) })).filter((row: any) => Number.isFinite(row.kp)).sort((a: any, b: any) => String(a.time).localeCompare(String(b.time))) : [];
  const latestKpRow = kpRows[kpRows.length - 1];
  const plasmaRows = Array.isArray(plasmaRaw) ? plasmaRaw.map((row: any) => ({ time: row.time_tag, speed: Number(row.speed), density: Number(row.dens) })).filter((row: any) => Number.isFinite(row.speed) && row.speed > 0).sort((a: any, b: any) => String(a.time).localeCompare(String(b.time))) : [];
  const latestPlasma = plasmaRows[plasmaRows.length - 1];
  const xrayRows = Array.isArray(xrayRaw) ? xrayRaw.map((row: any) => ({ flux: Number(row.flux) })).filter((row: any) => Number.isFinite(row.flux)) : [];
  const peakXray = xrayRows.reduce((a: any, b: any) => b.flux > (a?.flux ?? 0) ? b : a, null);
  const kpPeak7d = kpRows.length ? Math.max(...kpRows.map(row => row.kp)) : NaN;
  const stormLevel = !latestKpRow ? 'unknown' : latestKpRow.kp >= 5 ? `G${Math.min(5, Math.floor(latestKpRow.kp) - 4)} geomagnetic storm` : latestKpRow.kp >= 4 ? 'unsettled — storm threshold near' : 'quiet';
  const auroraLatitude = latestKpRow ? Math.max(45, 66 - latestKpRow.kp * 2.2) : NaN;
  const speedElevated = latestPlasma && latestPlasma.speed > 500;
  if (latestKpRow && latestPlasma) {
    const kpBins = Array(12).fill(0);
    const step = Math.max(1, Math.floor(kpRows.length / 12));
    for (let i = 0; i < 12; i++) {
      const slice = kpRows.slice(i * step, (i + 1) * step);
      kpBins[i] = slice.length ? Math.round(Math.max(...slice.map((row: any) => row.kp)) * 10) / 10 : 0;
    }
    out.push({
      id: 'space-weather-now',
      title: speedElevated || latestKpRow.kp >= 4 ? `The solar wind is hitting Earth at ${Math.round(latestPlasma.speed)} km/s — ${stormLevel}` : `The Sun is quiet right now — but it never stops pressing on Earth`,
      dek: 'Every second, a million tons of charged particles stream past Earth per square kilometer of the solar wind front. NOAA measures this pressure in real time; tonight\'s aurora odds are a calculation, not a guess.',
      status: latestKpRow.kp >= 4 ? 'developing' : 'uncertain',
      mediaImage: 'https://services.swpc.noaa.gov/images/aurora-forecast-northern-hemisphere.jpg',
      mediaAlt: 'NOAA northern hemisphere aurora forecast, current model run',
      location: { lat: 64.2, lon: -21.1, label: 'Polar oval / near-Earth space' },
      updatedAt: now(),
      confidence: 86,
      metrics: [
        { label: 'Planetary K index', value: latestKpRow.kp.toFixed(1), delta: stormLevel },
        { label: 'Solar wind speed', value: `${Math.round(latestPlasma.speed)} km/s`, delta: speedElevated ? 'elevated — enhanced aurora possible' : 'near typical levels' },
        { label: 'Aurora boundary', value: Number.isFinite(auroraLatitude) ? `~${Math.round(auroraLatitude)}° latitude` : '—', delta: 'rough magnetic-latitude estimate' },
        { label: 'Peak K this window', value: Number.isFinite(kpPeak7d) ? kpPeak7d.toFixed(1) : '—', delta: 'NOAA measured' },
        { label: 'Peak X-ray flux', value: peakXray ? xrayClass(peakXray.flux) : '—', delta: 'GOES 24h flare monitor' }
      ],
      evidence: [
        { kind: 'observed', text: `NOAA's real-time solar wind measurement shows plasma streaming past Earth at ${Math.round(latestPlasma.speed)} km/s with density ${latestPlasma.density?.toFixed(1) ?? '—'} particles/cm³. This is measured by spacecraft a million miles sunward — the wind measured there arrives at Earth roughly 30-60 minutes later.`, source: 'https://www.swpc.noaa.gov/' },
        { kind: 'observed', text: `The planetary K index — a global average of geomagnetic disturbance — currently reads ${latestKpRow.kp.toFixed(1)} on a 0-9 scale. ${latestKpRow.kp >= 5 ? 'That is storm territory: power grids, pipelines and satellites feel measurable effects.' : latestKpRow.kp >= 4 ? 'That is elevated but below storm threshold; high-latitude aurora is likely.' : 'That is quiet; aurora stays pinned to high latitudes.'}`, source: 'https://www.swpc.noaa.gov/products/planetary-k-index' },
        { kind: 'interpretation', text: `A Kp of ${latestKpRow.kp.toFixed(1)} puts the auroral boundary near magnetic latitude ${Math.round(auroraLatitude)}° as a rough rule of thumb${latestKpRow.kp >= 5 ? ' — meaning aurora could reach populated mid-latitudes tonight where skies are dark and clear' : ' — meaning aurora tonight is confined to polar regions unless conditions intensify'}. Cloud cover and moonlight decide what anyone actually sees.` },
        { kind: 'interpretation', text: 'Space weather is Earth weather\'s invisible twin: the same Sun that drives the climate also drives geomagnetic storms, and the coupling happens in minutes, not seasons. Most infrastructure on Earth is now silently exposed to it — grids, GPS, pipelines, satellites.' },
        { kind: 'question', text: 'Is a coronal mass ejection currently en route but not yet arrived? The 30-60 minute warning from upstream spacecraft is the only notice Earth ever gets — there is no longer-range forecast with real precision.' }
      ],
      pulses: [{ label: 'K index (max per window)', values: kpBins, display: `now ${latestKpRow.kp.toFixed(1)}` }],
      pulseTitle: 'Geomagnetic activity cadence',
      pulseCaption: 'NOAA planetary K index, oldest → latest',
      liveLinks: [
        { label: 'Watch the aurora sky live in Lapland', discoveryId: 'camera-utsjoki-aurora' }
      ],
      sources: [
        { label: 'NOAA Space Weather Prediction Center', url: 'https://www.swpc.noaa.gov/' },
        { label: 'NOAA aurora forecast', url: 'https://www.swpc.noaa.gov/products/aurora-30-minute-forecast' }
      ]
    });
  }


  // --- The air divide: who is breathing what, right now ---
  const airCities: Array<[string, number, number]> = [
    ['Delhi', 28.6, 77.2], ['Lahore', 31.5, 74.3], ['Beijing', 39.9, 116.4], ['Mumbai', 19.07, 72.87],
    ['Cairo', 30.04, 31.23], ['Lagos', 6.52, 3.37], ['Mexico City', 19.43, -99.13], ['Los Angeles', 34.05, -118.24],
    ['London', 51.5, -0.12], ['Tokyo', 35.68, 139.69], ['Sydney', -33.87, 151.2], ['Cape Town', -33.92, 18.42],
    ['São Paulo', -23.55, -46.63], ['Moscow', 55.75, 37.6], ['New York', 40.71, -74], ['Singapore', 1.35, 103.8]
  ];
  const airRows = (Array.isArray(cityAir) ? cityAir : cityAir ? [cityAir] : []).map((row: any, i: number) => ({
    city: airCities[i]?.[0] ?? `City ${i}`, lat: airCities[i]?.[1] ?? 0, lon: airCities[i]?.[2] ?? 0,
    pm25: Number(row?.current?.pm2_5 ?? NaN), aqi: Number(row?.current?.us_aqi ?? NaN)
  })).filter((row: any) => Number.isFinite(row.pm25) && row.pm25 > 0);
  if (airRows.length >= 8) {
    const dirtiest = [...airRows].sort((a: any, b: any) => b.pm25 - a.pm25)[0];
    const cleanest = [...airRows].sort((a: any, b: any) => a.pm25 - b.pm25)[0];
    const divide = cleanest.pm25 > 1 ? dirtiest.pm25 / cleanest.pm25 : NaN;
    const unhealthyCount = airRows.filter((row: any) => row.aqi > 100).length;
    const whoSevere = airRows.filter((row: any) => row.aqi > 150).length;
    out.push({
      id: 'air-divide-now',
      title: `Right now, the air in ${dirtiest.city} is ${Number.isFinite(divide) ? `${Math.round(divide)}×` : 'many times'} dirtier than in ${cleanest.city}`,
      dek: 'This is not a seasonal report — it is the current modelled measurement across sixteen major cities, taken in the same hour. The gap between the best and worst air on Earth is one of the largest invisible inequalities on the planet.',
      status: dirtiest.aqi > 150 ? 'developing' : 'uncertain',
      location: { lat: dirtiest.lat, lon: dirtiest.lon, label: `${dirtiest.city} — worst air of 16 major cities right now` },
      updatedAt: now(),
      confidence: 78,
      metrics: [
        { label: 'Dirtiest air', value: dirtiest.city, delta: `${Math.round(dirtiest.pm25)} µg/m³ PM2.5 · AQI ${Math.round(dirtiest.aqi)}` },
        { label: 'Cleanest air', value: cleanest.city, delta: `${Math.round(cleanest.pm25)} µg/m³ PM2.5 · AQI ${Math.round(cleanest.aqi)}` },
        { label: 'The divide', value: Number.isFinite(divide) ? `${Math.round(divide)}×` : '—', delta: 'worst vs best, same hour' },
        { label: 'Unhealthy now', value: `${unhealthyCount} of ${airRows.length}`, delta: 'cities above US AQI 100' },
        { label: 'Severe', value: `${whoSevere} of ${airRows.length}`, delta: 'cities above US AQI 150' }
      ],
      evidence: [
        { kind: 'observed', text: `Atmospheric chemistry models currently estimate ${Math.round(dirtiest.pm25)} µg/m³ of PM2.5 in ${dirtiest.city} versus ${Math.round(cleanest.pm25)} µg/m³ in ${cleanest.city}. These are modelled concentrations blending satellite and ground observations, not single-sensor readings.`, source: 'https://open-meteo.com/' },
        ...[...airRows].sort((a: any, b: any) => b.pm25 - a.pm25).slice(0, 4).map((row: any) => ({ kind: 'observed' as const, text: `${row.city}: ${Math.round(row.pm25)} µg/m³ PM2.5, US AQI ${Math.round(row.aqi)}${row.aqi > 150 ? ' — severe enough that everyone, not just sensitive groups, faces measurable health effects.' : row.aqi > 100 ? ' — unhealthy for sensitive groups.' : '.'}`, source: 'https://open-meteo.com/' })),
        { kind: 'interpretation', text: 'Air quality is weather, geography and policy superimposed: the same human activity produces radically different exposure depending on ventilation, season and inversion layers. A bad-air day in one city is often invisible wind transport from somewhere else.' },
        { kind: 'interpretation', text: 'The divide is not static — it flips with seasons, wildfire plumes and dust storms. What makes it worth watching is not any single reading but the persistent pattern: the worst air is almost never in the richest cities.' },
        { kind: 'question', text: 'Which of today\'s readings are driven by episodic events — fire, dust, inversions — versus chronic emissions? The model cannot separate them alone, but cross-referencing fire and weather signals can.' }
      ],
      visuals: [...airRows].sort((a: any, b: any) => b.pm25 - a.pm25).slice(0, 7).map((row: any) => ({ label: row.city, value: Math.round(row.pm25), display: `${Math.round(row.pm25)} µg/m³`, highlight: row.city === dirtiest.city })),
      visualTitle: 'PM2.5 right now — worst seven of sixteen major cities',
      visualCaption: 'modelled concentration, same hour · WHO annual guideline is 5 µg/m³',
      sources: [{ label: 'Open-Meteo air quality API', url: 'https://open-meteo.com/' }]
    });
  }

  // --- The planet's emergency board: every active GDACS-modeled disaster right now ---
  const boardItems = parseGdacsItems(gdacsBoardXml).filter((item: any) => Date.now() - new Date(item.published).getTime() < 1000 * 60 * 60 * 96);
  if (boardItems.length >= 3) {
    const typeNames: Record<string, string> = { EQ: 'earthquake', TC: 'tropical cyclone', FL: 'flood', VO: 'volcanic activity', TS: 'tsunami', DR: 'drought', WF: 'wildfire' };
    const ranked = [...boardItems].sort((a: any, b: any) => b.alertScore - a.alertScore || new Date(b.published).getTime() - new Date(a.published).getTime());
    const top = ranked[0];
    const redCount = boardItems.filter((i: any) => i.alert === 'Red').length;
    const orangeCount = boardItems.filter((i: any) => i.alert === 'Orange').length;
    const countries = new Set(boardItems.flatMap((i: any) => (i.country || '').split(',').map((c: string) => c.trim()).filter(Boolean)));
    const typeCounts: Record<string, number> = {};
    boardItems.forEach((i: any) => { const name = typeNames[i.eventType] ?? i.eventType; typeCounts[name] = (typeCounts[name] ?? 0) + 1; });
    const dominant = Object.entries(typeCounts).sort((a, b) => b[1] - a[1])[0];
    const newest = Math.max(...boardItems.map((i: any) => new Date(i.published).getTime()).filter(Number.isFinite));
    const regionOf = (item: any) => (item.country || '').split(',').map((c: string) => c.trim()).filter(Boolean).slice(0, 2).join(', ') || 'exposed region';
    const topType = typeNames[top.eventType] ?? 'hazard';
    out.push({
      id: 'planet-emergency-board',
      title: redCount + orangeCount > 0 ? `The planet's emergency board: ${redCount + orangeCount} serious disaster alert${redCount + orangeCount === 1 ? '' : 's'} among ${boardItems.length} active hazards right now` : `The planet's emergency board: ${boardItems.length} active hazards being modeled right now — most will never make your feed`,
      dek: 'GDACS — the UN and EU\'s joint disaster alert system — continuously scores every major hazard on Earth by exposure and vulnerability. This is the whole board, unfiltered: what the humanitarian system is actually watching this hour, ranked by modeled impact rather than by what trends.',
      status: redCount ? 'developing' : 'uncertain',
      location: { lat: top.lat, lon: top.lon, label: `${regionOf(top)} — highest-scored current alert` },
      updatedAt: now(),
      confidence: 76,
      metrics: [
        { label: 'Active alerts', value: String(boardItems.length), delta: `across ${countries.size || '—'} countries` },
        { label: 'Red alerts', value: String(redCount), delta: redCount ? 'potential severe humanitarian impact' : 'none currently' },
        { label: 'Orange alerts', value: String(orangeCount), delta: 'moderate impact potential' },
        { label: 'Most common type', value: dominant ? `${dominant[0]}s` : '—', delta: dominant ? `${dominant[1]} of ${boardItems.length} active` : '' },
        { label: 'Newest alert', value: Number.isFinite(newest) ? ago(newest) : '—', delta: 'board freshness' }
      ],
      evidence: [
        { kind: 'observed', text: `Highest-scored right now: ${top.alert} alert — ${topType} near ${regionOf(top)}, severity ${top.severity || 'modeled'}. GDACS combines event magnitude with population exposure and vulnerability; the score is a model output, not confirmed damage.`, source: top.link || 'https://www.gdacs.org/' },
        ...ranked.slice(1, 4).map((item: any) => ({ kind: 'observed' as const, text: `${item.alert} alert: ${typeNames[item.eventType] ?? 'hazard'} near ${regionOf(item)}${item.severity ? ` — severity ${item.severity}` : ''}.`, source: item.link || 'https://www.gdacs.org/' })),
        { kind: 'interpretation', text: 'The board never empties. On any given day the humanitarian system is tracking overlapping crises — storms forming, floods cresting, volcanoes degassing — and only a fraction ever intersect with a news cycle. The gap between this board and the headlines is itself a measurement.' },
        { kind: 'interpretation', text: 'Green alerts dominate most of the time: they are tracked because exposure is real but modeled impact stays low. That background hum is what planetary monitoring actually looks like — mostly quiet, never zero.' },
        { kind: 'question', text: 'Which of these alerts will escalate into actual humanitarian operations? GDACS scores potential, not outcomes — ground truth only arrives later, through field reports that are rarely public in real time.' }
      ],
      visuals: Object.entries(typeCounts).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ label: name, value: count, display: `${count} active`, highlight: name === dominant?.[0] })),
      visualTitle: 'Active hazards by type — the whole board right now',
      visualCaption: 'GDACS current alerts, all severity levels',
      liveLinks: ranked.slice(0, 3).map((item: any) => ({
        label: `${item.alert}: ${typeNames[item.eventType] ?? 'hazard'} near ${regionOf(item)}`,
        discoveryId: `gdacs-${item.eventType}-${Number(item.lat).toFixed(1)}-${Number(item.lon).toFixed(1)}`,
        lat: item.lat, lon: item.lon, placeLabel: regionOf(item)
      })),
      sources: [
        { label: 'GDACS — Global Disaster Alert and Coordination System', url: 'https://www.gdacs.org/' },
        { label: 'GDACS live alert feed', url: 'https://www.gdacs.org/xml/rss.xml' }
      ]
    });
  }

  // --- The empty-sky audit: where aircraft no longer fly, measured live ---
  const skyRows = await adsbSkyAudit();
  const skyValid = skyRows.filter(r => r.count != null);
  if (skyValid.length >= 6) {
    const controls = skyValid.filter(r => r.kind === 'control');
    const conflictZones = skyValid.filter(r => r.kind === 'conflict');
    const controlMedian = [...controls.map(r => r.count as number)].sort((a, b) => a - b)[Math.floor(controls.length / 2)] ?? 0;
    const emptyZones = conflictZones.filter(r => (r.count as number) <= Math.max(3, controlMedian * 0.05));
    const busiestControl = [...controls].sort((a, b) => (b.count as number) - (a.count as number))[0];
    const rankedAll = [...skyValid].sort((a, b) => (a.count as number) - (b.count as number));
    out.push({
      id: 'empty-sky-audit',
      title: emptyZones.length >= 2 ? `The empty-sky audit: ${emptyZones.map(z => z.zone).slice(0, 3).join(', ')} — airspace measured silent, live` : 'The empty-sky audit: measuring the world\'s missing aircraft, live',
      dek: 'Civil aviation is one of the most honest sensors on Earth: aircraft simply do not cross active war zones. Sampling ten 500-kilometer circles of sky in the same minutes, the pattern is stark — some skies are full, some are empty, and the empty ones are never accidents.',
      status: 'developing',
      location: { lat: emptyZones[0]?.lat ?? 49.2, lon: emptyZones[0]?.lon ?? 31.4, label: `${emptyZones[0]?.zone ?? 'Ukraine'} — emptiest measured sky` },
      updatedAt: now(),
      confidence: 80,
      metrics: [
        { label: 'Emptiest skies', value: emptyZones.length ? emptyZones.map(z => z.zone).slice(0, 2).join(' + ') : '—', delta: emptyZones.length ? `${emptyZones[0]?.count ?? 0} aircraft in sample` : '' },
        { label: 'Control median', value: `${controlMedian} aircraft`, delta: `${controls.length} calm-region samples` },
        { label: 'Busiest sample', value: busiestControl ? `${busiestControl.zone}` : '—', delta: busiestControl ? `${busiestControl.count} aircraft at retrieval` : '' },
        { label: 'Zones measured', value: `${skyValid.length} of 10`, delta: 'same-minute ADS-B samples' }
      ],
      evidence: [
        ...rankedAll.slice(0, 3).map(r => ({ kind: 'observed' as const, text: `${r.zone}: ${r.count} aircraft in a 500km-radius sample at retrieval time${r.kind === 'conflict' ? ' — orders of magnitude below calm-region baselines measured in the same minutes.' : '.'}`, source: 'https://adsb.lol/' })),
        ...[busiestControl].filter(Boolean).map(r => ({ kind: 'observed' as const, text: `${r.zone} (control): ${r.count} aircraft in the same-sized sample — what a normal peacetime sky looks like at this hour.`, source: 'https://adsb.lol/' })),
        { kind: 'interpretation', text: 'An empty sky over North Korea is policy; an empty sky over Ukraine is war. The same measurement means different things — but in every case, aviation absence is a decision, never an accident. Airlines reroute around risk within hours, making this one of the fastest-responding public indicators of conflict intensity.' },
        { kind: 'interpretation', text: 'Honest caveat: ADS-B coverage is crowdsourced, and receiver density is thinner over parts of Africa and central Asia. Border-adjacent receivers still capture much of these zones, but low counts partly reflect sparse infrastructure as well as sparse traffic — the contrast with border regions, which use the same receivers, is the meaningful signal.' },
        { kind: 'question', text: 'When does a sky refill? The reopening of airspace is one of the first concrete signals of de-escalation — measurable here long before it becomes a diplomatic headline.' }
      ],
      visuals: rankedAll.map(r => ({ label: r.zone, value: r.count as number, display: `${r.count}`, highlight: r.kind === 'conflict' && (r.count as number) <= Math.max(3, controlMedian * 0.05) })),
      visualTitle: 'Aircraft in the sky right now — 500km circles, conflict zones vs controls',
      visualCaption: 'crowdsourced ADS-B positions at retrieval · same-minute samples',
      liveLinks: emptyZones.slice(0, 2).map(z => ({ label: `${z.zone}: ${z.count} aircraft`, discoveryId: `sky-audit-${z.zone}`, lat: z.lat, lon: z.lon, placeLabel: z.zone })),
      sources: [
        { label: 'adsb.lol open ADS-B API', url: 'https://adsb.lol/' },
        { label: 'ADS-B Exchange crowdsourced network', url: 'https://www.adsbexchange.com/' }
      ]
    });
  }

  // --- The sunset chase: which aircraft are flying through twilight right now ---
  try {
    const aircraft = await getGlobalAircraft();
    if (aircraft.length > 1500) {
      const nowDate = new Date();
      const yearStart = Date.UTC(nowDate.getUTCFullYear(), 0, 0);
      const dayOfYear = Math.floor((nowDate.getTime() - yearStart) / 86400000);
      const decl = -23.44 * Math.cos((360 / 365) * (dayOfYear + 10) * Math.PI / 180) * Math.PI / 180;
      const utcHours = nowDate.getUTCHours() + nowDate.getUTCMinutes() / 60;
      let subsolarLon = -15 * (utcHours - 12);
      if (subsolarLon < -180) subsolarLon += 360;
      if (subsolarLon > 180) subsolarLon -= 360;
      const elevationFor = (lat: number, lon: number) => {
        const latR = lat * Math.PI / 180;
        const hourAngle = (lon - subsolarLon) * Math.PI / 180;
        return Math.asin(Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(hourAngle)) * 180 / Math.PI;
      };
      let night = 0, twilight = 0, day = 0;
      for (const plane of aircraft) {
        const elev = elevationFor(plane.lat, plane.lon);
        if (elev < -6) night++;
        else if (elev < 3) twilight++;
        else day++;
      }
      const total = aircraft.length;
      const twilightShare = Math.round(twilight / total * 1000) / 10;
      // The band is a ring, so averaging positions is meaningless — anchor on the dusk
      // terminator midpoint instead, which is where most of the visual drama is.
      const centerLat = 0;
      const centerLon = ((subsolarLon + 90 + 540) % 360) - 180;
      out.push({
        id: 'sunset-chase-live',
        title: `${twilight.toLocaleString()} aircraft are flying through Earth's sunset line right now`,
        dek: 'At cruise altitude the sun sets later and rises earlier — passengers in the twilight band are watching a sunset that people on the ground below them can no longer see. Counted live from the global ADS-B snapshot, classified against the real-time solar geometry.',
        status: 'corroborated',
        location: { lat: Math.round(centerLat * 10) / 10, lon: Math.round(((centerLon + 540) % 360) - 180), label: 'The global twilight band' },
        updatedAt: now(),
        confidence: .9,
        evidence: [
          { kind: 'observed', text: `The current global snapshot holds ${total.toLocaleString()} airborne aircraft. Classified by solar elevation at each position: ${day.toLocaleString()} in daylight, ${twilight.toLocaleString()} in the twilight band (sun within 6° below to 3° above the horizon), ${night.toLocaleString()} in darkness.`, source: 'https://opensky-network.org/' },
          { kind: 'interpretation', text: 'At 11 km altitude the horizon dips about 3.6°, so high-altitude travelers keep the sun roughly half an hour longer than the ground directly below. The twilight band in the sky is wider than the one on the surface — aviation literally lives inside sunsets.' },
          { kind: 'interpretation', text: `Twilight aircraft are ${twilightShare}% of everything airborne — a slice that sweeps around the planet once per day, westward at about 1,670 km/h at the equator, slower near the poles. No scheduling system plans for it; it is pure geometry.` },
          { kind: 'question', text: 'Which passengers actually see it? Window side, direction of travel and cloud decks decide — the geometry only says who has the chance.' }
        ],
        metrics: [
          { label: 'Aircraft in daylight', value: day.toLocaleString() },
          { label: 'In the sunset band', value: twilight.toLocaleString(), delta: `${twilightShare}% of traffic` },
          { label: 'In darkness', value: night.toLocaleString() }
        ],
        visuals: [
          { label: 'Daylight', value: day, display: day.toLocaleString() },
          { label: 'Twilight band', value: twilight, display: twilight.toLocaleString(), highlight: true },
          { label: 'Darkness', value: night, display: night.toLocaleString() }
        ],
        visualTitle: 'Everything airborne right now, classified by sunlight at its position',
        visualCaption: 'global ADS-B census · solar geometry recomputed each minute',
        liveLinks: [{ label: 'See the airborne census on the globe', discoveryId: 'airborne-now' }],
        sources: [
          { label: 'OpenSky Network live states', url: 'https://opensky-network.org/' },
          { label: 'NOAA solar position math', url: 'https://gml.noaa.gov/grad/solcalc/' }
        ]
      });
    }
  } catch { /* aircraft feed unavailable */ }

  // --- The wildest water on Earth right now: wave heights across the planet's notorious seas ---
  try {
    const seas: Array<[string, number, number, string]> = [
      ['Drake Passage', -58, -65, 'the funnel between Cape Horn and Antarctica'],
      ['Southern Ocean, south of Australia', -50, 140, 'the uninterrupted circumpolar fetch'],
      ['North Atlantic', 55, -30, 'the storm highway between Newfoundland and Ireland'],
      ['Gulf of Alaska', 57, -145, 'where Pacific storms make landfall'],
      ['Norwegian Sea', 68, 5, 'inside the Arctic storm track'],
      ['Tasman Sea', -42, 155, 'between Australia and New Zealand'],
      ['Cape of Good Hope', -40, 20, 'where oceans collide'],
      ['Bay of Biscay', 45, -5, 'the shelf that amplifies Atlantic swells'],
      ['Arabian Sea', 15, 65, 'monsoon-driven control'],
      ['South China Sea', 15, 115, 'typhoon corridor control'],
      ['Caribbean Sea', 15, -75, 'tropical control'],
      ['Mediterranean', 36, 15, 'enclosed-sea control'],
      ['Baltic Sea', 57, 19, 'nearly enclosed control'],
      ['Red Sea', 20, 38, 'narrow basin control']
    ];
    const marine = await json<any>(`https://marine-api.open-meteo.com/v1/marine?latitude=${seas.map(s => s[1]).join(',')}&longitude=${seas.map(s => s[2]).join(',')}&current=wave_height,swell_wave_height,wave_period&timezone=UTC`, undefined, 7000);
    if (Array.isArray(marine) && marine.length > 6) {
      const rows = seas.map(([name, lat, lon, note], index) => ({
        name, lat, lon, note,
        height: marine[index]?.current?.wave_height ?? null,
        swell: marine[index]?.current?.swell_wave_height ?? null,
        period: marine[index]?.current?.wave_period ?? null
      })).filter(row => typeof row.height === 'number') as Array<{ name: string; lat: number; lon: number; note: string; height: number; swell: number | null; period: number | null }>;
      if (rows.length > 6) {
        const ranked = [...rows].sort((a, b) => b.height - a.height);
        const wildest = ranked[0];
        const calmest = ranked[ranked.length - 1];
        const ratio = calmest.height > 0.2 ? Math.round(wildest.height / calmest.height) : null;
        out.push({
          id: 'wildest-water-live',
          title: ratio && ratio >= 3
            ? `The ${wildest.name} is running ${ratio}× rougher than the ${calmest.name} right now`
            : `The ${wildest.name} is the wildest water on Earth right now — ${wildest.height.toFixed(1)}m waves`,
          dek: 'Wave height is the ocean\'s mood made measurable. Sampled live across the planet\'s notorious seas — the passages sailors fear — against enclosed-water controls, in the same hour.',
          status: 'corroborated',
          location: { lat: wildest.lat, lon: wildest.lon, label: `${wildest.name} — ${wildest.note}` },
          updatedAt: now(),
          confidence: .92,
          evidence: [
            { kind: 'observed', text: `Current modeled significant wave heights: ${ranked.slice(0, 4).map(r => `${r.name} ${r.height.toFixed(1)}m`).join(' · ')} — against ${calmest.name} at ${calmest.height.toFixed(1)}m.`, source: 'https://open-meteo.com/' },
            { kind: 'interpretation', text: `The ${wildest.name} leads because of ${wildest.note}. Wave height is the average of the highest third of waves — individual waves can run twice the significant height, so a ${wildest.height.toFixed(1)}m sea state produces occasional ${Math.round(wildest.height * 2)}m walls of water.` },
            { kind: 'interpretation', text: 'These are model-analysis values from the same atmospheric forcing that drives weather — the same physics, verified against buoy networks — not direct buoy readings at each point. Open-ocean buoys are sparse; the model IS the observing system out there.' },
            { kind: 'question', text: 'What does 8m feel like? Small vessels turn back around 3-4m. The Southern Ocean\'s big days are why the Drake Passage crossing is a rite of passage — and why almost nothing routes through it by choice.' }
          ],
          metrics: [
            { label: 'Wildest water', value: `${wildest.height.toFixed(1)}m`, delta: wildest.name.split(',')[0] },
            { label: 'Calmest control', value: `${calmest.height.toFixed(1)}m`, delta: calmest.name.split(',')[0] },
            ...(ratio ? [{ label: 'Roughness ratio', value: `${ratio}×`, delta: 'same hour' }] : []),
            ...(wildest.period ? [{ label: 'Wave period there', value: `${Math.round(wildest.period)}s` }] : [])
          ],
          visuals: ranked.slice(0, 8).map(row => ({ label: row.name.split(',')[0], value: row.height, display: `${row.height.toFixed(1)}m`, highlight: row === wildest })),
          visualTitle: 'Significant wave height across the planet\'s seas — right now',
          visualCaption: 'Open-Meteo marine model analysis · sampled in the same hour',
          liveLinks: [{ label: `Travel to the ${wildest.name.split(',')[0]}`, discoveryId: 'wildest-water-live', lat: wildest.lat, lon: wildest.lon, placeLabel: wildest.name }],
          sources: [
            { label: 'Open-Meteo marine forecast API', url: 'https://open-meteo.com/en/docs/marine-weather-api' },
            { label: 'NOAA wave height conventions', url: 'https://www.ndbc.noaa.gov/' }
          ]
        });
      }
    }
  } catch { /* marine model unavailable */ }

// --- The measured planet: every physical instrument reading the Earth right
  // now, synthesized. Buoys ride waves, tide gauges feel the sea defy the moon,
  // lightning is optically detected from orbit — zero models in this one.
  if (invBuoys?.length >= 4) {
    const rough = [...invBuoys].sort((a, b) => b.waveHeight - a.waveHeight)[0];
    const tideHit = invTides?.length ? [...invTides].sort((a, b) => Math.abs(b.anomaly) - Math.abs(a.anomaly))[0] : null;
    const bars = invBuoys.map(b => ({ label: b.id, value: Math.round(b.waveHeight * 10) / 10, display: `${b.waveHeight.toFixed(1)} m`, highlight: b.id === rough.id }));
    out.push({
      id: 'measured-planet-live',
      title: `Right now, physical instruments are reading the planet: a buoy at ${rough.waveHeight.toFixed(1)} m seas${tideHit && Math.abs(tideHit.anomaly) >= 0.15 ? `, a tide gauge ${Math.round(Math.abs(tideHit.anomaly) * 100)} cm off its moon` : ''}`,
      dek: `Not models — instruments. ${[
        `${invBuoys.length} moored buoys are riding the open ocean reporting real wave heights`,
        ...(invTides?.length ? [`${invTides.length} coastal tide gauges compare the actual sea against the astronomically predicted one`] : []),
        ...(invDarts?.length ? [`${invDarts.length} bottom pressure recorders on the Pacific seafloor weigh the entire water column overhead`] : []),
        ...(invRivers?.length ? [`${invRivers.length} continental river gauges measure what the land is shedding`] : []),
        'a lightning mapper in orbit counts optical flashes directly',
      ].join('; ')}. This investigation is the planet's sensor network, read live, with the measurement method labeled on every number.`,
      status: 'corroborated', location: { lat: rough.lat, lon: rough.lon, label: rough.name },
      updatedAt: new Date().toISOString(), confidence: 92,
      evidence: [
        { kind: 'observed', text: `Roughest measured sea: ${rough.waveHeight.toFixed(1)} m significant wave height at ${rough.name} — a physical buoy riding the surface, not a wave model.`, source: 'NOAA NDBC' },
        ...(tideHit ? [{ kind: 'observed' as const, text: `Largest tide anomaly: ${tideHit.anomaly >= 0 ? '+' : ''}${Math.round(tideHit.anomaly * 100)} cm at ${tideHit.name} — measured water level minus the lunar prediction, interpolated hourly.`, source: 'NOAA CO-OPS' }] : []),
        ...(invDarts?.length ? [{ kind: 'observed' as const, text: `Deepest measurement: ${Math.round(invDarts[0].height).toLocaleString()} m of water pressing on the DART seafloor sensor at ${invDarts[0].name} — the tsunami early-warning network reading itself.`, source: 'NOAA DART' }] : []),
        ...(invRivers?.length ? [{ kind: 'observed' as const, text: `Continental water: the ${invRivers[0].label.split(' at ')[0]} is carrying ${Math.round(invRivers[0].latest * 0.0283).toLocaleString()} m³/s past a physical gauge right now.`, source: 'USGS' }] : []),
        { kind: 'verified', text: 'Lightning over the Americas is optically detected by the GOES GLM sensor — each flash is a real optical pulse, not a radar inference.', source: 'NOAA GLM' },
        { kind: 'interpretation', text: 'The distinction matters: models interpolate the world, instruments experience it. Where the two disagree, the instrument is usually right.' }
      ],
      metrics: [
        { label: 'Roughest measured sea', value: `${rough.waveHeight.toFixed(1)} m`, delta: rough.name.split(',')[0] },
        tideHit ? { label: 'Biggest tide anomaly', value: `${tideHit.anomaly >= 0 ? '+' : ''}${Math.round(tideHit.anomaly * 100)} cm`, delta: tideHit.name.split(',')[0] } : { label: 'Tide network', value: 'nominal', delta: 'no strong anomaly' },
        { label: 'Reporting buoys', value: String(invBuoys.length), delta: 'of 10 sampled' },
        { label: 'Models used', value: 'zero', delta: 'all instruments' }
      ],
      visuals: bars, visualTitle: 'Measured wave heights across the buoy network right now', visualCaption: 'significant wave height, meters — physical instruments',
      liveLinks: [{ label: 'The ocean, measured', discoveryId: 'ocean-measured-now' }, { label: 'Lightning from space', discoveryId: 'lightning-space-now' }, { label: 'The sea vs the moon', discoveryId: 'sea-defies-moon' }],
      sources: [{ label: 'NOAA NDBC buoy network', url: 'https://www.ndbc.noaa.gov/' }, { label: 'NOAA CO-OPS tide gauges', url: 'https://tidesandcurrents.noaa.gov/' }, { label: 'NOAA GLM lightning mapper', url: 'https://www.star.nesdis.noaa.gov/GOES/' }]
    });
  }

  const investigationPriority = ['measured-planet-live', 'crisis-attention-index', 'empty-sky-audit', 'sunset-chase-live', 'wildest-water-live', 'planet-emergency-board', 'air-divide-now', 'volcano-unrest-live', 'seismic-pulse-week', 'space-weather-now', 'orbital-cadence', 'ukraine-live-signal', 'sudan-attention-gap', 'seismic-ripple', 'event-attention-gap'];
  const sorted = out.sort((a, b) => investigationPriority.indexOf(a.id) - investigationPriority.indexOf(b.id) || 0);
  // Editorial robustness: transient upstream failures (RSS rate limits, UNHCR timeouts) should never
  // silently empty the investigation rail. If this run produced unusually few investigations, merge in
  // last-good entries from the past hour, preferring fresh copies of anything regenerated this run.
  const freshIds = new Set(sorted.map(i => i.id));
  const carry = investigationMemory.filter(i => !freshIds.has(i.id) && Date.now() - new Date(i.updatedAt).getTime() < 3600000);
  const merged = [...sorted, ...carry].sort((a, b) => investigationPriority.indexOf(a.id) - investigationPriority.indexOf(b.id) || 0);
  if (sorted.length >= 5) investigationMemory.splice(0, investigationMemory.length, ...sorted);
    return merged.length >= sorted.length ? merged : sorted;
}

const investigationMemory: any[] = [];

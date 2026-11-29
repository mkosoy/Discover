import { NextResponse } from 'next/server';
import { parseGdacsItems } from '@/lib/live';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type LayerPoint = { lat: number; lon: number; mag?: number; kind?: string };

async function fetchJson<T>(url: string, timeoutMs = 6000): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchText(url: string, timeoutMs = 6000): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

let cache: { at: number; data: any } = { at: 0, data: null };

async function buildLayers() {
  const [quakes, eonet, gdacsXml, ovation, aisShips, milAir, inat] = await Promise.all([
    fetchJson<any>('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson'),
    fetchJson<any>('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=40'),
    fetchText('https://www.gdacs.org/xml/rss.xml'),
    fetchJson<any>('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', 8000),
    fetchJson<any>('https://meri.digitraffic.fi/api/ais/v1/locations', 9000),
    fetchJson<any>('https://api.adsb.lol/v2/mil', 8000),
    fetchJson<any>('https://api.inaturalist.org/v1/observations?order=desc&order_by=created_at&per_page=200&has%5B%5D=geo', 8000),
  ]);

  const ships: LayerPoint[] = (aisShips?.features ?? [])
    .filter((f: any) => Number.isFinite(f?.geometry?.coordinates?.[0]))
    .filter((_: any, i: number) => i % 2 === 0)
    .slice(0, 320)
    .map((f: any) => ({ lat: Math.round(f.geometry.coordinates[1] * 100) / 100, lon: Math.round(f.geometry.coordinates[0] * 100) / 100, kind: 'ship' }));

  const military: LayerPoint[] = (milAir?.ac ?? [])
    .filter((a: any) => Number.isFinite(a?.lat) && Number.isFinite(a?.lon))
    .filter((_: any, i: number) => i % 2 === 0)
    .slice(0, 200)
    .map((a: any) => ({ lat: Math.round(a.lat * 100) / 100, lon: Math.round(a.lon * 100) / 100, kind: 'military' }));


  const wildlife: LayerPoint[] = (inat?.results ?? [])
    .map((o: any) => {
      if (o.geojson?.coordinates) return { lat: o.geojson.coordinates[1], lon: o.geojson.coordinates[0] };
      const parts = (o.location ?? '').split(',');
      return { lat: parseFloat(parts[0]), lon: parseFloat(parts[1]) };
    })
    .filter((pt: any) => Number.isFinite(pt.lat) && Number.isFinite(pt.lon) && Math.abs(pt.lat) <= 90)
    .slice(0, 140)
    .map((pt: any) => ({ lat: Math.round(pt.lat * 100) / 100, lon: Math.round(pt.lon * 100) / 100, kind: 'wildlife' }));

  const auroraCoords: number[][] = ovation?.coordinates ?? [];
  const auroraStride = Math.max(1, Math.ceil(auroraCoords.length / 2600));
  const aurora: LayerPoint[] = auroraCoords
    .filter((row, index) => index % auroraStride === 0 && row[2] >= 6)
    .map(row => ({ lon: row[0] > 180 ? row[0] - 360 : row[0], lat: row[1], mag: 2.4 + row[2] / 100 * 3.4, prob: row[2] }));

  const quakePoints: LayerPoint[] = (quakes?.features ?? [])
    .map((feature: any) => ({
      lat: Math.round(feature.geometry.coordinates[1] * 10) / 10,
      lon: Math.round(feature.geometry.coordinates[0] * 10) / 10,
      mag: feature.properties.mag,
      ageMinutes: Math.max(0, Math.round((Date.now() - feature.properties.time) / 60000)),
    }))
    .filter((point: LayerPoint) => Number.isFinite(point.lat) && Number.isFinite(point.lon));

  const fires: LayerPoint[] = [];
  const storms: LayerPoint[] = [];
  for (const event of eonet?.events ?? []) {
    const geometry = event.geometry?.[event.geometry.length - 1];
    if (!geometry?.coordinates) continue;
    const [lon, lat] = geometry.type === 'Point' ? geometry.coordinates : geometry.coordinates?.[0]?.[0] ?? [];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const category = (event.categories?.[0]?.title ?? '').toLowerCase();
    const point = { lat: Math.round(lat * 10) / 10, lon: Math.round(lon * 10) / 10, kind: category };
    if (category.includes('fire')) fires.push(point);
    else if (category.includes('storm') || category.includes('cyclone')) storms.push(point);
  }

  const gdacsItems = parseGdacsItems(gdacsXml).filter((item: any) => Date.now() - new Date(item.published).getTime() < 1000 * 60 * 60 * 96);
  for (const item of gdacsItems) {
    const point = { lat: Math.round(item.lat * 10) / 10, lon: Math.round(item.lon * 10) / 10, kind: item.eventType };
    if (item.eventType === 'WF') fires.push(point);
    else if (item.eventType === 'TC' || item.eventType === 'FL' || item.eventType === 'TS') storms.push(point);
  }

  const volcanoes: LayerPoint[] = gdacsItems
    .filter((item: any) => item.eventType === 'VO')
    .map((item: any) => ({ lat: Math.round(item.lat * 10) / 10, lon: Math.round(item.lon * 10) / 10, kind: 'VO' }));

  return {
    quakes: quakePoints,
    fires: fires.slice(0, 60),
    storms: storms.slice(0, 40),
    volcanoes: volcanoes.slice(0, 20),
    aurora,
    ships,
    military,
    wildlife,
    auroraForecastTime: ovation?.['Forecast Time'],
    updatedAt: new Date().toISOString(),
  };
}

export async function GET() {
  const now = Date.now();
  if (!cache.data || now - cache.at > 300000) {
    const data = await buildLayers();
    if (data.quakes.length || data.fires.length || data.storms.length) {
      cache = { at: now, data };
    }
  }
  return NextResponse.json(cache.data ?? { quakes: [], fires: [], storms: [], volcanoes: [], aurora: [], ships: [], military: [], wildlife: [] }, {
    headers: { 'Cache-Control': 'public, max-age=240' },
  });
}

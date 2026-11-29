import { NextResponse } from 'next/server';
import { parseGdacsItems } from '@/lib/live';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type LayerPoint = { lat: number; lon: number; mag?: number; kind?: string; variant?: string; heading?: number; label?: string; detail?: string };

function aircraftVariant(typeCode: string): string {
  const t = (typeCode ?? '').toUpperCase();
  if (!t) return 'jet';
  if (/^(H\d|UH|AH|CH|MH|SH|EC|AS|B06|B407|R22|R44|R66|V22|LYNX|A1\d\d)/.test(t) && !/^A3/.test(t)) return 'heli';
  if (/^(F14|F15|F16|F18|F22|F35|AV8|HAR|EUFI|RFAL|MIR|JAS|TORN|A10|F5|FA18)/.test(t)) return 'fighter';
  if (/^(E2|E3|E6|E8)/.test(t)) return 'awacs';
  if (/^(C1|C2|C5|C17|C13|C30|KC|K35|K46|A40|A4M|V22|AN\d|IL7|IL8)/.test(t)) return 'transport';
  return 'jet';
}

function shipVariant(shipType: number): string {
  if (shipType >= 60 && shipType < 70) return 'passenger';
  if (shipType >= 70 && shipType < 80) return 'cargo';
  if (shipType >= 80 && shipType < 90) return 'tanker';
  if (shipType >= 30 && shipType < 40) return 'fishing';
  return 'small';
}

function wildlifeVariant(iconicTaxon: string, name: string): string | null {
  const iconic = (iconicTaxon ?? '').toLowerCase();
  const label = (name ?? '').toLowerCase();
  if (iconic === 'plantae' || iconic === 'fungi' || iconic === 'chromista' || iconic === 'protozoa') return null;
  if (/whale|dolphin|orca|porpoise|seal|sea lion|walrus|otter|manatee|dugong/.test(label)) return 'marine';
  if (iconic === 'aves') return 'bird';
  if (iconic === 'mammalia') return 'mammal';
  if (iconic === 'actinopterygii' || iconic === 'mollusca' || /shark|ray|fish/.test(label)) return 'marine';
  if (iconic === 'reptilia' || iconic === 'amphibia') return 'reptile';
  if (iconic === 'insecta' || iconic === 'arachnida') return 'insect';
  return 'mammal';
}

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
  const [quakes, eonet, gdacsXml, ovation, aisShips, milAir, inat, inatVessels] = await Promise.all([
    fetchJson<any>('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson'),
    fetchJson<any>('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=40'),
    fetchText('https://www.gdacs.org/xml/rss.xml'),
    fetchJson<any>('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', 8000),
    fetchJson<any>('https://meri.digitraffic.fi/api/ais/v1/locations', 9000),
    fetchJson<any>('https://api.adsb.lol/v2/mil', 8000),
    fetchJson<any>('https://api.inaturalist.org/v1/observations?order=desc&order_by=created_at&per_page=200&has%5B%5D=geo', 8000),
    fetchJson<any>('https://meri.digitraffic.fi/api/ais/v1/vessels', 9000),
  ]);
  const vessels = inatVessels as any;

  const shipTypeByMmsi = new Map<number, number>();
  const shipNameByMmsi = new Map<number, string>();
  for (const v of vessels ?? []) {
    if (Number.isFinite(v?.mmsi) && Number.isFinite(v?.shipType)) shipTypeByMmsi.set(v.mmsi, v.shipType);
    if (Number.isFinite(v?.mmsi) && typeof v?.name === 'string' && v.name.trim()) shipNameByMmsi.set(v.mmsi, v.name.trim());
  }

  const ships: LayerPoint[] = (aisShips?.features ?? [])
    .filter((f: any) => Number.isFinite(f?.geometry?.coordinates?.[0]))
    .filter((_: any, i: number) => i % 2 === 0)
    .slice(0, 320)
    .map((f: any) => {
      const mmsi = f.properties?.mmsi ?? f.mmsi;
      const variant = shipVariant(shipTypeByMmsi.get(mmsi) ?? 0);
      const name = shipNameByMmsi.get(mmsi);
      const sog = Number.isFinite(f.properties?.sog) ? Math.round(f.properties.sog) : null;
      const variantLabel = variant === 'passenger' ? 'Passenger ship' : variant === 'cargo' ? 'Cargo ship' : variant === 'tanker' ? 'Tanker' : variant === 'fishing' ? 'Fishing vessel' : 'Vessel';
      return {
        lat: Math.round(f.geometry.coordinates[1] * 100) / 100,
        lon: Math.round(f.geometry.coordinates[0] * 100) / 100,
        kind: 'ship',
        variant,
        heading: Number.isFinite(f.properties?.cog) ? Math.round(f.properties.cog) : undefined,
        label: name ? `${name} — ${variantLabel.toLowerCase()}` : variantLabel,
        detail: sog !== null && sog < 102 ? `making ${sog} knots` : undefined,
      };
    });

  const military: LayerPoint[] = (milAir?.ac ?? [])
    .filter((a: any) => Number.isFinite(a?.lat) && Number.isFinite(a?.lon))
    .filter((_: any, i: number) => i % 2 === 0)
    .slice(0, 200)
    .map((a: any) => ({
      lat: Math.round(a.lat * 100) / 100,
      lon: Math.round(a.lon * 100) / 100,
      kind: 'military',
      variant: aircraftVariant(a.t ?? ''),
      heading: Number.isFinite(a.track) ? Math.round(a.track) : undefined,
      label: a.t ? `${String(a.t).toUpperCase()} — military aircraft` : 'Military aircraft',
      detail: Number.isFinite(a.alt_baro) ? `at ${Math.round(a.alt_baro * 0.3048).toLocaleString()} m` : undefined,
    }));


  const wildlife: LayerPoint[] = (inat?.results ?? [])
    .map((o: any) => {
      let lat: number, lon: number;
      if (o.geojson?.coordinates) { lat = o.geojson.coordinates[1]; lon = o.geojson.coordinates[0]; }
      else {
        const parts = (o.location ?? '').split(',');
        lat = parseFloat(parts[0]); lon = parseFloat(parts[1]);
      }
      const speciesName = o.taxon?.preferred_common_name ?? o.species_guess ?? '';
      const variant = wildlifeVariant(o.taxon?.iconic_taxon_name ?? '', `${o.taxon?.preferred_common_name ?? ''} ${o.species_guess ?? ''}`);
      return { lat, lon, variant, speciesName };
    })
    .filter((pt: any) => Number.isFinite(pt.lat) && Number.isFinite(pt.lon) && Math.abs(pt.lat) <= 90 && pt.variant)
    .map((pt: any) => ({ lat: Math.round(pt.lat * 100) / 100, lon: Math.round(pt.lon * 100) / 100, kind: 'wildlife', variant: pt.variant, label: pt.speciesName ? `${pt.speciesName} — wild sighting` : 'Wildlife sighting', detail: 'reported on iNaturalist' }));

  // charismatic fauna first; cap insects so they don't dominate the layer
  const wildlifeSorted = [
    ...wildlife.filter(p => p.variant !== 'insect'),
    ...wildlife.filter(p => p.variant === 'insect').slice(0, 12),
  ].slice(0, 140);
  wildlife.length = 0;
  wildlife.push(...wildlifeSorted);

  const auroraCoords: number[][] = ovation?.coordinates ?? [];
  const auroraStride = Math.max(1, Math.ceil(auroraCoords.length / 5200));
  const aurora: LayerPoint[] = auroraCoords
    .filter((row, index) => index % auroraStride === 0 && row[2] >= 6)
    .map(row => ({ lon: row[0] > 180 ? row[0] - 360 : row[0], lat: row[1], mag: 2.4 + row[2] / 100 * 3.4, prob: row[2] }));

  const quakePoints: LayerPoint[] = (quakes?.features ?? [])
    .map((feature: any) => ({
      lat: Math.round(feature.geometry.coordinates[1] * 10) / 10,
      lon: Math.round(feature.geometry.coordinates[0] * 10) / 10,
      mag: feature.properties.mag,
      ageMinutes: Math.max(0, Math.round((Date.now() - feature.properties.time) / 60000)),
      label: `M${feature.properties.mag?.toFixed(1)} earthquake`,
      detail: feature.properties.place ?? undefined,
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
    const title = event.title ?? '';
    const point = { lat: Math.round(lat * 10) / 10, lon: Math.round(lon * 10) / 10, kind: category, label: title || (category.includes('fire') ? 'Wildfire' : 'Tropical storm'), detail: 'tracked by NASA EONET' };
    if (category.includes('fire')) fires.push(point);
    else if (category.includes('storm') || category.includes('cyclone')) storms.push(point);
  }

  const gdacsItems = parseGdacsItems(gdacsXml).filter((item: any) => Date.now() - new Date(item.published).getTime() < 1000 * 60 * 60 * 96);
  for (const item of gdacsItems) {
    const point = { lat: Math.round(item.lat * 10) / 10, lon: Math.round(item.lon * 10) / 10, kind: item.eventType, label: item.title ?? item.eventType, detail: 'GDACS alert' };
    if (item.eventType === 'WF') fires.push(point);
    else if (item.eventType === 'TC' || item.eventType === 'FL' || item.eventType === 'TS') storms.push(point);
  }

  const volcanoes: LayerPoint[] = gdacsItems
    .filter((item: any) => item.eventType === 'VO')
    .map((item: any) => ({ lat: Math.round(item.lat * 10) / 10, lon: Math.round(item.lon * 10) / 10, kind: 'VO', label: item.title ?? 'Volcanic unrest', detail: 'GDACS volcanic alert' }));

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

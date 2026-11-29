'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, Compass, Eye, Globe2, Heart, HelpCircle, LayoutGrid, Loader2, LocateFixed, Newspaper, Play, Radio, Satellite, Share2, Shuffle, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import Globe from './Globe';
import type { Discovery, Investigation } from '@/lib/types';
import { cameraCoverage, cameraEmbed, publicCameras, type PublicCamera } from '@/lib/cameras';

const kindLabel = { observed: 'Observed', verified: 'Verified report', interpretation: 'Interpretation', prediction: 'Prediction', question: 'Open question' } as const;

function angularDistance(latA: number, lonA: number, latB: number, lonB: number) {
  const rad = Math.PI / 180;
  const aLat = latA * rad, bLat = latB * rad, dLat = (latB - latA) * rad, dLon = (lonB - lonA) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat) * Math.cos(bLat) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) / rad;
}

function placeConnectionReason(discovery: Discovery, distance: number) {
  const proximity = distance < 8 ? 'same broad region' : distance < 22 ? 'regional comparison' : 'same planetary moment';
  if (discovery.visual === 'storm') return `${proximity} — satellite cloud structure can be compared with local weather, but imagery does not verify ground impacts`;
  if (discovery.visual === 'fire') return `${proximity} — hazard tracking can be checked against local wind, air quality and heat without assuming damage`;
  if (discovery.visual === 'seismic') return `${proximity} — seismic observations can be compared with nearby earthquakes and tsunami-relevant geography`;
  if (discovery.visual === 'aurora' || discovery.visual === 'orbital') return `${proximity} — a shared near-Earth space-environment layer rather than a local cause`;
  if (discovery.visual === 'ocean') return `${proximity} — ocean and atmospheric forcing can be compared as concurrent model evidence`;
  if (discovery.visual === 'city') return `${proximity} — urban infrastructure, mobility and environmental systems operating at the same moment`;
  return `${proximity} — nearest concurrent public signal`;
}

function unavailableSharedDiscovery(id: string): Discovery {
  return {
    id, unavailable: true, template: 'atmosphere', title: 'This live signal has moved on', kicker: 'Shared link', visual: 'orbital', score: 40, freshness: 'no longer in the live feed',
    location: { lat: 0, lon: 0, label: 'Live feed snapshot unavailable' },
    summary: 'The shared discovery is not in the current public feed. Because Elsewhere does not fabricate or replay unverified evidence, this link cannot reconstruct the original live card.',
    facts: [
      { label: 'Shared item', value: id || 'Unknown', kind: 'verified' },
      { label: 'Current evidence', value: 'Unavailable from the live feed', kind: 'question' },
      { label: 'What happened', value: 'Live signals expire as public data updates', kind: 'interpretation' }
    ],
    sources: [], related: []
  };
}


function discoveryForCamera(camera: PublicCamera): Discovery {
  const coverage = cameraCoverage();
  return {
    id: `camera-pin-${camera.id}`, template: 'atmosphere', title: camera.title, kicker: 'Live look-in', visual: camera.kind === 'water' ? 'ocean' : camera.kind === 'aurora' ? 'aurora' : camera.kind === 'volcano' ? 'fire' : 'city',
    score: camera.quality, freshness: camera.youtubeId ? 'validated public live-camera registry' : 'near-real-time public camera imagery registry',
    location: { lat: camera.lat, lon: camera.lon, label: camera.place },
    summary: `${camera.place} is available as an authorized public ${camera.youtubeId ? 'live video look-in' : 'near-real-time camera image'}. ${camera.approximate ? 'Its map position is a city/country-level estimate, so use distance and source context carefully.' : 'Its map position is curated to the camera location.'}`,
    facts: [
      { label: 'Camera source', value: camera.youtubeId ? `${camera.sourceName ?? 'Authorized public'} YouTube video embed` : `${camera.sourceName ?? 'Authorized public'} near-real-time image`, kind: 'verified' },
      { label: 'Registry confidence', value: `${camera.quality}/100${camera.confidence ? ` · ${camera.confidence}` : ''}`, kind: 'interpretation' },
      { label: 'Position precision', value: camera.approximate ? 'City/country-level estimate' : 'Camera-specific curated position', kind: camera.approximate ? 'question' : 'verified' },
      { label: 'Registry coverage', value: `${coverage.total} public look-ins across ${coverage.countries} countries`, kind: 'observed' }
    ],
    mediaVideo: camera.youtubeId ? cameraEmbed(camera) : undefined,
    mediaImage: camera.stillImage,
    mediaAlt: `${camera.title} live camera image`,
    sources: [{ label: camera.youtubeId ? 'Open source stream on YouTube' : 'Open source camera page', url: camera.youtubeId ? `https://www.youtube.com/watch?v=${camera.youtubeId}` : camera.sourceUrl ?? '#' , retrievedAt: new Date().toISOString() }],
    related: ['Nearby cameras', 'Historical comparison', 'Nearby signals', 'Night lights']
  };
}


function LiveAudio({ src, station, place, autoPlay = false }: { src: string; station: string; place: string; autoPlay?: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setPlaying(false);
    setFailed(false);
    audioRef.current?.pause();
    const el = audioRef.current;
    if (!el) return;
    // HLS streams (live hydrophones etc): native in Safari, hls.js elsewhere.
    let hls: Hls | null = null;
    if (/\.m3u8/.test(src) && !el.canPlayType('application/vnd.apple.mpegurl')) {
      if (Hls.isSupported()) {
        hls = new Hls({ maxBufferLength: 20 });
        hls.loadSource(src);
        hls.attachMedia(el);
        hls.on(Hls.Events.ERROR, (_e, data) => { if (data?.fatal) setFailed(true); });
      } else setFailed(true);
    } else {
      el.src = src;
    }
    // During the Tour, the user's button press is a page interaction — live
    // radio joins the tour audibly. If the browser still refuses, the big
    // play button remains as the honest fallback.
    const autoTimer = autoPlay ? window.setTimeout(() => {
      const el2 = audioRef.current;
      if (!el2) return;
      el2.play().then(() => setPlaying(true)).catch(() => {});
    }, 650) : null;
    return () => { if (autoTimer) window.clearTimeout(autoTimer); if (hls) hls.destroy(); };
  }, [src, autoPlay]);
  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) { el.pause(); setPlaying(false); return; }
    el.play().then(() => setPlaying(true)).catch(() => setFailed(true));
  };
  return <div className="radioPlayer" onClick={toggle}>
    <div className={`radioEq ${playing ? 'on' : ''}`}>{Array.from({ length: 18 }).map((_, i) => <i key={i} style={{ animationDelay: `${(i % 7) * 0.13}s`, animationDuration: `${0.7 + (i % 5) * 0.11}s` }} />)}</div>
    <button className="radioPlay" aria-label={playing ? 'Pause live radio' : 'Play live radio'}>{playing ? <span className="pauseIcon">❚❚</span> : <Play size={26} />}</button>
    <div className="radioMeta"><b>{station}</b><span>{failed ? 'This stream did not answer — stations rotate; try another card' : playing ? `live now · ${place}` : `tap anywhere to listen live · ${place}`}</span></div>
    {playing && <span className="radioLiveTag">LIVE</span>}
    <audio ref={audioRef} preload="none" src={src} />
  </div>;
}

function useAmbientAudio(enabled: boolean, visual?: Discovery['visual']) {
  useEffect(() => {
    if (!enabled) return;
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    master.gain.linearRampToValueAtTime(.055, ctx.currentTime + 4);
    const roots: Record<string, number> = { fire: 49, ocean: 65.4, seismic: 43.7, aurora: 82.4, storm: 55, orbital: 73.4, 'nasa-live': 73.4, city: 61.7, launch: 55 };
    const root = roots[visual ?? ''] ?? 55;
    const oscs = [root, root * 1.5, root * 2.02].map((freq, index) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = index === 2 ? .1 : .38;
      osc.connect(gain).connect(master);
      osc.start();
      return osc;
    });
    const lfo = ctx.createOscillator();
    lfo.frequency.value = .07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = .018;
    lfo.connect(lfoGain).connect(master.gain);
    lfo.start();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = visual === 'ocean' ? 480 : 240;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = visual === 'ocean' ? .3 : .12;
    noise.connect(noiseFilter).connect(noiseGain).connect(master);
    noise.start();
    return () => {
      try {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.linearRampToValueAtTime(0, ctx.currentTime + .4);
        window.setTimeout(() => ctx.close(), 500);
      } catch {}
    };
  }, [enabled, visual]);
}

export default function DiscoverApp() {
  const [discoveries, setDiscoveries] = useState<Discovery[]>([]);
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [active, setActive] = useState<Discovery>();
  const [mode, setMode] = useState<'discover' | 'investigate'>('discover');
  const [selectedInvestigation, setSelectedInvestigation] = useState<Investigation>();
  const [watching, setWatching] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    if (!window.localStorage.getItem('elsewhere-onboarded')) {
      setHelpOpen(true);
      window.localStorage.setItem('elsewhere-onboarded', '1');
    }
  }, []);
  useEffect(() => {
    if (!browseOpen && !helpOpen) return;
    // Remember what had focus before the overlay took it, and return focus
    // there on close — keyboard users land back on the launcher they used.
    const previous = document.activeElement as HTMLElement | null;
    const btn = document.querySelector<HTMLElement>('.overlayPanel .panelClose');
    btn?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setBrowseOpen(false); setHelpOpen(false); } };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [browseOpen, helpOpen]);
  const tourRef = useRef<{ order: string[]; idx: number }>({ order: [], idx: -1 });
  const [tourProgress, setTourProgress] = useState<{ idx: number; total: number }>();
  const [tourHint, setTourHint] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.localStorage.getItem('elsewhere-toured')) return;
    const timer = window.setTimeout(() => setTourHint(true), 9000);
    return () => window.clearTimeout(timer);
  }, []);
  const [sky, setSky] = useState<{ lat: number; lon: number }[]>([]);
  const [visibleLayers, setVisibleLayers] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try { return JSON.parse(window.localStorage.getItem('elsewhere-layers') ?? '{}'); } catch { return {}; }
  });
  const layerOn = (key: string) => visibleLayers[key] !== false;
  const toggleLayer = (key: string) => setVisibleLayers(prev => {
    const next = { ...prev, [key]: !layerOn(key) };
    try { window.localStorage.setItem('elsewhere-layers', JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });
  const [layers, setLayers] = useState<any>();
  useEffect(() => {
    let cancelled = false;
    const loadSky = () => fetch('/api/sky').then(r => r.json()).then(data => { if (!cancelled && Array.isArray(data.positions)) setSky(data.positions); }).catch(() => {});
    loadSky();
    const timer = window.setInterval(loadSky, 60000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const loadLayers = () => fetch('/api/layers').then(r => r.json()).then(data => { if (!cancelled && Array.isArray(data.quakes)) setLayers(data); }).catch(() => {});
    loadLayers();
    const timer = window.setInterval(loadLayers, 300000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);
  const [showInstallHint, setShowInstallHint] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = (navigator as any).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    const dismissed = window.localStorage.getItem('elsewhere-install-hint-dismissed');
    if (ios && !standalone && !dismissed) {
      const timer = window.setTimeout(() => setShowInstallHint(true), 14000);
      return () => window.clearTimeout(timer);
    }
  }, []);
  const [panelOpen, setPanelOpen] = useState(true);
  const [layerObject, setLayerObject] = useState<{ kind: string; variant?: string; label: string; detail?: string; lat: number; lon: number; heading?: number; discoveryId?: string; cameraId?: string; investigationId?: string } | null>(null);
  const [favorites, setFavorites] = useState<Discovery[]>(() => {
    if (typeof window === 'undefined') return [];
    try { return JSON.parse(window.localStorage.getItem('elsewhere-favorites') ?? '[]'); } catch { return []; }
  });
  const toggleFavorite = (d: Discovery) => {
    setFavorites(prev => {
      const exists = prev.some(f => f.id === d.id);
      const next = exists ? prev.filter(f => f.id !== d.id) : [{ ...d }, ...prev].slice(0, 24);
      try { window.localStorage.setItem('elsewhere-favorites', JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  };
  const [loading, setLoading] = useState(true);
  const [lens, setLens] = useState<any>();
  const [lensLoading, setLensLoading] = useState(false);
  const [path, setPath] = useState<Discovery[]>([]);
    const [geoNotice, setGeoNotice] = useState<string | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [initialHash] = useState(() => typeof window === 'undefined' ? '' : decodeURIComponent(new URLSearchParams(window.location.search).get('d') || window.location.hash.replace(/^#/, '')));
  const activeRef = useRef<Discovery>();
  const recentSurprisesRef = useRef<string[]>([]);
  const [memoryNote, setMemoryNote] = useState<{ count: number; highlight: string; since: string }>();
  const [ambient, setAmbient] = useState(false);
  useAmbientAudio(ambient, active?.visual);

  useEffect(() => { activeRef.current = active; }, [active]);

  useEffect(() => {
    if (!discoveries.length) return;
    try {
      const raw = window.localStorage.getItem('elsewhere-memory');
      const previous = raw ? JSON.parse(raw) : null;
      if (previous?.ids?.length && previous.at) {
        const elapsed = Date.now() - new Date(previous.at).getTime();
        const fresh = discoveries.filter((item: Discovery) => !previous.ids.includes(item.id) && !item.unavailable);
        if (elapsed > 3600000 && fresh.length >= 2) {
          const seismic = fresh.find((item: Discovery) => item.visual === 'seismic');
          const video = fresh.find((item: Discovery) => item.mediaVideo);
          setMemoryNote({ count: fresh.length, highlight: (seismic ?? video ?? fresh[0]).title, since: previous.at });
        }
      }
      window.localStorage.setItem('elsewhere-memory', JSON.stringify({ at: new Date().toISOString(), ids: discoveries.map((item: Discovery) => item.id) }));
    } catch {}
  }, [discoveries.length > 0]);

  const knownIdsRef = useRef<Set<string>>(new Set());
  const [breaking, setBreaking] = useState<Discovery>();
  const [dismissedCataclysms, setDismissedCataclysms] = useState<string[]>([]);
  // Cataclysms already in the feed at first load are context, not breaking news: when the
  // visitor arrived through any shared or restored link, those must not hijack the linked card —
  // and they must not keep the popup pointer stuck in front of genuinely new events either.
  const loadTimeCataclysms = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (loadTimeCataclysms.current === null && discoveries.length) {
      loadTimeCataclysms.current = new Set(discoveries.filter(d => (d as any).cataclysm).map(d => d.id));
    }
  }, [discoveries]);
  const activeCataclysm = discoveries.find(d => (d as any).cataclysm && !dismissedCataclysms.includes(d.id) && !(initialHash && loadTimeCataclysms.current?.has(d.id)));

  useEffect(() => {
    if (!activeCataclysm) return;
    if (initialHash && loadTimeCataclysms.current?.has(activeCataclysm.id)) return;
    try {
      const seen: string[] = JSON.parse(localStorage.getItem('elsewhere-cataclysms-seen') ?? '[]');
      if (seen.includes(activeCataclysm.id)) return;
      localStorage.setItem('elsewhere-cataclysms-seen', JSON.stringify([...seen, activeCataclysm.id].slice(-12)));
      selectDiscovery(activeCataclysm);
      setDismissedCataclysms(prev => prev.includes(activeCataclysm.id) ? prev : [...prev, activeCataclysm.id]);
    } catch { /* storage unavailable — skip popup */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCataclysm?.id]);
  const cataclysms = discoveries.filter(d => (d as any).cataclysm);

  useEffect(() => {
    if (!breaking) return;
    const timer = window.setTimeout(() => setBreaking(undefined), 11000);
    return () => window.clearTimeout(timer);
  }, [breaking]);

  useEffect(() => {
    let cancelled = false;
    const load = async (initial = false) => {
      const fetchFeed = async (attempt = 0): Promise<any> => {
        try {
          const r = await fetch('/api/discoveries', { cache: 'no-store' });
          const d = await r.json();
          const list = Array.isArray(d) ? d : d?.discoveries ?? [];
          if (list.length > 0) return { discoveries: list };
        } catch { /* fall through to retry */ }
        if (attempt < 5) {
          await new Promise(res => setTimeout(res, 5000 + attempt * 3000));
          return fetchFeed(attempt + 1);
        }
        return { discoveries: [] };
      };
      const discoveriesPromise = fetchFeed();
      const investigationsPromise = fetch('/api/investigations', { cache: 'no-store' }).then(r => r.json()).catch(() => ({ investigations: [] }));
      const d = await discoveriesPromise;
      if (cancelled) return;
      const nextDiscoveries = d.discoveries ?? [];
      if (!initial && knownIdsRef.current.size) {
        const arrived = nextDiscoveries.filter((item: Discovery) => !knownIdsRef.current.has(item.id) && !item.unavailable && (item.visual === 'seismic' || item.visual === 'fire' || item.visual === 'storm') && item.score >= 74);
        if (arrived.length) setBreaking(arrived.sort((a: Discovery, b: Discovery) => b.score - a.score)[0]);
      }
      knownIdsRef.current = new Set(nextDiscoveries.map((item: Discovery) => item.id));
      setDiscoveries(nextDiscoveries);
      const currentActive = activeRef.current;
      const rediscovered = currentActive ? nextDiscoveries.find((item: Discovery) => item.id === currentActive.id) : undefined;
      // Client-synthesized cards (place probes, registry camera pins, investigation link lenses)
      // never appear in the feed — preserve them across refreshes instead of yanking the reader away.
      const preservable = currentActive && /^(place-|camera-pin-|camera-|sky-audit-|wildest-water-|quake-largest|investigate-link-|wildlife-pulse-)/.test(currentActive.id);
      // Fresh feed data wins when the same card is still in the feed; when it has rotated out
      // (camera rotation, wildlife turnover, synthesized lenses), the reader keeps their card.
      const nextActive = !currentActive
        ? nextDiscoveries[0]
        : rediscovered ?? (preservable || currentActive.unavailable ? currentActive : nextDiscoveries[0] ?? currentActive);
      const activeMoved = Boolean(nextActive && currentActive && nextActive.id === currentActive.id && (
        Math.abs(nextActive.location.lat - currentActive.location.lat) > 0.5 ||
        Math.abs(nextActive.location.lon - currentActive.location.lon) > 0.5
      ));
      if (!initial && currentActive && (nextActive?.id !== currentActive.id || activeMoved)) {
        setLens(undefined);
        setLensLoading(false);
      }
      const placeHash = initial && initialHash.startsWith('place=');
      const investigationHash = initial && initialHash.startsWith('investigate-');
      if (placeHash) {
        const [hashLat, hashLon] = initialHash.slice(6).split(',').map(Number);
        if (Number.isFinite(hashLat) && Number.isFinite(hashLon)) void probePlace({ lat: hashLat, lon: hashLon }, nextDiscoveries);
      } else if (initial && initialHash.startsWith('camera-pin-')) {
        const camera = publicCameras.find(item => `camera-pin-${item.id}` === initialHash);
        setActive(camera ? discoveryForCamera(camera) : unavailableSharedDiscovery(initialHash));
      } else if (initial && initialHash && !investigationHash) {
        const targetDiscovery = nextDiscoveries.find((item: Discovery) => item.id === initialHash);
        const registryCamera = !targetDiscovery && initialHash.startsWith('camera-')
          ? publicCameras.find(item => `camera-${item.id}` === initialHash)
          : undefined;
        setActive(targetDiscovery ?? (registryCamera ? discoveryForCamera(registryCamera) : unavailableSharedDiscovery(initialHash)));
      } else {
        setActive(nextActive);
      }
      if (initial) setLoading(false);

      const i = await investigationsPromise;
      if (cancelled) return;
      const nextInvestigations = i.investigations ?? [];
      setInvestigations(nextInvestigations);
      if (investigationHash) {
        const hashId = initialHash.replace(/^investigate-/, '');
        const targetInvestigation = nextInvestigations.find((item: Investigation) => item.id === hashId || `investigate-${item.id}` === initialHash);
        if (targetInvestigation) {
          setSelectedInvestigation(targetInvestigation);
          setMode('investigate');
        } else {
          setActive(unavailableSharedDiscovery(initialHash));
          setMode('discover');
        }
      }
      setSelectedInvestigation(current => current ? nextInvestigations.find((item: Investigation) => item.id === current.id) ?? nextInvestigations[0] : nextInvestigations[0]);
    };
    void load(true);
    const refresh = window.setInterval(() => void load(), 60000);
    return () => { cancelled = true; window.clearInterval(refresh); };
  }, []);

  const shareCurrent = async () => {
    // Query-param links (?d=) instead of hash links: the fragment never reaches the server,
    // so shared hash URLs can't render rich social previews. The app resolves both.
    const hash = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    const shareUrl = hash ? `${window.location.origin}${window.location.pathname}?d=${encodeURIComponent(hash)}` : window.location.href;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt('Copy this Elsewhere link', shareUrl);
    }
  };

  const surprise = (reveal = true) => {
    if (!discoveries.length) return;
    // Spectacle first: operational context data remains available as supporting evidence,
    // but primary surprises are weighted toward rare, visual, high-signal moments.
    const pool = discoveries.filter(d => d.id !== active?.id && d.score >= 70);
    const freshPool = pool.filter(d => !recentSurprisesRef.current.includes(d.id));
    const candidates = freshPool.length ? freshPool : pool;
    const weighted = candidates.flatMap(d => {
      const templatePenalty = active && d.template === active.template ? 18 : 0;
      const distancePenalty = active && angularDistance(active.location.lat, active.location.lon, d.location.lat, d.location.lon) < 10 ? 10 : 0;
      // Watch mode is a lobby screen: live video and real imagery win over text-only cards.
      const hasVideo = Boolean(d.mediaVideo) || d.visual === 'nasa-live';
      const spectacleBoost = watching ? (hasVideo ? 24 : d.mediaImage ? 8 : 0) : (hasVideo ? 8 : 0);
      const weight = Math.max(1, Math.round((d.score + spectacleBoost - templatePenalty - distancePenalty) / 12));
      return Array(weight).fill(d);
    });
    const next = weighted[Math.floor(Math.random() * weighted.length)] ?? discoveries[0];
    recentSurprisesRef.current = [next.id, ...recentSurprisesRef.current.filter(id => id !== next.id)].slice(0, 6);
    setActive(next);
    setLens(undefined);
    setLensLoading(false);
    setPath([]);
    if (reveal) setPanelOpen(true);
    setMode('discover');
  };

  const selectCamera = (camera: PublicCamera) => {
    setActive(discoveryForCamera(camera));
    setLens(undefined);
    setLensLoading(false);
    setPath([]);
    setPanelOpen(true);
    setMode('discover');
  };

  const selectDiscovery = (discovery: Discovery, point?: { lat: number; lon: number }, preservePath = false) => {
    if (point) {
      void probePlace(point);
      return;
    }
    setActive(discovery);
    setLens(undefined);
    setLensLoading(false);
    if (!preservePath) setPath([discovery]);
    setPanelOpen(true);
    setMode('discover');
  };

  const probePlace = async (point: { lat: number; lon: number }, availableDiscoveries = discoveries) => {
    setLens(undefined);
    setLensLoading(false);
    setPath([]);
    setPanelOpen(true);
    setMode('discover');
    setActive({
      id: 'place-pulse-loading', template: 'atmosphere', title: 'Reading this point on Earth', kicker: 'Direct exploration', visual: 'orbital', score: 70, freshness: 'listening now',
      location: { lat: point.lat, lon: point.lon, label: `${point.lat.toFixed(1)}°, ${point.lon.toFixed(1)}°` },
      summary: 'Elsewhere is reverse-geocoding this point and reading current public atmospheric data before connecting it to nearby live signals.',
      facts: [], sources: [], related: []
    });
    try {
      const response = await fetch(`/api/place?lat=${point.lat}&lon=${point.lon}`);
      const data = await response.json();
      const place = data.place;
      const nearest = availableDiscoveries
        .map(d => ({ d, distance: angularDistance(point.lat, point.lon, d.location.lat, d.location.lon) }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 3)
        .map(({ d, distance }) => ({ id: d.id, title: d.title, reason: `${Math.round(distance)}° away · ${placeConnectionReason(d, distance)}`, strength: Math.max(1, Math.round(100 - distance)) }));
      setActive({
        id: `place-${point.lat.toFixed(2)}-${point.lon.toFixed(2)}`, template: 'atmosphere', title: `A live pulse from ${place.label}`, kicker: 'You found this place', visual: place.country ? 'city' : 'ocean', score: 72, freshness: 'current conditions',
        location: { lat: point.lat, lon: point.lon, label: place.label },
        summary: place.hook ?? 'You selected this point directly. Elsewhere is grounding it in current modeled weather, air quality and geography, then connecting it to the nearest concurrent live signals rather than pretending local events are known.',
        facts: place.facts ?? [], connections: nearest,
        mediaImage: place.mediaImage, mediaAlt: place.mediaAlt,
        sources: place.sources ?? [],
        related: ['Nearby cameras', 'Historical comparison', 'Nearby signals', 'Night lights']
      });
    } catch {
      setActive(current => current ? { ...current, title: 'This point is hard to read right now', summary: 'The public place/weather services did not answer. No local claim is made.', facts: [{ label: 'Evidence', value: 'Unavailable', kind: 'question' }] } : current);
    }
  };

  useEffect(() => {
    // Recover from stale-chunk crashes after a redeploy: old HTML references chunks
    // that no longer exist, so reload once to fetch the fresh document.
    const onError = (event: ErrorEvent) => {
      const message = String(event?.error?.message ?? event?.message ?? '');
      if (/ChunkLoadError|Loading chunk \d+ failed/.test(message) && !sessionStorage.getItem('chunk-reload')) {
        sessionStorage.setItem('chunk-reload', '1');
        window.location.reload();
      }
    };
    window.addEventListener('error', onError);
    return () => window.removeEventListener('error', onError);
  }, []);

  useEffect(() => {
    const openHash = () => {
      const hash = decodeURIComponent(window.location.hash.replace(/^#/, ''));
      if (!hash) return;
      if (hash.startsWith('place=')) {
        const [hashLat, hashLon] = hash.slice(6).split(',').map(Number);
        if (Number.isFinite(hashLat) && Number.isFinite(hashLon)) void probePlace({ lat: hashLat, lon: hashLon });
        return;
      }
      const hashId = hash.replace(/^investigate-/, '');
      const targetInvestigation = investigations.find(item => item.id === hashId || `investigate-${item.id}` === hash);
      if (targetInvestigation) {
        setSelectedInvestigation(targetInvestigation);
        setMode('investigate');
        return;
      }
      if (hash.startsWith('camera-pin-')) {
        const camera = publicCameras.find(item => `camera-pin-${item.id}` === hash);
        if (camera) selectCamera(camera);
        else {
          setActive(unavailableSharedDiscovery(hash));
          setMode('discover');
          setPanelOpen(true);
        }
        return;
      }
      const targetDiscovery = discoveries.find(item => item.id === hash);
      if (targetDiscovery) selectDiscovery(targetDiscovery);
      else {
        setActive(unavailableSharedDiscovery(hash));
        setMode('discover');
        setPanelOpen(true);
      }
    };
    window.addEventListener('hashchange', openHash);
    return () => window.removeEventListener('hashchange', openHash);
  }, [discoveries, investigations]);

  const followConnection = (connectionId: string) => {
    const match = discoveries.find(d => d.id === connectionId);
    if (!match || !active) return;
    setPath(current => {
      const base = current.length && current[current.length - 1]?.id === active.id ? current : [active];
      return [...base.filter(d => d.id !== match.id), match];
    });
    selectDiscovery(match, undefined, true);
  };

  const exploreRelated = async (label: string) => {
    if (!active) return;
    setLensLoading(true);
    setLens(undefined);
    setPanelOpen(true);
    setMode('discover');
    // Resolve named topics to the real cards/investigations they refer to before falling
    // back to a synthesized evidence lens — a tap on "Wildest water" must open the actual
    // investigation, not generic weather at the current card's coordinates.
    const norm = label.toLowerCase().trim();
    const directDiscovery = discoveries.find(d => d.id === label || d.id === norm || d.title.toLowerCase() === norm);
    if (directDiscovery) { selectDiscovery(directDiscovery); setLensLoading(false); return; }
    // Truncated or partial titles: references sometimes carry the beginning of a
    // dynamically-generated title (buoy names, measured values change). A long
    // label that prefixes exactly one live title resolves to that card.
    if (norm.length >= 15) {
      const prefixMatches = discoveries.filter(d => d.title.toLowerCase().startsWith(norm));
      if (prefixMatches.length >= 1) { selectDiscovery(prefixMatches.sort((a, b) => b.score - a.score)[0]); setLensLoading(false); return; }
    }
    // Slug references ('storm-deepening') resolve by id prefix — convergence links use stable ids.
    if (norm.length >= 8 && !discoveries.some(d => d.id === norm)) {
      const idMatches = discoveries.filter(d => d.id.startsWith(norm));
      if (idMatches.length >= 1) { selectDiscovery(idMatches.sort((a, b) => b.score - a.score)[0]); setLensLoading(false); return; }
    }
    // Trailing-dash labels are id prefixes ('quake-', 'radio-') — resolve to the
    // best-scored matching card rather than falling through to local weather.
    if (label.endsWith('-')) {
      const prefixed = discoveries.filter(d => d.id.startsWith(label)).sort((a, b) => b.score - a.score)[0];
      if (prefixed) { selectDiscovery(prefixed); setLensLoading(false); return; }
    }
    const directInvestigation = investigations.find(i => i.id === label || i.id === norm || i.title.toLowerCase() === norm);
    if (directInvestigation) { selectInvestigation(directInvestigation); setLensLoading(false); return; }
    const topicAliases: Array<[RegExp, { invId?: string; discPrefix?: string; discId?: string }]> = [
      [/wildest water|southern ocean waves|storm surge|portugal coastal currents/i, { invId: 'wildest-water-live' }],
      [/polar extremes|aurora watch/i, { discPrefix: 'polar-extremes' }],
      [/terminator/i, { discPrefix: 'terminator-' }],
      [/sea vs the moon|defying the moon|tide/i, { discId: 'sea-defies-moon' }],
      [/measured planet/i, { invId: 'measured-planet-live' }],
      [/the ocean,? measured/i, { discId: 'ocean-measured-now' }],
      [/carbon intensity|grid/i, { discId: 'uk-grid-wind-pulse' }],
      [/keeling|co2|carbon dioxide/i, { discId: 'keeling-curve-live' }],
      [/extremes right now|earth'?s extremes/i, { discId: 'earth-extremes-now' }],
      [/significant earthquakes/i, { discPrefix: 'quake-' }],
      [/storms on the board|emergency board/i, { discId: 'planet-emergency-board' }],
      [/storm deepening/i, { discId: 'storm-deepening-now' }],
      [/seismic-drum|seismometer|earth humming/i, { discId: 'earth-humming-live' }],
      [/seismic|aftershock|tsunami/i, { invId: 'seismic-pulse-week' }],
      [/solar wind|solar wind speed/i, { discId: 'solar-wind-stream' }],
      [/upcoming launches|launch cadence/i, { invId: 'orbital-cadence' }],
      [/air quality|air divide/i, { invId: 'air-divide-now' }],
      [/attention gap|sudan/i, { invId: 'crisis-attention-index' }],
      [/volcano|eruption/i, { invId: 'volcano-unrest-live' }],
      [/empty.sky|airspace/i, { invId: 'empty-sky-audit' }],
      [/wildlife|species|spotted/i, { discPrefix: 'wildlife-pulse' }],
      [/radio|broadcast/i, { discPrefix: 'radio-' }],
      [/night lights|city cameras/i, { discId: 'airborne-now' }]
    ];
    for (const [pattern, target] of topicAliases) {
      if (!pattern.test(label)) continue;
      if (target.invId) {
        const inv = investigations.find(i => i.id === target.invId);
        if (inv) { selectInvestigation(inv); setLensLoading(false); return; }
      }
      const disc = target.discId ? discoveries.find(d => d.id === target.discId) : target.discPrefix ? discoveries.find(d => d.id.startsWith(target.discPrefix as string)) : undefined;
      if (disc) { selectDiscovery(disc); setLensLoading(false); return; }
    }
    if (label.toLowerCase().includes('nearby signals')) {
      setLens({ topic: label, retrievedAt: new Date().toISOString(), facts: (active.connections ?? []).map(c => ({ label: c.title, value: c.reason, kind: 'interpretation' })) });
      setLensLoading(false);
      return;
    }
    try {
      const params = new URLSearchParams({ topic: label, label: active.location.label, subject: active.title, lat: String(active.location.lat), lon: String(active.location.lon) });
      if (active.entityId) params.set('entityId', active.entityId);
      if (active.occurredAt) params.set('occurredAt', active.occurredAt);
      const response = await fetch(`/api/context?${params}`);
      const data = await response.json();
      setLens(data.lens ?? { topic: label, facts: [{ label: 'Evidence', value: 'Unavailable', kind: 'question' }] });
    } catch {
      setLens({ topic: label, facts: [{ label: 'Evidence', value: 'Unavailable', kind: 'question' }] });
    } finally { setLensLoading(false); }
  };

  const advanceTour = () => {
    const tour = tourRef.current;
    const valid = tour.order.filter(id => discoveries.some(d => d.id === id));
    // Fold in discoveries that arrived after the tour started — viewers shouldn't
    // miss newly featured moments until they restart.
    for (const d of discoveries) if (!valid.includes(d.id) && !d.unavailable) valid.push(d.id);
    if (!valid.length) { surprise(false); return; }
    tour.idx = (tour.idx + 1) % valid.length;
    tour.order = valid;
    const next = discoveries.find(d => d.id === valid[tour.idx]);
    if (!next) { surprise(false); return; }
    setTourProgress({ idx: tour.idx + 1, total: valid.length });
    setActive(next);
    setLens(undefined);
    setLensLoading(false);
    setPath([]);
    setMode('discover');
  };

  useEffect(() => {
    if (!watching || discoveries.length < 2) return;
    const dwell = active?.mediaVideo || active?.mediaAudio || active?.visual === 'nasa-live' ? 26000 : 12000;
    const timer = window.setTimeout(() => advanceTour(), dwell);
    return () => window.clearTimeout(timer);
  });

  const locationLine = useMemo(() => active ? `${active.location.label} · ${active.freshness}` : 'Reading live Earth signals', [active]);
  const inv = selectedInvestigation ?? investigations[0];
  const globeFocus = mode === 'investigate' && inv ? { id: inv.id, location: inv.location } : active?.unavailable ? undefined : active;

  useEffect(() => {
    if (typeof window === 'undefined' || loading) return;
    let hash = '';
    if (mode === 'investigate' && inv) hash = `investigate-${inv.id}`;
    if (mode === 'discover' && active) hash = active.id.startsWith('place-') ? `place=${active.location.lat.toFixed(4)},${active.location.lon.toFixed(4)}` : active.id;
    if (hash) window.history.replaceState(null, '', `${window.location.pathname}#${encodeURIComponent(hash)}`);
  }, [active?.id, active?.location.lat, active?.location.lon, mode, inv?.id, loading]);


  const selectInvestigation = (investigation: Investigation) => {
    setSelectedInvestigation(investigation);
    setMode('investigate');
  };

  return <main className={`mode-${mode} ${panelOpen ? 'panel-open' : 'panel-closed'} ${watching ? 'watching' : ''}`}>
    <Globe active={globeFocus} discoveries={layerOn('signals') ? discoveries : []} investigations={investigations} cameras={layerOn('cameras') ? publicCameras : []} sky={layerOn('aircraft') ? sky : []} layers={layers ? { ...layers, quakes: layerOn('quakes') ? layers.quakes : [], fires: layerOn('fires') ? layers.fires : [], storms: layerOn('storms') ? layers.storms : [], aurora: layerOn('aurora') ? layers.aurora : [], ships: layerOn('ships') ? layers.ships : [], military: layerOn('military') ? layers.military : [], wildlife: layerOn('wildlife') ? (layers as any).wildlife : [] } : layers} onSelect={selectDiscovery} onSelectCamera={selectCamera} onSelectInvestigation={selectInvestigation} onBackgroundTap={() => { setPanelOpen(false); setLayerObject(null); }} onSelectLayerObject={(obj) => {
      setPanelOpen(false);
      // Natural events often have a full card in the feed — link the preview to it so
      // one more tap opens the complete picture.
      if (!obj.discoveryId && !obj.cameraId && !obj.investigationId) {
        // Match the tapped natural event to its full card semantically, not just by
        // proximity: a tap on one quake must never open a *different* quake's evidence.
        // Earthquakes get a tight radius because layer points and cards share USGS
        // coordinates (same event = same position); fires/storms/volcanoes are looser
        // because the layer detections and the EONET/GDACS cards come from different
        // instruments measuring the same event at slightly different positions.
        const kindWords: Record<string, { re: RegExp; radius: number }> = {
          earthquake: { re: /quake|earthquake|seismic/i, radius: .35 },
          wildfire: { re: /fire|wildfire/i, radius: 1.6 },
          storm: { re: /storm|cyclone|hurricane|typhoon/i, radius: 1.6 },
          volcano: { re: /volcano|eruption/i, radius: 1.6 }
        };
        const matcher = kindWords[obj.kind];
        if (matcher) {
          const match = discoveries
            .filter(d => !d.unavailable && matcher.re.test(`${d.id} ${d.title}`) && angularDistance(obj.lat, obj.lon, d.location.lat, d.location.lon) < matcher.radius)
            .sort((a, b) => angularDistance(obj.lat, obj.lon, a.location.lat, a.location.lon) - angularDistance(obj.lat, obj.lon, b.location.lat, b.location.lon))[0];
          if (match) obj = { ...obj, discoveryId: match.id };
        }
      }
      setLayerObject(obj);
    }} />
    <header className="topbar">
      <div className="brand"><Globe2 size={22} /><span>Elsewhere</span></div>
      <nav>
        <button className={mode === 'discover' ? 'active' : ''} onClick={() => setMode('discover')}><Compass size={16} />Discover</button>
        <button className={mode === 'investigate' ? 'active' : ''} onClick={() => setMode('investigate')}><Newspaper size={16} />Investigate</button>
      </nav>
    </header>

    <section className="heroCopy">
      <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .9, delay: .3 }}>Live Earth intelligence</motion.p>
      <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.1, delay: .55 }}>Discover what’s happening.<br /><span>Understand what it means.</span></motion.h1>
      <motion.p className="interactionHint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1, delay: 1.15 }}>Drag Earth · tap a glowing dot · double-tap open ground to read it · {cameraCoverage().total} look-ins</motion.p>
      {memoryNote && <motion.button className="memoryNote" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .8, delay: 1.4 }} onClick={() => setMemoryNote(undefined)}>
        {memoryNote.count} new live moments since {new Date(memoryNote.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} — including “{memoryNote.highlight}”
      </motion.button>}
    </section>

    <AnimatePresence>
      {breaking && <motion.button className="breakingToast" initial={{ opacity: 0, y: -18, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }} transition={{ type: 'spring', damping: 24, stiffness: 300 }} onClick={() => { selectDiscovery(breaking); setBreaking(undefined); }}>
        <span className="breakingLabel">Just detected</span>
        <b>{breaking.title}</b>
        <small>tap to travel there</small>
      </motion.button>}
      {activeCataclysm && <motion.button className="cataclysmBanner" initial={{ opacity: 0, y: -18, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }} transition={{ type: 'spring', damping: 24, stiffness: 300 }} onClick={() => { selectDiscovery(activeCataclysm); setDismissedCataclysms(prev => prev.includes(activeCataclysm.id) ? prev : [...prev, activeCataclysm.id]); }}>
        <span className="cataclysmLabel">Cataclysm in progress</span>
        <b>{activeCataclysm.title}</b>
        <small>tap to witness it live</small>
        <em className="cataclysmDismiss" onClick={e => { e.stopPropagation(); setDismissedCataclysms(prev => [...prev, activeCataclysm.id]); }}>dismiss</em>
      </motion.button>}
      {geoNotice && <motion.div className="breakingToast geoNotice" initial={{ opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{geoNotice}</motion.div>}
    </AnimatePresence>

    {layers && (layers.quakes.length + layers.fires.length + layers.storms.length > 0) && <div className={`layerLegend interactive${active ? ' dimmed' : ''}`} aria-label="Toggle what shows on Earth">
      <button className={layerOn('quakes') ? 'on' : 'off'} onClick={() => toggleLayer('quakes')} title="Toggle earthquakes"><i className="dotQuake" />quakes</button>
      {layers.fires.length > 0 && <button className={layerOn('fires') ? 'on' : 'off'} onClick={() => toggleLayer('fires')} title="Toggle fires"><i className="dotFire" />fires</button>}
      {layers.storms.length > 0 && <button className={layerOn('storms') ? 'on' : 'off'} onClick={() => toggleLayer('storms')} title="Toggle storms"><i className="dotStorm" />storms</button>}
      {layers.aurora?.length > 0 && <button className={layerOn('aurora') ? 'on' : 'off'} onClick={() => toggleLayer('aurora')} title="Toggle aurora oval"><i className="dotAurora" />aurora</button>}
      <button className={layerOn('aircraft') ? 'on' : 'off'} onClick={() => toggleLayer('aircraft')} title="Toggle aircraft"><i className="dotSky" />aircraft</button>
      {layers.ships?.length > 0 && <button className={layerOn('ships') ? 'on' : 'off'} onClick={() => toggleLayer('ships')} title="Toggle ships"><i className="dotShip" />ships</button>}
      {layers.military?.length > 0 && <button className={layerOn('military') ? 'on' : 'off'} onClick={() => toggleLayer('military')} title="Toggle military aircraft"><i className="dotMil" />military</button>}
      {(layers as any).wildlife?.length > 0 && <button className={layerOn('wildlife') ? 'on' : 'off'} onClick={() => toggleLayer('wildlife')} title="Recent wildlife sightings reported by naturalists (iNaturalist)"><i className="dotWildlife" />wildlife</button>}
      <button className={layerOn('signals') ? 'on' : 'off'} onClick={() => toggleLayer('signals')} title="Toggle live signal cards"><i className="dotSignal" />signals</button>
      <button className={layerOn('cameras') ? 'on' : 'off'} onClick={() => toggleLayer('cameras')} title="Toggle cameras"><i className="dotCam" />cameras</button>
    </div>}
      {layerObject && (() => {
        const expandDiscovery = layerObject.discoveryId ? discoveries.find(d => d.id === layerObject.discoveryId) : undefined;
        const expandCamera = layerObject.cameraId ? publicCameras.find(c => c.id === layerObject.cameraId) : undefined;
        const expandInvestigation = layerObject.investigationId ? investigations.find(i => i.id === layerObject.investigationId) : undefined;
        const expandable = Boolean(expandDiscovery || expandCamera || expandInvestigation);
        const expand = () => {
          setLayerObject(null);
          if (expandDiscovery) selectDiscovery(expandDiscovery);
          else if (expandCamera) selectCamera(expandCamera);
          else if (expandInvestigation) selectInvestigation(expandInvestigation);
        };
        return (
          <div className={`layerObjectChip ${expandable ? 'expandable' : ''}`} onClick={() => { if (expandable) expand(); }}>
            <div className="layerObjectChipBody">
              <strong>{layerObject.label}</strong>
              {layerObject.detail && <span>{layerObject.detail}</span>}
              <em>{layerObject.kind}{layerObject.variant && layerObject.variant !== layerObject.kind ? ` · ${layerObject.variant}` : ''}{layerObject.heading !== undefined ? ` · heading ${layerObject.heading}°` : ''} · {Math.abs(layerObject.lat).toFixed(1)}°{layerObject.lat >= 0 ? 'N' : 'S'} {Math.abs(layerObject.lon).toFixed(1)}°{layerObject.lon >= 0 ? 'E' : 'W'}</em>
              {expandable && <em className="chipExpandHint">Tap for the full picture →</em>}
            </div>
            {expandable && <button className="chipOpen" aria-label="Open full view" onClick={(e) => { e.stopPropagation(); expand(); }}>Open</button>}
            <button aria-label="Dismiss" onClick={(e) => { e.stopPropagation(); setLayerObject(null); }}>✕</button>
          </div>
        );
      })()}


    <div className="actionDock">
      <button className="surprise" onClick={() => surprise()} disabled={loading}><Shuffle size={20} />{loading ? 'Listening…' : 'Surprise Me'}</button>
      {showInstallHint && !panelOpen && <button className="installHint" onClick={() => { setShowInstallHint(false); window.localStorage.setItem('elsewhere-install-hint-dismissed', '1'); }}>Add Elsewhere to your Home Screen — Share <span aria-hidden>⎋</span> then “Add to Home Screen” · tap to dismiss</button>}
      <button className="watch" aria-label="Read the sky above you" onClick={() => {
        if (!navigator.geolocation) { setGeoNotice('Location is not available in this browser'); window.setTimeout(() => setGeoNotice(undefined), 6000); return; }
        navigator.geolocation.getCurrentPosition(
          // Round to ~1 km before coordinates ever leave the device: everything the place
          // probe reads (weather grid, aircraft within 100 nm, nearest cameras) is far coarser.
          pos => void probePlace({ lat: Math.round(pos.coords.latitude * 100) / 100, lon: Math.round(pos.coords.longitude * 100) / 100 }),
          (err) => {
            const denied = err?.code === 1;
            setGeoNotice(denied
              ? 'Location permission was declined — tap anywhere on Earth instead'
              : 'Could not fix your position just now — tap anywhere on Earth instead');
            window.setTimeout(() => setGeoNotice(undefined), 7000);
          },
          { timeout: 8000, maximumAge: 300000 }
        );
      }}><LocateFixed size={17} />My sky</button>
      <button className={`${watching ? 'watch active' : 'watch'}${tourHint && !watching ? ' pulseHint' : ''}`} onClick={() => {
        if (!watching) {
          window.localStorage.setItem('elsewhere-toured', '1');
          setTourHint(false);
          // Tour mode: rank everything happening right now — live video and imagery first —
          // then walk the planet best-first instead of randomly.
          const ranked = [...discoveries].sort((a, b) => {
            const rank = (d: Discovery) => d.score + (d.mediaVideo || d.visual === 'nasa-live' ? 30 : d.mediaImage ? 12 : 0) + ((d.facts ?? []).some(f => f.label === 'Convergent evidence') ? 15 : 0);
            return rank(b) - rank(a);
          });
          // Geographic diversity: greedy farthest-hop ordering. Each stop picks
          // the best-ranked remaining card at least ~15 degrees of longitude or
          // a continent away from the previous one when possible — the tour
          // should feel like traveling the whole planet, not camping one region.
          const dist = (a: Discovery, b: Discovery) => {
            const dLat = Math.abs(a.location.lat - b.location.lat);
            const dLon = Math.min(Math.abs(a.location.lon - b.location.lon), 360 - Math.abs(a.location.lon - b.location.lon));
            return Math.hypot(dLat, dLon);
          };
          const woven: Discovery[] = [];
          const pool = [...ranked];
          while (pool.length) {
            const last = woven[woven.length - 1];
            let pick = 0;
            if (last) {
              const farIdx = pool.findIndex(d => dist(d, last) > 25);
              if (farIdx !== -1) pick = farIdx;
            }
            woven.push(pool.splice(pick, 1)[0]);
          }
          tourRef.current = { order: woven.map(d => d.id), idx: -1 };
          setTourProgress(undefined);
          setWatching(true);
          window.setTimeout(() => advanceTour(), 60);
        } else {
          setWatching(false);
          setTourProgress(undefined);
        }
      }}><Play size={17} />{watching ? (tourProgress ? `Tour ${tourProgress.idx}/${tourProgress.total}` : 'Tour live') : 'Tour'}</button>
      <button className={browseOpen ? 'watch active' : 'watch'} onClick={() => setBrowseOpen(!browseOpen)} aria-label="Browse everything happening now by category"><LayoutGrid size={17} />Browse</button>
      <button className="ambient" onClick={() => setHelpOpen(true)} aria-label="How Elsewhere works and its data sources"><HelpCircle size={17} />About</button>
      <button className={ambient ? 'ambient active' : 'ambient'} onClick={() => setAmbient(!ambient)} aria-label="Toggle ambient sound">{ambient ? <Volume2 size={17} /> : <VolumeX size={17} />}{ambient ? 'Sound on' : 'Sound'}</button>
      <button className="share" onClick={shareCurrent} aria-label="Copy link to this view">{copied ? <Check size={17} /> : <Share2 size={17} />}{copied ? 'Copied' : 'Share'}</button>
    </div>

    {browseOpen && <div className="overlayShade" onClick={() => setBrowseOpen(false)}>
      <div className="overlayPanel browsePanel" onClick={e => e.stopPropagation()}>
        <button className="panelClose" aria-label="Close" onClick={() => setBrowseOpen(false)}><X size={17} /></button>
        <h3>Everything happening right now</h3>
        {cataclysms.length > 0 && <div className="browseGroup cataclysmGroup">
          <h4 className="cataclysmHead">Cataclysms — major events happening now<span>{cataclysms.length}</span></h4>
          {cataclysms.map(d => <button key={d.id} className="browseItem cataclysmItem" onClick={() => { setBrowseOpen(false); selectDiscovery(d); }}>
            <b>{d.title}</b>
            <small><em className="cataclysmDot">● CATACLYSM</em> · {d.freshness}</small>
          </button>)}
        </div>}
        {favorites.length > 0 && <div className="browseGroup favGroup">
          <h4>Favorites<span>{favorites.length} saved</span></h4>
          <div className="favRow">{favorites.map(f => {
            const live = discoveries.find(d => d.id === f.id);
            return <button key={f.id} className="browseItem favItem" onClick={() => { setBrowseOpen(false); if (live) selectDiscovery(live); else selectDiscovery(f); }}>
              <b>{f.title}</b>
              <small>{live ? <em className="liveDot">● still live</em> : <em>favorited earlier</em>}</small>
            </button>;
          })}</div>
        </div>}
        <p className="overlaySub">{discoveries.length} live signals, measured or observed within the last hour — grouped by what part of the planet they belong to. Best first in each group.</p>
        {(() => {
          // Live right now: only cards with a genuine live window — video, audio,
          // refreshing imagery or instrument traces. Stories without one are
          // passed up, per the product bar.
          // Mirrors LiveImage's refresh list exactly — if the panel auto-refreshes it, it's a live window.
          const hasLiveWindow = (d: Discovery) => Boolean(d.mediaVideo || d.mediaAudio || d.visual === 'nasa-live' || (d.mediaImage && (/nesdis\.noaa\.gov|timeseriesplot|embed\.skylinewebcams|images\.webcamgalore\.com|services\.swpc\.noaa\.gov|sdo\.gsfc\.nasa\.gov|seismogram|images\.antarctica\.gov\.au|data:image\/svg/.test(d.mediaImage))));
          const newsRelevant = (d: Discovery) => !/^(camera|radio|iss|humanity|epic|antarctic|goes|human|night|swell|silent|unwitnessed|unexplained)/.test(d.id);
          const liveNow = discoveries.filter(hasLiveWindow).sort((a, b) => (Number(Boolean((b as any).inNews) && newsRelevant(b)) - Number(Boolean((a as any).inNews) && newsRelevant(a))) || b.score - a.score).slice(0, 10);
          if (!liveNow.length) return null;
          return <div className="browseGroup liveNowGroup">
            <h4>Live right now — tune in<span>{liveNow.length} windows open</span></h4>
            {liveNow.map(d => <button key={d.id} className="browseItem liveNowItem" onClick={() => { setBrowseOpen(false); selectDiscovery(d); }}>
              <b>{d.title}</b>
              <small><em className="liveDot">● LIVE</em>{newsRelevant(d) ? ((d as any).inNews ? <em className="inNewsBadge">in the news</em> : <em className="unreportedBadge">not in the news yet</em>) : null} · {d.freshness}</small>
            </button>)}
          </div>;
        })()}
        {([
          ['Ocean', (d: Discovery) => d.template === 'ocean'],
          ['Solid Earth', (d: Discovery) => d.template === 'geology' || d.template === 'wildfire'],
          ['Sky & atmosphere', (d: Discovery) => d.template === 'atmosphere'],
          ['Human systems', (d: Discovery) => d.template === 'city'],
          ['Space & orbit', (d: Discovery) => d.template === 'orbit' || d.template === 'launch']
        ] as Array<[string, (d: Discovery) => boolean]>).map(([cat, match]) => {
          const items = discoveries.filter(match).sort((a, b) => b.score - a.score);
          if (!items.length) return null;
          return <div key={cat} className="browseGroup">
            <h4>{cat}<span>{discoveries.filter(match).length} live</span></h4>
            {items.map(d => <button key={d.id} className="browseItem" onClick={() => { setBrowseOpen(false); selectDiscovery(d); }}>
              <b>{d.title}</b>
              <small>{d.kicker} · {d.freshness}</small>
            </button>)}
          </div>;
        })}
        {investigations.length > 0 && <div className="browseGroup">
          <h4>Deeper investigations<span>{investigations.length} live</span></h4>
          {investigations.map(i2 => <button key={i2.id} className="browseItem investigationItem" onClick={() => { setBrowseOpen(false); selectInvestigation(i2); }}>
            <b>{i2.title}</b>
            <small>confidence {i2.confidence}%</small>
          </button>)}
        </div>}
      </div>
    </div>}

    {helpOpen && <div className="overlayShade" onClick={() => setHelpOpen(false)}>
      <div className="overlayPanel helpPanel" onClick={e => e.stopPropagation()}>
        <button className="panelClose" aria-label="Close" onClick={() => setHelpOpen(false)}><X size={17} /></button>
        <h3>Discover what's happening. Understand what it means.</h3>
        <p className="overlaySub">Elsewhere reads the planet's public instruments in real time — every card you see is live data, measured or observed within the last hour. Nothing here is a stock photo or a simulation of the present.</p>
        <div className="helpSteps">
          <div><b>Surprise Me</b><p>Jumps you somewhere interesting on Earth right now — a storm being measured, a volcano restless, a city waking up.</p></div>
          <div><b>Tour</b><p>The planet performs: the best live moments ranked and woven across continents, auto-advancing. Press once, just watch.</p></div>
          <div><b>Read the planet directly</b><p>Tap a glowing dot for its live story. Double-tap open ground — ocean, desert, ice — and Elsewhere reads that exact place: weather, aircraft overhead, nearest cameras, hazards, the satellites above it. Tap the empty globe to close what you're reading.</p></div>
          <div><b>My sky</b><p>Reads what is directly above you right now. Coordinates are rounded to ~1 km on your device before anything leaves it.</p></div>
          <div><b>Browse</b><p>Everything happening at once, grouped by ocean, earth, sky, human systems and space. The layer chips on the globe switch quakes, fires, aircraft, ships, cameras and signals on and off the planet.</p></div>
          <div><b>Investigations</b><p>Deeper stories built by combining weak signals — instruments agreeing across thousands of kilometers, absences that are themselves evidence, events not yet in any news feed.</p></div>
        </div>
        <details className="sourcesDirectory"><summary>The public data behind this — {(() => { const urls = new Set<string>(); discoveries.forEach(d => d.sources?.forEach((s: any) => urls.add(s.url))); investigations.forEach(i2 => i2.sources?.forEach((s: any) => urls.add(s.url))); return urls.size; })()} live sources</summary>
          <p className="overlaySub">Every source is a free public feed — no keys, no scraping, no private data. These are instruments and observations humanity publishes openly; Elsewhere just listens to all of them at once.</p>
          {(() => {
            const byUrl = new Map<string, string>();
            discoveries.forEach(d => d.sources?.forEach((s: any) => byUrl.set(s.url, s.label)));
            investigations.forEach(i2 => i2.sources?.forEach((s: any) => byUrl.set(s.url, s.label)));
            return [...byUrl.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([url, label]) => <a key={url} href={url} target="_blank">{label}</a>);
          })()}
        </details>
      </div>
    </div>}

    <AnimatePresence>
      {mode === 'discover' && active && panelOpen && <motion.aside key={active.id} className="discoveryPanel" initial={{ opacity: 0, y: 42, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 26, scale: .985 }} transition={{ type: 'spring', damping: 26, stiffness: 230 }}>
        <button className="panelClose" aria-label="Hide discovery" onClick={() => setPanelOpen(false)}><X size={17} /></button>
        <button className={`panelFav ${favorites.some(f => f.id === active.id) ? 'faved' : ''}`} aria-label={favorites.some(f => f.id === active.id) ? 'Remove from favorites' : 'Favorite this signal'} onClick={() => toggleFavorite(active)}><Heart size={16} fill={favorites.some(f => f.id === active.id) ? 'currentColor' : 'none'} /></button>
        <div className="panelMedia">{active.visual === 'nasa-live' ?
          <LiveVideo title="NASA live video" src="https://www.youtube.com/embed/ROboUHfPUrU?rel=0&autoplay=1&mute=1&playsinline=1" autoPlay /> : active.mediaVideo ?
          <LiveVideo title={`${active.title} live video`} src={active.mediaVideo} autoPlay /> : active.mediaAudio ?
          <LiveAudio src={active.mediaAudio} station={active.title.split('—')[0].trim()} place={active.location.label} autoPlay={watching} /> :
          <><VisualMotif kind={active.visual} />{active.mediaImage && <LiveImage src={active.mediaImage} alt={active.mediaAlt ?? active.title} />}</>}
          {active.visual !== 'nasa-live' && !active.mediaVideo && !active.mediaAudio && <div className="mediaTag"><Radio size={13} />{active.mediaImage ? (active.mediaImage.includes('nesdis.noaa.gov') ? 'Near-real-time satellite imagery' : active.mediaImage.includes('embed.skylinewebcams.com') ? 'Live camera image · refreshing' : active.mediaImage.includes('images.antarctica.gov.au') ? 'Live camera frame — refreshing every ~15 min' : active.mediaImage.includes('timeseriesplot') ? 'Live instrument trace — updating' : active.mediaImage.startsWith('data:image/svg') ? 'Live data visualization — rendered from current readings' : 'Latest public Earth imagery') : 'Animated evidence visualization'}</div>}
        </div>
        <div className="panelBody">
          <div className="eyebrow"><Sparkles size={14} />{active.kicker}</div>
          <h2>{active.title}</h2>
          <p className="location">{locationLine}</p>
          <p className="summary">{active.summary}</p>
          <div className="factGrid">{active.facts.map(f => <div key={f.label} className={`fact ${f.kind}`}><span>{f.label}</span><strong>{f.value}</strong><em>{kindLabel[f.kind]}</em></div>)}</div>
          {path.length > 1 && <div className="evidencePath"><span>Evidence path</span><div>{path.map((d, i) => <button key={`${d.id}-${i}`} onClick={() => selectDiscovery(d, undefined, true)} className={d.id === active.id ? 'active' : ''}>{d.title}</button>)}</div></div>}
          {Boolean(active.connections?.length) && <div className="connections"><span>Connected signals</span>{active.connections?.map(c => <button key={c.id} onClick={() => followConnection(c.id)}><b>{c.title}</b><small>{c.reason}</small></button>)}</div>}
          {Boolean((active as any).unavailable) && discoveries.length > 0 && <div className="connections"><span>Meanwhile — live right now</span>{[...discoveries].sort((a, b) => b.score - a.score).slice(0, 3).map(d => <button key={d.id} onClick={() => selectDiscovery(d, undefined, true)}><b>{d.title}</b><small>live in the current feed</small></button>)}</div>}
          {(() => {
            const parents = investigations.filter(i => i.liveLinks?.some(l => l.discoveryId === active.id));
            return parents.length ? <div className="rabbit"><span>Part of the investigation</span>{parents.map(i => <button key={i.id} onClick={() => selectInvestigation(i)}>{i.title}<ArrowRight size={13} /></button>)}</div> : null;
          })()}
          {Boolean(active.related.length) && <div className="rabbit"><span>Explore further</span>{active.related.map(r => {
            // Id references render as the target card's own words, not a raw slug.
            const target = discoveries.find(d => d.id === r);
            const label = target ? (target.kicker || target.title.split('—')[0].trim()).replace(/^The /, 'the ').slice(0, 60) : r;
            return <button key={r} onClick={() => exploreRelated(r)}>{label}<ArrowRight size={13} /></button>;
          })}</div>}
          {lensLoading && <div className="contextLens"><b>Reading local evidence…</b></div>}
          {lens && <div className="contextLens"><b>{lens.topic}</b>{lens.retrievedAt && <small className="lensTime">retrieved {new Date(lens.retrievedAt).toLocaleTimeString()}</small>}{Boolean(lens.videos?.length) && <CameraLookins videos={lens.videos} />}<div className="lensGrid">{lens.facts?.map((f: any) => <div key={f.label} className={`lensFact ${f.kind}`}><span>{f.label}</span><p>{f.value}</p></div>)}</div></div>}
          <details className="sources"><summary>Evidence and sources</summary>{active.sources.map(s => <a key={s.url} href={s.url} target="_blank">{s.label}<small>{new Date(s.retrievedAt).toLocaleTimeString()}</small></a>)}</details>
        </div>
      </motion.aside>}

      {mode === 'investigate' && inv && <motion.aside key={inv.id} className="discoveryPanel investigation" initial={{ opacity: 0, y: 42 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 26 }}>
        {inv.mediaImage && <div className="panelMedia"><VisualMotif kind="orbital" /><LiveImage src={inv.mediaImage} alt={inv.mediaAlt ?? inv.title} /><div className="mediaTag"><Satellite size={13} /> {inv.mediaImage.includes('nesdis.noaa.gov') ? 'Near-real-time satellite imagery' : 'Latest satellite swath'}</div></div>}
        <div className="panelBody investigationBody">
        <div className="investHeader"><div><div className="eyebrow"><Eye size={14} />Beyond the headlines</div><h2>{inv.title}</h2><p className="location">{inv.location.label} · confidence {inv.confidence}%</p></div><button onClick={() => setMode('discover')}><X size={18} /></button></div>
        <p className="summary">{inv.dek}</p>
        {Boolean(inv.visuals?.length) && <div className="signalBars"><div className="signalBarsHeader"><span>{inv.visualTitle ?? 'Live evidence comparison'}</span><small>{inv.visualCaption ?? 'current public data'}</small></div>{inv.visuals?.map(v => {
          const max = Math.max(...(inv.visuals ?? []).map(item => item.value), 1);
          return <div key={v.label} className={v.highlight ? 'signalBar highlight' : 'signalBar'}><span>{v.label}</span><div><i style={{ width: `${Math.max(2, Math.round(v.value / max * 100))}%` }} /></div><b>{v.display}</b></div>;
        })}</div>}
        {Boolean(inv.pulses?.length) && <div className="pulseBlock"><div className="signalBarsHeader"><span>{inv.pulseTitle ?? 'Signal cadence'}</span><small>{inv.pulseCaption ?? 'oldest → latest'}</small></div>{inv.pulses?.map(row => {
          const max = Math.max(...row.values, 1);
          return <div key={row.label} className="pulseRow"><span>{row.label}</span><div className="pulseColumns">{row.values.map((value, index) => <i key={index} style={{ height: `${Math.max(8, Math.round(value / max * 100))}%` }} title={`${value} sampled items`} />)}</div><b>{row.display}</b></div>;
        })}</div>}
        <div className="factGrid metrics">{inv.metrics.map(m => <div key={m.label} className="fact"><span>{m.label}</span><strong>{m.value}</strong><em>{m.delta}</em></div>)}</div>
        <div className="evidence">{inv.evidence.slice(0, 5).map((e, i) => <div key={i} className={`line ${e.kind}`}><b>{kindLabel[e.kind]}</b><p>{e.text}</p></div>)}</div>
        {inv.evidence.length > 5 && <details className="moreEvidence"><summary>Deeper evidence and caveats · {inv.evidence.length - 5} more</summary><div className="evidence">{inv.evidence.slice(5).map((e, i) => <div key={i + 5} className={`line ${e.kind}`}><b>{kindLabel[e.kind]}</b><p>{e.text}</p></div>)}</div></details>}
        {Boolean(inv.liveLinks?.length) && <div className="rabbit"><span>Live look-ins</span>{inv.liveLinks?.map(link => <button key={link.discoveryId} onClick={() => {
          const target = discoveries.find(d => d.id === link.discoveryId);
          if (target) selectDiscovery(target);
          else if (link.discoveryId.startsWith('camera-')) {
            const cam = publicCameras.find(c => `camera-${c.id}` === link.discoveryId);
            if (cam) selectCamera(cam);
          }
          else if (Number.isFinite(link.lat) && Number.isFinite(link.lon)) void probePlace({ lat: link.lat as number, lon: link.lon as number });
        }}>{link.label}<ArrowRight size={13} /></button>)}</div>}
        <details className="sources" open><summary>Sources</summary>{inv.sources.map(s => <a key={s.url} href={s.url} target="_blank">{s.label}</a>)}</details>
        </div>
      </motion.aside>}
    </AnimatePresence>

    {mode === 'investigate' && investigations.length > 1 && <div className="investRail">{investigations.map(i => <button key={i.id} onClick={() => setSelectedInvestigation(i)} className={i.id === inv?.id ? 'active' : ''}>{i.title}</button>)}</div>}
    {mode === 'discover' && active && !panelOpen && <button className="reopen" onClick={() => setPanelOpen(true)}>{active.kicker}</button>}
    {loading && <div className="loading"><Loader2 className="spin" />Listening to public Earth signals…</div>}
    {!loading && !discoveries.length && <div className="emptyState"><b>Earth signals are temporarily quiet</b><span>Public feeds did not answer. Elsewhere will retry automatically without inventing evidence.</span></div>}
  </main>;
}


function LiveVideo({ src, title, autoPlay = false }: { src: string; title: string; autoPlay?: boolean }) {
  // Touch devices: never autoplay into a mounted-on-load iframe. iOS Safari both
  // gates playback behind a user gesture and frequently fails to paint iframes
  // mounted inside animated panels — the result is a blank white rectangle.
  // Poster-first always renders (plain img) and the iframe only mounts post-tap.
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const shouldAuto = autoPlay && !coarse;
  const [playing, setPlaying] = useState(shouldAuto);
  useEffect(() => setPlaying(shouldAuto), [src, shouldAuto]);
  const id = src.match(/embed\/([^?]+)/)?.[1];
  const embedSrc = playing && id && !src.includes('autoplay=1') ? `${src}${src.includes('?') ? '&' : '?'}autoplay=1&mute=1&playsinline=1` : src;
  if (playing || !id) return <iframe title={title} src={embedSrc} allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowFullScreen />;
  return <button className="videoPoster" onClick={() => setPlaying(true)} aria-label={`Play ${title}`}>
    <img src={`https://img.youtube.com/vi/${id}/hqdefault.jpg`} alt="" onError={e => { const img = e.currentTarget; if (!img.dataset.fbk) { img.dataset.fbk = '1'; img.src = `https://img.youtube.com/vi/${id}/mqdefault.jpg`; } }} />
    <span><Play size={18} />Open live stream</span>
  </button>;
}

function CameraLookins({ videos }: { videos: any[] }) {
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [videos]);
  const current = videos[Math.min(index, videos.length - 1)];
  if (!current) return null;
  return <div className="cameraLookins">
    <div className="lensVideo">{current.src ? <LiveVideo title={`${current.title} live look-in`} src={current.src} autoPlay /> : <LiveImage src={current.image} alt={`${current.title} live camera image`} />}</div>
    <div className="cameraChoices">{videos.map((video, videoIndex) => <button key={video.youtubeId ?? video.title} onClick={() => setIndex(videoIndex)} className={videoIndex === index ? 'active' : ''}><b>{video.place}</b><small>{video.approximate ? '~' : ''}{video.distance} km away{video.image ? ' · live image' : ''}{video.confidence === 'low' ? ' · verify' : ''}</small></button>)}</div>
    {(current.youtubeId || current.sourceUrl) && <a className="cameraSourceLink" href={current.youtubeId ? `https://www.youtube.com/watch?v=${current.youtubeId}` : current.sourceUrl} target="_blank">Open source camera directly</a>}
  </div>;
}

function LiveImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loop, setLoop] = useState(false);
  const [loopFailed, setLoopFailed] = useState(false);
  useEffect(() => { setLoop(false); setLoopFailed(false); }, [src]);
  // NOAA publishes animated GeoColor loops for most GOES sectors — derive the loop URL
  // from the static latest.jpg pattern and let the reader watch the last few hours move.
  const goesMatch = src.match(/cdn\.star\.nesdis\.noaa\.gov\/(GOES\d+)\/ABI\/SECTOR\/([a-z]+)\/GEOCOLOR\/latest\.jpg/);
  // NOAA publishes loops at different resolutions per sector (Alaska is 1000px, most others 600px):
  // try 600 first, then fall back to 1000 before giving up.
  const [loopSize, setLoopSize] = useState(600);
  useEffect(() => setLoopSize(600), [src]);
  const loopUrl = goesMatch && !loopFailed
    ? `https://cdn.star.nesdis.noaa.gov/${goesMatch[1]}/ABI/SECTOR/${goesMatch[2]}/GEOCOLOR/${goesMatch[1]}-${goesMatch[2].toUpperCase()}-GEOCOLOR-${loopSize}x${loopSize}.gif`
    : null;
  useEffect(() => setFailed(false), [src, refreshTick]);
  useEffect(() => {
    const webcam = src.includes('embed.skylinewebcams.com') || src.includes('images.webcamgalore.com');
    const satellite = src.includes('nesdis.noaa.gov') || src.includes('services.swpc.noaa.gov') || src.includes('sdo.gsfc.nasa.gov');
    if (!webcam && !satellite) return;
    const timer = window.setInterval(() => setRefreshTick(tick => tick + 1), webcam ? 60000 : 300000);
    return () => window.clearInterval(timer);
  }, [src]);
  const refreshing = src.includes('embed.skylinewebcams.com') || src.includes('images.webcamgalore.com') || src.includes('nesdis.noaa.gov') || src.includes('services.swpc.noaa.gov') || src.includes('sdo.gsfc.nasa.gov');
  const liveSrc = refreshing && refreshTick > 0 ? `${src}${src.includes('?') ? '&' : '?'}t=${refreshTick}` : src;
  if (failed) return null;
  const effectiveSrc = loop && loopUrl ? loopUrl : liveSrc;
  return <span className="liveImageWrap">
    {loopUrl && <button type="button" className={loop ? 'loopToggle active' : 'loopToggle'} onClick={() => setLoop(!loop)} aria-label="Toggle satellite time-lapse">{loop ? '◼ freeze' : '▶ time-lapse'}</button>}
    {loop && loopUrl && <span className="loopNote">animated loop — last few hours</span>}
  <img
    className="liveImage"
    key={effectiveSrc}
    src={effectiveSrc}
    alt={alt}
    crossOrigin={src.includes('nesdis.noaa.gov') ? 'anonymous' : undefined}
    onError={() => { if (loop) { if (loopSize === 600) setLoopSize(1000); else setLoopFailed(true); } else setFailed(true); }}
    onLoad={event => {
      try {
        const image = event.currentTarget;
        const canvas = document.createElement('canvas');
        canvas.width = 40; canvas.height = 24;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let total = 0, lit = 0;
        for (let index = 0; index < data.length; index += 4) {
          const luminance = data[index] * .2126 + data[index + 1] * .7152 + data[index + 2] * .0722;
          total += luminance;
          if (luminance > 24) lit += 1;
        }
        const pixels = data.length / 4;
        if (total / pixels < 5 && lit / pixels < .01) setFailed(true);
      } catch { /* imagery without readable pixels remains visible */ }
    }}
  />
  </span>;
}

function VisualMotif({ kind }: { kind: Discovery['visual'] }) {
  return <div className={`motif ${kind}`} aria-hidden="true">
    {kind === 'aurora' && <><i className="ribbon a" /><i className="ribbon b" /><i className="ribbon c" /><div className="horizon" /></>}
    {kind === 'seismic' && <><i className="epicenter" /><i className="shock s1" /><i className="shock s2" /><svg className="wave" viewBox="0 0 420 100"><path d="M0 52 L82 52 L101 18 L123 86 L147 31 L168 52 L420 52" /></svg></>}
    {kind === 'fire' && <><div className="fireGlow" /><i className="smoke sm1" /><i className="smoke sm2" /><i className="smoke sm3" /><i className="flameCore" /><div className="ridge" />{Array.from({ length: 18 }, (_, i) => <i key={i} className="ember" style={{ left: `${7 + i * 5}%`, animationDelay: `${(i % 7) * .42}s` }} />)}</>}
    {kind === 'launch' && <><svg className="trajectory" viewBox="0 0 420 180"><path d="M35 172 C120 145 190 92 376 20" /></svg><i className="rocket" /><i className="flame" /><div className="pad" /></>}
    {kind === 'ocean' && <><i className="moon" />{Array.from({ length: 4 }, (_, i) => <i key={i} className={`swell w${i + 1}`} />)}<div className="beam" /></>}
    {kind === 'storm' && <><i className="stormCloud sc1" /><i className="stormCloud sc2" /><i className="lightningBolt" />{Array.from({ length: 14 }, (_, i) => <i key={i} className="raindrop" style={{ left: `${16 + i * 5}%`, animationDelay: `${(i % 6) * .18}s` }} />)}<div className="stormHorizon" /></>}
    {kind === 'city' && <><i className="sunrise" /><div className="skyline">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ height: `${24 + (i * 17) % 58}px` }} />)}</div></>}
    {(kind === 'orbital' || kind === 'nasa-live') && <><i className="orbitLine" /><i className="satelliteDot" /><i className="scan" /></>}
    {!['aurora','seismic','fire','launch','ocean','storm','city','orbital','nasa-live'].includes(kind) && <><div className="pulse" /><div className="ring r1" /><div className="ring r2" /></>}
  </div>;
}

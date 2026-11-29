'use client';

import { Canvas, useFrame, useLoader } from '@react-three/fiber';
import { Line, OrbitControls, Stars } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Discovery, Investigation } from '@/lib/types';
import type { PublicCamera } from '@/lib/cameras';

function latLon(lat: number, lon: number, radius = 1.36) {
  const phi = (90 - lat) * Math.PI / 180;
  const theta = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta));
}
function vectorToLatLon(vector: THREE.Vector3) {
  const v = vector.clone().normalize();
  const lat = 90 - Math.acos(Math.max(-1, Math.min(1, v.y))) * 180 / Math.PI;
  let lon = Math.atan2(v.z, -v.x) * 180 / Math.PI - 180;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat, lon };
}

function subsolarPoint(date = new Date()) {
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = Math.floor((date.getTime() - yearStart) / 86400000);
  const declination = -23.44 * Math.cos((360 / 365) * (day + 10) * Math.PI / 180);
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  let lon = -15 * (utcHours - 12);
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat: declination, lon };
}

type FocusTarget = { id: string; location: { lat: number; lon: number }; connections?: { id: string }[] };
type LayerPoint = { lat: number; lon: number; mag?: number; kind?: string; ageMinutes?: number };
type PlanetLayers = { quakes: LayerPoint[]; fires: LayerPoint[]; storms: LayerPoint[]; volcanoes: LayerPoint[]; aurora?: LayerPoint[]; ships?: LayerPoint[]; military?: LayerPoint[]; wildlife?: LayerPoint[] };


function part(geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
  m.setPosition(x, y, z);
  geo.applyMatrix4(m);
  return geo;
}
function aircraftGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.CylinderGeometry(.0011, .0007, .011, 5), 0, 0, 0, Math.PI / 2)); // fuselage along z
  parts.push(part(new THREE.ConeGeometry(.0007, .0028, 5), 0, 0, -.0069, -Math.PI / 2)); // nose
  parts.push(part(new THREE.BoxGeometry(.013, .0005, .0028), 0, 0, .0008)); // main wings
  parts.push(part(new THREE.BoxGeometry(.0018, .0028, .0012), 0, .0016, .0048)); // tail fin
  parts.push(part(new THREE.BoxGeometry(.005, .0005, .0014), 0, 0, .0048)); // stabilizers
  parts.push(part(new THREE.CylinderGeometry(.00045, .00045, .0022, 4), -.0032, -.0005, .0004, Math.PI / 2)); // engine L
  parts.push(part(new THREE.CylinderGeometry(.00045, .00045, .0022, 4), .0032, -.0005, .0004, Math.PI / 2)); // engine R
  parts.push(part(new THREE.SphereGeometry(.0006, 5, 4), 0, .0008, -.004)); // cockpit
  return mergeGeometries(parts)!;
}
function shipGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(.0028, .0014, .009), 0, .0007, .0005)); // hull
  parts.push(part(new THREE.CylinderGeometry(.0014, .0014, .0028, 3, 1), 0, .0007, -.0052, Math.PI / 2, 0, Math.PI)); // tapered bow
  parts.push(part(new THREE.BoxGeometry(.0022, .0022, .0028), 0, .0024, .0028)); // superstructure aft
  parts.push(part(new THREE.CylinderGeometry(.00015, .00015, .0024, 4), 0, .0042, .0028)); // mast
  parts.push(part(new THREE.BoxGeometry(.0018, .0008, .0018), 0, .0016, -.0018)); // forecastle
  return mergeGeometries(parts)!;
}
function satelliteGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(.0022, .0022, .0022))); // bus
  parts.push(part(new THREE.BoxGeometry(.0075, .0004, .0024), -.0049, 0, 0)); // panel left
  parts.push(part(new THREE.BoxGeometry(.0075, .0004, .0024), .0049, 0, 0)); // panel right
  parts.push(part(new THREE.ConeGeometry(.0009, .0009, 6), 0, -.0013, 0, Math.PI)); // earth-facing dish
  parts.push(part(new THREE.CylinderGeometry(.00012, .00012, .0018, 4), 0, .0014, 0)); // antenna mast
  return mergeGeometries(parts)!;
}

function wildlifeGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(.002, .0016, .0034), 0, .0016, 0)); // body
  parts.push(part(new THREE.CylinderGeometry(.0003, .0004, .0012, 4), 0, .0025, -.0017, .5)); // neck
  parts.push(part(new THREE.BoxGeometry(.0009, .0009, .0011), 0, .0032, -.0021)); // head
  parts.push(part(new THREE.CylinderGeometry(.00028, .00028, .0014, 4), -.0007, .0007, -.0011)); // legs
  parts.push(part(new THREE.CylinderGeometry(.00028, .00028, .0014, 4), .0007, .0007, -.0011));
  parts.push(part(new THREE.CylinderGeometry(.00028, .00028, .0014, 4), -.0007, .0007, .0011));
  parts.push(part(new THREE.CylinderGeometry(.00028, .00028, .0014, 4), .0007, .0007, .0011));
  return mergeGeometries(parts)!;
}
function volcanoGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.ConeGeometry(.0035, .004, 7), 0, .002, 0)); // cone
  parts.push(part(new THREE.CylinderGeometry(.0009, .0012, .001, 7), 0, .004, 0)); // crater lip
  return mergeGeometries(parts)!;
}
function fireGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.ConeGeometry(.0022, .0042, 5), 0, .0021, 0)); // outer flame
  parts.push(part(new THREE.ConeGeometry(.0011, .0028, 5), 0, .0028, 0)); // inner flame
  return mergeGeometries(parts)!;
}
function stormGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.TorusGeometry(.003, .0009, 4, 10), 0, .001, 0, Math.PI / 2)); // outer band
  parts.push(part(new THREE.TorusGeometry(.0016, .0007, 4, 10), 0, .0014, 0, Math.PI / 2)); // inner band
  parts.push(part(new THREE.SphereGeometry(.001, 5, 5), 0, .0016, 0)); // eye
  return mergeGeometries(parts)!;
}

const modelGeoCache: Record<string, THREE.BufferGeometry> = {};
function modelGeometry(kind: string) {
  if (!modelGeoCache[kind]) {
    modelGeoCache[kind] = kind === 'aircraft' ? aircraftGeometry() : kind === 'ship' ? shipGeometry() : kind === 'wildlife' ? wildlifeGeometry() : kind === 'volcano' ? volcanoGeometry() : kind === 'fire' ? fireGeometry() : kind === 'storm' ? stormGeometry() : satelliteGeometry();
  }
  return modelGeoCache[kind];
}

function ModelLayer({ points, kind, color, altitude, scale = 1, opacity = .95 }: { points: LayerPoint[]; kind: 'aircraft' | 'ship' | 'satellite' | 'wildlife' | 'volcano' | 'fire' | 'storm'; color: string; altitude: number; scale?: number; opacity?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const matrices = useMemo(() => points.map(point => {
    const pos = latLon(point.lat, point.lon, altitude);
    const normal = pos.clone().normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    const matrix = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(scale, scale, scale));
    return matrix;
  }), [points, altitude, scale]);
  useEffect(() => {
    if (!ref.current) return;
    matrices.forEach((matrix, index) => ref.current?.setMatrixAt(index, matrix));
    ref.current.instanceMatrix.needsUpdate = true;
  }, [matrices]);
  if (!points.length) return null;
  return <instancedMesh key={`model-${kind}-${points.length}`} ref={ref} args={[modelGeometry(kind), undefined, Math.max(1, points.length)]}>
    <meshBasicMaterial color={color} transparent opacity={opacity} />
  </instancedMesh>;
}

function PulseLayer({ points, color, colorFor, size, altitude = 1.368, opacity = .8, pulse = .3, scaleByMag }: { points: LayerPoint[]; color: string; colorFor?: (point: LayerPoint) => string; size: number; altitude?: number; opacity?: number; pulse?: number; scaleByMag?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const matrices = useMemo(() => points.map(point => {
    const scale = scaleByMag && point.mag ? Math.min(2.1, .5 + (point.mag - 2.4) * .38) : 1;
    const matrix = new THREE.Matrix4();
    matrix.makeScale(scale, scale, scale);
    matrix.setPosition(latLon(point.lat, point.lon, altitude));
    return matrix;
  }), [points, altitude, scaleByMag]);
  useEffect(() => {
    if (!ref.current) return;
    matrices.forEach((matrix, index) => ref.current?.setMatrixAt(index, matrix));
    ref.current.instanceMatrix.needsUpdate = true;
    if (colorFor) {
      const instanceColor = new THREE.Color();
      points.forEach((point, index) => {
        instanceColor.set(colorFor(point));
        ref.current?.setColorAt(index, instanceColor);
      });
      if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
    }
  }, [matrices, colorFor, points]);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const material = ref.current.material as THREE.MeshBasicMaterial;
    material.opacity = opacity - pulse / 2 + Math.sin(clock.elapsedTime * 2.2) * pulse / 2;
  });
  if (!points.length) return null;
  return <instancedMesh key={`pulse-${points.length}`} ref={ref} args={[undefined, undefined, Math.max(1, points.length)]}>
    <sphereGeometry args={[size, 6, 6]} />
    <meshBasicMaterial color={colorFor ? '#ffffff' : color} transparent opacity={opacity} blending={THREE.AdditiveBlending} depthWrite={false} />
  </instancedMesh>;
}

function quakeAgeColor(point: LayerPoint) {
  const age = point.ageMinutes ?? 1440;
  if (age < 90) return '#ffd9c8';
  if (age < 360) return '#ff9a5c';
  if (age < 1080) return '#e06a3a';
  return '#8a4526';
}

function IssMover() {
  const ref = useRef<THREE.Group>(null);
  const trailRef = useRef<THREE.InstancedMesh>(null);
  const [pos, setPos] = useState<{ lat: number; lon: number }>();
  const trail = useRef<Array<{ lat: number; lon: number }>>([]);
  const target = useRef<THREE.Vector3>();
  useEffect(() => {
    let cancelled = false;
    const load = () => fetch('https://api.wheretheiss.at/v1/satellites/25544')
      .then(r => r.json())
      .then(data => {
        if (cancelled || !isFinite(data.latitude) || !isFinite(data.longitude)) return;
        const next = { lat: data.latitude, lon: data.longitude };
        setPos(prev => {
          if (prev && Math.abs(prev.lon - next.lon) < 20) {
            trail.current = [...trail.current.slice(-24), next];
          }
          return next;
        });
      })
      .catch(() => {});
    load();
    const interval = setInterval(load, 8000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);
  useFrame(() => {
    if (!ref.current || !pos) return;
    const dest = latLon(pos.lat, pos.lon, 1.52);
    if (!target.current) target.current = dest.clone();
    target.current.lerp(dest, .012);
    ref.current.position.copy(target.current);
    const normal = target.current.clone().normalize();
    ref.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  });
  useEffect(() => {
    if (!trailRef.current) return;
    const matrix = new THREE.Matrix4();
    trail.current.forEach((point, index) => {
      matrix.setPosition(latLon(point.lat, point.lon, 1.51));
      trailRef.current?.setMatrixAt(index, matrix);
    });
    trailRef.current.instanceMatrix.needsUpdate = true;
  }, [pos]);
  if (!pos) return null;
  return <>
    <group ref={ref}>
      <mesh geometry={modelGeometry('satellite')} scale={[2.6, 2.6, 2.6]}><meshBasicMaterial color="#dceeff" /></mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.036, .0016, 6, 32]} /><meshBasicMaterial color="#8fbfff" transparent opacity={.55} /></mesh>
    </group>
    <instancedMesh key={`iss-trail-${trail.current.length}`} ref={trailRef} args={[undefined, undefined, Math.max(1, trail.current.length)]}>
      <sphereGeometry args={[.006, 6, 6]} />
      <meshBasicMaterial color="#7fb8ff" transparent opacity={.34} />
    </instancedMesh>
  </>;
}

function PlanetActivity({ layers }: { layers: PlanetLayers }) {
  return <>
    <PulseLayer points={layers.quakes} color="#ff8a5c" colorFor={quakeAgeColor} size={.0075} opacity={.6} pulse={.16} scaleByMag />
    <ModelLayer points={layers.fires} kind="fire" color="#ff7a3c" altitude={1.366} scale={4} />
    <ModelLayer points={layers.storms} kind="storm" color="#9db1ff" altitude={1.375} scale={5} opacity={.85} />
    <ModelLayer points={layers.volcanoes} kind="volcano" color="#ff6a52" altitude={1.366} scale={4.2} />
    {layers.aurora?.length ? <PulseLayer points={layers.aurora} color="#5cf2a8" size={.011} altitude={1.42} opacity={.3} pulse={.14} scaleByMag /> : null}
    {layers.ships?.length ? <ModelLayer points={layers.ships} kind="ship" color="#9fdcf5" altitude={1.358} scale={3.4} opacity={.9} /> : null}
    {layers.military?.length ? <ModelLayer points={layers.military} kind="aircraft" color="#ffcf5c" altitude={1.395} scale={4} opacity={.95} /> : null}
    {layers.wildlife?.length ? <ModelLayer points={layers.wildlife} kind="wildlife" color="#8affc1" altitude={1.358} scale={3.6} opacity={.9} /> : null}
  </>;
}

function Earth({ active, discoveries, investigations, cameras, sky, layers, onSelect, onSelectCamera, onSelectInvestigation, onBackgroundTap }: { active?: FocusTarget; discoveries: Discovery[]; investigations: Investigation[]; cameras: PublicCamera[]; sky?: { lat: number; lon: number }[]; layers?: PlanetLayers; onSelect: (discovery: Discovery, point?: { lat: number; lon: number }) => void; onSelectCamera: (camera: PublicCamera) => void; onSelectInvestigation: (investigation: Investigation) => void; onBackgroundTap?: () => void }) {
  const group = useRef<THREE.Group>(null);
  const pointerDown = useRef<{ x: number; y: number }>();
  const earth = useLoader(THREE.TextureLoader, '/textures/earth-blue-marble.jpg');
  const night = useLoader(THREE.TextureLoader, '/textures/earth-night.jpg');
  const bump = useLoader(THREE.TextureLoader, '/textures/earth-topology.png');
  earth.colorSpace = THREE.SRGBColorSpace;
  night.colorSpace = THREE.SRGBColorSpace;
  const sunDirection = useMemo(() => {
    const point = subsolarPoint();
    return latLon(point.lat, point.lon, 1).normalize();
  }, []);
  const target = useMemo(() => {
    if (!active) return new THREE.Quaternion();
    const marker = latLon(active.location.lat, active.location.lon, 1).normalize();
    return new THREE.Quaternion().setFromUnitVectors(marker, new THREE.Vector3(0, 0, 1));
  }, [active?.id, active?.location.lat, active?.location.lon]);
  useFrame((state, dt) => {
    if (!group.current) return;
    group.current.quaternion.slerp(target, 1 - Math.pow(.002, dt));
  });
  const inspectPoint = (point: THREE.Vector3) => {
    if (!group.current || discoveries.length === 0) return;
    const inverse = group.current.getWorldQuaternion(new THREE.Quaternion()).invert();
    const local = point.clone().applyQuaternion(inverse).normalize();
    let best = discoveries[0];
    let bestDistance = Infinity;
    for (const discovery of discoveries) {
      const marker = latLon(discovery.location.lat, discovery.location.lon, 1).normalize();
      bestDistance = Math.min(bestDistance, marker.distanceTo(local));
      if (marker.distanceTo(local) === bestDistance) best = discovery;
    }
    onSelect(best, vectorToLatLon(local));
  };
  const dragged = (event: any) => {
    const native = event.nativeEvent as PointerEvent;
    return pointerDown.current ? Math.hypot(native.clientX - pointerDown.current.x, native.clientY - pointerDown.current.y) > 8 : false;
  };
  return <group ref={group}>
    <mesh
      onPointerDown={event => { const native = event.nativeEvent as PointerEvent; pointerDown.current = { x: native.clientX, y: native.clientY }; }}
      onClick={event => { event.stopPropagation(); if (!dragged(event)) onBackgroundTap?.(); }}
      onDoubleClick={event => { event.stopPropagation(); if (!dragged(event)) inspectPoint(event.point); }}
    >
      <sphereGeometry args={[1.34, 96, 96]} />
      <meshStandardMaterial map={earth} bumpMap={bump} bumpScale={.045} roughness={.72} metalness={.02} />
    </mesh>
    <mesh scale={1.0015}>
      <sphereGeometry args={[1.34, 96, 96]} />
      <shaderMaterial
        transparent
        depthWrite={false}
        uniforms={{ nightMap: { value: night }, sunDirection: { value: sunDirection } }}
        vertexShader={`varying vec2 vUv; varying vec3 vNormal; void main(){ vUv=uv; vNormal=normalize(normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`}
        fragmentShader={`uniform sampler2D nightMap; uniform vec3 sunDirection; varying vec2 vUv; varying vec3 vNormal; void main(){ float sunDot=dot(normalize(vNormal),normalize(sunDirection)); float nightAmount=1.-smoothstep(-.14,.16,sunDot); vec3 night=texture2D(nightMap,vUv).rgb; float lights=pow(max(max(night.r,night.g),night.b),2.4); vec3 color=night*vec3(.95,1.08,1.45)+vec3(1.35,.88,.34)*lights*1.35; gl_FragColor=vec4(color,nightAmount*.92); }`}
      />
    </mesh>
    <mesh scale={1.025}>
      <sphereGeometry args={[1.34, 96, 96]} />
      <shaderMaterial transparent blending={THREE.AdditiveBlending} side={THREE.BackSide} vertexShader={`varying vec3 vNormal; void main(){ vNormal=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`} fragmentShader={`varying vec3 vNormal; void main(){ float intensity=pow(.72-dot(vNormal,vec3(0.,0.,1.)),2.1); gl_FragColor=vec4(.18,.55,1.,1.)*intensity;}`} />
    </mesh>
    {layers && <PlanetActivity layers={layers} />}
    <ConnectionArcs active={active} discoveries={discoveries} />
    <OrbitTracks discoveries={discoveries} active={active} />
    {active && !discoveries.some(d => d.id === active.id) && !investigations.some(i => i.id === active.id) && <FocusMarker active={active} />}
    {discoveries.map((d, index) => {
      const samePlace = (other: Discovery) => Math.abs(other.location.lat - d.location.lat) < .08 && Math.abs(other.location.lon - d.location.lon) < .08;
      const slot = discoveries.slice(0, index).filter(samePlace).length;
      return <Marker key={d.id} discovery={d} slot={slot} active={active?.id === d.id} onSelect={onSelect} />;
    })}
    {Boolean(sky?.length) && <SkyTraffic positions={sky!} />}
    {discoveries
      .filter(discovery => discovery.id.startsWith('launch-') && discovery.location)
      .map(discovery => (
        <group key={`beacon-${discovery.id}`} position={latLon(discovery.location!.lat, discovery.location!.lon, 1.03)}>
          <pointLight color="#ffb347" intensity={1.6} distance={.5} />
          <mesh>
            <sphereGeometry args={[.016, 10, 10]} />
            <meshBasicMaterial color="#ffc25e" />
          </mesh>
        </group>
      ))}
    <IssMover />
    <CameraPins cameras={cameras.filter(camera => !discoveries.some(discovery => camera.youtubeId ? discovery.mediaVideo?.includes(camera.youtubeId) : false))} activeId={active?.id?.startsWith('camera-pin-') ? active.id.slice(11) : undefined} onSelect={onSelectCamera} />
    {investigations.map(i => <InvestigationMarker key={i.id} investigation={i} active={active?.id === i.id} onSelect={onSelectInvestigation} />)}
  </group>;
}

function FocusMarker({ active }: { active: FocusTarget }) {
  const ref = useRef<THREE.Group>(null);
  const pos = useMemo(() => latLon(active.location.lat, active.location.lon, 1.405), [active.location.lat, active.location.lon]);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.scale.setScalar(1.05 + Math.sin(clock.elapsedTime * 5) * .12);
  });
  return <group ref={ref} position={pos}>
    <mesh><sphereGeometry args={[.026, 20, 20]} /><meshBasicMaterial color="#8fe7ff" /></mesh>
    <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.058, .0028, 8, 48]} /><meshBasicMaterial color="#8fe7ff" transparent opacity={.72} /></mesh>
  </group>;
}

function OrbitTracks({ discoveries, active }: { discoveries: Discovery[]; active?: FocusTarget }) {
  return <>
    {discoveries.filter(discovery => discovery.orbitTrack?.length).map(discovery => {
      const points = discovery.orbitTrack ?? [];
      const segments: typeof points[] = [[]];
      for (const point of points) {
        const segment = segments[segments.length - 1];
        const previous = segment[segment.length - 1];
        if (previous && Math.abs(previous.lon - point.lon) > 100) segments.push([point]);
        else segment.push(point);
      }
      const isActive = active?.id === discovery.id;
      return <group key={discovery.id}>
        {segments.filter(segment => segment.length > 1).map((segment, index) => <Line
          key={`${discovery.id}-${index}`}
          points={segment.map(point => latLon(point.lat, point.lon, 1.46))}
          color={isActive ? '#b8f4ff' : '#5ea8ff'}
          transparent
          opacity={isActive ? .82 : .34}
          lineWidth={isActive ? 1.9 : 1.05}
        />)}
      </group>;
    })}
  </>;
}

function ConnectionArcs({ active, discoveries }: { active?: FocusTarget; discoveries: Discovery[] }) {
  const activeDiscovery = discoveries.find(d => d.id === active?.id) ?? (active?.connections ? active as Discovery : undefined);
  if (!activeDiscovery?.connections?.length) return null;
  return <>
    {activeDiscovery.connections.map(connection => {
      const other = discoveries.find(d => d.id === connection.id);
      if (!other) return null;
      const start = latLon(activeDiscovery.location.lat, activeDiscovery.location.lon, 1.39);
      const end = latLon(other.location.lat, other.location.lon, 1.39);
      const sum = start.clone().add(end);
      const mid = sum.length() > .01
        ? sum.normalize().multiplyScalar(1.74)
        : start.clone().cross(new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(1.74);
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      return <Line key={connection.id} points={curve.getPoints(56)} color="#8fe7ff" transparent opacity={.42} lineWidth={1.35} />;
    })}
  </>;
}

function Marker({ discovery, slot = 0, active, onSelect }: { discovery: Discovery; slot?: number; active: boolean; onSelect: (discovery: Discovery, point?: { lat: number; lon: number }) => void }) {
  const ref = useRef<THREE.Group>(null);
  const pointerDown = useRef<{ x: number; y: number }>();
  const pos = useMemo(() => {
    const base = latLon(discovery.location.lat, discovery.location.lon, discovery.id === 'iss-over-earth' ? 1.46 : 1.38);
    if (!slot) return base;
    const tangent = new THREE.Vector3(-base.z, 0, base.x);
    if (tangent.lengthSq() < .001) tangent.set(1, 0, 0);
    tangent.normalize();
    const bitangent = base.clone().normalize().cross(tangent).normalize();
    const angle = slot * 2.39996;
    return base.clone()
      .add(tangent.multiplyScalar(Math.cos(angle) * .058))
      .add(bitangent.multiplyScalar(Math.sin(angle) * .058))
      .normalize()
      .multiplyScalar(1.38);
  }, [discovery, slot]);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = active ? 1.25 + Math.sin(clock.elapsedTime * 4) * .12 : .65;
    ref.current.scale.setScalar(s);
  });
  const isCataclysm = Boolean((discovery as any).cataclysm);
  const color = active ? '#8fe7ff' : isCataclysm ? '#ff3b30' : discovery.mediaVideo ? '#67e8c3' : discovery.visual === 'fire' ? '#ff9b70' : discovery.visual === 'ocean' ? '#69b7ff' : discovery.visual === 'storm' ? '#9aa8ff' : discovery.visual === 'seismic' ? '#ff7f6e' : discovery.visual === 'aurora' ? '#a5f3c8' : '#f6c96f';
  return <group
    ref={ref}
    position={pos}
    onPointerDown={event => { const native = event.nativeEvent as PointerEvent; pointerDown.current = { x: native.clientX, y: native.clientY }; }}
    onClick={event => {
      event.stopPropagation();
      const native = event.nativeEvent as PointerEvent;
      const moved = pointerDown.current ? Math.hypot(native.clientX - pointerDown.current.x, native.clientY - pointerDown.current.y) > 8 : false;
      if (!moved) onSelect(discovery);
    }}
  >
    {discovery.mediaVideo && !active && <mesh><sphereGeometry args={[.034, 18, 18]} /><meshBasicMaterial color={color} transparent opacity={.18} /></mesh>}
    <mesh><sphereGeometry args={[.023, 18, 18]} /><meshBasicMaterial color={color} /></mesh>
    <mesh><sphereGeometry args={[.075, 8, 8]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>
    {active && <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.05, .0025, 8, 48]} /><meshBasicMaterial color={color} transparent opacity={.72} /></mesh>}
    {isCataclysm && !active && <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.062, .0035, 8, 48]} /><meshBasicMaterial color={color} transparent opacity={.6} /></mesh>}
  </group>;
}

function SkyTraffic({ positions }: { positions: { lat: number; lon: number }[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    if (!ref.current) return;
    const matrix = new THREE.Matrix4();
    positions.forEach((pos, index) => {
      matrix.setPosition(latLon(pos.lat, pos.lon, 1.372));
      ref.current?.setMatrixAt(index, matrix);
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [positions]);
  return <instancedMesh key={`sky-${positions.length}`} ref={ref} args={[undefined, undefined, Math.max(1, positions.length)]}>
    <sphereGeometry args={[.0095, 6, 6]} />
    <meshBasicMaterial color="#ffd98a" transparent opacity={.45} />
  </instancedMesh>;
}

function CameraPins({ cameras, activeId, onSelect }: { cameras: PublicCamera[]; activeId?: string; onSelect: (camera: PublicCamera) => void }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const hitRef = useRef<THREE.InstancedMesh>(null);
  const pointerDown = useRef<{ x: number; y: number }>();
  const inactive = useMemo(() => cameras.filter(camera => camera.id !== activeId), [cameras, activeId]);
  const activeCamera = useMemo(() => cameras.find(camera => camera.id === activeId), [cameras, activeId]);
  useEffect(() => {
    if (!ref.current) return;
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    inactive.forEach((camera, index) => {
      // Video look-ins are the primary value — render them larger so dense regions read as
      // a hierarchy of quality rather than uniform noise; still-image backups recede.
      const scale = camera.youtubeId ? 1 : .62;
      matrix.makeScale(scale, scale, scale);
      matrix.setPosition(latLon(camera.lat, camera.lon, 1.365));
      ref.current?.setMatrixAt(index, matrix);
      hitRef.current?.setMatrixAt(index, matrix);
      color.set(camera.youtubeId ? '#74dfc8' : '#f6c96f');
      ref.current?.setColorAt(index, color);
    });
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current?.instanceColor) ref.current.instanceColor.needsUpdate = true;
    if (hitRef.current) hitRef.current.instanceMatrix.needsUpdate = true;
  }, [inactive]);
  return <>
    <instancedMesh key={`visual-${inactive.length}`} ref={ref} args={[undefined, undefined, Math.max(1, inactive.length)]}>
      <sphereGeometry args={[.0125, 8, 8]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={.72} />
    </instancedMesh>
    <instancedMesh
      key={`hit-${inactive.length}`}
      ref={hitRef}
      args={[undefined, undefined, Math.max(1, inactive.length)]}
      onPointerDown={event => { const native = event.nativeEvent as PointerEvent; pointerDown.current = { x: native.clientX, y: native.clientY }; }}
      onClick={event => {
        event.stopPropagation();
        const native = event.nativeEvent as PointerEvent;
        const moved = pointerDown.current ? Math.hypot(native.clientX - pointerDown.current.x, native.clientY - pointerDown.current.y) > 8 : false;
        if (!moved && event.instanceId != null && inactive[event.instanceId]) onSelect(inactive[event.instanceId]);
      }}
    >
      <sphereGeometry args={[.052, 8, 8]} />
      <meshBasicMaterial color="#74dfc8" transparent opacity={.001} depthWrite={false} />
    </instancedMesh>
    {activeCamera && <ActiveCameraPin camera={activeCamera} />}
  </>;
}

function ActiveCameraPin({ camera }: { camera: PublicCamera }) {
  const ref = useRef<THREE.Group>(null);
  const pos = useMemo(() => latLon(camera.lat, camera.lon, 1.385), [camera.lat, camera.lon]);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.scale.setScalar(1.18 + Math.sin(clock.elapsedTime * 4) * .1);
  });
  return <group ref={ref} position={pos}>
    <mesh><sphereGeometry args={[.025, 16, 16]} /><meshBasicMaterial color="#74dfc8" /></mesh>
    <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.052, .0025, 8, 48]} /><meshBasicMaterial color="#ffffff" transparent opacity={.72} /></mesh>
  </group>;
}

function InvestigationMarker({ investigation, active, onSelect }: { investigation: Investigation; active: boolean; onSelect: (investigation: Investigation) => void }) {
  const ref = useRef<THREE.Group>(null);
  const pointerDown = useRef<{ x: number; y: number }>();
  const pos = useMemo(() => latLon(investigation.location.lat, investigation.location.lon, 1.395), [investigation]);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.scale.setScalar(active ? 1.25 + Math.sin(clock.elapsedTime * 4) * .12 : .78);
  });
  return <group
    ref={ref}
    position={pos}
    onPointerDown={event => { const native = event.nativeEvent as PointerEvent; pointerDown.current = { x: native.clientX, y: native.clientY }; }}
    onClick={event => {
      event.stopPropagation();
      const native = event.nativeEvent as PointerEvent;
      const moved = pointerDown.current ? Math.hypot(native.clientX - pointerDown.current.x, native.clientY - pointerDown.current.y) > 8 : false;
      if (!moved) onSelect(investigation);
    }}
  >
    <mesh><octahedronGeometry args={[.031, 0]} /><meshBasicMaterial color={active ? '#d8b4fe' : '#8a7dff'} transparent opacity={active ? 1 : .78} /></mesh>
    {active && <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.052, .0025, 8, 48]} /><meshBasicMaterial color="#d8b4fe" transparent opacity={.75} /></mesh>}
  </group>;
}

function IntroZoom() {
  const done = useRef(false);
  useFrame(({ camera, clock }) => {
    if (done.current) return;
    const t = Math.min(1, clock.elapsedTime / 3.2);
    const eased = 1 - Math.pow(1 - t, 3);
    camera.position.z = 7.6 - eased * 3.5;
    camera.position.y = 1.8 - eased * 1.55;
    if (t >= 1) done.current = true;
  });
  return null;
}

export default function Globe({ active, discoveries, investigations, cameras, sky, layers, onSelect, onSelectCamera, onSelectInvestigation, onBackgroundTap }: { active?: FocusTarget; discoveries: Discovery[]; investigations: Investigation[]; cameras: PublicCamera[]; sky?: { lat: number; lon: number }[]; layers?: PlanetLayers; onSelect: (discovery: Discovery, point?: { lat: number; lon: number }) => void; onSelectCamera: (camera: PublicCamera) => void; onSelectInvestigation: (investigation: Investigation) => void; onBackgroundTap?: () => void }) {
  const sun = useMemo(() => {
    const point = subsolarPoint();
    return latLon(point.lat, point.lon, 5.4);
  }, []);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 760;
  return <div className="globeWrap" aria-label="Interactive earth visualization">
    <Canvas camera={{ position: [0, 1.8, 7.6], fov: 42 }} dpr={isMobile ? [1, 1.5] : [1, 2]} gl={{ antialias: !isMobile, alpha: true, powerPreference: 'high-performance' }}>
      <IntroZoom />
      <color attach="background" args={['#02040c']} />
      <ambientLight intensity={.52} />
      <directionalLight position={[sun.x, sun.y, sun.z]} intensity={3.1} />
      <pointLight position={[-3, -2, -2]} intensity={.38} color="#5b7cff" />
      <Stars radius={80} depth={35} count={isMobile ? 1800 : 3600} factor={3.2} saturation={0} fade speed={.45} />
      <Earth active={active} discoveries={discoveries} investigations={investigations} cameras={cameras} sky={sky} layers={layers} onSelect={onSelect} onSelectCamera={onSelectCamera} onSelectInvestigation={onSelectInvestigation} onBackgroundTap={onBackgroundTap} />
      <OrbitControls enablePan={false} enableZoom minDistance={1.85} maxDistance={8} zoomSpeed={.62} rotateSpeed={.42} enableDamping dampingFactor={.08} autoRotate={!active} autoRotateSpeed={.32} makeDefault />
    </Canvas>
    <div className="orbitalVignette" />
  </div>;
}

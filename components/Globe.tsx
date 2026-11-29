'use client';

import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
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
type LayerPoint = { lat: number; lon: number; mag?: number; kind?: string; ageMinutes?: number; variant?: string; heading?: number; label?: string; detail?: string };
export type LayerObjectSelection = { kind: string; variant?: string; label: string; detail?: string; lat: number; lon: number; heading?: number; discoveryId?: string; cameraId?: string; investigationId?: string };
type PlanetLayers = { quakes: LayerPoint[]; fires: LayerPoint[]; storms: LayerPoint[]; volcanoes: LayerPoint[]; aurora?: LayerPoint[]; ships?: LayerPoint[]; military?: LayerPoint[]; wildlife?: LayerPoint[] };


function part(geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
  m.setPosition(x, y, z);
  geo.applyMatrix4(m);
  return geo;
}
function paint(geo: THREE.BufferGeometry, hex: string) {
  const color = new THREE.Color(hex);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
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

function issGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.CylinderGeometry(.0004, .0004, .014, 5), 0, 0, 0, 0, 0, Math.PI / 2)); // long truss along x
  parts.push(part(new THREE.BoxGeometry(.0032, .0016, .0016), 0, 0, 0)); // pressurized modules center
  parts.push(part(new THREE.CylinderGeometry(.0006, .0006, .003, 6), 0, 0, 0, Math.PI / 2)); // module spine
  for (const sx of [-1, 1]) {
    for (const pair of [0, 1]) {
      const x = sx * (pair === 0 ? .0045 : .0068);
      parts.push(part(new THREE.BoxGeometry(.0018, .0002, .0048), x, 0, 0)); // solar panel wing
    }
  }
  return mergeGeometries(parts)!;
}

function fighterGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.CylinderGeometry(.0008, .0005, .012, 5), 0, 0, 0, Math.PI / 2)); // sleek fuselage
  parts.push(part(new THREE.ConeGeometry(.0005, .0036, 5), 0, 0, -.0078, -Math.PI / 2)); // long nose
  parts.push(part(new THREE.BoxGeometry(.011, .0004, .0038), 0, 0, .0018)); // delta wing
  parts.push(part(new THREE.BoxGeometry(.008, .0004, .0022), 0, 0, .0036)); // wing trailing sweep
  parts.push(part(new THREE.BoxGeometry(.0012, .0022, .0014), -.0006, .0012, .0046, 0, 0, .16)); // twin tail L
  parts.push(part(new THREE.BoxGeometry(.0012, .0022, .0014), .0006, .0012, .0046, 0, 0, -.16)); // twin tail R
  parts.push(part(new THREE.SphereGeometry(.00055, 5, 4), 0, .0007, -.0038)); // canopy
  return mergeGeometries(parts)!;
}

function transportGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.CylinderGeometry(.0015, .0011, .013, 6), 0, 0, 0, Math.PI / 2)); // fat fuselage
  parts.push(part(new THREE.SphereGeometry(.0012, 6, 5), 0, 0, -.0065)); // round nose
  parts.push(part(new THREE.BoxGeometry(.016, .0005, .0024), 0, .0012, -.0006)); // high straight wing
  parts.push(part(new THREE.BoxGeometry(.0018, .003, .0014), 0, .0022, .0054)); // tall T-tail fin
  parts.push(part(new THREE.BoxGeometry(.0052, .0004, .0014), 0, .0036, .0056)); // T-tail top plane
  for (const [x, z] of [[-.0055, -.0008], [-.0028, -.0004], [.0028, -.0004], [.0055, -.0008]] as const) {
    parts.push(part(new THREE.CylinderGeometry(.00042, .00042, .0018, 4), x, .0004, z, Math.PI / 2)); // 4 engines under high wing
  }
  return mergeGeometries(parts)!;
}

function heliGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(.0018, .0015, .004), 0, 0, -.001)); // cabin pod
  parts.push(part(new THREE.CylinderGeometry(.00035, .00022, .0046, 4), 0, .0003, .0026, Math.PI / 2)); // tail boom
  parts.push(part(new THREE.BoxGeometry(.0011, .0008, .001), 0, .0002, -.0026)); // nose glass
  parts.push(part(new THREE.CylinderGeometry(.00015, .00015, .0009, 4), 0, .0011, -.0006)); // mast
  parts.push(part(new THREE.BoxGeometry(.014, .0002, .0005), 0, .0015, -.0006)); // main rotor blade
  parts.push(part(new THREE.BoxGeometry(.0005, .0002, .014), 0, .00151, -.0006)); // main rotor cross blade
  parts.push(part(new THREE.BoxGeometry(.0016, .0002, .0003), .0003, .0004, .0048, 0, Math.PI / 2)); // tail rotor
  return mergeGeometries(parts)!;
}

function awacsGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.CylinderGeometry(.0011, .0007, .011, 5), 0, 0, 0, Math.PI / 2)); // airliner fuselage
  parts.push(part(new THREE.ConeGeometry(.0007, .0028, 5), 0, 0, -.0069, -Math.PI / 2)); // nose
  parts.push(part(new THREE.BoxGeometry(.013, .0005, .0028), 0, 0, .0008)); // wings
  parts.push(part(new THREE.BoxGeometry(.0018, .0028, .0012), 0, .0016, .0048)); // tail fin
  parts.push(part(new THREE.BoxGeometry(.005, .0005, .0014), 0, 0, .0048)); // stabilizers
  parts.push(part(new THREE.CylinderGeometry(.0024, .0024, .0005, 10), 0, .0021, .0016, 0, 0, 0)); // rotodome disc — lying flat needs no rx
  parts.push(part(new THREE.CylinderGeometry(.0002, .0002, .001, 4), 0, .0012, .0016)); // dome pylon
  return mergeGeometries(parts)!;
}

function cargoShipGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(.0028, .0014, .010), 0, .0007, .0002)); // long hull
  parts.push(part(new THREE.CylinderGeometry(.0014, .0014, .0028, 3, 1), 0, .0007, -.006, Math.PI / 2, 0, Math.PI)); // bow
  parts.push(part(new THREE.BoxGeometry(.0022, .0022, .0016), 0, .0024, .0046)); // aft castle
  parts.push(part(new THREE.CylinderGeometry(.00015, .00015, .0024, 4), 0, .004, .0046)); // mast
  for (const row of [-.0032, -.0012, .0008]) {
    for (const sx of [-.0007, .0007]) {
      parts.push(part(new THREE.BoxGeometry(.0012, .0009, .0018), sx, .0018, row)); // container stacks
    }
  }
  return mergeGeometries(parts)!;
}
function tankerGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(.003, .0012, .011), 0, .0006, .0004)); // long low hull
  parts.push(part(new THREE.CylinderGeometry(.0015, .0015, .003, 3, 1), 0, .0006, -.0064, Math.PI / 2, 0, Math.PI)); // bow
  parts.push(part(new THREE.BoxGeometry(.0022, .002, .0014), 0, .0021, .005)); // aft superstructure
  parts.push(part(new THREE.CylinderGeometry(.00014, .00014, .0022, 4), 0, .0036, .005)); // mast
  for (const z of [-.0035, -.0015, .0005, .0025]) {
    parts.push(part(new THREE.CylinderGeometry(.0005, .0005, .0026, 5), 0, .0013, z, 0, 0, Math.PI / 2)); // deck pipe runs
  }
  parts.push(part(new THREE.BoxGeometry(.0012, .0007, .001), 0, .0016, -.0048)); // forecastle
  return mergeGeometries(parts)!;
}
function passengerShipGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(.0028, .0014, .009), 0, .0007, .0005)); // hull
  parts.push(part(new THREE.CylinderGeometry(.0014, .0014, .0028, 3, 1), 0, .0007, -.0052, Math.PI / 2, 0, Math.PI)); // bow
  parts.push(part(new THREE.BoxGeometry(.0024, .0012, .0062), 0, .0019, .0012)); // deck tier 1
  parts.push(part(new THREE.BoxGeometry(.002, .0011, .005), 0, .003, .0016)); // deck tier 2
  parts.push(part(new THREE.BoxGeometry(.0015, .001, .0034), 0, .004, .002)); // deck tier 3
  parts.push(part(new THREE.CylinderGeometry(.0003, .0005, .0011, 4), 0, .0047, .0038)); // funnel
  return mergeGeometries(parts)!;
}
function fishingShipGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.BoxGeometry(.0022, .0012, .006), 0, .0006, .0004)); // smaller hull
  parts.push(part(new THREE.CylinderGeometry(.0011, .0011, .0022, 3, 1), 0, .0006, -.0036, Math.PI / 2, 0, Math.PI)); // bow
  parts.push(part(new THREE.BoxGeometry(.0016, .0015, .0018), 0, .0019, -.0004)); // forward wheelhouse
  parts.push(part(new THREE.CylinderGeometry(.00014, .00014, .0028, 4), 0, .0026, .0016, .3)); // working boom mast
  parts.push(part(new THREE.CylinderGeometry(.0001, .0001, .0024, 4), .0008, .0022, .0018, .9, 0, -.7)); // boom arm
  return mergeGeometries(parts)!;
}

function wildlifeGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(part(new THREE.BoxGeometry(.0015, .0012, .0036), 0, .0012, 0), '#8a6c4c')); // tawny body
  parts.push(paint(part(new THREE.CylinderGeometry(.00028, .00034, .0011, 4), 0, .0016, -.0019, 1.1), '#7a5e42')); // forward-slung neck
  parts.push(paint(part(new THREE.BoxGeometry(.00055, .0005, .0009), 0, .002, -.0026), '#7a5e42')); // small forward head
  parts.push(paint(part(new THREE.ConeGeometry(.00012, .0004, 4), 0, .0024, -.0024, -.4), '#6b5240')); // ear/snout hint
  parts.push(paint(part(new THREE.CylinderGeometry(.0002, .0002, .0012, 4), -.00055, .0006, -.0012), '#6b5240')); // legs
  parts.push(paint(part(new THREE.CylinderGeometry(.0002, .0002, .0012, 4), .00055, .0006, -.0012), '#6b5240'));
  parts.push(paint(part(new THREE.CylinderGeometry(.0002, .0002, .0012, 4), -.00055, .0006, .0012), '#6b5240'));
  parts.push(paint(part(new THREE.CylinderGeometry(.0002, .0002, .0012, 4), .00055, .0006, .0012), '#6b5240'));
  parts.push(paint(part(new THREE.CylinderGeometry(.0001, .00004, .001, 4), 0, .0013, .0022, Math.PI / 2 - .5), '#6b5240')); // tail
  return mergeGeometries(parts)!;
}
function birdGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(part(new THREE.SphereGeometry(.0009, 6, 5), 0, .001, 0), '#7a5a3a')); // warm brown body
  parts.push(paint(part(new THREE.SphereGeometry(.00045, 5, 4), 0, .0015, -.0011), '#6b4e32')); // head
  parts.push(paint(part(new THREE.ConeGeometry(.00018, .0006, 4), 0, .0015, -.0017, -Math.PI / 2), '#e8b23c')); // beak
  parts.push(paint(part(new THREE.BoxGeometry(.0032, .0002, .0011), -.0016, .0012, .0002, 0, 0, .3), '#a8875c')); // left wing lighter
  parts.push(paint(part(new THREE.BoxGeometry(.0032, .0002, .0011), .0016, .0012, .0002, 0, 0, -.3), '#a8875c')); // right wing lighter
  parts.push(paint(part(new THREE.BoxGeometry(.0009, .00015, .0008), 0, .001, .0012), '#8a6a44')); // tail fan
  return mergeGeometries(parts)!;
}
function marineGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(part(new THREE.CylinderGeometry(.0008, .0004, .004, 6), 0, .001, .0002, Math.PI / 2), '#3d5a74')); // slate blue body
  parts.push(paint(part(new THREE.SphereGeometry(.00085, 6, 5), 0, .001, -.0016), '#46637e')); // melon
  parts.push(paint(part(new THREE.ConeGeometry(.00028, .0009, 4), 0, .0009, -.0028, -Math.PI / 2), '#54708c')); // rostrum lighter
  parts.push(paint(part(new THREE.BoxGeometry(.0003, .0011, .0008), 0, .0018, -.0002, .15), '#2e4658')); // dorsal fin darker
  parts.push(paint(part(new THREE.BoxGeometry(.0016, .0002, .0007), 0, .0009, .0026), '#2e4658')); // fluke
  parts.push(paint(part(new THREE.BoxGeometry(.0007, .0002, .0005), -.0006, .0006, -.001, 0, 0, .5), '#2e4658')); // pectoral fin
  return mergeGeometries(parts)!;
}
function reptileGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(part(new THREE.BoxGeometry(.0013, .0007, .0032), 0, .0005, 0), '#5a7a3a')); // green low-slung body
  parts.push(paint(part(new THREE.BoxGeometry(.0007, .0005, .0009), 0, .0006, -.002), '#4e6b32')); // head
  parts.push(paint(part(new THREE.CylinderGeometry(.0004, .00008, .0024, 4), 0, .0004, .0028, Math.PI / 2), '#527538')); // tapering tail
  for (const [x, z] of [[-.0007, -.0011], [.0007, -.0011], [-.0007, .0011], [.0007, .0011]] as const) {
    parts.push(paint(part(new THREE.CylinderGeometry(.00016, .00016, .0007, 4), x, .00035, z), '#465e2e')); // splayed legs
  }
  return mergeGeometries(parts)!;
}
function insectGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(part(new THREE.SphereGeometry(.0007, 5, 4), 0, .0007, 0), '#8a5a1e')); // amber body dome
  parts.push(paint(part(new THREE.SphereGeometry(.00035, 4, 4), 0, .0008, -.0008), '#4a3010')); // head
  parts.push(paint(part(new THREE.BoxGeometry(.0011, .0001, .00045), -.00062, .001, 0, 0, 0, .3), '#e8c87e')); // wing L narrow pale
  parts.push(paint(part(new THREE.BoxGeometry(.0011, .0001, .00045), .00062, .001, 0, 0, 0, -.3), '#e8c87e')); // wing R narrow pale
  return mergeGeometries(parts)!;
}
function volcanoGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(part(new THREE.ConeGeometry(.0035, .004, 7), 0, .002, 0), '#6e5138')); // basalt cone
  parts.push(paint(part(new THREE.CylinderGeometry(.0009, .0012, .001, 7), 0, .004, 0), '#3f3226')); // dark crater lip
  parts.push(paint(part(new THREE.CylinderGeometry(.0006, .0006, .0004, 7), 0, .0044, 0), '#ff5a1e')); // glowing lava pool
  return mergeGeometries(parts)!;
}
function fireGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(part(new THREE.ConeGeometry(.0022, .003, 5), 0, .0015, 0), '#ff4d14')); // outer flame deep orange-red
  parts.push(paint(part(new THREE.ConeGeometry(.001, .004, 5), 0, .0025, 0), '#ffd94a')); // inner flame hot yellow — tip emerges above the red
  parts.push(paint(part(new THREE.ConeGeometry(.0016, .0016, 5), 0, .0007, 0), '#8a2a08')); // ember base
  return mergeGeometries(parts)!;
}
function stormGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(part(new THREE.TorusGeometry(.003, .0009, 4, 10), 0, .001, 0, Math.PI / 2), '#c9d8f2')); // outer band pale cloud
  parts.push(paint(part(new THREE.TorusGeometry(.0016, .0007, 4, 10), 0, .0014, 0, Math.PI / 2), '#eef4ff')); // inner band bright cloud
  parts.push(paint(part(new THREE.SphereGeometry(.001, 5, 5), 0, .0016, 0), '#5a76b8')); // dark eye
  return mergeGeometries(parts)!;
}


function rocketGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.CylinderGeometry(.0009, .0009, .007, 7), 0, .004, 0)); // slender body
  parts.push(part(new THREE.ConeGeometry(.0009, .0026, 7), 0, .0088, 0)); // nose cone
  parts.push(part(new THREE.CylinderGeometry(.0011, .0013, .0014, 7), 0, .0007, 0)); // engine skirt
  for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const fin = new THREE.BoxGeometry(.00018, .0018, .0012);
    const m = new THREE.Matrix4().makeRotationY(angle);
    fin.applyMatrix4(m);
    const x = Math.sin(angle) * .0011;
    const z = Math.cos(angle) * .0011;
    parts.push(part(fin, x, .001, z));
  }
  return mergeGeometries(parts)!;
}

const modelGeoCache: Record<string, THREE.BufferGeometry> = {};
export function modelGeometry(kind: string) {
  if (!modelGeoCache[kind]) {
    modelGeoCache[kind] =
      kind === 'aircraft' || kind === 'jet' ? aircraftGeometry() :
      kind === 'fighter' ? fighterGeometry() :
      kind === 'transport' ? transportGeometry() :
      kind === 'heli' ? heliGeometry() :
      kind === 'awacs' ? awacsGeometry() :
      kind === 'ship' || kind === 'small' ? shipGeometry() :
      kind === 'cargo' ? cargoShipGeometry() :
      kind === 'tanker' ? tankerGeometry() :
      kind === 'passenger' ? passengerShipGeometry() :
      kind === 'fishing' ? fishingShipGeometry() :
      kind === 'wildlife' || kind === 'mammal' ? wildlifeGeometry() :
      kind === 'bird' ? birdGeometry() :
      kind === 'marine' ? marineGeometry() :
      kind === 'reptile' ? reptileGeometry() :
      kind === 'insect' ? insectGeometry() :
      kind === 'volcano' ? volcanoGeometry() :
      kind === 'fire' ? fireGeometry() :
      kind === 'storm' ? stormGeometry() :
      kind === 'iss' ? issGeometry() :
      kind === 'rocket' ? rocketGeometry() :
      satelliteGeometry();
  }
  return modelGeoCache[kind];
}

function tangentFrame(lat: number, lon: number) {
  const here = latLon(lat, lon, 1);
  const northVec = latLon(Math.min(89.9, lat + .5), lon, 1).sub(here).normalize();
  const eastVec = latLon(lat, lon + .5, 1).sub(here).normalize();
  return { northVec, eastVec };
}

function instanceMatrix(lat: number, lon: number, altitude: number, scale: number, headingDeg?: number) {
  const pos = latLon(lat, lon, altitude);
  const normal = pos.clone().normalize();
  let quat: THREE.Quaternion;
  if (Number.isFinite(headingDeg)) {
    const { northVec, eastVec } = tangentFrame(lat, lon);
    const h = THREE.MathUtils.degToRad(headingDeg ?? 0);
    const forward = northVec.multiplyScalar(Math.cos(h)).add(eastVec.multiplyScalar(Math.sin(h))).normalize();
    const yAxis = normal.clone();
    const zAxis = forward.clone().negate();
    const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
    zAxis.crossVectors(xAxis, yAxis).normalize();
    const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
    quat = new THREE.Quaternion().setFromRotationMatrix(basis);
  } else {
    quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  }
  return new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(scale, scale, scale));
}

function VariantInstances({ points, variant, color, altitude, scale, opacity }: { points: LayerPoint[]; variant: string; color: string; altitude: number; scale: number; opacity: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const zoomFactor = useRef(1);
  const apply = (factor: number) => {
    if (!ref.current) return;
    points.forEach((point, index) => ref.current?.setMatrixAt(index, instanceMatrix(point.lat, point.lon, altitude, scale * factor, point.heading)));
    ref.current.instanceMatrix.needsUpdate = true;
  };
  useEffect(() => {
    zoomFactor.current = 1;
    apply(1);
  }, [points, altitude, scale]);
  // Models hold roughly constant screen size as you zoom: shrink them as the camera dives
  // so close-ups don't turn wings and hulls into screen-filling slabs.
  useFrame(({ camera }) => {
    const dist = camera.position.length();
    const factor = THREE.MathUtils.clamp(dist / 4.1, .38, 1);
    if (Math.abs(factor - zoomFactor.current) > .06) {
      zoomFactor.current = factor;
      apply(factor);
    }
  });
  if (!points.length) return null;
  const geo = modelGeometry(variant);
  const painted = Boolean(geo.getAttribute('color'));
  return <instancedMesh key={`model-${variant}-${points.length}`} ref={ref} args={[geo, undefined, Math.max(1, points.length)]}>
    <meshBasicMaterial color={painted ? '#ffffff' : color} vertexColors={painted} transparent opacity={opacity} />
  </instancedMesh>;
}

function ModelLayer({ points, kind, color, altitude, scale = 1, opacity = .95, colorFor }: { points: LayerPoint[]; kind: string; color: string; altitude: number; scale?: number; opacity?: number; colorFor?: (variant: string) => string }) {
  const groups = useMemo(() => {
    const map = new Map<string, LayerPoint[]>();
    for (const point of points) {
      const variant = point.variant ?? kind;
      if (!map.has(variant)) map.set(variant, []);
      map.get(variant)!.push(point);
    }
    return [...map.entries()];
  }, [points, kind]);
  if (!points.length) return null;
  return <>
    {groups.map(([variant, pts]) => <VariantInstances key={variant} points={pts} variant={variant} color={colorFor?.(variant) ?? color} altitude={altitude} scale={scale} opacity={opacity} />)}
  </>;
}

function PulseLayer({ points, color, colorFor, size, altitude = 1.368, opacity = .8, pulse = .3, scaleByMag, shape = 'sphere' }: { points: LayerPoint[]; color: string; colorFor?: (point: LayerPoint) => string; size: number; altitude?: number; opacity?: number; pulse?: number; scaleByMag?: boolean; shape?: 'sphere' | 'spike' }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const matrices = useMemo(() => points.map(point => {
    const scale = scaleByMag && point.mag ? Math.min(1.55, .45 + (point.mag - 2.4) * .3) : 1;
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
    {shape === 'spike' ? <octahedronGeometry args={[size, 0]} /> : <sphereGeometry args={[size, 6, 6]} />}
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
  const prevPos = useRef<THREE.Vector3>();
  useFrame(() => {
    if (!ref.current || !pos) return;
    const dest = latLon(pos.lat, pos.lon, 1.52);
    if (!target.current) target.current = dest.clone();
    target.current.lerp(dest, .012);
    ref.current.position.copy(target.current);
    const normal = target.current.clone().normalize();
    // orient along orbital velocity: model -z forward, +y away from earth
    const velocity = prevPos.current ? target.current.clone().sub(prevPos.current) : null;
    if (velocity && velocity.lengthSq() > 1e-12) {
      const forward = velocity.normalize().addScaledVector(normal, -velocity.dot(normal)).normalize();
      const zAxis = forward.clone().negate();
      const xAxis = new THREE.Vector3().crossVectors(normal, zAxis).normalize();
      zAxis.crossVectors(xAxis, normal).normalize();
      const basis = new THREE.Matrix4().makeBasis(xAxis, normal, zAxis);
      ref.current.quaternion.setFromRotationMatrix(basis);
    } else {
      ref.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    }
    prevPos.current = target.current.clone();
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
      <mesh geometry={modelGeometry('iss')} scale={[1.7, 1.7, 1.7]}><meshBasicMaterial color="#dceeff" /></mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.036, .0016, 6, 32]} /><meshBasicMaterial color="#8fbfff" transparent opacity={.55} /></mesh>
    </group>
    <instancedMesh key={`iss-trail-${trail.current.length}`} ref={trailRef} args={[undefined, undefined, Math.max(1, trail.current.length)]}>
      <sphereGeometry args={[.0042, 6, 6]} />
      <meshBasicMaterial color="#7fb8ff" transparent opacity={.22} />
    </instancedMesh>
  </>;
}

function PlanetActivity({ layers }: { layers: PlanetLayers }) {
  return <>
    <PulseLayer points={layers.quakes} color="#ff8a5c" colorFor={quakeAgeColor} size={.0052} opacity={.6} pulse={.14} scaleByMag shape="spike" />
    <ModelLayer points={layers.fires} kind="fire" color="#ff7a3c" altitude={1.366} scale={3.4} />
    <ModelLayer points={layers.storms} kind="storm" color="#9db1ff" altitude={1.375} scale={4.2} opacity={.85} />
    <ModelLayer points={layers.volcanoes} kind="volcano" color="#ff6a52" altitude={1.366} scale={3.6} />
    {layers.aurora?.length ? <PulseLayer points={layers.aurora} color="#5cf2a8" size={.008} altitude={1.42} opacity={.17} pulse={.09} scaleByMag /> : null}
    {layers.ships?.length ? <ModelLayer points={layers.ships} kind="ship" color="#9fdcf5" altitude={1.358} scale={3.4} opacity={.9} colorFor={variant => variant === 'passenger' ? '#eaf6ff' : variant === 'cargo' ? '#ffc98a' : variant === 'tanker' ? '#ff9d8a' : variant === 'fishing' ? '#a8f0c8' : '#9fdcf5'} /> : null}
    {layers.military?.length ? <ModelLayer points={layers.military} kind="aircraft" color="#ffcf5c" altitude={1.395} scale={3.8} opacity={.95} colorFor={variant => variant === 'fighter' ? '#ffd75c' : variant === 'heli' ? '#a9e07a' : variant === 'awacs' ? '#f2f7ff' : variant === 'transport' ? '#d8c890' : '#ffcf5c'} /> : null}
    {layers.wildlife?.length ? <ModelLayer points={layers.wildlife} kind="wildlife" color="#8affc1" altitude={1.358} scale={3.4} opacity={.9} colorFor={variant => variant === 'bird' ? '#bfe8ff' : variant === 'marine' ? '#7ad4ff' : variant === 'insect' ? '#e8ffa8' : variant === 'reptile' ? '#b8e07a' : '#8affc1'} /> : null}
  </>;
}

function Earth({ active, discoveries, investigations, cameras, sky, layers, onSelect, onSelectCamera, onSelectInvestigation, onBackgroundTap, onSelectLayerObject }: { active?: FocusTarget; discoveries: Discovery[]; investigations: Investigation[]; cameras: PublicCamera[]; sky?: { lat: number; lon: number }[]; layers?: PlanetLayers; onSelect: (discovery: Discovery, point?: { lat: number; lon: number }) => void; onSelectCamera: (camera: PublicCamera) => void; onSelectInvestigation: (investigation: Investigation) => void; onBackgroundTap?: () => void; onSelectLayerObject?: (obj: LayerObjectSelection) => void }) {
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
    if (!group.current) return;
    const inverse = group.current.getWorldQuaternion(new THREE.Quaternion()).invert();
    const local = point.clone().applyQuaternion(inverse).normalize();
    let best = discoveries[0];
    let bestDistance = Infinity;
    for (const discovery of discoveries) {
      const marker = latLon(discovery.location.lat, discovery.location.lon, 1).normalize();
      bestDistance = Math.min(bestDistance, marker.distanceTo(local));
      if (marker.distanceTo(local) === bestDistance) best = discovery;
    }
    onSelect(best as Discovery, vectorToLatLon(local));
  };
  const dragged = (event: any) => {
    const native = event.nativeEvent as PointerEvent;
    return pointerDown.current ? Math.hypot(native.clientX - pointerDown.current.x, native.clientY - pointerDown.current.y) > 8 : false;
  };
  const camera = useThree((state) => state.camera);
  const controlsRef = useThree((state) => state.controls) as any;
  const smartTap = (worldPoint: THREE.Vector3) => {
    if (!group.current) { onBackgroundTap?.(); return; }
    // convert tap into globe-local space (accounting for rotation)
    const inverse = group.current.getWorldQuaternion(new THREE.Quaternion()).invert();
    const local = worldPoint.clone().applyQuaternion(inverse).normalize();
    // gather every tappable layer object with identity
    const candidates: { dist: number; obj: LayerObjectSelection }[] = [];
    const consider = (pts: LayerPoint[] | undefined, kind: string) => {
      if (!pts?.length) return;
      for (const pt of pts) {
        const v = latLon(pt.lat, pt.lon, 1).normalize();
        const dist = v.distanceTo(local);
        candidates.push({ dist, obj: { kind, variant: pt.variant, label: pt.label ?? kind, detail: pt.detail, lat: pt.lat, lon: pt.lon, heading: pt.heading } });
      }
    };
    if (layers) {
      consider(layers.ships, 'ship');
      consider(layers.military, 'aircraft');
      consider(layers.wildlife, 'wildlife');
      consider(layers.quakes, 'earthquake');
      consider(layers.fires, 'wildfire');
      consider(layers.storms, 'storm');
      consider(layers.volcanoes, 'volcano');
    }
    // Signal cards, cameras and investigations are first-class tappable objects too:
    // a tap near any of them must resolve to its identity, never fall through to empty earth.
    for (const d of discoveries) {
      if (!d.location) continue;
      const v = latLon(d.location.lat, d.location.lon, 1).normalize();
      candidates.push({ dist: v.distanceTo(local), obj: { kind: 'signal', label: d.title, detail: d.location.label, lat: d.location.lat, lon: d.location.lon, discoveryId: d.id } });
    }
    for (const c of cameras) {
      const v = latLon(c.lat, c.lon, 1).normalize();
      candidates.push({ dist: v.distanceTo(local), obj: { kind: 'camera', label: c.title, detail: c.place, lat: c.lat, lon: c.lon, cameraId: c.id } });
    }
    for (const i of investigations) {
      if (!i.location) continue;
      const v = latLon(i.location.lat, i.location.lon, 1).normalize();
      candidates.push({ dist: v.distanceTo(local), obj: { kind: 'investigation', label: i.title, detail: i.location.label, lat: i.location.lat, lon: i.location.lon, investigationId: i.id } });
    }
    candidates.sort((a, b) => a.dist - b.dist);
    // adaptive precision radius: zoomed far = generous cluster grab; zoomed close = tight pick
    const camDist = camera.position.length();
    const pickRadius = camDist > 3.4 ? .085 : camDist > 2.4 ? .05 : .028;
    const hits = candidates.filter(c => c.dist < pickRadius);
    if (!hits.length) { onBackgroundTap?.(); return; }
    // cluster behavior: several objects at similar distance under the finger while zoomed out
    // means the tap is ambiguous — dive in for precision instead of guessing. But when one
    // object is clearly the closest, it is what the user meant; select it even in a crowd.
    if (hits.length >= 2 && camDist > 2.5) {
      const best = hits[0];
      const second = hits[1];
      const clearlyClosest = best.dist < second.dist * .55;
      if (!clearlyClosest) {
        const diveDir = worldPoint.clone().normalize();
        const newDist = Math.max(1.95, camDist * .55);
        camera.position.copy(diveDir.multiplyScalar(newDist));
        controlsRef?.update?.();
        return;
      }
    }
    const best = hits[0].obj;
    onSelectLayerObject?.(best);
  };
  return <group ref={group}>
    <mesh
      onPointerDown={event => { const native = event.nativeEvent as PointerEvent; pointerDown.current = { x: native.clientX, y: native.clientY }; }}
      onClick={event => { event.stopPropagation(); if (!dragged(event)) smartTap(event.point); }}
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
      return <Marker key={d.id} discovery={d} slot={slot} active={active?.id === d.id} onSelect={(disc) => onSelectLayerObject?.({ kind: 'signal', label: disc.title, detail: disc.location.label, lat: disc.location.lat, lon: disc.location.lon, discoveryId: disc.id })} />;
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
    <CameraPins cameras={cameras.filter(camera => !discoveries.some(discovery => camera.youtubeId ? discovery.mediaVideo?.includes(camera.youtubeId) : false))} activeId={active?.id?.startsWith('camera-pin-') ? active.id.slice(11) : undefined} onSelect={(camera) => onSelectLayerObject?.({ kind: 'camera', variant: camera.youtubeId ? 'live video' : 'still image', label: camera.title, detail: camera.place, lat: camera.lat, lon: camera.lon, cameraId: camera.id })} />
    {investigations.map(i => <InvestigationMarker key={i.id} investigation={i} active={active?.id === i.id} onSelect={(inv2) => onSelectLayerObject?.({ kind: 'investigation', label: inv2.title, detail: inv2.location.label, lat: inv2.location.lat, lon: inv2.location.lon, investigationId: inv2.id })} />)}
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
  useFrame(({ clock, camera }) => {
    if (!ref.current) return;
    const zoomFactor = THREE.MathUtils.clamp(camera.position.length() / 4.1, .38, 1);
    const s = (active ? 1.25 + Math.sin(clock.elapsedTime * 4) * .12 : .65) * zoomFactor;
    ref.current.scale.setScalar(s);
  });
  const isCataclysm = Boolean((discovery as any).cataclysm);
  const markerModel = discovery.id.startsWith('launch-') ? 'rocket'
    : discovery.visual === 'storm' ? 'storm'
    : discovery.visual === 'fire' ? 'fire'
    : /whale|hydrophone|orca/.test(discovery.id) ? 'marine'
    : null;
  const markerScale = markerModel === 'rocket' ? 2.2 : markerModel === 'storm' ? 3.6 : markerModel === 'fire' ? 3.4 : 3.2;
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
    {discovery.mediaVideo && !active && <mesh><sphereGeometry args={[.016, 18, 18]} /><meshBasicMaterial color={color} transparent opacity={.11} /></mesh>}
    {markerModel ? (
      <group quaternion={new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), pos.clone().normalize())}>
        <mesh geometry={modelGeometry(markerModel)} scale={[markerScale, markerScale, markerScale]}><meshBasicMaterial color={modelGeometry(markerModel).getAttribute('color') ? '#ffffff' : color} vertexColors={Boolean(modelGeometry(markerModel).getAttribute('color'))} /></mesh>
      </group>
    ) : (
      <mesh><octahedronGeometry args={[.019, 0]} /><meshBasicMaterial color={color} /></mesh>
    )}
    <mesh><sphereGeometry args={[.075, 8, 8]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>
    {active && <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.05, .0025, 8, 48]} /><meshBasicMaterial color={color} transparent opacity={.72} /></mesh>}
    {isCataclysm && !active && <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[.042, .0024, 8, 48]} /><meshBasicMaterial color={color} transparent opacity={.6} /></mesh>}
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
    <octahedronGeometry args={[.0068, 0]} />
    <meshBasicMaterial color="#ffd98a" transparent opacity={.4} />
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
      <octahedronGeometry args={[.0105, 0]} />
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
  useFrame(({ clock, camera }) => {
    if (!ref.current) return;
    const zoomFactor = THREE.MathUtils.clamp(camera.position.length() / 4.1, .38, 1);
    ref.current.scale.setScalar((1.18 + Math.sin(clock.elapsedTime * 4) * .1) * zoomFactor);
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
  useFrame(({ clock, camera }) => {
    if (!ref.current) return;
    const zoomFactor = THREE.MathUtils.clamp(camera.position.length() / 4.1, .38, 1);
    ref.current.scale.setScalar((active ? 1.25 + Math.sin(clock.elapsedTime * 4) * .12 : .78) * zoomFactor);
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

function ZoomKeys() {
  const camera = useThree(state => state.camera);
  const controls = useThree(state => state.controls) as any;
  useEffect(() => {
    const handler = (event: Event) => {
      const dir = (event as CustomEvent<number>).detail;
      const v = camera.position.clone();
      const len = v.length();
      const target = dir < 0 ? Math.max(2.02, len * .78) : Math.min(7.8, len * 1.3);
      camera.position.copy(v.normalize().multiplyScalar(target));
      controls?.update?.();
    };
    window.addEventListener('globe-zoom', handler);
    return () => window.removeEventListener('globe-zoom', handler);
  }, [camera, controls]);
  return null;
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

export default function Globe({ active, discoveries, investigations, cameras, sky, layers, onSelect, onSelectCamera, onSelectInvestigation, onBackgroundTap, onSelectLayerObject }: { active?: FocusTarget; discoveries: Discovery[]; investigations: Investigation[]; cameras: PublicCamera[]; sky?: { lat: number; lon: number }[]; layers?: PlanetLayers; onSelect: (discovery: Discovery, point?: { lat: number; lon: number }) => void; onSelectCamera: (camera: PublicCamera) => void; onSelectInvestigation: (investigation: Investigation) => void; onBackgroundTap?: () => void; onSelectLayerObject?: (obj: LayerObjectSelection) => void }) {
  const sun = useMemo(() => {
    const point = subsolarPoint();
    return latLon(point.lat, point.lon, 5.4);
  }, []);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 760;
  return <div className="globeWrap" aria-label="Interactive earth visualization">
    <Canvas camera={{ position: [0, 1.8, 7.6], fov: 42 }} dpr={isMobile ? [1, 1.5] : [1, 2]} gl={{ antialias: !isMobile, alpha: true, powerPreference: 'high-performance' }}>
      <IntroZoom />
      <color attach="background" args={['#02040c']} />
      <ambientLight intensity={.62} />
      <directionalLight position={[sun.x, sun.y, sun.z]} intensity={3.55} />
      <pointLight position={[-3, -2, -2]} intensity={.38} color="#5b7cff" />
      <Stars radius={80} depth={35} count={isMobile ? 1800 : 3600} factor={3.2} saturation={0} fade speed={.45} />
      <Earth active={active} discoveries={discoveries} investigations={investigations} cameras={cameras} sky={sky} layers={layers} onSelect={onSelect} onSelectCamera={onSelectCamera} onSelectInvestigation={onSelectInvestigation} onBackgroundTap={onBackgroundTap} onSelectLayerObject={onSelectLayerObject} />
      <OrbitControls enablePan={false} enableZoom minDistance={1.85} maxDistance={8} zoomSpeed={.62} rotateSpeed={.42} enableDamping dampingFactor={.08} autoRotate={!active} autoRotateSpeed={.32} makeDefault />
      <ZoomKeys />
    </Canvas>
    <div className="zoomControls" aria-hidden={false}>
      <button aria-label="Zoom in" onClick={() => window.dispatchEvent(new CustomEvent('globe-zoom', { detail: -1 }))}>+</button>
      <button aria-label="Zoom out" onClick={() => window.dispatchEvent(new CustomEvent('globe-zoom', { detail: 1 }))}>−</button>
    </div>
    <div className="orbitalVignette" />
  </div>;
}

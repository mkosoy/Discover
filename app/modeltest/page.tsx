'use client';

import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { modelGeometry } from '@/components/Globe';

const VARIANTS = [
  'jet', 'fighter', 'transport', 'heli', 'awacs',
  'small', 'cargo', 'tanker', 'passenger', 'fishing',
  'satellite', 'iss',
  'mammal', 'bird', 'marine', 'reptile', 'insect',
  'volcano', 'fire', 'storm',
];

function Row({ variant, index }: { variant: string; index: number }) {
  const col = index % 5;
  const row = Math.floor(index / 5);
  const geo = modelGeometry(variant);
  if (!(geo as any).__normScale) {
    geo.computeBoundingBox();
    const size = geo.boundingBox!.max.clone().sub(geo.boundingBox!.min);
    (geo as any).__normScale = .022 / Math.max(size.x, size.y, size.z);
  }
  const s = (geo as any).__normScale;
  return <group position={[col * .035 - .07, -row * .04 + .06, 0]} rotation={[.4, .6, 0]}>
    <mesh geometry={geo} scale={[s, s, s]}>
      <meshStandardMaterial color={geo.getAttribute('color') ? '#ffffff' : '#cfd8e3'} vertexColors={Boolean(geo.getAttribute('color'))} roughness={.6} metalness={.15} />
    </mesh>
  </group>;
}

export default function ModelTest() {
  return <div style={{ width: '100vw', height: '100vh', background: '#0a1220', position: 'relative' }}>
    <Canvas camera={{ position: [0, 0, .19], fov: 45 }}>
      <ambientLight intensity={.7} />
      <directionalLight position={[1, 1, 1]} intensity={1.6} />
      <directionalLight position={[-1, -.5, .5]} intensity={.5} />
      {VARIANTS.map((v, i) => <Row key={v} variant={v} index={i} />)}
      <OrbitControls />
    </Canvas>
    <div style={{ position: 'absolute', top: 8, left: 8, color: '#fff', fontSize: 12, fontFamily: 'monospace' }}>
      {VARIANTS.map((v, i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        return <div key={v} style={{ position: 'fixed', left: `${8 + col * 19.5}vw`, top: `${row * 24 + 2}vh`, color: '#8ff', fontSize: 13 }}>{v}</div>;
      })}
    </div>
  </div>;
}

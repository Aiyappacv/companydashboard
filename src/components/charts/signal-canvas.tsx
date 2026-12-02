"use client";

import * as React from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";

export interface SignalNode {
  id: string;
  position: [number, number, number];
  color: string;
  size: number;
  rag: "on_track" | "at_risk" | "delayed";
}

function Orbit({ nodes }: { nodes: SignalNode[] }) {
  const group = React.useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (!group.current) return;
    group.current.rotation.y += delta * 0.11;
    group.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.14) * 0.09;
  });

  return (
    <group ref={group} rotation={[0.18, 0.4, 0]}>
      <mesh>
        <icosahedronGeometry args={[1.18, 1]} />
        <meshStandardMaterial
          color="#3f8f6c"
          roughness={0.35}
          metalness={0.25}
          wireframe
          transparent
          opacity={0.55}
        />
      </mesh>
      <mesh scale={0.43}>
        <sphereGeometry args={[1, 32, 32]} />
        <meshStandardMaterial
          color="#9adfba"
          emissive="#2f7d5c"
          emissiveIntensity={0.55}
          roughness={0.18}
          metalness={0.35}
        />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.72, 0.008, 8, 96]} />
        <meshBasicMaterial color="#8fbfa6" transparent opacity={0.35} />
      </mesh>
      <mesh rotation={[Math.PI / 2.6, 0.6, 0]}>
        <torusGeometry args={[2.05, 0.006, 8, 96]} />
        <meshBasicMaterial color="#c8ab6c" transparent opacity={0.24} />
      </mesh>

      {nodes.map((node) => (
        <group key={node.id}>
          <Line
            points={[
              [0, 0, 0],
              node.position,
            ]}
            color={node.color}
            lineWidth={0.7}
            transparent
            opacity={0.3}
          />
          <mesh position={node.position}>
            <sphereGeometry args={[node.size, 20, 20]} />
            <meshStandardMaterial
              color={node.color}
              emissive={node.color}
              emissiveIntensity={0.4}
              roughness={0.28}
              metalness={0.3}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export default function SignalCanvas({ nodes }: { nodes: SignalNode[] }) {
  return (
    <Canvas
      dpr={[1, 1.6]}
      camera={{ position: [0, 0.2, 6.4], fov: 38 }}
      gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
      style={{ background: "transparent" }}
    >
      <ambientLight intensity={1.1} />
      <directionalLight position={[4, 6, 5]} intensity={1.7} color="#f2f7ee" />
      <pointLight position={[-4, -2, -3]} intensity={1.1} color="#7bcf9f" />
      <pointLight position={[3, -3, 2]} intensity={0.7} color="#e8c27c" />
      <Orbit nodes={nodes} />
    </Canvas>
  );
}

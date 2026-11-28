import { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

// 시뮬레이션의 형식화 배열(위치·법선·색·인덱스)을 복사 없이 그대로 GPU 버퍼로 쓴다.
// 매 프레임 쓰인 앞부분만 올린다 (addUpdateRange).
export default function GrowthMesh({ sim, ctl, palette, onStats }) {
  const group = useRef(), wireMat = useRef(), mat = useRef();
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const dyn = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', dyn(sim.P, 3));
    g.setAttribute('normal', dyn(sim.N, 3));
    g.setAttribute('color', dyn(sim.C, 3));
    g.setIndex(dyn(sim.T, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);   // 자라면서 바뀌므로 잘라내기 끔
    return g;
  }, [sim]);
  useEffect(() => () => geo.dispose(), [geo]);

  const fitScale = useRef(1), lastTopo = useRef(-1), statT = useRef(0), stepsAcc = useRef(0);
  useFrame((state, delta) => {
    const c = ctl.current;
    // 시간 예산 안에서 여러 단계 (느린 컴퓨터에서도 화면은 부드럽게)
    if (c.running) {
      const t0 = performance.now();
      let n = 0;
      while (n < c.speed && performance.now() - t0 < c.budget) { sim.step(); n++; }
      stepsAcc.current += n;
    }
    sim.updateNormals(c.curv ? palette : { ...palette, gain: 0 });
    const upd = (attr, n) => { attr.clearUpdateRanges(); attr.addUpdateRange(0, n); attr.needsUpdate = true; };
    upd(geo.attributes.position, sim.nv * 3);
    upd(geo.attributes.normal, sim.nv * 3);
    upd(geo.attributes.color, sim.nv * 3);
    if (lastTopo.current !== sim.topo) { upd(geo.index, sim.nt * 3); lastTopo.current = sim.topo; }
    geo.setDrawRange(0, sim.nt * 3);
    // 자라도 화면에 들어오게 전체 크기를 천천히 맞춘다
    const target = 3.4 / Math.max(1, sim.radius());
    fitScale.current += (target - fitScale.current) * Math.min(1, delta * 2.5);
    group.current.scale.setScalar(fitScale.current);
    if (wireMat.current) wireMat.current.visible = c.wire;
    // 화면 위 숫자는 1/4 초마다
    statT.current += delta;
    if (statT.current > 0.25) { onStats({ nv: sim.nv, nt: sim.nt, steps: sim.steps, sps: Math.round(stepsAcc.current / statT.current), area: sim.areaRatio?.() }); statT.current = 0; stepsAcc.current = 0; }
  });

  return (
    <group ref={group}>
      <mesh geometry={geo} frustumCulled={false}>
        <meshPhysicalMaterial ref={mat} vertexColors roughness={0.42} metalness={0.05} clearcoat={0.55} clearcoatRoughness={0.25}
          sheen={0.7} sheenRoughness={0.45} sheenColor={palette.sheen || '#ffffff'} side={THREE.DoubleSide} envMapIntensity={0.9} />
      </mesh>
      <mesh geometry={geo} frustumCulled={false}>
        <meshBasicMaterial ref={wireMat} wireframe color="#ffffff" transparent opacity={0.13} depthWrite={false} />
      </mesh>
    </group>
  );
}

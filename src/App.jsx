import { useMemo, useRef, useState, useCallback } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Environment, Lightformer, Sparkles } from '@react-three/drei';
import { EffectComposer, Vignette } from '@react-three/postprocessing';
import { GrowthSim } from './sim/GrowthSim.js';
import GrowthMesh from './components/GrowthMesh.jsx';
import { PRESETS, makeParams } from './presets.js';

const CAP = 160000;
const MAXV_OPTIONS = [20000, 40000, 80000, 150000];

// 4K PNG: 지금 카메라 그대로 3840×2160 으로 한 장 그려 내려받는다
function Capture({ register }) {
  const { gl, scene, camera, size } = useThree();
  register(() => {
    const pr = gl.getPixelRatio(), W = 3840, H = 2160;
    const aspect = camera.aspect;
    gl.setPixelRatio(1); gl.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    gl.render(scene, camera);
    gl.domElement.toBlob(b => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(b);
      a.download = `differential-growth-${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
    gl.setPixelRatio(pr); gl.setSize(size.width, size.height, false);
    camera.aspect = aspect; camera.updateProjectionMatrix();
  });
  return null;
}

export default function App() {
  const sim = useMemo(() => new GrowthSim(CAP), []);
  const [preset, setPreset] = useState('coral');
  const [maxV, setMaxV] = useState(40000);
  const [ui, setUi] = useState({ running: true, speed: 8, wire: false, curv: true, rotate: true, kr: makeParams('coral').kr, kb: makeParams('coral').kb, rate: 1 });
  const [stats, setStats] = useState({ nv: 0, nt: 0, steps: 0, sps: 0, area: 1 });
  const [help, setHelp] = useState(false);
  const ctl = useRef({ running: true, speed: 8, budget: 14, wire: false, curv: true });
  const capRef = useRef(null);

  // 프리셋을 고르거나 처음부터: 새 구에서 다시 시작
  const restart = useCallback((key = preset, opts = {}) => {
    const p = makeParams(key, { maxV: opts.maxV ?? maxV, seed: 1 + Math.floor(Math.random() * 9999) });
    if (opts.keepSliders) { p.kr = ui.kr; p.kb = ui.kb; p.grow *= ui.rate; }
    sim.reset(p);
    if (!opts.keepSliders) setUi(u => ({ ...u, kr: p.kr, kb: p.kb, rate: 1, running: true }));
    ctl.current.running = true;
  }, [preset, maxV, sim, ui.kr, ui.kb, ui.rate]);
  if (!sim.params) sim.reset(makeParams('coral', { maxV }));
  if (typeof location !== 'undefined' && location.search.includes('debug')) Object.assign(window.__growth ??= {}, { sim, ctl });   // 자동 점검용

  const set = (k, v) => {
    setUi(u => ({ ...u, [k]: v }));
    if (k in ctl.current) ctl.current[k] = v;
    if (k === 'kr') sim.params.kr = v;                    // 매개변수는 자라는 도중에도 바로 바뀐다
    if (k === 'kb') sim.params.kb = v;
    if (k === 'rate') sim.params.grow = makeParams(preset).grow * v;
  };
  const P = PRESETS[preset];
  const done = stats.nv >= maxV;

  return (
    <>
      <Canvas camera={{ position: [0, 1.2, 9], fov: 42, near: 0.05, far: 200 }} dpr={[1, 2]}
        gl={{ antialias: true, preserveDrawingBuffer: true }} onCreated={({ gl }) => { gl.toneMappingExposure = 1.05; }}>
        <color attach="background" args={[P.bg]} />
        <fog attach="fog" args={[P.bg, 9, 26]} />
        <hemisphereLight args={['#bcd8ff', '#1a0f20', 0.55]} />
        <directionalLight position={[5, 8, 6]} intensity={1.6} />
        <directionalLight position={[-6, -2, -4]} intensity={0.6} color={P.glow} />
        <Environment resolution={256} frames={1}>
          <Lightformer intensity={2.2} position={[0, 5, -6]} scale={[10, 3, 1]} color="#ffffff" />
          <Lightformer intensity={1.4} position={[-6, 1, 2]} rotation-y={Math.PI / 2} scale={[6, 6, 1]} color={P.glow} />
          <Lightformer intensity={1.0} position={[6, -2, 2]} rotation-y={-Math.PI / 2} scale={[6, 6, 1]} color="#6fb6ff" />
          <Lightformer form="ring" intensity={2} position={[0, 6, 4]} scale={3} color="#ffffff" />
        </Environment>
        <GrowthMesh sim={sim} ctl={ctl} palette={P.palette} onStats={setStats} />
        <Sparkles count={500} scale={[16, 10, 16]} size={1.6} speed={0.25} opacity={0.45} color="#a8d8ff" />
        <OrbitControls enableDamping autoRotate={ui.rotate} autoRotateSpeed={0.6} minDistance={2.5} maxDistance={30} />
        {/* 빛 번짐(bloom)은 쓰지 않는다: 드물게 생기는 NaN 픽셀 하나를 축소 단계가 큰 사각형으로 퍼뜨려 화면이 검어진다 */}
        <EffectComposer multisampling={4}>
          <Vignette offset={0.25} darkness={0.75} />
        </EffectComposer>
        <Capture register={f => (capRef.current = f)} />
      </Canvas>

      <div className="card title">
        <h1>3D 미분 성장 <span>Differential Growth</span></h1>
        <p>구 하나에서 시작해 <b>성장 · 스프링 · 굽힘 · 반발 · 모서리 분할</b> 몇 가지 규칙만으로 산호, 뇌 주름, 지의류 같은 형태가 자라납니다.</p>
        <button className="link" onClick={() => setHelp(h => !h)}>{help ? '▾ 규칙 접기' : '▸ 수학 규칙 보기'}</button>
        {help && (
          <div className="help">
            <ol>
              <li><b>성장</b> — 모서리마다 '정지 길이' ℓ 이 있고 매 단계 <code>ℓ ← ℓ(1 + γg)</code> 로 늘어납니다. <i>g</i> 는 자리마다의 성장률이고, <i>g</i> 가 자리마다 다른 것이 <b>미분</b> 성장입니다.</li>
              <li><b>스프링</b> — 모서리를 정지 길이로: <code>F = k<sub>s</sub>(|e| − ℓ) ê</code></li>
              <li><b>굽힘</b> — 얇은 판의 굽힘 에너지 ∫(Δx)² 를 줄이는 쪽으로: <code>F = −k<sub>b</sub> Δ²x</code> (이중 라플라시안). 짧은 파장일수록 강하게 펴서, k<sub>b</sub> 가 주름의 크기를 정합니다.</li>
              <li><b>반발</b> — 가까운 정점끼리 밀어냄: <code>F = k<sub>r</sub>(1 − d/R)² d̂ · w</code>. 닫힌 곡면이 스스로 닿는 곳은 늘 서로 <b>마주 보므로</b>(법선이 반대) w 를 그만큼 크게 줘, 접혀 다가오는 부분만 막습니다. 이웃 찾기는 <b>공간 해시 격자</b>(칸 크기 R, 27칸)로 정점 수에 비례하는 시간에 합니다.</li>
              <li><b>모서리 분할</b> — 정지 길이가 1.5L 을 넘은 모서리 가운데에 새 정점을 넣고 양쪽 삼각형을 둘로 나눕니다 (동적 위상). <b>들로네 뒤집기</b>로 가늘고 긴 삼각형을 없앱니다.</li>
            </ol>
            <p>면적은 늘어나는데 이웃과 겹칠 수 없으니, 곡면은 <b>휘고 접히는(좌굴)</b> 것으로 남는 면적을 수용합니다. 이것이 주름의 기원입니다.</p>
          </div>
        )}
      </div>

      <div className="card panel">
        <div className="sec">형태</div>
        <div className="btns">
          {Object.entries(PRESETS).map(([k, v]) => (
            <button key={k} className={k === preset ? 'on' : ''} onClick={() => { setPreset(k); restart(k); }}>{v.name}</button>
          ))}
        </div>
        <p className="blurb">{P.blurb}</p>

        <div className="row2">
          <button className="main" onClick={() => { if (done) { restart(); return; } set('running', !ui.running); }}>
            {done ? '↺ 다시 자라기' : ui.running ? '⏸ 멈춤' : '▶ 자라기'}
          </button>
          <button onClick={() => restart()}>↺ 처음부터</button>
        </div>

        <div className="sec">규칙 조절 <small>(자라는 중에도 바로 적용)</small></div>
        <Slider label="성장 속도" v={ui.rate} min={0.3} max={3} step={0.1} fmt={v => '×' + v.toFixed(1)} onChange={v => set('rate', v)} />
        <Slider label="반발 세기 kᵣ" v={ui.kr} min={0} max={1.6} step={0.05} fmt={v => v.toFixed(2)} onChange={v => set('kr', v)} />
        <Slider label="굽힘 k_b (주름 크기)" v={ui.kb} min={0.05} max={0.49} step={0.01} fmt={v => v.toFixed(2)} onChange={v => set('kb', v)} />
        <Slider label="프레임당 최대 단계" v={ui.speed} min={1} max={16} step={1} fmt={v => v} onChange={v => set('speed', v)} />
        <label className="sel">최대 정점 수
          <select value={maxV} onChange={e => { const v = +e.target.value; setMaxV(v); sim.params.maxV = v; }}>
            {MAXV_OPTIONS.map(v => <option key={v} value={v}>{v.toLocaleString()}</option>)}
          </select>
        </label>

        <div className="sec">보기</div>
        <div className="checks">
          <Check label="곡률 색" v={ui.curv} on={v => set('curv', v)} />
          <Check label="와이어프레임" v={ui.wire} on={v => set('wire', v)} />
          <Check label="자동 회전" v={ui.rotate} on={v => set('rotate', v)} />
        </div>
        <button className="cap" onClick={() => capRef.current?.()}>📷 4K 이미지 저장 (3840×2160)</button>

        <div className="stats">
          <div><b>{stats.nv.toLocaleString()}</b><span>정점</span></div>
          <div><b>{stats.nt.toLocaleString()}</b><span>삼각형</span></div>
          <div><b>×{(stats.area || 1).toFixed(1)}</b><span>표면적</span></div>
          <div><b>{stats.steps.toLocaleString()}</b><span>단계</span></div>
        </div>
        <div className="bar"><i style={{ width: Math.min(100, stats.nv / maxV * 100) + '%' }} /></div>
        <div className="foot">{done ? '최대 정점 수에 도달 — 모양은 계속 다듬어집니다' : `초당 ${stats.sps} 단계`}</div>
      </div>
    </>
  );
}

function Slider({ label, v, min, max, step, fmt, onChange }) {
  return (
    <label className="sl"><span>{label}</span><b>{fmt(v)}</b>
      <input type="range" min={min} max={max} step={step} value={v} onChange={e => onChange(+e.target.value)} />
    </label>
  );
}
function Check({ label, v, on }) {
  return <label className="ck"><input type="checkbox" checked={v} onChange={e => on(e.target.checked)} />{label}</label>;
}

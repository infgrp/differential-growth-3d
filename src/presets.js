// 프리셋: 같은 규칙(성장·스프링·굽힘·반발·분할)에 성장률 무늬 g 와 상수만 바꾼다
export const BASE = {
  L: 1,            // 기준 모서리 길이
  grow: 0.001,     // 성장 빠르기 γ: 한 단계에 정지 길이가 (1 + γ g) 배
  ks: 0.5,         // 스프링
  kb: 0.42,        // 굽힘 (이중 라플라시안) — 클수록 주름이 크고 매끄럽다 (0.5 미만에서 안정)
  kt: 0.3,         // 접선 방향 고르기 (삼각형 간격)
  kr: 0.8,         // 반발 세기
  rr: 1.4,         // 반발 반지름 (L 배)
  iso: 0.05,       // 같은 쪽을 보는 이웃끼리의 반발 비율 (마주 보는 면은 1)
  splitLen: 1.5,   // 정지 길이가 이것(L 배)을 넘으면 분할
  jitter: 0.05,    // 새 정점을 법선 쪽으로 살짝 흔듦 (대칭 깨기)
  gJitter: 0.04,   // 새 정점 성장률의 흔들림
  maxV: 40000,
  subdiv: 3,       // 시작 구: 정이십면체를 3번 쪼갠 642개 정점
  seed: 3,
};

export const PRESETS = {
  coral: {
    name: '산호초',
    blurb: '잡음 무늬로 빨리 자라는 얼룩과 느린 곳이 섞여 있다. 빨리 자라는 곳은 남는 면적을 접고 휘어 꽃잎·주름을 만든다.',
    params: { field: 'patches', kb: 0.4 },
    palette: { deep: [0.16, 0.02, 0.06], body: [0.9, 0.26, 0.22], tip: [1.0, 0.8, 0.6], grow: [1.0, 0.42, 0.68], growMix: 0.35, gain: 2.2 },
    bg: '#031220', glow: '#ff7a5c',
  },
  brain: {
    name: '뇌 주름',
    blurb: '모든 곳이 같은 속도로 자라지만, 더 천천히 커지는 두개골(공) 안에 갇혀 있다. 남는 면적이 안쪽으로 접혀 이랑과 고랑이 생긴다.',
    params: { field: 'uniform', kb: 0.45, contain: true, containRate: 0.0003, kc: 0.35 },
    palette: { deep: [0.3, 0.07, 0.11], body: [0.86, 0.5, 0.53], tip: [1.0, 0.86, 0.84], grow: [0.9, 0.6, 0.65], growMix: 0, gain: 2.0 },
    bg: '#0b0a18', glow: '#ffb3c1',
  },
  lichen: {
    name: '지의류 · 상추',
    blurb: '위쪽으로 갈수록 성장률이 커진다. 가장자리가 안쪽보다 길어지면 평평하게 있을 수 없어 물결치듯 주름진다 (상추 잎, 지의류).',
    params: { field: 'cap', kb: 0.35 },
    palette: { deep: [0.03, 0.12, 0.07], body: [0.33, 0.7, 0.36], tip: [0.92, 1.0, 0.55], grow: [0.75, 0.95, 0.4], growMix: 0.4, gain: 2.2 },
    bg: '#061410', glow: '#b6ff6a',
  },
  uniform: {
    name: '균일 성장',
    blurb: '성장률이 모든 곳에서 같고 굽힘이 약하다. 제약이 없어도 대칭이 저절로 깨지며 촘촘한 주름으로 뒤덮인다.',
    params: { field: 'uniform', kb: 0.22 },
    palette: { deep: [0.03, 0.02, 0.16], body: [0.3, 0.35, 0.95], tip: [0.55, 0.95, 1.0], grow: [0.7, 0.5, 1.0], growMix: 0, gain: 2.4 },
    bg: '#02030f', glow: '#7fd4ff',
  },
};

export const makeParams = (key, over = {}) => ({ ...BASE, ...PRESETS[key].params, ...over });

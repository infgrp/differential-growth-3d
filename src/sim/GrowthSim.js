// ═══════════════════════════════════════════════════════════════════════════
//  3D 미분 성장 (Differential Growth) — 동적 위상 삼각형 메쉬
//
//  성장 = 곡면 자체의 길이(정지 길이)가 자라는 것. 자리마다 자라는 빠르기 g 가 다르면(미분 성장)
//  곡면은 평평하게(또는 공 모양으로) 있을 수 없어 휘고 접힌다(좌굴) — 산호, 뇌 주름, 상추 잎의 원리.
//
//  매 단계
//   1) 성장     모서리 정지 길이  ℓ_e ← ℓ_e (1 + γ g_e)
//   2) 힘 (과감쇠: 속도 없이 x ← x + F)
//      · 스프링      F_a += k_s (|e| − ℓ_e) ê              모서리를 정지 길이로
//      · 굽힘(평활)  F_a += k_b (x̄ − x)                    이웃 무게중심 쪽으로 → 주름의 파장
//      · 반발        F_i += k_r (1 − d/R)² d̂ · w            가까운 정점끼리 밀어냄
//                    w = 서로 마주 보는 정도(법선이 반대일수록 1) — 닫힌 곡면이 스스로 닿는 곳은
//                    언제나 바깥면끼리(또는 안쪽면끼리) 마주 보므로, 같은 면의 이웃은 거의 밀지 않고
//                    접혀서 다가오는 다른 부분만 강하게 밀어 겹침을 막는다
//      · (선택) 두개골: 천천히 커지는 공 밖으로 나간 정점을 안으로 → 뇌 주름
//   3) 모서리 분할   정지 길이가 L_split 을 넘으면 가운데에 새 정점 (정지 길이는 반씩) → 해상도 유지
//   4) 들로네 뒤집기  마주 보는 두 각의 합이 π 를 넘으면 대각선을 바꿔 삼각형 품질 유지
//
//  자료 구조: 반모서리(half-edge). 삼각형 t 의 반모서리는 3t, 3t+1, 3t+2.
//   T[h] = 반모서리 h 의 시작 정점 (그래서 T 그대로 GPU 인덱스 버퍼가 된다)
//   O[h] = 반대쪽 반모서리, RL[h] = 정지 길이, VH[v] = v 에서 나가는 반모서리 하나
//  반발 이웃 찾기: 공간 해시 격자 (칸 크기 = 반발 반지름 R, 27칸) — 정점 수에 비례하는 시간
// ═══════════════════════════════════════════════════════════════════════════

const nxt = h => h - (h % 3) + ((h + 1) % 3);
const prv = h => h - (h % 3) + ((h + 2) % 3);

// 3D 값 잡음 (부드러운 보간) — 성장률 무늬용
function hash3(x, y, z, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) + Math.imul(seed, 974634281)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise3(x, y, z, seed = 1) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = t => t * t * (3 - 2 * t), u = s(xf), v = s(yf), w = s(zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz, seed);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
           L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
const fbm = (x, y, z, seed) => 0.6 * noise3(x, y, z, seed) + 0.3 * noise3(2 * x, 2 * y, 2 * z, seed + 7) + 0.1 * noise3(4 * x, 4 * y, 4 * z, seed + 13);

export class GrowthSim {
  constructor(cap = 160000) {
    this.cap = cap;
    const tcap = 2 * cap;                                 // 닫힌 구면(종수 0): 면 = 2·정점 − 4
    this.P = new Float32Array(cap * 3);                   // 위치  (GPU position 버퍼로 그대로)
    this.N = new Float32Array(cap * 3);                   // 법선
    this.C = new Float32Array(cap * 3);                   // 색
    this.F = new Float32Array(cap * 3);                   // 힘 누적
    this.S = new Float32Array(cap * 3);                   // 이웃 위치 합
    this.U = new Float32Array(cap * 3);                   // 라플라시안 x̄ − x
    this.S2 = new Float32Array(cap * 3);                  // 이웃 라플라시안 합
    this.K = new Uint16Array(cap);                        // 이웃 수(가수)
    this.G = new Float32Array(cap);                       // 성장률 g
    this.H = new Float32Array(cap);                       // 곡률(능선 +, 골짜기 −)
    this.VH = new Int32Array(cap);
    this.T = new Uint32Array(tcap * 3);                   // 인덱스 버퍼
    this.O = new Int32Array(tcap * 3);
    this.RL = new Float32Array(tcap * 3);                 // 모서리 정지 길이
    this.cellOf = new Int32Array(cap);
    this.items = new Int32Array(cap);
    this.cellStart = new Int32Array(1);
    this.nv = 0; this.nt = 0; this.steps = 0; this.topo = 0;
  }

  dist(a, b) { const P = this.P; return Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]); }

  // ── 시작: 정이십면체를 k 번 쪼갠 구
  reset(params) {
    this.params = params;
    const t = (1 + Math.sqrt(5)) / 2;
    let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    let Fc = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
              [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const k = params.subdiv ?? 3;
    for (let s = 0; s < k; s++) {
      const mid = new Map(), NF = [];
      const m = (a, b) => {
        const key = a < b ? a * 100000 + b : b * 100000 + a;
        if (mid.has(key)) return mid.get(key);
        V.push([(V[a][0] + V[b][0]) / 2, (V[a][1] + V[b][1]) / 2, (V[a][2] + V[b][2]) / 2]);
        mid.set(key, V.length - 1); return V.length - 1;
      };
      for (const [a, b, c] of Fc) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); NF.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
      Fc = NF;
    }
    // 평균 모서리 길이가 L 이 되도록 반지름을 맞춘다
    const L = params.L;
    V = V.map(v => { const l = Math.hypot(...v); return v.map(x => x / l); });
    let es = 0; for (const [a, b] of Fc) es += Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1], V[a][2] - V[b][2]);
    const R = L / (es / Fc.length); this.R0 = R;
    this.nv = V.length; this.nt = Fc.length;
    for (let i = 0; i < this.nv; i++) { this.P[3 * i] = V[i][0] * R; this.P[3 * i + 1] = V[i][1] * R; this.P[3 * i + 2] = V[i][2] * R; }
    for (let f = 0; f < this.nt; f++) for (let j = 0; j < 3; j++) this.T[3 * f + j] = Fc[f][j];
    const he = new Map();
    for (let h = 0; h < 3 * this.nt; h++) he.set(this.T[h] * 1e6 + this.T[nxt(h)], h);
    for (let h = 0; h < 3 * this.nt; h++) {
      this.O[h] = he.get(this.T[nxt(h)] * 1e6 + this.T[h]); this.VH[this.T[h]] = h;
      this.RL[h] = this.dist(this.T[h], this.T[nxt(h)]);
    }
    for (let i = 0; i < this.nv; i++) { this.G[i] = this.growthAt(i); this.H[i] = 0; }
    this.steps = 0; this.topo++; this.contain = R * 1.02;
    this.updateNormals();
  }

  // 정점의 처음 성장률 g (프리셋마다 다른 무늬)
  growthAt(i) {
    const p = this.params, x = this.P[3 * i] / this.R0, y = this.P[3 * i + 1] / this.R0, z = this.P[3 * i + 2] / this.R0;
    if (p.field === 'patches') { const n = fbm(x * 1.4 + 5, y * 1.4 + 3, z * 1.4 + 1, p.seed); return 0.15 + 1.6 * Math.max(0, Math.min(1, (n - 0.35) * 2.8)); }
    if (p.field === 'cap') { const k = Math.max(0, Math.min(1, (y + 0.2) / 1.1)); return 0.08 + 1.7 * k * k * k; }
    if (p.field === 'stripes') { const n = noise3(x * 2.2, y * 2.2, z * 2.2, p.seed); return 0.5 + 0.9 * (0.5 + 0.5 * Math.sin(y * 7 + n * 4)); }
    return 1;
  }

  // ── 한 단계
  step() {
    const p = this.params, { P, F, S, K, RL, T, O, G, nv } = this;
    F.fill(0, 0, nv * 3); S.fill(0, 0, nv * 3); K.fill(0, 0, nv);
    this.updateNormals();
    const nh = 3 * this.nt, ks = p.ks, growing = nv < p.maxV, gr = p.grow;
    for (let h = 0; h < nh; h++) {
      const o = O[h]; if (o < h) continue;
      const a = T[h], b = T[o];
      // 1) 성장: 정지 길이가 자란다 (최대 정점 수에 이르면 멈춤)
      if (growing) { const r = RL[h] * (1 + gr * 0.5 * (G[a] + G[b])); RL[h] = r; RL[o] = r; }
      // 2) 스프링
      const dx = P[3 * b] - P[3 * a], dy = P[3 * b + 1] - P[3 * a + 1], dz = P[3 * b + 2] - P[3 * a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9, s = ks * (d - RL[h]) / d;
      F[3 * a] += s * dx; F[3 * a + 1] += s * dy; F[3 * a + 2] += s * dz;
      F[3 * b] -= s * dx; F[3 * b + 1] -= s * dy; F[3 * b + 2] -= s * dz;
      S[3 * a] += P[3 * b]; S[3 * a + 1] += P[3 * b + 1]; S[3 * a + 2] += P[3 * b + 2];
      S[3 * b] += P[3 * a]; S[3 * b + 1] += P[3 * a + 1]; S[3 * b + 2] += P[3 * a + 2];
      K[a]++; K[b]++;
    }
    // 라플라시안 U = x̄ − x (이웃 무게중심까지)
    const U = this.U, N = this.N;
    for (let i = 0; i < nv; i++) {
      const k = K[i] || 1;
      U[3 * i] = S[3 * i] / k - P[3 * i]; U[3 * i + 1] = S[3 * i + 1] / k - P[3 * i + 1]; U[3 * i + 2] = S[3 * i + 2] / k - P[3 * i + 2];
    }
    // 굽힘: 얇은 판의 굽힘 에너지 ∝ ∫(Δx)² 의 기울기 = −Δ²x  (이중 라플라시안: 짧은 파장 주름일수록 훨씬 강하게 편다)
    const S2 = this.S2; S2.fill(0, 0, nv * 3);
    for (let h = 0; h < nh; h++) {
      const o = O[h]; if (o < h) continue;
      const a = T[h], b = T[o];
      S2[3 * a] += U[3 * b]; S2[3 * a + 1] += U[3 * b + 1]; S2[3 * a + 2] += U[3 * b + 2];
      S2[3 * b] += U[3 * a]; S2[3 * b + 1] += U[3 * a + 1]; S2[3 * b + 2] += U[3 * a + 2];
    }
    const kb = p.kb, kt = p.kt;
    for (let i = 0; i < nv; i++) {
      const k = K[i] || 1, i3 = 3 * i;
      const ux = U[i3], uy = U[i3 + 1], uz = U[i3 + 2];
      // 굽힘 −k_b Δ²x
      F[i3] -= kb * (S2[i3] / k - ux); F[i3 + 1] -= kb * (S2[i3 + 1] / k - uy); F[i3 + 2] -= kb * (S2[i3 + 2] / k - uz);
      // 접선 방향 고르기: 라플라시안의 접평면 성분만 → 삼각형 간격을 고르게 (곡면 모양은 그대로)
      const un = ux * N[i3] + uy * N[i3 + 1] + uz * N[i3 + 2];
      F[i3] += kt * (ux - un * N[i3]); F[i3 + 1] += kt * (uy - un * N[i3 + 1]); F[i3 + 2] += kt * (uz - un * N[i3 + 2]);
    }
    this.repel();
    // 두개골 제약 (뇌 주름): 반지름이 천천히 커지는 공 안에 가둔다
    if (p.contain) {
      if (growing) this.contain *= 1 + p.containRate;
      const Rc = this.contain;
      for (let i = 0; i < nv; i++) {
        const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], r = Math.sqrt(x * x + y * y + z * z);
        if (r > Rc) { const s = -p.kc * (r - Rc) / r; F[3 * i] += s * x; F[3 * i + 1] += s * y; F[3 * i + 2] += s * z; }
      }
    }
    // 이동 (한 단계 이동량 제한)
    const mx = 0.2 * p.L;
    for (let i = 0; i < nv; i++) {
      let fx = F[3 * i], fy = F[3 * i + 1], fz = F[3 * i + 2];
      const m = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (m > mx) { const s = mx / m; fx *= s; fy *= s; fz *= s; }
      P[3 * i] += fx; P[3 * i + 1] += fy; P[3 * i + 2] += fz;
    }
    this.steps++;
    if (this.nv < p.maxV) this.split();
    if (this.steps % 2 === 0) this.flip();
  }

  // ── 반발: 공간 해시 격자, 서로 마주 보는 부분일수록 강하게
  repel() {
    const p = this.params, { P, F, N, nv } = this, R = p.rr * p.L, R2 = R * R, inv = 1 / R, kr = p.kr, iso = p.iso;
    let size = 1; while (size < nv * 2) size <<= 1;
    const mask = size - 1;
    if (this.cellStart.length < size + 1) this.cellStart = new Int32Array(size + 1);
    const cs = this.cellStart, cellOf = this.cellOf, items = this.items;
    cs.fill(0, 0, size + 1);
    for (let i = 0; i < nv; i++) {
      const ix = Math.floor(P[3 * i] * inv), iy = Math.floor(P[3 * i + 1] * inv), iz = Math.floor(P[3 * i + 2] * inv);
      const c = (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) & mask;
      cellOf[i] = c; cs[c + 1]++;
    }
    for (let c = 0; c < size; c++) cs[c + 1] += cs[c];
    const fillp = this._fill && this._fill.length >= size ? this._fill : (this._fill = new Int32Array(size));
    fillp.set(cs.subarray(0, size));
    for (let i = 0; i < nv; i++) items[fillp[cellOf[i]]++] = i;
    // 쌍마다 한 번(j > i)만 계산해 양쪽에 반대로 더한다. 해시가 겹친 칸은 한 번만 본다
    const keys = this._keys || (this._keys = new Int32Array(27));
    for (let i = 0; i < nv; i++) {
      const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2];
      const ix = Math.floor(x * inv), iy = Math.floor(y * inv), iz = Math.floor(z * inv);
      let nk = 0;
      for (let a = -1; a <= 1; a++) {
        const ha = Math.imul(ix + a, 73856093);
        for (let b = -1; b <= 1; b++) {
          const hb = ha ^ Math.imul(iy + b, 19349663);
          for (let c = -1; c <= 1; c++) {
            const k = (hb ^ Math.imul(iz + c, 83492791)) & mask;
            let dup = false; for (let u = 0; u < nk; u++) if (keys[u] === k) { dup = true; break; }
            if (!dup) keys[nk++] = k;
          }
        }
      }
      let fx = 0, fy = 0, fz = 0;
      for (let u = 0; u < nk; u++) {
        const k = keys[u];
        for (let q = cs[k], e = cs[k + 1]; q < e; q++) {
          const j = items[q]; if (j <= i) continue;
          const j3 = 3 * j, dx = x - P[j3], dy = y - P[j3 + 1], dz = z - P[j3 + 2], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= R2 || d2 < 1e-12) continue;
          const nn = nx * N[j3] + ny * N[j3 + 1] + nz * N[j3 + 2];          // 1: 같은 쪽, −1: 마주 봄
          const face = Math.max(0, Math.min(1, (0.6 - nn) / 1.2));
          const d = Math.sqrt(d2), w = 1 - d / R, s = kr * w * w * (iso + (1 - iso) * face) / d;
          const sx = s * dx, sy = s * dy, sz = s * dz;
          fx += sx; fy += sy; fz += sz;
          F[j3] -= sx; F[j3 + 1] -= sy; F[j3 + 2] -= sz;
        }
      }
      F[3 * i] += fx; F[3 * i + 1] += fy; F[3 * i + 2] += fz;
    }
  }

  // ── 모서리 분할: 정지 길이가 문턱을 넘은 모서리
  split() {
    const p = this.params, lim = p.splitLen * p.L, nh = 3 * this.nt;
    let budget = Math.max(8, Math.floor(this.nv * 0.05));
    const start = Math.floor(Math.random() * nh);
    for (let q = 0; q < nh && budget > 0 && this.nv < p.maxV; q++) {
      const h = (start + q) % nh, o = this.O[h];
      if (o < h || this.RL[h] <= lim) continue;
      this.splitEdge(h); budget--;
    }
  }
  splitEdge(h) {
    const { T, O, P, VH, RL } = this, o = O[h];
    const a = T[h], b = T[nxt(h)], c = T[prv(h)], d = T[prv(o)];
    const t1 = (h / 3) | 0, t2 = (o / 3) | 0;
    const O1 = O[nxt(h)], O2 = O[prv(h)], P1 = O[nxt(o)], P2 = O[prv(o)];
    const rl = RL[h] / 2;
    const m = this.nv++, t3 = this.nt++, t4 = this.nt++;
    // 새 정점: 가운데 + 법선 쪽으로 아주 조금 (대칭을 깨서 휘기 시작하게)
    const nx = this.N[3 * a] + this.N[3 * b], ny = this.N[3 * a + 1] + this.N[3 * b + 1], nz = this.N[3 * a + 2] + this.N[3 * b + 2];
    const j = (Math.random() - 0.5) * this.params.jitter * this.params.L;
    P[3 * m] = (P[3 * a] + P[3 * b]) / 2 + nx * j; P[3 * m + 1] = (P[3 * a + 1] + P[3 * b + 1]) / 2 + ny * j; P[3 * m + 2] = (P[3 * a + 2] + P[3 * b + 2]) / 2 + nz * j;
    this.N[3 * m] = nx * 0.5; this.N[3 * m + 1] = ny * 0.5; this.N[3 * m + 2] = nz * 0.5;
    this.G[m] = 0.5 * (this.G[a] + this.G[b]) * (1 + (Math.random() - 0.5) * this.params.gJitter);
    this.H[m] = 0.5 * (this.H[a] + this.H[b]);
    const set = (t, x, y, z) => { T[3 * t] = x; T[3 * t + 1] = y; T[3 * t + 2] = z; };
    // 바깥 모서리 정지 길이를 먼저 읽어 둔다 (t1, t2 자리를 덮어쓰기 전에)
    const rO1 = RL[O1], rO2 = RL[O2], rP1 = RL[P1], rP2 = RL[P2];
    set(t1, a, m, c); set(t3, m, b, c); set(t2, b, m, d); set(t4, m, a, d);
    const link = (x, y, r) => { O[x] = y; O[y] = x; RL[x] = r; RL[y] = r; };
    const rc = this.dist(m, c), rd = this.dist(m, d);
    link(3 * t1, 3 * t4, rl);           // a→m ↔ m→a
    link(3 * t3, 3 * t2, rl);           // m→b ↔ b→m
    link(3 * t1 + 1, 3 * t3 + 2, rc);   // m→c ↔ c→m
    link(3 * t2 + 1, 3 * t4 + 2, rd);   // m→d ↔ d→m
    link(3 * t1 + 2, O2, rO2);          // c→a
    link(3 * t3 + 1, O1, rO1);          // b→c
    link(3 * t2 + 2, P2, rP2);          // d→b
    link(3 * t4 + 1, P1, rP1);          // a→d
    VH[a] = 3 * t1; VH[m] = 3 * t3; VH[b] = 3 * t2; VH[c] = 3 * t1 + 2; VH[d] = 3 * t2 + 2;
    this.K[m] = 4; this.K[c]++; this.K[d]++;
    this.topo++;
  }

  // ── 들로네 뒤집기: 마주 보는 두 각의 합이 π 보다 크면 대각선을 바꾼다 (평평한 곳에서만)
  flip() {
    const { T, O, P, K, RL } = this, nh = 3 * this.nt;
    const ang = (o, x, y) => {
      const ax = P[3 * x] - P[3 * o], ay = P[3 * x + 1] - P[3 * o + 1], az = P[3 * x + 2] - P[3 * o + 2];
      const bx = P[3 * y] - P[3 * o], by = P[3 * y + 1] - P[3 * o + 1], bz = P[3 * y + 2] - P[3 * o + 2];
      const c = (ax * bx + ay * by + az * bz) / (Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz)) + 1e-12);
      return Math.acos(Math.max(-1, Math.min(1, c)));
    };
    const fn = (x, y, z) => {
      const ux = P[3 * y] - P[3 * x], uy = P[3 * y + 1] - P[3 * x + 1], uz = P[3 * y + 2] - P[3 * x + 2];
      const vx = P[3 * z] - P[3 * x], vy = P[3 * z + 1] - P[3 * x + 1], vz = P[3 * z + 2] - P[3 * x + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) + 1e-12;
      return [nx / l, ny / l, nz / l];
    };
    const connected = (c, d) => {
      const h0 = this.VH[c]; let h = h0;
      for (let it = 0; it < 64; it++) { if (T[nxt(h)] === d) return true; h = O[prv(h)]; if (h === h0) break; }
      return false;
    };
    for (let h = 0; h < nh; h++) {
      const o = O[h]; if (o < h) continue;
      const a = T[h], b = T[nxt(h)], c = T[prv(h)], d = T[prv(o)];
      if (K[a] <= 4 || K[b] <= 4) continue;
      if (ang(c, a, b) + ang(d, a, b) <= Math.PI + 0.05) continue;
      const n1 = fn(a, b, c), n2 = fn(b, a, d);
      if (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2] < 0.8) continue;
      if (c === d || connected(c, d)) continue;
      const t1 = (h / 3) | 0, t2 = (o / 3) | 0;
      const O1 = O[nxt(h)], O2 = O[prv(h)], P1 = O[nxt(o)], P2 = O[prv(o)];
      const rO1 = RL[O1], rO2 = RL[O2], rP1 = RL[P1], rP2 = RL[P2];
      T[3 * t1] = c; T[3 * t1 + 1] = a; T[3 * t1 + 2] = d;     // (c, a, d)
      T[3 * t2] = d; T[3 * t2 + 1] = b; T[3 * t2 + 2] = c;     // (d, b, c)
      const link = (x, y, r) => { O[x] = y; O[y] = x; RL[x] = r; RL[y] = r; };
      link(3 * t1, O2, rO2); link(3 * t1 + 1, P1, rP1); link(3 * t2, P2, rP2); link(3 * t2 + 1, O1, rO1);
      link(3 * t1 + 2, 3 * t2 + 2, this.dist(c, d));
      this.VH[c] = 3 * t1; this.VH[a] = 3 * t1 + 1; this.VH[d] = 3 * t1 + 2; this.VH[b] = 3 * t2 + 1;
      K[a]--; K[b]--; K[c]++; K[d]++;
      this.topo++;
    }
  }

  // ── 법선(면적 가중), 곡률, 색
  updateNormals(palette) {
    const { P, N, nv, T, nt } = this;
    N.fill(0, 0, nv * 3);
    for (let t = 0; t < nt; t++) {
      const a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2];
      const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
      const vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      N[3 * a] += nx; N[3 * a + 1] += ny; N[3 * a + 2] += nz;
      N[3 * b] += nx; N[3 * b + 1] += ny; N[3 * b + 2] += nz;
      N[3 * c] += nx; N[3 * c + 1] += ny; N[3 * c + 2] += nz;
    }
    for (let i = 0; i < nv; i++) {
      const l = Math.hypot(N[3 * i], N[3 * i + 1], N[3 * i + 2]) || 1;
      N[3 * i] /= l; N[3 * i + 1] /= l; N[3 * i + 2] /= l;
    }
    if (!palette) return;
    // 곡률: (x − x̄)·n / L — 능선(볼록) +, 골짜기(오목) −
    const { S, K, C, G, H } = this, L = this.params.L;
    const [r0, g0, b0] = palette.deep, [r1, g1, b1] = palette.body, [r2, g2, b2] = palette.tip, [r3, g3, b3] = palette.grow;
    for (let i = 0; i < nv; i++) {
      const k = K[i];
      if (k) {
        const h = ((P[3 * i] - S[3 * i] / k) * N[3 * i] + (P[3 * i + 1] - S[3 * i + 1] / k) * N[3 * i + 1] + (P[3 * i + 2] - S[3 * i + 2] / k) * N[3 * i + 2]) / L;
        H[i] = H[i] * 0.7 + h * 0.3;                         // 깜빡임 없게 살짝 거른다
      }
      const t = Math.max(0, Math.min(1, 0.5 + H[i] * palette.gain)), g = Math.max(0, Math.min(1, (G[i] - 0.2) / 1.5));
      let r, gg, b;
      if (t < 0.5) { const u = t * 2; r = r0 + (r1 - r0) * u; gg = g0 + (g1 - g0) * u; b = b0 + (b1 - b0) * u; }
      else { const u = (t - 0.5) * 2; r = r1 + (r2 - r1) * u; gg = g1 + (g2 - g1) * u; b = b1 + (b2 - b1) * u; }
      const w = palette.growMix * g;
      C[3 * i] = r + (r3 - r) * w; C[3 * i + 1] = gg + (g3 - gg) * w; C[3 * i + 2] = b + (b3 - b) * w;
    }
  }

  // 표면적 ÷ 처음 구의 겉넓이 — 얼마나 자랐는지
  areaRatio() {
    const { P, T, nt } = this; let A = 0;
    for (let t = 0; t < nt; t++) {
      const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      A += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    }
    return A / (4 * Math.PI * this.R0 * this.R0);
  }

  radius() {
    const { P, nv } = this; let m = 0;
    const st = Math.max(1, Math.floor(nv / 4000));
    for (let i = 0; i < nv; i += st) m = Math.max(m, P[3 * i] ** 2 + P[3 * i + 1] ** 2 + P[3 * i + 2] ** 2);
    return Math.sqrt(m);
  }
}

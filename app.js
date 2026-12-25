'use strict';
const $ = id => document.getElementById(id);
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// 같은 기록은 언제나 같은 모양이 되도록 id로 만드는 난수
function rng(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = h + 0x6D2B79F5 | 0;
    let t = Math.imul(h ^ h >>> 15, 1 | h);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ---------- 저장 ----------
   기록은 먼저 이 브라우저에 남기고, 보낼 목록(QUEUE)에 넣어 각자의 GAS로 보낸다.
   보내기에 성공한 것만 목록에서 빼므로 인터넷이 끊겨도 사라지지 않는다.
   주소 뒤에 ?demo=120 을 붙이면 예시 별 120개로 볼 수 있고, 이때는 저장하지 않는다. */
const KEY = 'my-joy-jar', QUEUE = 'my-joy-queue', CONN = 'my-joy-conn';
const demo = clamp(Number(new URLSearchParams(location.search).get('demo')) || 0, 0, 500);
function readLocal(key, empty) {
  try { return JSON.parse(localStorage.getItem(key)) || empty; } catch { return empty; }
}
const saveLocal = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const opId = o => o.op + (o.id || o.item.id);
const store = {
  items: [],
  load() { this.items = demo ? demoItems(demo) : readLocal(KEY, []); },
  // 다른 탭에서 바뀐 내용을 덮어쓰지 않도록 저장된 값을 다시 읽고 고친다
  change(op, edit) {
    if (demo) { this.items = edit(this.items); return; }
    const next = edit(readLocal(KEY, []));
    if (conn()) saveLocal(QUEUE, [...readLocal(QUEUE, []), op]);
    saveLocal(KEY, next);
    this.items = next;
    sync();
  },
  add(item) { this.change({ op: 'add', item }, all => [...all, item]); },
  remove(id) { this.change({ op: 'remove', id }, all => all.filter(i => i.id !== id)); },
  of(type) { return this.items.filter(i => i.type === type); }
};
const conn = () => demo ? null : readLocal(CONN, null);

/* ---------- GAS 연결 ---------- */
const REASONS = {
  net: '스크립트에 닿지 못했어요. 인터넷 연결과 주소를 확인해 주세요.',
  deploy: '스크립트가 답하지 않아요. 배포할 때 액세스 권한을 "모든 사용자"로 했는지 확인해 주세요.',
  key: '비밀키가 맞지 않아요. 실행 로그에 나온 키를 그대로 넣어 주세요.',
  setup: '스크립트에서 setup을 먼저 실행해 주세요.'
};
const reason = e => REASONS[e.message] || `스크립트에서 문제가 생겼어요: ${e.message}`;
async function post(c, ops) {
  let text;
  try {
    // 헤더를 따로 넣지 않아야 GAS가 브라우저 요청을 받아 준다
    const res = await fetch(c.url, { method: 'POST', credentials: 'omit', body: JSON.stringify({ key: c.key, ops }), signal: AbortSignal.timeout(40000) });
    text = await res.text();
  } catch { throw new Error('net'); }
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('deploy'); }
  if (!data.ok) throw new Error(data.error);
  if (!Array.isArray(data.items)) throw new Error('deploy');
  return data;
}

let syncing = false, again = false, retry, problem = '';
async function sync() {
  const c = conn();
  if (!c) { showStatus(); return; }
  if (syncing) { again = true; return; }
  syncing = true; again = false; clearTimeout(retry); showStatus();
  try {
    const sent = readLocal(QUEUE, []), data = await post(c, sent), done = new Set(sent.map(opId));
    if (conn()?.url === c.url) {
      const rest = readLocal(QUEUE, []).filter(o => !done.has(opId(o)));
      const gone = new Set(rest.filter(o => o.op === 'remove').map(o => o.id));
      const have = new Set(data.items.map(i => i.id));
      const items = [...data.items, ...rest.filter(o => o.op === 'add' && !have.has(o.item.id)).map(o => o.item)].filter(i => !gone.has(i.id));
      saveLocal(KEY, items); saveLocal(QUEUE, rest);
      store.items = items; problem = ''; settle();
    }
  } catch (e) {
    problem = reason(e); retry = setTimeout(sync, 30000);
  }
  syncing = false; showStatus();
  if (again) sync();
}
// 시트에서 받은 기록에 맞춰 병을 고친다. 접는 중인 별은 끝나면 스스로 들어간다
function settle() {
  const stars = store.of('star').filter(i => i.id !== flying), ids = new Set(stars.map(i => i.id));
  const kept = bodies.filter(b => ids.has(b.item.id)), have = new Set(kept.map(b => b.item.id));
  const fresh = stars.filter(i => !have.has(i.id)), changed = fresh.length || kept.length !== bodies.length;
  if (fresh.length > 12) fillJar(); else { bodies = kept; fresh.forEach(dropStar); }
  if (!flying) refresh();
  if (changed) wake(); else drawJar();
}
function showStatus() {
  const left = readLocal(QUEUE, []).length;
  $('status').textContent = demo ? '예시 화면이라 저장하지 않아요'
    : !conn() ? '이 브라우저에만 저장돼요'
    : syncing ? '구글 시트에 저장하는 중'
    : problem ? (left ? `${left}개를 아직 못 보냈어요` : '구글 시트와 연결이 안 돼요')
    : '구글 시트에 저장돼요';
  $('status').classList.toggle('bad', !!problem && !syncing);
}

/* ---------- 종이 ---------- */
const COLORS = {
  pink: ['분홍', '#f7a6c3', '#fff'], magenta: ['자홍', '#de2f80', '#ffd0e4'], red: ['빨강', '#e4444d', '#fff'],
  orange: ['주황', '#f68d40', '#fff0c9'], lemon: ['레몬', '#f7e27c', '#f29a45'], lime: ['연두', '#a8da88', '#fff'],
  mint: ['민트', '#86d5c5', '#fff'], sky: ['하늘', '#79c3ef', '#fff'], blue: ['파랑', '#2f70c6', '#fff'],
  lavender: ['연보라', '#b79fe2', '#fff'], cream: ['크림', '#fbf1d8', '#e4444d'], white: ['하양', '#f8f9fc', '#4b87d3']
};
const PATTERNS = { plain: '무지', dots: '물방울', stripes: '줄무늬', hearts: '하트', check: '체크', glitter: '반짝이' };

const tiles = {};
function tile(color, pattern) {
  const key = color + pattern;
  if (tiles[key]) return tiles[key];
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d'), [, base, accent] = COLORS[color];
  g.fillStyle = '#fff'; g.fillRect(0, 0, 96, 96);
  g.fillStyle = base; g.globalAlpha = .62; g.fillRect(0, 0, 96, 96); g.globalAlpha = 1;
  // 크레용으로 비스듬히 칠한 결
  g.strokeStyle = base; g.lineWidth = 11;
  for (let x = -96; x <= 192; x += 19.2) { g.beginPath(); g.moveTo(x, 100); g.lineTo(x + 104, -4); g.stroke(); }
  g.fillStyle = g.strokeStyle = accent;
  if (pattern === 'dots') for (const [x, y] of [[24, 24], [72, 72]]) { g.beginPath(); g.arc(x, y, 11, 0, TAU); g.fill(); }
  if (pattern === 'stripes') for (const x of [0, 48]) g.fillRect(x, 0, 20, 96);
  if (pattern === 'check') { g.globalAlpha = .55; g.fillRect(0, 0, 48, 96); g.fillRect(0, 0, 96, 48); }
  if (pattern === 'hearts') for (const [x, y] of [[26, 22], [74, 70]]) {
    g.beginPath(); g.moveTo(x, y + 14);
    g.bezierCurveTo(x - 26, y - 4, x - 11, y - 20, x, y - 6);
    g.bezierCurveTo(x + 11, y - 20, x + 26, y - 4, x, y + 14); g.fill();
  }
  if (pattern === 'glitter') {
    const r = rng(key);
    for (let i = 0; i < 150; i++) {
      g.globalAlpha = .3 + r() * .7; g.fillStyle = r() < .6 ? '#fff' : accent;
      const s = 2 + r() * 4; g.fillRect(r() * 96, r() * 96, s, s);
    }
  }
  g.globalAlpha = .5; g.fillStyle = '#fff';
  const r = rng(key + 'wax');
  for (let i = 0; i < 190; i++) g.fillRect(r() * 96, r() * 96, 1 + r() * 3, 1 + r() * 2);
  return tiles[key] = c;
}
function darker(color, k = .62) {
  const n = parseInt(COLORS[color][1].slice(1), 16);
  return `rgb(${[n >> 16, n >> 8 & 255, n & 255].map(v => Math.round(v * k)).join()})`;
}
function paperFill(g, color, pattern, scale, dx = 0, dy = 0) {
  const p = g.createPattern(tile(color, pattern), 'repeat');
  p.setTransform(new DOMMatrix([scale, 0, 0, scale, dx, dy]));
  return p;
}
const paperCSS = item => `url(${tile(item.color, item.pattern).toDataURL()})`;

/* 통통한 종이별. puff 0은 납작한 오각형, 1은 부푼 별. 배열로 주면 다섯 옆면을 따로 누른다 */
function drawStar(g, R, color, pattern, rot = 0, puff = 1, shade = 0) {
  const press = Array.isArray(puff) ? puff : Array(5).fill(puff), pts = [];
  puff = press.reduce((a, b) => a + b) / 5;
  for (let k = 0; k < 10; k++) {
    const a = rot - Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? lerp(.809, .68, press[k >> 1]) * R : R;
    pts.push([Math.cos(a) * r, Math.sin(a) * r, a]);
  }
  g.save();
  const edge = new Path2D();
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  edge.moveTo(...mid(pts[9], pts[0]));
  for (let k = 0; k < 10; k++) edge.arcTo(pts[k][0], pts[k][1], ...mid(pts[k], pts[(k + 1) % 10]), R * (k % 2 ? .22 : .15));
  edge.closePath();
  g.save(); g.clip(edge);
  g.save(); g.rotate(rot); g.fillStyle = paperFill(g, color, pattern, R / 76, R * .3, R * .3); g.fillRect(-R, -R, R * 2, R * 2); g.restore();
  // 접힌 면마다 빛을 다르게
  for (let k = 0; k < 10; k += 2) for (const s of [-1, 1]) {
    const q = pts[(k + s + 10) % 10], dir = pts[k][2] + s * 1.35;
    const l = (Math.cos(dir) * -.5 + Math.sin(dir) * -.86) * lerp(.35, 1, puff);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(pts[k][0], pts[k][1]); g.lineTo(q[0], q[1]); g.closePath();
    g.fillStyle = l > 0 ? `rgba(255,255,255,${l * .2})` : `rgba(50,20,80,${-l * .15})`; g.fill();
  }
  // 띠가 겹친 자국
  g.lineCap = 'round'; g.lineWidth = R * .055; g.strokeStyle = darker(color); g.globalAlpha = .3;
  for (let k = 1; k < 10; k += 2) {
    const a = pts[k], b = pts[(k + 4) % 10];
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(lerp(a[0], b[0], .62), lerp(a[1], b[1], .62)); g.stroke();
  }
  g.globalAlpha = 1;
  if (shade) { g.fillStyle = `rgba(45,35,85,${shade})`; g.fillRect(-R, -R, R * 2, R * 2); }
  g.restore();
  // 크레용 테두리는 조금 어긋나게 두 번 긋는다
  g.strokeStyle = darker(color); g.lineJoin = 'round'; g.lineWidth = R * .13; g.stroke(edge);
  g.globalAlpha = .55; g.lineWidth = R * .07; g.rotate(.09); g.stroke(edge);
  g.restore();
}

const sprites = {}, STEP = TAU / 5 / 12;
function starSprite(color, pattern, angle, shade) {
  const n = ((Math.round(angle / STEP) % 12) + 12) % 12, key = [color, pattern, n, shade].join();
  if (sprites[key]) return sprites[key];
  const c = document.createElement('canvas'); c.width = c.height = 120;
  const g = c.getContext('2d'); g.translate(60, 60);
  drawStar(g, 56, color, pattern, n * STEP, 1, shade);
  return sprites[key] = c;
}

/* ---------- 구겨지는 종이 ----------
   종이를 그물로 나눠 공을 감싸듯 접고, 면마다 기울기로 그림자를 준다. */
const N = 11;
function makeMesh(seed) {
  const r = rng(seed), out = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const u = i / N * 2 - 1, v = j / N * 2 - 1, d = Math.max(Math.abs(u), Math.abs(v)), th = d * 2.25, ph = Math.atan2(v, u);
    const k = .78 + r() * .42;
    out.push({
      u, v, wx: r() - .5, wy: r() - .5, wz: r() - .5,
      bx: Math.sin(th) * Math.cos(ph) * k + (r() - .5) * .3, by: Math.sin(th) * Math.sin(ph) * k + (r() - .5) * .3, bz: Math.cos(th) * k
    });
  }
  return out;
}
function drawSheet(g, mesh, w, h, ball, t, crease, tex) {
  const cell = w / N;
  const p = mesh.map(m => [
    lerp(m.u * w / 2 + m.wx * cell * .5 * crease, m.bx * ball, t),
    lerp(m.v * h / 2 + m.wy * cell * .5 * crease, m.by * ball, t),
    lerp(m.wz * cell * .85 * crease, m.bz * ball, t)]);
  const tris = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    for (const q of (i + j) % 2 ? [[a, b, c], [b, d, c]] : [[a, b, d], [a, d, c]]) tris.push([q, p[q[0]][2] + p[q[1]][2] + p[q[2]][2]]);
  }
  tris.sort((x, y) => x[1] - y[1]);
  // 연필 테두리: 면을 칠하기 전에 두꺼운 선을 먼저 깔면 바깥쪽만 남는다
  g.strokeStyle = '#4a4553'; g.lineWidth = tex === undefined ? 6 : 7; g.lineJoin = 'round'; g.beginPath();
  for (const [[ia, ib, ic]] of tris) { g.moveTo(p[ia][0], p[ia][1]); g.lineTo(p[ib][0], p[ib][1]); g.lineTo(p[ic][0], p[ic][1]); g.closePath(); }
  g.stroke();
  for (const [[ia, ib, ic]] of tris) {
    const A = p[ia], B = p[ib], C = p[ic];
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1, s = nz < 0 ? -1 : 1;
    const l = (nx * -.42 + ny * -.58 + nz * .7) / len * s, dark = clamp((.7 - l) * .5, 0, .6);
    const c = Math.round(255 * (1 - dark));
    g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.lineTo(C[0], C[1]); g.closePath();
    const fill = `rgb(${c},${c},${Math.min(255, c + 5)})`;
    g.fillStyle = fill; g.strokeStyle = fill; g.lineWidth = .8; g.fill(); g.stroke();
    if (dark > .16) { g.strokeStyle = 'rgba(74,69,83,.4)'; g.lineWidth = 1.4; g.stroke(); }
    if (tex && nz > 0) {
      const M = mesh[ia], P = mesh[ib], Q = mesh[ic];
      const X = m => (m.u + 1) / 2 * w, Y = m => (m.v + 1) / 2 * h;
      const x1 = X(P) - X(M), y1 = Y(P) - Y(M), x2 = X(Q) - X(M), y2 = Y(Q) - Y(M), D = x1 * y2 - x2 * y1;
      const a = (ux * y2 - vx * y1) / D, b = (uy * y2 - vy * y1) / D, e = (vx * x1 - ux * x2) / D, f = (vy * x1 - uy * x2) / D;
      g.save(); g.clip();
      g.transform(a, b, e, f, A[0] - a * X(M) - e * Y(M), A[1] - b * X(M) - f * Y(M));
      g.drawImage(tex, 0, 0, w, h); g.restore();
    }
  }
}
const balls = {};
function ballSprite(id) {
  if (balls[id]) return balls[id];
  const c = document.createElement('canvas'); c.width = c.height = 140;
  const g = c.getContext('2d'); g.translate(70, 70);
  drawSheet(g, makeMesh(id), 100, 100, 54, 1, 1);
  return balls[id] = c;
}

/* ---------- 유리병 ---------- */
const jar = $('jar'), jg = jar.getContext('2d');
let bodies = [], running = false, quiet = 0, scale = 1;
const SHADES = [.3, .12, 0];                       // 뒤, 가운데, 앞
const BOX = { x: 180, y: 354, w: 138, h: 196 };    // 병 안쪽
const SLOTS = [[374, 456], [414, 457], [394, 446], [360, 445], [427, 444], [379, 431], [409, 428], [394, 414]];

function makeBody(item, index) {
  const r = rng(item.id);
  return { item, layer: index % 3, r: 13.6 + r() * 2, a: r() * TAU, x: 0, y: 0, px: 0, py: 0 };
}
const force = { x: 0, y: 0, left: 0 };             // 흔드는 힘. left는 버튼으로 흔들 때 남은 걸음 수
function physics() {
  let move = 0;
  if (force.left) { force.left--; force.x = Math.sin(force.left * .42) * 1.5; force.y = -1.1 * Math.abs(Math.sin(force.left * .21)); }
  const fx = force.x, fy = force.y; force.x *= .8; force.y *= .8;
  for (const b of bodies) {
    if (b.turn && !--b.turn) b.layer = (b.layer + 1) % 3;
    if (b.y > 200) b.inside = true;
    const vx = clamp((b.x - b.px) * .97, -9, 9), vy = clamp((b.y - b.py) * .97, -9, 9);
    b.px = b.x; b.py = b.y; b.x += vx + fx * (b.loose || 1); b.y += vy + .32 + fy * (b.loose || 1); b.a += vx * .04;
  }
  for (let n = 0; n < 5; n++) {
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (a.layer !== b.layer) continue;
        const dx = b.x - a.x, dy = b.y - a.y, R = a.r + b.r, d2 = dx * dx + dy * dy;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2) || .01, k = (R - d) / d * .5;
        a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k;
      }
    }
    for (const b of bodies) wall(b);
  }
  for (const b of bodies) move = Math.max(move, Math.hypot(b.x - b.px, b.y - b.py));
  return move;
}
function wall(b) {
  if (b.y < 185 && Math.abs(b.x - BOX.x) < 100) {
    b.x = clamp(b.x, 82 + b.r, 278 - b.r);
    if (b.inside) b.y = Math.max(b.y, 122 + b.r);      // 뚜껑에 막힌다
    return;
  }
  const R = 46, dx = b.x - BOX.x, dy = b.y - BOX.y;
  const qx = Math.abs(dx) - (BOX.w - R), qy = Math.abs(dy) - (BOX.h - R);
  const mx = Math.max(qx, 0), my = Math.max(qy, 0), o = Math.hypot(mx, my);
  const over = (o > 0 ? o : Math.max(qx, qy)) - R + b.r;
  if (over <= 0) return;
  if (o > 0) { b.x -= Math.sign(dx) * mx / o * over; b.y -= Math.sign(dy) * my / o * over; }
  else if (qx > qy) b.x -= Math.sign(dx) * over; else b.y -= Math.sign(dy) * over;
}
function drawJar() {
  jg.setTransform(scale, 0, 0, scale, 0, 0);
  jg.clearRect(0, 0, 460, 600);
  for (let l = 0; l < 3; l++) for (const b of bodies) if (b.layer === l) {
    const s = b.r * 1.36 * 120 / 112;
    jg.drawImage(starSprite(b.item.color, b.item.pattern, b.a, SHADES[l]), b.x - s, b.y - s, s * 2, s * 2);
  }
  store.of('crumple').filter(i => i.id !== flying).slice(-SLOTS.length).forEach((it, i) => {
    jg.drawImage(ballSprite(it.id), SLOTS[i][0] - 26, SLOTS[i][1] - 26, 52, 52);
  });
}
function wake() {
  quiet = 0;
  if (running) return;
  running = true;
  let last = performance.now(), acc = 0;
  const loop = now => {
    acc = Math.min(acc + now - last, 50); last = now;
    let m = 1;
    while (acc >= 16) { m = physics(); acc -= 16; quiet = m < .06 ? quiet + 1 : 0; }
    drawJar();
    if (quiet > 40) running = false; else requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
function fillJar() {
  bodies = store.of('star').map(makeBody);
  bodies.forEach((b, i) => {
    const n = Math.floor(i / 3), r = rng(b.item.id + 'p');
    b.inside = true; b.x = b.px = 66 + (n % 8) * 32 + r() * 8; b.y = b.py = 530 - Math.floor(n / 8) * 27 + r() * 6;
  });
  for (let i = 0; i < 160 && bodies.length; i++) if (physics() < .06) break;
}
function starAt(e) {
  const box = jar.getBoundingClientRect(), k = 460 / box.width;
  const x = (e.clientX - box.left) * k, y = (e.clientY - box.top) * k;
  for (let l = 2; l >= 0; l--) for (const b of bodies) if (b.layer === l && Math.hypot(b.x - x, b.y - y) < b.r * 1.25) return b;
}

/* ---------- 흔들기 ----------
   흔들 때마다 모든 별이 한 겹씩 앞으로 나오고 맨 앞은 뒤로 간다. 세 번 흔들면 모든 별이 한 번씩 앞에 온다. */
function mixStars() {
  if (bodies.some(b => b.turn)) return;
  for (const b of bodies) { b.turn = 1 + Math.floor(Math.random() * 22); b.loose = .5 + Math.random(); }
  if (calm) { for (let i = 0; i < 200; i++) physics(); drawJar(); } else wake();
}
let shookAt = -1e4;
function onMotion(e) {
  const a = e.acceleration;
  if (!a || a.x === null || bodies.length < 2 || document.querySelector('dialog[open]')) return;
  const power = Math.hypot(a.x, a.y, a.z || 0);
  if (power < 4) return;                           // 들고만 있을 때의 떨림은 무시한다
  if (!calm) { force.x = clamp(-a.x * .08, -1.8, 1.8); force.y = clamp(a.y * .08, -1.8, 1.8); wake(); }
  if (power < 11) return;
  const now = performance.now();
  if (now - shookAt > 500) mixStars();             // 이어서 흔드는 동안은 한 번으로 친다
  shookAt = now;
}
let motion = false;
function listenMotion() { if (!motion) { motion = true; addEventListener('devicemotion', onMotion); } }
// 아이폰은 버튼을 눌렀을 때만 움직임 센서를 허락받을 수 있다
const askMotion = window.DeviceMotionEvent?.requestPermission;
if (!askMotion) listenMotion();
$('shake').onclick = async () => {
  if (!calm) { force.left = 56; $('stage').classList.add('shaking'); }
  mixStars();
  if (!askMotion || motion) return;
  try { if (await DeviceMotionEvent.requestPermission() === 'granted') { listenMotion(); toast('이제 휴대폰을 흔들어도 섞여요'); } } catch { /* 허락하지 않아도 버튼은 쓸 수 있다 */ }
};
$('stage').addEventListener('animationend', e => { if (e.target === $('stage')) $('stage').classList.remove('shaking'); });

jar.addEventListener('click', e => { const b = starAt(e); if (b) openView(b.item); });
jar.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') jar.classList.toggle('hot', !!starAt(e)); });

function resize() {
  const d = Math.min(devicePixelRatio || 1, 3), box = $('stage').getBoundingClientRect();
  jar.width = Math.round(box.width * d); jar.height = Math.round(box.height * d); scale = jar.width / 460;
  drawJar();
}

/* ---------- 접기와 구기기 ---------- */
const fx = $('fx'), fg = fx.getContext('2d');
let flying = null;
function animate(ms, draw) {
  return new Promise(done => {
    const d = Math.min(devicePixelRatio || 1, 2);
    fx.width = innerWidth * d; fx.height = innerHeight * d;
    const t0 = performance.now();
    const f = now => {
      const t = clamp((now - t0) / ms);
      fg.setTransform(d, 0, 0, d, 0, 0); fg.clearRect(0, 0, innerWidth, innerHeight);
      draw(t);
      if (t < 1) requestAnimationFrame(f); else { fg.clearRect(0, 0, innerWidth, innerHeight); done(); }
    };
    requestAnimationFrame(f);
  });
}
function toScreen(x, y) {
  const b = $('stage').getBoundingClientRect();
  return [b.left + x * b.width / 460, b.top + y * b.width / 460, b.width / 460];
}
const wait = ms => new Promise(r => setTimeout(r, ms));

/* 별 접기. 길이 단위는 오각형의 반지름이고, 띠의 폭은 오각형의 변과 대각선 사이 거리와 같다.
   그러면 띠를 오각형의 변에서 꺾을 때마다 다음 변에 꼭 맞게 감긴다.
   띠 위의 점은 (u, v)로, 접힌 자리는 M = [a, b, c, d, e, f]로 나타낸다. */
const BAND = 1.118, SEG = 1.5388, TAIL = -3.15 * SEG, HEAD = 5.35 * SEG;
const put = (M, u, v) => [M[0] * u + M[2] * v + M[4], M[1] * u + M[3] * v + M[5]];
const edgeLine = (j, loose) => { const a = (90 - 72 * j) * Math.PI / 180; return { x: Math.cos(a), y: Math.sin(a), h: .809 + loose }; };
function cutAt(M, n) {               // 접는 선이 띠의 양쪽 가장자리와 만나는 u
  const r = n.x * M[0] + n.y * M[1], at = v => (n.h - n.x * (M[2] * v + M[4]) - n.y * (M[3] * v + M[5])) / r;
  return [at(0), at(BAND)];
}
function mirror(M, n) {
  const f = (x, y, h) => { const d = 2 * (n.x * x + n.y * y - h); return [x - d * n.x, y - d * n.y]; };
  return [...f(M[0], M[1], 0), ...f(M[2], M[3], 0), ...f(M[4], M[5], n.h)];
}
function bandPart(from, to) {        // 두 선 사이의 띠 조각. 띠의 끝을 넘는 부분은 잘라 낸다
  const pts = [[from[0], 0], [to[0], 0], [to[1], BAND], [from[1], BAND]];
  const trim = (list, keep, end) => list.flatMap((p, i) => {
    const q = list[(i + 1) % list.length], out = keep(p[0]) ? [p] : [];
    if (keep(p[0]) !== keep(q[0])) out.push([end, lerp(p[1], q[1], (end - p[0]) / (q[0] - p[0]))]);
    return out;
  });
  return trim(trim(pts, u => u >= TAIL, TAIL), u => u <= HEAD, HEAD);
}
/* tail과 head는 각 접기의 진행 정도(0~1). 접기는 앞, 뒤, 앞 순서로 번갈아 간다 */
function foldedBand(tail, head, loose) {
  const flat = [1, 0, 0, 1, 0, -.309], ends = [], parts = [];
  let under, over;
  for (const [sign, edges, steps, end] of [[-1, [4, 2, 0], tail, TAIL], [1, [1, 3, 0, 2, 4], head, HEAD]]) {
    let M = flat;
    const cuts = steps.map((p, i) => {
      if (!p) return null;
      const n = edgeLine(edges[i], loose), cut = cutAt(M, n), before = M;
      M = mirror(M, n);
      return { p, n, cut, before, M, back: i % 2 === 1 };
    }).filter(Boolean);
    ends.push(cuts.length ? cuts[0].cut : [end, end]);
    cuts.forEach((c, i) => {
      const next = cuts[i + 1] ? cuts[i + 1].cut : [end, end];
      if (c.p === 1) parts.push({ M: c.M, pts: bandPart(c.cut, next), outer: !c.back, back: c.back, crease: true });
      else { const f = curl(c, sign, end); if (c.back) under = f; else over = f; }
    });
  }
  const core = { M: flat, pts: bandPart(ends[0], ends[1]), outer: false };
  return [...(under || []), ...parts.filter(p => p.back).reverse(), core, ...parts.filter(p => !p.back), ...(over || [])];
}
/* 접히는 중인 쪽은 둥글게 말려 넘어오다가 끝에서 납작하게 눌린다 */
function curl({ p, n, cut, before: M, back }, sign, end) {
  const angle = Math.PI * ease(clamp(p / .86)), bend = lerp(1.15, .03, ease(clamp((p - .45) / .55)));
  const slope = Math.abs(n.x * M[0] + n.y * M[1]), far = Math.max(...cut.map(u => Math.abs(end - u))) * slope;
  const at = (u, v) => {
    const [x, y] = put(M, u, v), d = n.x * x + n.y * y - n.h, k = angle / bend, s = Math.min(d, bend);
    const X = k > .001 ? Math.sin(k * s) / k + (d - s) * Math.cos(angle) : d;
    const Z = k > .001 ? (1 - Math.cos(k * s)) / k + (d - s) * Math.sin(angle) : 0;
    const near = 1 / (1 - (back ? -Z : Z) / 22);
    return [(x + (X - d) * n.x) * near, (y + (X - d) * n.y) * near];
  };
  const marks = [];
  for (let i = 0; i <= 12; i++) marks.push(Math.min(bend * i / 12, far));
  for (let i = 1; i <= 5; i++) if (far > bend) marks.push(lerp(bend, far, i / 5));
  const out = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    if (marks[i + 1] - marks[i] < 1e-4) continue;
    const a = cut.map(u => u + sign * marks[i] / slope), b = cut.map(u => u + sign * (marks[i + 1] + .02) / slope);
    const pts = bandPart(a, b); if (pts.length < 3) continue;
    const o = at(a[0], 0), q = at(b[0], 0), r = at(a[1], BAND), du = b[0] - a[0], ku = a[1] - a[0];
    const ux = (q[0] - o[0]) / du, uy = (q[1] - o[1]) / du, vx = (r[0] - o[0] - ux * ku) / BAND, vy = (r[1] - o[1] - uy * ku) / BAND;
    const turn = angle * Math.min(1, (marks[i] + marks[i + 1]) / 2 / bend);
    out.push({ M: [ux, uy, vx, vy, o[0] - ux * a[0], o[1] - uy * a[0]], pts, outer: back !== turn > Math.PI / 2, dark: .26 * Math.sin(turn), flying: true });
  }
  return back ? out.reverse() : out;
}
function bandSkin(item) {            // 바깥은 고른 종이, 안쪽은 글을 적은 흰 면
  const q = 110, w = (HEAD - TAIL) * q, h = BAND * q;
  return [true, false].map(outer => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = paperFill(g, item.color, item.pattern, q / 76); g.fillRect(0, 0, w, h);
    if (!outer) {
      g.fillStyle = 'rgba(255,255,255,.94)'; g.fillRect(0, h * .13, w, h * .74);
      g.fillStyle = '#2b2730'; g.font = `${h * .46}px Jua, sans-serif`; g.textBaseline = 'middle';
      g.fillText(item.text.replace(/\s+/g, ' '), h * .35, h * .52);
    }
    g.strokeStyle = darker(item.color); g.lineWidth = 9; g.strokeRect(2, 2, w - 4, h - 4);
    return c;
  });
}
function drawBand(g, parts, skin, color) {
  const trace = p => { g.beginPath(); p.pts.forEach(([u, v]) => g.lineTo(...put(p.M, u, v))); g.closePath(); };
  let lifted = false;
  for (const p of parts) {
    if (p.pts.length < 3) continue;
    if (!p.flying || !lifted) {      // 겹친 종이 아래로 그림자
      g.save(); g.shadowColor = '#2b273048'; g.shadowBlur = p.flying ? 18 : 9; g.shadowOffsetY = p.flying ? 9 : 3;
      g.fillStyle = darker(color);
      g.beginPath();
      for (const s of p.flying ? parts.filter(x => x.flying) : [p]) { s.pts.forEach(([u, v], i) => g[i ? 'lineTo' : 'moveTo'](...put(s.M, u, v))); g.closePath(); }
      g.fill(); g.restore();
      lifted ||= p.flying;
    }
    g.save(); trace(p); g.clip();
    g.save(); g.transform(...p.M); g.drawImage(skin[p.outer ? 0 : 1], TAIL, 0, HEAD - TAIL, BAND); g.restore();
    if (p.dark) { g.fillStyle = `rgba(45,35,85,${p.dark})`; g.fill(); }
    g.restore();
    if (p.crease) { trace(p); g.strokeStyle = darker(color); g.lineWidth = .06; g.lineJoin = 'round'; g.stroke(); }
  }
}
async function foldStar(item) {
  const cx = innerWidth / 2, cy = innerHeight * .42, R = Math.min(62, innerWidth * .15), skin = bandSkin(item);
  // [걸리는 시간, 하는 일]: 끝을 묶고, 당겨 조이고, 남은 끝을 넣고, 감고, 옆을 누른다
  const plan = { show: 350, tie1: 480, tie2: 480, pull: 420, tuck: 340, wrap0: 460, wrap1: 400, wrap2: 340, wrap3: 300, wrap4: 300, settle: 180, press: 760, pop: 260 };
  const starts = {}; let total = 0;
  for (const k in plan) { starts[k] = total; total += plan[k]; }
  let cam, last = 0;
  await animate(total, t => {
    const now = t * total, step = k => clamp((now - starts[k]) / plan[k]);
    const parts = foldedBand([step('tie1'), step('tie2'), step('tuck')], [0, 1, 2, 3, 4].map(i => step('wrap' + i)), .42 * (1 - ease(step('pull'))));
    // 띠가 화면에 다 들어오게 따라가고, 짧아질수록 가까이 본다
    const done = step('settle') > 0, xy = parts.flatMap(p => p.pts.map(q => put(p.M, ...q)));
    const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const want = done ? [0, 0, R] : [(x0 + x1) / 2, (y0 + y1) / 2, Math.min(R, Math.min(innerWidth * .86, 760) / (x1 - x0), innerHeight * .56 / (y1 - y0))];
    const follow = 1 - Math.exp(-(now - last) / (done ? 110 : 45)); last = now;
    cam = cam ? cam.map((v, i) => lerp(v, want[i], follow)) : want;
    fg.save(); fg.translate(cx - cam[0] * cam[2], cy - cam[1] * cam[2]); fg.scale(cam[2], cam[2]);
    fg.globalAlpha = clamp(now / 160);
    if (step('settle') < 1) drawBand(fg, parts, skin, item.color);
    fg.restore();
    if (done) {
      const press = [0, 2, 4, 1, 3].map(k => ease(clamp(step('press') * 5.4 - k * 1.1))), beat = step('press') * 5.4 / 1.1 % 1;
      const s = 1 - (step('press') < 1 ? Math.sin(beat * Math.PI) * .06 * Math.sign(step('press')) : 0) + Math.sin(step('pop') * Math.PI) * .2;
      fg.save(); fg.globalAlpha = step('settle'); fg.translate(cx - cam[0] * cam[2], cy - cam[1] * cam[2]); fg.scale(s, s);
      // 그림자는 밑그림에만 준다. 별을 그릴 때 켜 두면 면마다 겹쳐 색이 탁해진다
      fg.save(); fg.shadowColor = '#2b273050'; fg.shadowBlur = 14; fg.shadowOffsetY = 5; fg.fillStyle = COLORS[item.color][1];
      fg.beginPath(); fg.arc(0, 0, cam[2] * .72, 0, TAU); fg.fill(); fg.restore();
      drawStar(fg, cam[2], item.color, item.pattern, 0, press); fg.restore();
    }
  });
  $('stage').classList.add('open');
  await animate(850, t => {
    const [tx, ty, k] = toScreen(180, 104), e = ease(t);
    fg.save(); fg.translate(lerp(cx, tx, e), lerp(cy, ty, e) - Math.sin(e * Math.PI) * 110);
    fg.rotate(e * TAU * .8);
    const s = lerp(R, 19 * k, e); drawStar(fg, s, item.color, item.pattern); fg.restore();
  });
}
function dropStar(item) {
  const b = makeBody(item, bodies.length);
  b.x = 180 + (Math.random() - .5) * 20; b.y = 112; b.px = b.x + (Math.random() - .5) * 3; b.py = 108;
  bodies.push(b); wake();
}

function memoTexture(text, S) {
  const c = document.createElement('canvas'); c.width = c.height = S * 2;
  const g = c.getContext('2d'); g.scale(2, 2);
  g.fillStyle = '#d8e3ee'; for (let y = 52; y < S; y += 30) g.fillRect(0, y, S, 1);
  g.fillStyle = '#2b2730'; g.font = '19px Jua, sans-serif';
  let line = '', y = 45;
  for (const ch of text) {
    if (ch === '\n' || g.measureText(line + ch).width > S - 44) { g.fillText(line, 22, y); line = ''; y += 30; if (y > S - 8) break; }
    if (ch !== '\n') line += ch;
  }
  if (y <= S - 8) g.fillText(line, 22, y);
  return c;
}
async function crumplePaper(item) {
  const S = Math.min(innerWidth * .8, 320), cx = innerWidth / 2, cy = innerHeight * .42, ball = S * .2;
  const mesh = makeMesh(item.id), tex = memoTexture(item.text, S);
  // 구깃, 구깃, 꾹: 세 번에 나눠 구긴다
  const squeeze = t => t < .3 ? .22 * ease(t / .3) : t < .62 ? .22 + .36 * ease((t - .3) / .32) : .58 + .42 * ease((t - .62) / .38);
  await animate(1700, t => {
    const jitter = Math.sin(t * 60) * 2.5 * (1 - t);
    fg.save(); fg.translate(cx + jitter, cy); fg.rotate(Math.sin(t * 9) * .06);
    drawSheet(fg, mesh, S, S, ball, squeeze(t), clamp(t * 6), tex); fg.restore();
  });
  const img = ballSprite(item.id);
  await animate(800, t => {
    const [tx, ty, k] = toScreen(394, 440), s = lerp(ball * 70 / 54, 26 * k, t);
    fg.save(); fg.translate(lerp(cx, tx, t), lerp(cy, ty, t * t) - Math.sin(t * Math.PI) * 130);
    fg.rotate(t * TAU); fg.drawImage(img, -s, -s, s * 2, s * 2); fg.restore();
  });
}

/* ---------- 화면 동작 ---------- */
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2600);
}
function refresh() {
  const s = store.of('star').length, c = store.of('crumple').length;
  $('count').textContent = s ? `지금까지 모은 별 ${s}개` : '아직 모은 별이 없어요';
  $('pailCount').textContent = `${c}장`;
  $('hint').hidden = s > 0; $('shake').hidden = s < 2;
}
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const nice = d => { const [y, m, day] = d.split('-').map(Number); return `${y}년 ${m}월 ${day}일`; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const busy = on => { $('newStar').disabled = $('newCrumple').disabled = on; };

function radios(box, name, entries, img) {
  for (const [key, label] of entries) {
    const l = document.createElement('label'), i = document.createElement('input'), m = new Image();
    i.type = 'radio'; i.name = name; i.value = key; i.setAttribute('aria-label', label); m.alt = ''; m.src = img(key);
    l.title = label; l.append(i, m); box.append(l);
  }
}
const picked = name => document.querySelector(`input[name=${name}]:checked`).value;
function paintStrip() {
  const color = picked('color'), pattern = picked('pattern');
  $('starStrip').style.backgroundImage = paperCSS({ color, pattern });
  document.querySelectorAll('#patterns label').forEach(l => {
    l.querySelector('img').src = starSprite(color, l.querySelector('input').value, 0, 0).toDataURL();
  });
}
radios($('colors'), 'color', Object.entries(COLORS).map(([k, v]) => [k, v[0]]), k => starSprite(k, 'plain', 0, 0).toDataURL());
radios($('patterns'), 'pattern', Object.entries(PATTERNS), k => starSprite('pink', k, 0, 0).toDataURL());
$('starForm').addEventListener('change', e => { if (e.target.type === 'radio') paintStrip(); });

$('newStar').onclick = () => {
  for (const n of ['color', 'pattern']) { const all = document.getElementsByName(n); all[Math.floor(Math.random() * all.length)].checked = true; }
  paintStrip(); $('starDate').value = today(); $('starDlg').showModal(); $('starText').focus();
};
$('newCrumple').onclick = () => { $('crumpleDate').value = today(); $('crumpleDlg').showModal(); $('crumpleText').focus(); };

async function submit(e, type) {
  e.preventDefault();
  const box = $(type + 'Text'), text = box.value.trim();
  if (!text) { toast('내용을 적어 주세요'); box.focus(); return; }
  const item = { id: newId(), type, date: $(type + 'Date').value, text, createdAt: new Date().toISOString() };
  if (type === 'star') Object.assign(item, { color: picked('color'), pattern: picked('pattern'), shared: false });
  // 움직임 도중에 창을 닫아도 남도록 먼저 저장한다
  flying = item.id;
  try { store.add(item); } catch { flying = null; toast('저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요'); return; }
  box.value = ''; $(type + 'Dlg').close(); busy(true);
  if (type === 'star') {
    if (!calm) await foldStar(item);
    flying = null; refresh(); dropStar(item); toast('별 하나가 유리병에 들어갔어요');
    await wait(500); $('stage').classList.remove('open');
  } else {
    if (!calm) await crumplePaper(item);
    flying = null; refresh(); drawJar(); toast('구겨서 버렸어요');
    $('stage').classList.add('yum'); await wait(900); $('stage').classList.remove('yum');
  }
  busy(false);
}
$('starForm').onsubmit = e => submit(e, 'star');
$('crumpleForm').onsubmit = e => submit(e, 'crumple');

let listType = 'star';
function showList(type) {
  listType = type;
  $('tabStar').setAttribute('aria-pressed', type === 'star'); $('tabCrumple').setAttribute('aria-pressed', type === 'crumple');
  const body = $('listBody'); body.replaceChildren();
  const items = store.of(type).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  if (!items.length) {
    const p = document.createElement('p'); p.className = 'empty';
    p.textContent = type === 'star' ? '아직 접은 별이 없어요. 오늘 좋았던 일 하나를 적어 보세요.' : '쓰레기통이 비어 있어요.';
    body.append(p); return;
  }
  let month, grid;
  for (const it of items) {
    if (it.date.slice(0, 7) !== month) {
      month = it.date.slice(0, 7);
      const h = document.createElement('h3'); h.textContent = `${Number(month.slice(0, 4))}년 ${Number(month.slice(5))}월`;
      grid = document.createElement('div'); grid.className = 'items'; body.append(h, grid);
    }
    const b = document.createElement('button'), m = new Image(); m.alt = '';
    m.src = (type === 'star' ? starSprite(it.color, it.pattern, 0, 0) : ballSprite(it.id)).toDataURL();
    b.append(m, `${Number(it.date.slice(8))}일`); b.setAttribute('aria-label', `${nice(it.date)} ${type === 'star' ? '별' : '구긴 종이'} 펼치기`);
    b.onclick = () => openView(it); grid.append(b);
  }
}
const openList = type => { showList(type); $('listDlg').showModal(); };
$('openList').onclick = () => openList('star');
$('openPail').onclick = () => openList('crumple');
$('tabStar').onclick = () => showList('star');
$('tabCrumple').onclick = () => showList('crumple');

let viewing, armed = false;
function openView(item) {
  viewing = item; armed = false;
  $('viewDate').textContent = nice(item.date); $('viewText').textContent = item.text;
  $('viewDelete').textContent = '지우기'; $('viewClose').textContent = item.type === 'star' ? '다시 넣기' : '다시 구기기';
  const p = $('viewPaper'); p.className = item.type;
  p.style.backgroundImage = item.type === 'star' ? paperCSS(item) : 'none';
  $('viewDlg').showModal(); $('viewClose').focus();
  if (item.type === 'crumple') unfold(item, p.clientWidth, p.clientHeight);
}
function unfold(item, w, h) {
  const c = $('wrinkle'), g = c.getContext('2d'), mesh = makeMesh(item.id), t0 = performance.now();
  c.width = w * 2; c.height = h * 2; $('viewText').style.opacity = 0;
  const f = now => {
    if (viewing !== item) return;
    const t = calm ? 1 : clamp((now - t0) / 650);
    g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, w, h); g.translate(w / 2, h / 2);
    drawSheet(g, mesh, w - 44, h - 24, 54, 1 - ease(t), lerp(1, .42, ease(t)));
    $('viewText').style.opacity = clamp(t * 3 - 2);
    if (t < 1) requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}
$('viewDlg').addEventListener('close', () => { viewing = null; $('viewText').style.opacity = ''; });
$('viewDelete').onclick = () => {
  if (!armed) { armed = true; $('viewDelete').textContent = '정말 지울까요?'; return; }
  try { store.remove(viewing.id); } catch { toast('지우지 못했어요. 다시 시도해 주세요'); return; }
  bodies = bodies.filter(b => b.item.id !== viewing.id);
  $('viewDlg').close(); refresh(); wake(); if ($('listDlg').open) showList(listType);
  toast('기록을 지웠어요');
};
/* ---------- PDF ----------
   인쇄 창으로 저장해 글자가 글자로 남는다. 그래서 AI가 표를 그대로 읽을 수 있다.
   누르자마자 인쇄 창을 열어야 막히지 않으므로 #book은 고를 때마다 미리 만들어 둔다. */
function el(tag, text = '', cls = '') { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; }
function table(cls, head, rows, foot) {
  const t = el('table', '', cls), line = (cells, tag) => { const r = el('tr'); r.append(...cells.map(c => c instanceof Node ? c : el(tag, c))); return r; };
  t.createTHead().append(line(head, 'th'));
  t.createTBody().append(...rows.map(r => line(r, 'td')));
  if (foot) t.createTFoot().append(line(foot, 'td'));
  return t;
}
function makeBook() {
  const year = $('pdfYear').value, both = $('pdfCrumple').checked;
  const items = store.items.filter(i => i.date.startsWith(year + '-') && (both || i.type === 'star'))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const count = (type, m = '') => String(items.filter(i => i.type === type && i.date.startsWith(`${year}-${m}`)).length);
  const pair = m => both ? [count('star', m), count('crumple', m)] : [count('star', m)];
  const kinds = both ? ['별', '구긴 종이'] : ['별'], total = `별 ${count('star')}개` + (both ? `, 구긴 종이 ${count('crumple')}장` : '');
  const pics = {};
  const kind = i => {
    const td = el('td'), m = new Image(), key = i.type === 'star' ? i.color + i.pattern : 'ball'; m.alt = '';
    m.src = pics[key] ||= (i.type === 'star' ? starSprite(i.color, i.pattern, 0, 0) : ballSprite('pdf')).toDataURL();
    td.append(m, i.type === 'star' ? '별' : '구긴 종이'); return td;
  };
  const day = d => `${d} (${'일월화수목금토'[new Date(d + 'T00:00Z').getUTCDay()]})`;
  $('book').replaceChildren(
    el('h1', `${year}년 내 기쁨 모아`), el('p', total, 'sum'),
    el('h2', '월별 개수'),
    table('months', ['월', ...kinds], Array.from({ length: 12 }, (_, m) => [`${m + 1}월`, ...pair(String(m + 1).padStart(2, '0'))]), ['합계', ...pair('')]),
    el('h2', '전체 기록'),
    table('log', ['날짜', '종류', '내용'], items.map(i => [day(i.date), kind(i), i.text])));
  $('askText').value = `첨부한 PDF는 내가 ${year}년에 적은 기록이야. "별"은 좋았던 일${both ? ', "구긴 종이"는 스트레스받은 일' : ''}이야.
1. 월별 개수를 그래프로 그려 줘. 숫자는 PDF의 "월별 개수" 표를 그대로 써 줘.
2. "전체 기록"의 내용을 읽고 주제별로 나눠서 비율을 그래프로 그려 줘.
3. 자주 나온 사람, 장소, 일을 뽑아 줘.
4. 내 한 해를 짧게 정리해 줘.
기록에 없는 내용은 지어내지 마.`;
  $('pdfSave').disabled = !items.length;
  $('pdfNote').textContent = !items.length ? '이 조건에 맞는 기록이 없어요.'
    : `담을 기록: ${total}\n인쇄 창이 열리면 프린터 대신 "PDF로 저장"을 골라요.` + (problem ? '\n지금은 이 브라우저에 있는 기록만 담겨요.' : '');
}
$('openPdf').onclick = () => {
  const years = [...new Set(store.items.map(i => i.date.slice(0, 4)))].sort().reverse(), now = today().slice(0, 4);
  if (!years.length) { toast('아직 담을 기록이 없어요'); return; }
  $('pdfYear').replaceChildren(...years.map(y => new Option(`${y}년`, y)));
  $('pdfYear').value = years.includes(now) ? now : years[0];
  $('pdfAsk').open = false; makeBook(); $('pdfDlg').showModal();
};
$('pdfYear').onchange = $('pdfCrumple').onchange = makeBook;
$('pdfSave').onclick = () => { document.title = `내 기쁨 모아 ${$('pdfYear').value}`; print(); };
addEventListener('afterprint', () => { document.title = '내 기쁨 모아'; });
$('copyAsk').onclick = async () => {
  try { await navigator.clipboard.writeText($('askText').value); $('copyAsk').textContent = '복사했어요'; }
  catch { $('askText').select(); $('copyAsk').textContent = '위 글을 직접 복사해 주세요'; }
  setTimeout(() => { $('copyAsk').textContent = '보낼 말 복사'; }, 2600);
};

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

function demoItems(n) {
  const r = rng('demo'), out = [], pick = a => a[Math.floor(r() * a.length)];
  const good = ['퇴근길 노을이 정말 예뻤다', '친구랑 떡볶이 먹고 한참 웃었다', '미루던 일을 드디어 끝냈다', '길에서 만난 고양이가 따라왔다'];
  for (let i = 0; i < n; i++) out.push({ id: 'd' + i, type: 'star', date: new Date(Date.UTC(2027, 0, 1 + i % 365)).toISOString().slice(0, 10), createdAt: String(i), text: pick(good), color: pick(Object.keys(COLORS)), pattern: pick(Object.keys(PATTERNS)) });
  for (let i = 0; i < 6; i++) out.push({ id: 'c' + i, type: 'crumple', date: `2027-0${i + 1}-10`, createdAt: String(i), text: '회의가 끝도 없이 길어졌다. 머리가 지끈지끈.' });
  return out;
}

/* ---------- 연결 창 ---------- */
let connArmed = '';
const note = (msg, bad) => { $('connNote').textContent = msg; $('connNote').classList.toggle('bad', !!bad); };
function forget() {                 // 다른 사람 병과 섞이지 않게 이 브라우저의 사본을 비운다
  localStorage.removeItem(KEY); localStorage.removeItem(QUEUE); localStorage.removeItem(CONN);
  store.items = []; bodies = []; problem = ''; refresh(); wake();
}
function checkUrl(url) {
  if (/^https:\/\/script\.google\.com\/(a\/)?macros\/[\w./-]+\/exec$/.test(url)) return '';
  return /\/dev$/.test(url) ? '테스트용 주소예요. /exec로 끝나는 웹 앱 URL을 넣어 주세요.'
    : 'https://script.google.com으로 시작하고 /exec로 끝나는 주소를 넣어 주세요.';
}
$('openConn').onclick = () => {
  const c = conn(); connArmed = '';
  $('connUrl').value = c?.url || ''; $('connKey').value = c?.key || '';
  $('disconnect').hidden = !c; $('guide').open = !c; $('codeBox').hidden = true;
  note(demo ? '예시 화면에서는 연결할 수 없어요.' : problem, true);
  $('connSave').disabled = demo > 0;
  $('connDlg').showModal();
};
$('copyCode').onclick = async () => {
  try { await navigator.clipboard.writeText(GAS_CODE); note('코드를 복사했어요. Apps Script에 붙여넣어 주세요.'); }
  catch { $('codeBox').hidden = false; $('codeBox').value = GAS_CODE; $('codeBox').select(); note('아래 코드를 직접 복사해 주세요.'); }
};
// 보내지 못한 기록이 사라질 수 있을 때는 한 번 더 눌러야 진행한다
function sureToLose(what) {
  const left = readLocal(QUEUE, []).length;
  if (!left || connArmed === what) return true;
  connArmed = what; note(`아직 보내지 못한 기록 ${left}개가 사라져요. 그래도 하려면 한 번 더 눌러 주세요.`, true);
  return false;
}
$('connForm').onsubmit = async e => {
  e.preventDefault();
  const c = { url: $('connUrl').value.trim(), key: $('connKey').value.trim() }, wrong = checkUrl(c.url), old = conn();
  if (wrong) { note(wrong, true); return; }
  $('connSave').disabled = true; note('연결을 확인하고 있어요');
  try {
    c.jar = (await post(c, [])).jar;
    if (old && old.jar !== c.jar) { if (!sureToLose(c.url)) return; forget(); }
    const moving = old ? 0 : store.items.length;
    if (moving) saveLocal(QUEUE, store.items.map(item => ({ op: 'add', item })));
    saveLocal(CONN, c); problem = '';
    $('connDlg').close(); await sync();
    if (problem) toast(problem);
    else toast(moving ? `연결했어요. 여기 있던 기록 ${moving}개도 시트로 옮겼어요` : '구글 시트와 연결했어요');
  } catch (err) { note(reason(err), true); }
  finally { $('connSave').disabled = false; }
};
$('disconnect').onclick = () => {
  if (!sureToLose('off')) return;
  forget(); showStatus(); $('connDlg').close(); toast('연결을 끊었어요. 시트의 기록은 그대로 있어요');
};

store.load(); fillJar(); refresh(); resize(); sync();
addEventListener('resize', resize);
addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

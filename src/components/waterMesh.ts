// The mesh: one low-poly sheet lifted by a ridged height map, lit from the upper left, that ripples like water
// when the pointer moves across it. The ripples are a small wave simulation on the grid's nodes; WebGL draws the
// sheet. Nothing is drawn while the water is still.

// Drawing units: a 1600×1000 page that covers the window, matching the accent layer's viewBox.
const PAGE = { width: 1600, height: 1000 };
const GAP = 23;
const LIFT = 105;
const LEAN = 0.2;
const SCALE = 1 / 200;
const MARGIN = 160;
const COLS = Math.ceil((PAGE.width + 2 * MARGIN) / GAP) + 1;
const ROWS = Math.ceil((PAGE.height + 2 * MARGIN) / GAP) + 1;

// Water: how fast ripples travel, how quickly they die, and how hard a finger pushes.
const SPEED = 0.11;
const DAMPING = 0.96;
const THICKNESS = 0.1; // smooths out wobble, so a dent fills back in instead of bouncing
const SHORE = 9; // cells at the edge that soak waves up, so none reflect back
const DRAG = 5.5; // push per cell travelled
const TAP = 34; // push of a click or touch
const FINGER = 2.4; // radius, in cells
const DEEPEST = 80;
const STILL = 0.05;

// Deterministic hash for lattice corners, so the drawing is the same every visit.
export function hash(x: number, y: number, seed: number) {
  const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return h - Math.floor(h);
}

// Faceted value noise in [-1, 1]: lattice values blended linearly, so the surface is made of flat planes
// that meet at hard edges instead of rolling smoothly.
function noise(x: number, y: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const top = hash(xi, yi, seed) + (hash(xi + 1, yi, seed) - hash(xi, yi, seed)) * fx;
  const bottom = hash(xi, yi + 1, seed) + (hash(xi + 1, yi + 1, seed) - hash(xi, yi + 1, seed)) * fx;
  return (top + (bottom - top) * fy) * 2 - 1;
}

// Ridged: folding the noise at zero turns every crossing into a knife-edge crease.
function ridges(u: number, v: number) {
  const ridge = (n: number) => 1 - Math.abs(n);
  const [x, y] = [u * SCALE, v * SCALE];
  return (ridge(noise(x, y, 3)) * 0.7 + ridge(noise(x * 2.3 + 4.1, y * 2.3 + 7.7, 9)) * 0.3) * LIFT;
}

const VERTEX = `#version 300 es
layout(location = 0) in vec3 node; // column, row, resting height
layout(location = 1) in float wave;
uniform vec2 zoom;
out vec2 grid;
out vec3 ground;
out vec2 page;
out float ripple;
void main() {
  grid = node.xy;
  ripple = wave;
  float lift = node.z + wave;
  vec2 flatPos = node.xy * ${GAP.toFixed(1)} - ${MARGIN.toFixed(1)};
  ground = vec3(flatPos, lift);
  page = flatPos + vec2(lift * ${LEAN}, -lift + ${(LIFT * 0.6).toFixed(1)});
  vec2 clip = (page - vec2(${PAGE.width / 2}.0, ${PAGE.height / 2}.0)) * zoom;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

// Colour comes from the lavender palette: Vintage Lavender base, Lavender Veil through the middle, Thistle lower
// left and Indigo Velvet on the right. Each facet is lit by how it faces the light, and only the lines carry
// colour; the faces are near-black, there to hide what is behind a ridge.
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 grid;
in vec3 ground;
in vec2 page;
in float ripple;
uniform float weight;
out vec4 colour;
float line(float at, float spread) {
  float away = abs(fract(at - 0.5) - 0.5) / spread;
  float core = 1.0 - smoothstep(weight * 0.5 - 0.5, weight * 0.5 + 0.7, away);
  float glow = exp(-away * away / (weight * weight * 9.0)) * 0.16;
  return max(core, glow) * (1.0 - smoothstep(0.22, 0.6, spread));
}
vec3 field(vec3 base, vec3 tint, vec2 centre, float radius) {
  return mix(base, tint, clamp(1.0 - distance(page, centre) / radius, 0.0, 1.0));
}
void main() {
  vec3 normal = cross(dFdx(ground), dFdy(ground));
  normal = normalize(normal.z < 0.0 ? -normal : normal);
  float light = pow(max(dot(normal, normalize(vec3(-0.6, -0.5, 0.62))), 0.0), 1.6);

  vec2 spread = fwidth(grid);
  float across = mod(floor(grid.x) + floor(grid.y), 2.0) < 0.5 ? grid.x + grid.y : grid.x - grid.y;
  float acrossSpread = fwidth(grid.x + grid.y) * 0.5 + fwidth(grid.x - grid.y) * 0.5;
  float mesh = max(max(line(grid.y, spread.y), line(grid.x, spread.x) * 0.88), line(across, acrossSpread) * 0.2);

  vec3 tint = vec3(0.631, 0.404, 0.647);
  tint = field(tint, vec3(0.910, 0.843, 0.945), vec2(800.0, 380.0), 620.0);
  tint = field(tint, vec3(0.827, 0.737, 0.800), vec2(180.0, 820.0), 600.0);
  tint = field(tint, vec3(0.360, 0.245, 0.540), vec2(1520.0, 120.0), 620.0);
  tint = field(tint, vec3(0.360, 0.245, 0.540), vec2(1450.0, 980.0), 520.0);

  // Moving water catches the light: crests turn toward white.
  float shine = smoothstep(0.6, 12.0, ripple);
  tint = mix(tint, vec3(0.955, 0.925, 1.0), shine * 0.7);

  vec3 face = vec3(0.036, 0.034, 0.040) + tint * (light * 0.035 + shine * 0.02);
  colour = vec4(mix(face, tint, clamp(mesh * (0.15 + 0.88 * light + 0.42 * shine), 0.0, 1.0)), 1.0);
}`;

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  if (!gl.isContextLost()) console.error('Mesh shader failed:', gl.getProgramInfoLog(program));
  return null;
}

/** Draws the mesh on the canvas and lets the pointer disturb it. Returns a function that stops everything. */
export function startWater(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  const program = gl && compile(gl);
  if (!gl || !program) return () => {};

  const count = COLS * ROWS;
  const nodes = new Float32Array(count * 3);
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      nodes.set([c, r, ridges(c * GAP - MARGIN, r * GAP - MARGIN)], (r * COLS + c) * 3);
    }
  const wave = new Float32Array(count);
  const speed = new Float32Array(count);
  const next = new Float32Array(count);
  const keep = new Float32Array(count);
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const inland = Math.min(1, Math.min(c, COLS - 1 - c, r, ROWS - 1 - r) / SHORE);
      keep[r * COLS + c] = 1 - 0.22 * (1 - inland) ** 2;
    }

  // Two triangles per cell, split along alternating diagonals. Rows run back to front, so nearer ridges are
  // drawn over the ones behind them.
  const corners: number[] = [];
  for (let r = 0; r < ROWS - 1; r++)
    for (let c = 0; c < COLS - 1; c++) {
      const [a, b] = [r * COLS + c, r * COLS + c + 1];
      const [d, e] = [a + COLS, b + COLS];
      if ((r + c) % 2) corners.push(a, b, e, a, e, d);
      else corners.push(a, b, d, b, e, d);
    }

  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(corners), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, nodes, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, wave, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
  const zoomAt = gl.getUniformLocation(program, 'zoom');
  const weightAt = gl.getUniformLocation(program, 'weight');

  const draw = () => {
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, wave);
    gl.drawElements(gl.TRIANGLES, corners.length, gl.UNSIGNED_SHORT, 0);
  };

  let zoom = 1;
  const resize = () => {
    const [width, height] = [canvas.offsetWidth, canvas.offsetHeight];
    if (!width || !height) return;
    const density = Math.min(window.devicePixelRatio || 1, 2);
    zoom = Math.max(width / PAGE.width, height / PAGE.height);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(zoomAt, (2 * zoom) / width, (2 * zoom) / height);
    gl.uniform1f(weightAt, 1.15 * density * Math.max(zoom, 0.85));
    draw();
  };

  // One tick of the wave equation: every node is pulled toward the average of its neighbours, and drags them
  // along with it. Returns whether anything is still moving.
  const step = () => {
    let peak = 0;
    for (let r = 1; r < ROWS - 1; r++)
      for (let c = 1; c < COLS - 1; c++) {
        const k = r * COLS + c;
        const pull = wave[k - 1] + wave[k + 1] + wave[k - COLS] + wave[k + COLS] - 4 * wave[k];
        const drag = speed[k - 1] + speed[k + 1] + speed[k - COLS] + speed[k + COLS] - 4 * speed[k];
        next[k] = (speed[k] + pull * SPEED + drag * THICKNESS) * DAMPING * keep[k];
      }
    speed.set(next);
    for (let k = 0; k < count; k++) {
      wave[k] = Math.max(-DEEPEST, Math.min(DEEPEST, wave[k] * 0.99 * keep[k] + next[k]));
      peak = Math.max(peak, Math.abs(wave[k]), Math.abs(speed[k]));
    }
    return peak > STILL;
  };

  let frame = 0;
  let last = 0;
  let owed = 0;
  const TICK = 1000 / 60;
  const run = (now: number) => {
    // Fixed ticks, so ripples travel and settle at the same speed on fast screens and slow devices.
    owed = Math.min(owed + now - last, TICK * 30);
    last = now;
    let moving = true;
    while (owed >= TICK) {
      moving = step();
      owed -= TICK;
    }
    if (!moving) {
      wave.fill(0);
      speed.fill(0);
    }
    draw();
    frame = moving ? requestAnimationFrame(run) : 0;
  };
  const wake = () => {
    if (frame) return;
    last = performance.now();
    owed = TICK;
    frame = requestAnimationFrame(run);
  };

  // Presses a finger into the water at a grid position: a dent with a raised rim, as the water it pushes aside
  // has to go somewhere. That rim is what travels out as rings.
  const press = (c: number, r: number, force: number) => {
    const reach = Math.ceil(FINGER * 2);
    for (let y = Math.max(1, Math.floor(r) - reach); y <= Math.min(ROWS - 2, Math.ceil(r) + reach); y++)
      for (let x = Math.max(1, Math.floor(c) - reach); x <= Math.min(COLS - 2, Math.ceil(c) + reach); x++) {
        const q = ((x - c) ** 2 + (y - r) ** 2) / (FINGER * FINGER);
        speed[y * COLS + x] -= force * (1 - q) * Math.exp(-q);
      }
  };

  // The grid position under a point on screen. Ridges shift the surface up the page, so this settles on the
  // spot by feeding the height back in.
  const under = (event: PointerEvent): [number, number] => {
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left - box.width / 2) / zoom + PAGE.width / 2;
    const y = (event.clientY - box.top - box.height / 2) / zoom + PAGE.height / 2;
    let [u, v] = [x, y];
    for (let k = 0; k < 4; k++) {
      const h = ridges(u, v);
      [u, v] = [x - h * LEAN, y + h - LIFT * 0.6];
    }
    return [(u + MARGIN) / GAP, (v + MARGIN) / GAP];
  };

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let finger: [number, number] | null = null;
  const onMove = (event: PointerEvent) => {
    if (calm.matches) return;
    const at = under(event);
    const from = finger ?? at;
    finger = at;
    // Drag through every point on the way, so a quick swipe leaves a wake instead of separate dents.
    const far = Math.min(Math.hypot(at[0] - from[0], at[1] - from[1]), 24);
    const dents = Math.ceil(far / 0.7);
    for (let k = 1; k <= dents; k++) {
      const t = k / dents;
      press(from[0] + (at[0] - from[0]) * t, from[1] + (at[1] - from[1]) * t, (DRAG * far) / dents);
    }
    if (dents) wake();
  };
  const onDown = (event: PointerEvent) => {
    if (calm.matches) return;
    finger = under(event);
    press(finger[0], finger[1], TAP);
    wake();
  };
  const onLeave = () => {
    finger = null;
  };
  const onUp = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') finger = null;
  };

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  window.addEventListener('pointercancel', onLeave, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onLeave);
    document.documentElement.removeEventListener('pointerleave', onLeave);
  };
}

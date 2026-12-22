/* Dot engine: one particle system that morphs between scenes as you scroll.
   hero    → a wide dot wave
   journey → a dot platform with the chapter's glyph floating above it (one shape per chapter)
   contact → the ADIL logo made of dots over a wave
   Points live in a small 3D world, are projected in the vertex shader, and take their colours
   from the shader field's current palette, so both layers always agree. */

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
const ease = t => 1 - Math.pow(1 - t, 3)

const VS = `
attribute vec4 aA, aB; attribute float aCA, aCB, aR;
uniform vec2 uView, uMouse; uniform float uT, uDur, uTime, uDpr, uSize, uAlpha;
uniform vec4 uCam; uniform vec2 uRot;   // cam: anchor x, anchor y (px), scale (px), unused; rot: x, y
varying float vC, vA;
const float D = 3.4;
void main(){
  float m = clamp((uT - aR * .55) / uDur, 0., 1.); m = 1. - pow(1. - m, 3.);
  vec4 P = mix(aA, aB, m);
  vec3 p = P.xyz;
  // a burst while travelling between shapes
  vec3 j = vec3(fract(aR * 91.7) - .5, fract(aR * 47.3) - .5, fract(aR * 13.1) - .5);
  p += j * sin(m * 3.1416) * .7;
  // wave for floor points (w = how much they ride the wave)
  float t = uTime;
  p.y += P.w * (sin(p.x * 1.9 + t * .9) * .17 + sin(p.z * 3.1 - t * .7) * .08 + sin((p.x * .7 + p.z) * 1.6 + t * .5) * .12);
  // gentle breathing for shape points
  p += (1. - P.w) * j * .015 * sin(t * 1.3 + aR * 40.);
  float cy = cos(uRot.y), sy = sin(uRot.y), cx = cos(uRot.x), sx = sin(uRot.x);
  p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
  p = vec3(p.x, cx * p.y - sx * p.z, sx * p.y + cx * p.z);
  float z = p.z + D;
  vec2 s = uCam.xy + vec2(p.x, -p.y) * uCam.z * (D / z);
  vec2 d = s - uMouse; float l = length(d);
  s += l < 130. ? d / max(l, 1.) * pow(1. - l / 130., 2.) * 46. : vec2(0.);
  gl_Position = vec4(s / uView * 2. - 1., 0., 1.); gl_Position.y *= -1.;
  float w = mix(aA.w, aB.w, m);
  gl_PointSize = uSize * uDpr * (D / z) * (.75 + fract(aR * 7.7) * .5) * mix(1.25, 1., w);
  vC = mix(aCA, aCB, m);
  vA = uAlpha * clamp(1.6 - (z - D) * .55, .2, 1.) * mix(1., .75, w);
}`
const FS = `precision mediump float;
uniform vec3 c1, c2, c3, c4; varying float vC, vA;
void main(){
  vec2 q = gl_PointCoord - .5; float r = length(q);
  if (r > .5) discard;
  vec3 col = vC < .34 ? mix(c1, c2, vC / .34) : vC < .67 ? mix(c2, c3, (vC - .34) / .33) : mix(c3, c4, (vC - .67) / .33);
  gl_FragColor = vec4(col, vA * smoothstep(.5, .18, r));
}`

/* ---------- shape sampling ---------- */
// Draw an SVG (string) to a canvas and return the filled pixels as unit coordinates.
function sampleSVG(svg, w, h) {
  return new Promise(res => {
    const img = new Image()
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = w; c.height = h
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, w, h)
      const d = x.getImageData(0, 0, w, h).data, pts = []
      for (let y = 0; y < h; y += 2) for (let i = 0; i < w; i += 2) {
        const k = (y * w + i) * 4
        if (d[k + 3] > 120) pts.push([i / w, y / h, (d[k] + d[k + 1] + d[k + 2]) / 765, d[k + 1] - d[k]])
      }
      URL.revokeObjectURL(url); res(pts)
    }
    img.onerror = () => { URL.revokeObjectURL(url); res([]) }
    img.src = url
  })
}
const iconSVG = id => {
  const s = document.getElementById(id)
  return s ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="240" height="240" style="color:#fff">${s.innerHTML.replace(/currentColor/g, '#fff').replace(/stroke-width="2"/g, 'stroke-width="2.6"')}</svg>` : ''
}

export function startDots({ field, reduce }) {
  const cv = document.createElement('canvas')
  cv.id = 'dots'; cv.setAttribute('aria-hidden', 'true')
  document.getElementById('field').after(cv)
  const gl = cv.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: false })
  if (!gl) { cv.remove(); return null }

  const small = innerWidth < 700
  const N = small ? 2600 : 5200
  const F = Math.round(N * .4)                // floor points in the journey and contact scenes

  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o }
  const pr = gl.createProgram()
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr)
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { cv.remove(); return null }
  gl.useProgram(pr)
  const U = {}; ['uView', 'uMouse', 'uT', 'uDur', 'uTime', 'uDpr', 'uSize', 'uAlpha', 'uCam', 'uRot', 'c1', 'c2', 'c3', 'c4'].forEach(k => (U[k] = gl.getUniformLocation(pr, k)))
  const buf = (name, size, data) => {
    const b = gl.createBuffer(), loc = gl.getAttribLocation(pr, name)
    gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0)
    return data2 => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data2, gl.DYNAMIC_DRAW) }
  }
  const R = new Float32Array(N); for (let i = 0; i < N; i++) R[i] = Math.random()
  buf('aR', 1, R)

  /* ---------- scenes: Float32Array(N*4) positions + Float32Array(N) colour picks ---------- */
  const rnd = (i, k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x) }
  const sheet = (pos, col, from, to, y, wide, deep) => {
    const n = to - from, cols = Math.round(Math.sqrt(n * wide / deep)), rows = Math.ceil(n / cols)
    for (let i = 0; i < n; i++) {
      const cx = i % cols, cz = Math.floor(i / cols), k = (from + i) * 4
      pos[k] = (cx / (cols - 1) - .5) * 2 * wide; pos[k + 1] = y; pos[k + 2] = (cz / Math.max(1, rows - 1) - .5) * 2 * deep; pos[k + 3] = 1
      col[from + i] = .36 + rnd(i, 1) * .64
    }
  }
  const disc = (pos, col, from, to, y, rad) => {
    const n = to - from
    for (let i = 0; i < n; i++) {
      const r = rad * Math.sqrt((i + .5) / n), a = i * 2.39996, k = (from + i) * 4
      pos[k] = Math.cos(a) * r; pos[k + 1] = y; pos[k + 2] = Math.sin(a) * r; pos[k + 3] = .35
      col[from + i] = .3 + (r / rad) * .35 + rnd(i, 2) * .2
    }
  }
  const figure = (pos, col, from, to, pts, w, h, cy, colorOf) => {
    const n = to - from
    for (let i = 0; i < n; i++) {
      const k = (from + i) * 4
      if (!pts.length) { // fallback: a sphere
        const u = rnd(i, 3) * 2 - 1, a = rnd(i, 4) * 6.283, s = Math.sqrt(1 - u * u)
        pos[k] = s * Math.cos(a) * .6; pos[k + 1] = u * .6 + cy; pos[k + 2] = s * Math.sin(a) * .6; pos[k + 3] = 0; col[from + i] = .7; continue
      }
      const p = pts[Math.floor(rnd(i, 5) * pts.length)]
      pos[k] = (p[0] - .5) * w + (rnd(i, 6) - .5) * .012
      pos[k + 1] = -(p[1] - .5) * h + cy
      pos[k + 2] = (Math.floor(rnd(i, 7) * 3) - 1) * .06 + (rnd(i, 8) - .5) * .02  // three layers = an extruded shape
      pos[k + 3] = 0
      col[from + i] = colorOf ? colorOf(p, i) : .62 + rnd(i, 9) * .38
    }
  }
  const S = {}
  const make = () => { const pos = new Float32Array(N * 4), col = new Float32Array(N); return { pos, col } }
  { const s = make(); sheet(s.pos, s.col, 0, N, 0, 2.2, .75); S.hero = s }

  const glyphs = ['i-zap', 'logo', 'i-code', 'i-users', 'i-sparkles']
  const ready = Promise.all([
    ...glyphs.map(g => g === 'logo'
      ? fetch('assets/brand/adil-logo-signal-dark.svg').then(r => r.text()).then(t => sampleSVG(t.replace('<svg ', '<svg width="392" height="120" '), 392, 120)).catch(() => [])
      : sampleSVG(iconSVG(g), 240, 240)),
  ]).then(samples => {
    samples.forEach((pts, i) => {
      const s = make(); disc(s.pos, s.col, 0, F, -.95, 1.35)
      const isLogo = glyphs[i] === 'logo'
      figure(s.pos, s.col, F, N, pts, isLogo ? 2.3 : 1.55, isLogo ? .7 : 1.55, isLogo ? .05 : .12,
        isLogo ? p => (p[3] > 40 ? .5 : .95) : null)
      S['j' + i] = s
    })
    // contact: the logo floats over a wave
    const logo = samples[1]
    const s = make(); sheet(s.pos, s.col, 0, F, -.85, 2.2, .9)
    figure(s.pos, s.col, F, N, logo, 2.6, .8, .15, p => (p[3] > 40 ? .5 : .97))
    S.contact = s
  })

  /* ---------- morph state ---------- */
  const A = new Float32Array(N * 4), B = new Float32Array(N * 4), CA = new Float32Array(N), CB = new Float32Array(N)
  A.set(S.hero.pos); B.set(S.hero.pos); CA.set(S.hero.col); CB.set(S.hero.col)
  const setA = buf('aA', 4, A), setB = buf('aB', 4, B), setCA = buf('aCA', 1, CA), setCB = buf('aCB', 1, CB)
  const DUR = reduce ? .001 : 1.15
  let tSwitch = performance.now() - 5000, scene = 'hero', camFrom = null, alpha = 0

  const morphTo = key => {
    if (key === scene || !S[key]) return
    const T = (performance.now() - tSwitch) / 1000
    for (let i = 0; i < N; i++) {           // freeze where every point is right now
      let m = clamp((T - R[i] * .55) / DUR); m = ease(m)
      for (let c = 0; c < 4; c++) A[i * 4 + c] = lerp(A[i * 4 + c], B[i * 4 + c], m)
      CA[i] = lerp(CA[i], CB[i], m)
    }
    B.set(S[key].pos); CB.set(S[key].col)
    setA(A); setB(B); setCA(CA); setCB(CB)
    camFrom = cam; scene = key; tSwitch = performance.now()
  }

  /* ---------- cameras, anchored to live elements ---------- */
  const hero = document.querySelector('.hero'), stage = document.querySelector('.stage3d'), contact = document.querySelector('.contact')
  const mouse = { x: -999, y: -999, nx: 0, ny: 0 }
  addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.nx = e.clientX / innerWidth - .5; mouse.ny = e.clientY / innerHeight - .5 }, { passive: true })
  document.addEventListener('pointerleave', () => { mouse.x = mouse.y = -999 })
  const camOf = (key, t) => {
    const W = innerWidth, H = innerHeight
    if (key === 'hero') {
      const r = hero.getBoundingClientRect()
      return W < 900
        ? { x: W * .5, y: r.top + r.height * .34, s: W * .36, rx: .55, ry: mouse.nx * .25 }
        : { x: W * .68, y: r.top + r.height * .52, s: Math.min(W, H * 1.6) * .3, rx: .42 + mouse.ny * .12, ry: -.35 + mouse.nx * .35 + Math.sin(t * .15) * .08 }
    }
    if (key[0] === 'j') {
      const r = stage.getBoundingClientRect()
      return { x: r.left + r.width * .5, y: r.top + r.height * .4, s: Math.min(r.height * .34, r.width * .36), rx: .2 + mouse.ny * .12, ry: Math.sin(t * .45) * .42 + mouse.nx * .5 }
    }
    const r = contact.getBoundingClientRect()
    return W < 900
      ? { x: W * .5, y: r.top + 44, s: Math.min(W * .15, 84), rx: .16, ry: Math.sin(t * .35) * .3 }
      : { x: W * .79, y: r.top + r.height * .44, s: Math.min(W * .11, 180), rx: .16 + mouse.ny * .1, ry: -.25 + Math.sin(t * .35) * .3 + mouse.nx * .4 }
  }
  let cam = camOf('hero', 0)

  /* ---------- which scene is wanted ---------- */
  const api = { chapter: -1 }               // set by the journey: -1 = not in stage mode
  const wanted = () => {
    const mid = innerHeight * .5
    const hr = hero.getBoundingClientRect()
    if (hr.bottom > mid * .9) return 'hero'
    const jr = document.querySelector('.journey').getBoundingClientRect()
    if (jr.top < mid && jr.bottom > mid) return api.chapter >= 0 ? 'j' + api.chapter : null
    const cr = contact.getBoundingClientRect()
    if (cr.top < innerHeight * .75 && cr.bottom > 0) return 'contact'
    return null
  }

  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 1.5)
    cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr)
    gl.viewport(0, 0, cv.width, cv.height)
    gl.uniform1f(U.uDpr, dpr)
  }
  addEventListener('resize', resize); resize()
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
  gl.clearColor(0, 0, 0, 0)

  const t0 = performance.now()
  let lastDraw = 0
  const frame = now => {
    requestAnimationFrame(frame)
    if (document.hidden) return
    if (reduce && lastDraw && now - lastDraw < 250) return
    const want = wanted()
    if (want) morphTo(want)
    alpha = lerp(alpha, want ? 1 : 0, reduce ? 1 : .08)
    if (alpha < .01 && !want) { if (lastDraw) { gl.clear(gl.COLOR_BUFFER_BIT); lastDraw = 0 } return }
    lastDraw = now
    const t = reduce ? 0 : (now - t0) / 1000
    const T = (now - tSwitch) / 1000
    const target = camOf(scene, t)
    const k = camFrom ? ease(clamp(T / (DUR + .55))) : 1
    cam = camFrom && k < 1 ? Object.fromEntries(Object.keys(target).map(n => [n, lerp(camFrom[n], target[n], k)])) : target
    if (k >= 1) camFrom = null
    const dpr = cv.width / innerWidth
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(U.uView, cv.width, cv.height)
    gl.uniform2f(U.uMouse, mouse.x * dpr, mouse.y * dpr)
    gl.uniform1f(U.uT, T); gl.uniform1f(U.uDur, DUR); gl.uniform1f(U.uTime, t)
    gl.uniform1f(U.uSize, small ? 3.4 : 4.2)
    gl.uniform1f(U.uAlpha, alpha)
    gl.uniform4f(U.uCam, cam.x * dpr, cam.y * dpr, cam.s * dpr, 0)
    gl.uniform2f(U.uRot, cam.rx, cam.ry)
    const pal = field.pal
    gl.uniform3fv(U.c1, pal[1].map(v => Math.min(1, v * 1.5 + .05))); gl.uniform3fv(U.c2, pal[2]); gl.uniform3fv(U.c3, pal[3]); gl.uniform3fv(U.c4, pal[4])
    gl.drawArrays(gl.POINTS, 0, N)
  }
  ready.then(() => requestAnimationFrame(frame))
  return api
}

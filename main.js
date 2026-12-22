/* Adil Mohamed — "Signal" portfolio
   1. Shader field: one fixed WebGL canvas. Its palette follows the journey chapters.
   2. Hero: letter split + count-up.
   3. Journey: pinned horizontal scroll on desktop.
   4. Nav, reveals, tilt, magnetic buttons. */

import { startDots } from './dots.js'

const root = document.documentElement
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
if (reduce) root.classList.add('reduce')
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)

/* ---------- 1. Palettes: base, low, mid, high, spark ---------- */
const P = {
  signal:   ['#06080f', '#0f2b6b', '#2f8fe0', '#3fd6a6', '#f5e14a'],
  engineer: ['#06080f', '#0d2240', '#3a5f8a', '#8fb3d9', '#dfe9f5'],
  artdir:   ['#0b1022', '#1f6fb0', '#d42d66', '#f5e14a', '#fff8e0'],
  designer: ['#06080f', '#0f2b6b', '#2f8fe0', '#3fd6a6', '#d9fff2'],
  manager:  ['#04100f', '#0a3d4a', '#1fa57e', '#3fd6a6', '#c9fff0'],
  ai:       ['#06080f', '#10336a', '#3fd6a6', '#f5e14a', '#fff8c4']
}
for (const k in P) P[k] = P[k].map(hex)
const CHAPTERS = [P.engineer, P.artdir, P.designer, P.manager, P.ai]
const mixPal = (a, b, t) => a.map((c, i) => c.map((v, j) => lerp(v, b[i][j], t)))

const field = {
  pal: P.signal.map(c => c.slice()),   // current (eased)
  target: P.signal,
  energy: 1, energyTarget: 1,
  dim: .55, dimTarget: .55,     // the dot engine leads in the hero, so the field steps back
  active: true
}

const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
const FS = `precision highp float;
uniform vec2 r; uniform float t, s, e, dm; uniform vec2 m; uniform vec3 c0,c1,c2,c3,c4;
vec2 h2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return -1.+2.*fract(sin(p)*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
 return mix(mix(dot(h2(i),f),dot(h2(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(h2(i+vec2(0,1)),f-vec2(0,1)),dot(h2(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float v=0.,a=.5;mat2 R=mat2(.8,.6,-.6,.8);for(int i=0;i<5;i++){v+=a*n(p);p=R*p*2.02;a*=.5;}return v;}
void main(){
 vec2 uv=gl_FragCoord.xy/r; vec2 p=(gl_FragCoord.xy-.5*r)/r.y;
 vec2 mm=(m-.5)*vec2(r.x/r.y,1.);
 float d=length(p-mm); p+=(p-mm)*.2*exp(-d*d*5.);
 p.y+=s*.35;
 float T=t*.05;
 vec2 q=vec2(fbm(p*1.3+T),fbm(p*1.3+vec2(5.2,1.3)-T));
 vec2 w=vec2(fbm(p*1.5+3.*q+vec2(1.7,9.2)+T*1.3),fbm(p*1.5+3.*q+vec2(8.3,2.8)-T));
 float f=fbm(p*1.15+3.2*w);
 float k=clamp(f*1.6+.55,0.,1.);
 vec3 col=mix(c0,c1,smoothstep(.05,.55,k));
 col=mix(col,c2,smoothstep(.45,.8,k)*.9);
 col=mix(col,c3,smoothstep(.72,.95,k)*clamp(length(q)*1.6,0.,1.));
 col+=c4*pow(smoothstep(.86,1.,k),3.)*.5*e;
 col+=c3*.22*exp(-d*d*8.)*e;
 col*=1.-.4*pow(length(uv-.5)*1.25,2.);
 col+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/128.;
 gl_FragColor=vec4(col*dm,1.);
}`

function startField() {
  const cv = document.getElementById('field')
  const gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' })
  if (!gl) { root.classList.add('no-gl'); return }
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o }
  const pr = gl.createProgram()
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr)
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { root.classList.add('no-gl'); return }
  gl.useProgram(pr)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const U = {}; ['r', 't', 's', 'e', 'dm', 'm', 'c0', 'c1', 'c2', 'c3', 'c4'].forEach(k => (U[k] = gl.getUniformLocation(pr, k)))

  const mouse = { x: .7, y: .6, tx: .7, ty: .6 }
  addEventListener('pointermove', e => { mouse.tx = e.clientX / innerWidth; mouse.ty = 1 - e.clientY / innerHeight }, { passive: true })

  // Soft noise: rendering below native resolution is invisible and much cheaper.
  const resize = () => {
    const scale = innerWidth < 700 ? .5 : .66
    const w = Math.round(innerWidth * scale), h = Math.round(innerHeight * scale)
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h) }
  }
  addEventListener('resize', resize); resize()

  const t0 = performance.now()
  let last = 0
  const frame = now => {
    requestAnimationFrame(frame)
    if (document.hidden || !field.active) return
    if (reduce && now - last < 1000 && last) return     // reduced motion: a near-still frame, refreshed rarely
    last = now
    mouse.x += (mouse.tx - mouse.x) * .05; mouse.y += (mouse.ty - mouse.y) * .05
    field.pal = mixPal(field.pal, field.target, reduce ? 1 : .045)
    field.energy = lerp(field.energy, field.energyTarget, .05)
    field.dim = lerp(field.dim, field.dimTarget, reduce ? 1 : .05)
    gl.uniform1f(U.dm, field.dim)
    gl.uniform2f(U.r, cv.width, cv.height)
    gl.uniform1f(U.t, reduce ? 30 : (now - t0) / 1000)
    gl.uniform1f(U.s, scrollY / innerHeight)
    gl.uniform1f(U.e, field.energy)
    gl.uniform2f(U.m, mouse.x, mouse.y)
    field.pal.forEach((c, i) => gl.uniform3fv(U['c' + i], c))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  requestAnimationFrame(frame)

  // Only draw while a see-through section (hero, journey, contact) is on screen.
  const open = new Set()
  const io = new IntersectionObserver(es => {
    es.forEach(en => en.isIntersecting ? open.add(en.target) : open.delete(en.target))
    field.active = open.size > 0
  })
  document.querySelectorAll('.hero, .journey, .contact').forEach(el => io.observe(el))

  // Palette per section
  const sectionPal = new IntersectionObserver(es => {
    es.forEach(en => {
      if (!en.isIntersecting) return
      const id = en.target.id
      if (id === 'top') { field.target = P.signal; field.energyTarget = 1; field.dimTarget = .55 }
      if (id === 'contact') { field.target = P.ai; field.energyTarget = 1.5; field.dimTarget = .7 }
    })
  }, { threshold: .35 })
  document.querySelectorAll('#top, #contact').forEach(el => sectionPal.observe(el))
}
startField()

/* ---------- 2. Hero ---------- */
function splitName() {
  let c = 0
  document.querySelectorAll('[data-split]').forEach(el => {
    const text = el.textContent
    el.textContent = ''
    for (const ch of text) {
      const s = document.createElement('span')
      s.className = 'char'; s.textContent = ch; s.style.setProperty('--c', c++)
      s.setAttribute('aria-hidden', 'true')
      el.appendChild(s)
    }
  })
  // One continuous gradient across the letters of the gradient word
  const fit = () => document.querySelectorAll('.hero-name .grad').forEach(word => {
    const box = word.getBoundingClientRect()
    word.querySelectorAll('.char').forEach(ch => {
      ch.style.setProperty('--gw', box.width + 'px')
      ch.style.setProperty('--gx', box.left - ch.getBoundingClientRect().left + 'px')
    })
  })
  fit(); document.fonts?.ready.then(fit); addEventListener('resize', fit)
}
splitName()

function countUp() {
  if (reduce) return
  document.querySelectorAll('[data-count]').forEach((el, i) => {
    const end = +el.dataset.count, start = end > 1000 ? end - 30 : 0
    const t0 = performance.now() + 900 + i * 120, dur = 1400
    const step = now => {
      const k = clamp((now - t0) / dur), e = 1 - Math.pow(1 - k, 4)
      el.textContent = Math.round(lerp(start, end, e))
      if (k < 1) requestAnimationFrame(step)
    }
    el.textContent = start; requestAnimationFrame(step)
  })
}
countUp()

/* ---------- 3. Journey: the 3D career stage ---------- */
// Desktop (≥900px, motion allowed): the section is pinned and each slice of scroll is one chapter.
// The card on the left swaps, the dot engine builds that chapter's shape, the year drops in as
// extruded type and the chapter's facts float around it as chips. Elsewhere: a plain list.
const dots = startDots({ field, reduce })
function journey() {
  const sec = document.querySelector('.journey')
  const stage = sec.querySelector('.journey-stage')
  const bar = sec.querySelector('.journey-progress span')
  const chapters = [...sec.querySelectorAll('.chapter')]
  const word = sec.querySelector('.stage-word'), chips = sec.querySelector('.stage-chips'), scrub = sec.querySelector('.stage-scrub')
  const n = chapters.length
  const SLOTS = [['left:6%', '17%', 14], ['right:2%', '2%', 22], ['right:0', '46%', 10], ['left:2%', '50%', 26]]
  let on = false, cur = -1

  scrub.innerHTML = chapters.map((c, i) => `<li><button type="button" data-i="${i}"><b>${c.querySelector('.chapter-year').textContent}</b>${c.dataset.label}</button></li>`).join('')
  const buttons = [...scrub.querySelectorAll('button')]
  buttons.forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.i, travel = sec.offsetHeight - innerHeight
    scrollTo({ top: sec.offsetTop + travel * (i + .5) / n, behavior: reduce ? 'auto' : 'smooth' })
  }))

  // Year in extruded type: the digits scramble briefly, then settle
  const showYear = y => {
    word.innerHTML = [...y].map((ch, i) => `<span class="ch${i === y.length - 1 ? ' hot' : ''}" style="--i:${i}">${ch}</span>`).join('')
    const spans = [...word.children]; let k = 0
    const tick = () => {
      k++
      spans.forEach((s, i) => { s.textContent = k > 4 + i * 2 ? y[i] : String(Math.floor(Math.random() * 10)) })
      if (k < 6 + spans.length * 2) setTimeout(tick, 45)
    }
    tick()
  }
  const showChips = c => {
    chips.innerHTML = (c.dataset.chips || '').split('|').filter(Boolean).map((t, i) => {
      const [x, y, z] = SLOTS[i % SLOTS.length]
      return `<span class="stage-chip" style="${x};--y:${y};--z:${z};--i:${i}">${t}</span>`
    }).join('')
  }
  const go = i => {
    if (i === cur) return
    cur = i
    chapters.forEach((c, k) => { c.classList.toggle('is-current', k === i); c.classList.toggle('is-past', k < i) })
    buttons.forEach((b, k) => k === i ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'))
    showYear(chapters[i].querySelector('.chapter-year').textContent.trim())
    showChips(chapters[i])
    if (dots) dots.chapter = i
  }

  const layout = () => {
    on = innerWidth >= 900 && !reduce && !!dots
    sec.classList.toggle('is-stage', on)
    if (!on) { sec.style.height = ''; if (dots) dots.chapter = -1; return }
    sec.style.height = (innerHeight * (1 + n * .8)) + 'px'
    update()
  }
  const update = () => {
    const r = sec.getBoundingClientRect()
    const travel = sec.offsetHeight - innerHeight
    const p = on ? clamp(-r.top / travel) : clamp((innerHeight * .5 - r.top) / r.height)
    bar.style.setProperty('--p', p)
    scrub.style.setProperty('--p', p)
    const i = Math.min(n - 1, Math.floor(p * n))
    if (on) go(i)
    // Shader palette follows the chapter while the journey is on screen
    if (r.top < innerHeight * .6 && r.bottom > innerHeight * .4) {
      if (on) field.target = CHAPTERS[i]
      else { const x = p * (CHAPTERS.length - 1), j = Math.floor(x), f = x - j; field.target = f && CHAPTERS[j + 1] ? mixPal(CHAPTERS[j], CHAPTERS[j + 1], f) : CHAPTERS[j] }
      field.energyTarget = on ? .8 : 1.15
      field.dimTarget = on ? .6 : 1
    }
  }
  // chips drift a little with the cursor
  sec.addEventListener('pointermove', e => { chips.style.setProperty('--mx', (e.clientX / innerWidth - .5).toFixed(3)); chips.style.setProperty('--my', (e.clientY / innerHeight - .5).toFixed(3)) })
  addEventListener('scroll', update, { passive: true })
  addEventListener('resize', layout)
  addEventListener('load', layout)
  document.fonts?.ready.then(layout)
  layout()
}
journey()

/* ---------- 4. Nav ---------- */
function nav() {
  const el = document.getElementById('nav')
  let lastY = scrollY
  const onScroll = () => {
    const y = scrollY
    el.classList.toggle('is-solid', y > 40)
    el.classList.toggle('is-hidden', y > lastY && y > innerHeight * .8 && !el.contains(document.activeElement))
    lastY = y
  }
  addEventListener('scroll', onScroll, { passive: true }); onScroll()

  const links = [...el.querySelectorAll('nav a')]
  const io = new IntersectionObserver(es => es.forEach(en => {
    if (en.isIntersecting) links.forEach(a => a.classList.toggle('is-active', a.hash === '#' + en.target.id))
  }), { rootMargin: '-45% 0px -50% 0px' })
  links.forEach(a => { const s = document.querySelector(a.hash); if (s) io.observe(s) })
}
nav()

/* ---------- Reveals ---------- */
function reveals() {
  const items = document.querySelectorAll('.reveal, .tee')
  if (reduce || !('IntersectionObserver' in window)) { items.forEach(i => i.classList.add('in')); return }
  items.forEach(el => {
    const sibs = [...el.parentElement.children].filter(c => c.classList.contains('reveal'))
    const i = sibs.indexOf(el)
    if (i > 0) el.style.setProperty('--d', Math.min(i, 5) * .08 + 's')
  })
  const io = new IntersectionObserver(es => es.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target) }
  }), { threshold: .15, rootMargin: '0px 0px -8% 0px' })
  items.forEach(el => io.observe(el))
}
reveals()

/* ---------- Tilt + glare on build screenshots ---------- */
if (!reduce && matchMedia('(hover: hover)').matches) {
  document.querySelectorAll('.tilt').forEach(el => {
    const b = el.querySelector('.browser'), g = el.querySelector('.glare')
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
      el.classList.add('is-tilting')
      b.style.setProperty('--ry', (x - .5) * 10 + 'deg')
      b.style.setProperty('--rx', (.5 - y) * 8 + 'deg')
      g.style.setProperty('--gx', x * 100 + '%'); g.style.setProperty('--gy', y * 100 + '%')
    })
    el.addEventListener('pointerleave', () => {
      el.classList.remove('is-tilting'); b.style.setProperty('--rx', '0deg'); b.style.setProperty('--ry', '0deg')
    })
  })

  document.querySelectorAll('.magnetic').forEach(el => {
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect()
      el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .25}px, ${(e.clientY - r.top - r.height / 2) * .35}px)`
    })
    el.addEventListener('pointerleave', () => { el.style.transform = '' })
  })
}

/* ---------- Depth pass ---------- */
// Word-flip headings
document.querySelectorAll('.h2.flip').forEach(h => {
  const words = h.textContent.trim().split(/\s+/)
  h.setAttribute('aria-label', h.textContent.trim())
  h.innerHTML = words.map((w, i) => `<span class="w" aria-hidden="true"><span style="--wi:${i}">${w}</span></span>`).join(' ')
})

// Card tilt for journey chapters, certificates and the wide mini card
if (!reduce && matchMedia('(hover: hover)').matches) {
  document.querySelectorAll('[data-tilt]').forEach(el => {
    const g = el.querySelector('.glare')
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
      el.classList.add('is-tilting')
      el.style.setProperty('--ry', (x - .5) * 12 + 'deg'); el.style.setProperty('--rx', (.5 - y) * 10 + 'deg')
      if (g) { g.style.setProperty('--gx', x * 100 + '%'); g.style.setProperty('--gy', y * 100 + '%') }
    })
    el.addEventListener('pointerleave', () => { el.classList.remove('is-tilting'); el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg') })
  })
}

// Scroll-driven depth: AfterKey scene, LightDesk frame, feature screenshots
if (!reduce) {
  const els = [...document.querySelectorAll('.ak-scene, .ba, .feature-media .browser, .site-media .browser')]
  let ticking = false
  const update = () => {
    ticking = false
    const vh = innerHeight
    els.forEach(el => {
      const r = el.getBoundingClientRect()
      if (r.bottom < -100 || r.top > vh + 100) return
      const p = clamp((vh - r.top) / (vh * .9)) // 0 entering → 1 settled
      if (el.matches('.ak-scene, .ba')) el.style.setProperty('--sp', p.toFixed(3))
      else el.style.setProperty('--sx', ((1 - p) * 10).toFixed(2) + 'deg')
    })
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update) } }, { passive: true })
  addEventListener('resize', update); update()
}

// LightDesk before/after slider
document.querySelectorAll('.ba-frame').forEach(f => {
  const r = f.querySelector('.ba-range')
  const set = v => f.style.setProperty('--pos', v + '%')
  r.addEventListener('input', () => set(r.value))
  // a short demo sweep the first time it comes into view
  if (!reduce && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(([en]) => {
      if (!en.isIntersecting) return
      io.disconnect()
      const t0 = performance.now()
      const step = t => {
        const k = Math.min(1, (t - t0) / 2200), v = 50 + Math.sin(k * Math.PI * 2) * 30 * (1 - k)
        set(v.toFixed(1)); r.value = v
        if (k < 1 && document.activeElement !== r) requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    }, { threshold: .5 })
    io.observe(f)
  }
})

// Durations, counted the way LinkedIn does (start and end months included)
;(() => {
  const now = new Date(), cur = now.getFullYear() * 12 + now.getMonth()
  const m = s => { const [y, mo] = s.split('-').map(Number); return y * 12 + mo - 1 }
  document.querySelectorAll('[data-dur-from]').forEach(el => {
    const to = el.dataset.durTo ? m(el.dataset.durTo) : cur
    const n = to - m(el.dataset.durFrom) + 1, y = Math.floor(n / 12), mo = n % 12
    el.textContent = [y && `${y} yr${y > 1 ? 's' : ''}`, mo && `${mo} mo${mo > 1 ? 's' : ''}`].filter(Boolean).join(' ')
  })
})()

// Isometric career staircase
;(() => {
  const g = document.querySelector('.st-blocks'); if (!g) return
  const s = 52, cx = 60, cy = 335, D = 1.1
  const pt = (x, y, z) => [cx + (x - y) * .866 * s, cy + (x + y) * .5 * s - z * s].map(v => v.toFixed(1)).join(',')
  const steps = [
    { h: 0.9, year: '2016', label: 'Art Director', c: ['#ff8fb1', '#d42d66', '#8e1d45'] },
    { h: 1.8, year: '2017', label: 'UX Designer', c: ['#8fc6ff', '#2f8fe0', '#1a5a9a'] },
    { h: 2.7, year: '2019', label: 'Senior UX Designer', c: ['#7fd8f0', '#2aa6c8', '#16677d'] },
    { h: 3.6, year: '2022', label: 'UX Manager', c: ['#7ff0c8', '#1fa57e', '#0f6a50'] },
    { h: 4.7, year: '2026', label: 'AI-enabled builder', c: ['#fff4a0', '#f5e14a', '#b39f1c'], now: true },
  ]
  const ns = 'http://www.w3.org/2000/svg'
  let out = ''
  steps.forEach((b, i) => {
    const x0 = i, x1 = i + 1, z = b.h
    const top = [pt(x0, 0, z), pt(x1, 0, z), pt(x1, D, z), pt(x0, D, z)]
    const left = [pt(x0, D, 0), pt(x1, D, 0), pt(x1, D, z), pt(x0, D, z)]
    const right = [pt(x1, 0, 0), pt(x1, D, 0), pt(x1, D, z), pt(x1, 0, z)]
    const [tx, ty] = pt(x1, 0, z).split(',').map(Number)
    const lx = 340, ly = [410, 330, 250, 170, 90][i]
    out += `<g class="st-block${b.now ? ' st-now' : ''}" style="--b:${i}">
      <polygon points="${left.join(' ')}" fill="${b.c[1]}"/>
      <polygon points="${right.join(' ')}" fill="${b.c[2]}"/>
      <polygon points="${top.join(' ')}" fill="${b.c[0]}"/>
      ${b.now ? `<g class="st-flag"><line x1="${tx - 28}" y1="${ty + 6}" x2="${tx - 28}" y2="${ty - 52}" stroke="#f4f7fb" stroke-width="3" stroke-linecap="round"/><path d="M${tx - 27} ${ty - 52}h30l-8 10 8 10h-30z" fill="#f5e14a"/></g>` : ''}
      <line x1="${tx + 6}" y1="${ty}" x2="${lx - 10}" y2="${ly}" stroke="rgba(244,247,251,.3)" stroke-width="1.5" stroke-dasharray="3 4"/>
      <text class="st-year" x="${lx}" y="${ly - 16}">${b.year}</text>
      <text class="st-label" x="${lx}" y="${ly + 10}">${b.label}</text>
    </g>`
  })
  g.innerHTML = out
})()

// Unplugged: the long way. The car eases toward the scroll position along the road.
;(() => {
  const sec = document.getElementById('unplugged'), path = document.getElementById('lwPath')
  if (!sec || !path || reduce) return
  const mq = matchMedia('(min-width: 1000px)')
  const map = document.getElementById('lwMap'), car = document.getElementById('lwCar'), done = document.getElementById('lwDone')
  const stops = [...sec.querySelectorAll('.lw-stop')], L = path.getTotalLength()
  done.style.strokeDasharray = L
  let target = 0, cur = 0, raf = 0
  const progress = () => { const r = sec.getBoundingClientRect(); return clamp(-r.top / (r.height - innerHeight)) }
  const draw = () => {
    cur += (target - cur) * .12
    if (Math.abs(target - cur) < .0005) cur = target
    const d = L * cur, pt = path.getPointAtLength(d)
    const a = path.getPointAtLength(Math.max(0, d - 6)), b = path.getPointAtLength(Math.min(L, d + 6))
    const w = map.clientWidth / 1200, h = map.clientHeight / 560
    const ang = Math.atan2((b.y - a.y) * h, (b.x - a.x) * w) * 180 / Math.PI
    car.style.transform = `translate(${pt.x * w}px, ${pt.y * h}px) rotate(${ang}deg) scaleX(-1)`
    done.style.strokeDashoffset = L * (1 - cur)
    stops.forEach(s => s.classList.toggle('on', cur >= +s.dataset.at - .03))
    raf = cur !== target ? requestAnimationFrame(draw) : 0
  }
  // place each stop on the road and float its card where there is room
  const place = () => {
    const w = map.clientWidth / 1200, h = map.clientHeight / 560
    // free room around the map inside the pinned stage, so cards can sit above/below it
    const mr = map.getBoundingClientRect(), head = sec.querySelector('.lw-head').getBoundingClientRect(), stage = sec.querySelector('.lw-stage').getBoundingClientRect()
    const roomTop = Math.max(0, mr.top - head.bottom - 8), roomBot = Math.max(0, stage.bottom - mr.bottom - 8)
    stops.forEach(s => {
      const pt = path.getPointAtLength(L * +s.dataset.at), x = pt.x * w, y = pt.y * h
      s.style.left = x + 'px'; s.style.top = y + 'px'
      const card = s.querySelector('.lw-card'), ch = card.offsetHeight + 98, i = stops.indexOf(s)
      let up = i % 2 === 0
      if (up && y - ch < -roomTop) up = false
      else if (!up && y + ch > map.clientHeight + roomBot) up = true
      s.classList.toggle('up', up); s.classList.toggle('down', !up)
      const cw = card.offsetWidth, half = cw / 2, pad = 8
      const shift = Math.min(0, map.clientWidth - pad - (x + half)) + Math.max(0, pad - (x - half))
      s.style.setProperty('--shift', shift + 'px')
    })
  }
  const kick = () => { target = progress(); if (!raf) raf = requestAnimationFrame(draw) }
  const setup = () => { sec.classList.toggle('is-road', mq.matches); if (mq.matches) { place(); kick() } }
  addEventListener('scroll', () => { if (mq.matches) kick() }, { passive: true })
  addEventListener('resize', () => { if (mq.matches) { place(); cur = target = progress(); draw() } })
  document.fonts && document.fonts.ready.then(() => mq.matches && place())
  mq.addEventListener('change', setup); setup()
})()

// Text load animation for copy that has no reveal of its own
;(() => {
  if (reduce || !('IntersectionObserver' in window)) return
  const skip = '.hero, .journey, .longway, .tee, .cert-deck, .ak-stage, .ba-stage, .reveal, .rv, nav, footer'
  const els = [...document.querySelectorAll('main section :is(p, h3, h4, dt, dd, li.exp-role, .facts > div, .tool-chips li)')]
    .filter(el => !el.closest(skip) && !el.classList.contains('reveal'))
  const seen = new Map()
  els.forEach(el => {
    const parent = el.parentElement, n = seen.get(parent) || 0
    seen.set(parent, n + 1)
    el.style.setProperty('--rd', Math.min(n, 6) * .06 + 's'); el.classList.add('rv')
  })
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } }), { rootMargin: '0px 0px -6% 0px' })
  els.forEach(el => io.observe(el))
})()

/* ---------- 3D experimental pass: small touches learned from the reference sites ---------- */
// Hero shapes drift with the cursor and scroll (depth via --z)
;(() => {
  const shapes = document.querySelector('.shapes'); if (!shapes || reduce) return
  addEventListener('pointermove', e => { shapes.style.setProperty('--mx', (e.clientX / innerWidth - .5).toFixed(3)); shapes.style.setProperty('--my', (e.clientY / innerHeight - .5).toFixed(3)) }, { passive: true })
  addEventListener('scroll', () => shapes.style.setProperty('--sy', Math.min(scrollY / innerHeight, 1.5).toFixed(3)), { passive: true })
})()

// Process: the signal line follows scroll progress through the section
;(() => {
  const steps = document.querySelector('.steps'); if (!steps) return
  if (reduce) { steps.style.setProperty('--lp', 1); return }
  const up = () => { const r = steps.getBoundingClientRect(); steps.style.setProperty('--lp', clamp((innerHeight * .9 - r.top) / (innerHeight * .6)).toFixed(3)) }
  addEventListener('scroll', up, { passive: true }); up()
})()

// Pixel dissolve edges on the light section: squares thin out away from the edge
;(() => {
  const sec = document.querySelector('.process'); if (!sec) return
  const build = () => {
    sec.querySelectorAll('.pix-edge').forEach(e => e.remove())
    const W = sec.clientWidth, c = innerWidth < 700 ? 16 : 24, cols = Math.ceil(W / c), rows = 3
    const odds = [.12, .4, .78]
    ;['top', 'bot'].forEach((side, s) => {
      let rects = ''
      for (let r = 0; r < rows; r++) for (let x = 0; x < cols; x++) {
        const h = Math.sin(x * 12.9898 + r * 78.233 + s * 4.1) * 43758.5453
        if (h - Math.floor(h) < odds[r]) rects += `<rect x="${x * c}" y="${r * c}" width="${c}" height="${c}"/>`
      }
      sec.insertAdjacentHTML('beforeend', `<svg class="pix-edge ${side}" aria-hidden="true" viewBox="0 0 ${cols * c} ${rows * c}" preserveAspectRatio="xMinYMax slice" style="height:${rows * c}px">${rects}</svg>`)
    })
  }
  build(); let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(build, 200) })
})()

// About: halftone portrait that assembles from scattered dots, then resolves into the photo
;(() => {
  const fig = document.querySelector('.about-photo'), img = fig?.querySelector('img')
  if (!fig || reduce) return
  const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true'); fig.appendChild(cv)
  const x = cv.getContext('2d')
  let dots = [], W = 0, H = 0, start = 0, hover = null, running = false
  const prep = () => {
    const r = fig.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2)
    W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0)
    const cell = Math.max(6, Math.round(W / 64)), gw = Math.ceil(W / cell), gh = Math.ceil(H / cell)
    const s = document.createElement('canvas'); s.width = gw; s.height = gh
    const sx = s.getContext('2d'); sx.drawImage(img, 0, 0, gw, gh)
    const d = sx.getImageData(0, 0, gw, gh).data
    dots = []
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const k = (j * gw + i) * 4, l = (d[k] * .3 + d[k + 1] * .59 + d[k + 2] * .11) / 255
      if (l > .8) continue
      const a = Math.random() * 6.283, far = 120 + Math.random() * 260
      dots.push({ x: (i + .5) * cell, y: (j + .5) * cell, r: cell * .56 * Math.sqrt(1 - l), l, ox: Math.cos(a) * far, oy: Math.sin(a) * far, d: Math.random() * .5 })
    }
  }
  const draw = now => {
    const t = (now - start) / 1000
    x.clearRect(0, 0, W, H)
    for (const p of dots) {
      let m = clamp((t - p.d) / 1.3); m = 1 - Math.pow(1 - m, 3)
      let px = p.x + p.ox * (1 - m), py = p.y + p.oy * (1 - m), r = p.r
      if (hover) { const dx = px - hover.x, dy = py - hover.y, dd = Math.hypot(dx, dy); if (dd < 90) { const f = (1 - dd / 90) ** 2; px += dx / (dd || 1) * f * 18; py += dy / (dd || 1) * f * 18; r *= 1 + f * .6 } }
      x.fillStyle = p.l < .36 ? '#06080f' : p.l < .6 ? '#1fa57e' : '#9fb0c2'
      x.globalAlpha = m
      x.beginPath(); x.arc(px, py, r, 0, 6.283); x.fill()
    }
    x.globalAlpha = 1
    if (t > 2.4 && !fig.classList.contains('resolved')) fig.classList.add('resolved')
    if (t < 2.4 || hover) requestAnimationFrame(draw); else running = false
  }
  const run = () => { if (!running) { running = true; requestAnimationFrame(draw) } }
  const go = () => { prep(); start = performance.now(); run() }
  const io = new IntersectionObserver(es => { if (es[0].isIntersecting) { io.disconnect(); img.complete ? go() : img.addEventListener('load', go, { once: true }) } }, { threshold: .3 })
  io.observe(fig)
  fig.addEventListener('pointermove', e => { if (!fig.classList.contains('resolved')) return; const r = fig.getBoundingClientRect(); hover = { x: e.clientX - r.left, y: e.clientY - r.top }; run() })
  fig.addEventListener('pointerleave', () => { hover = null })
  addEventListener('resize', () => { if (dots.length) { prep(); run() } })
})()

// Contact: Adil's local time beside the location
;(() => {
  const el = document.querySelector('.local-time'); if (!el) return
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
  const tick = () => { el.textContent = fmt.format(new Date()) + ' IST'; el.dateTime = new Date().toISOString() }
  el.hidden = false; tick(); setInterval(tick, 30000)
})()

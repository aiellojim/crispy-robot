// 首頁地球（2026-12-22 重做）。React.lazy 載入，three.js 不進主程式包。
//   - 地表：陸地點陣（landDots.js）算成連續高度場 → 陸地微微隆起、海面是一圈圈品牌橘等深線，跟背景地形同一種語言。
//   - 光：依現在時間算太陽位置，亮面是白天、暗面是晚上。
//   - 柱子：一節 = 一個專案，顏色是該專案的健康度，所以高度 = 專案數，不是裝飾。
//   - 標籤是 HTML（清楚、可用鍵盤點），每次重畫時投影到對應位置；背面或互相重疊的會隱藏，重要的優先。
//   - 只有在轉動、換主題、改資料時才重畫；平常靜止不佔 GPU。滾輪不縮放，不會擋到頁面捲動。
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LAND } from "./landDots.js";
import { COUNTRY_COORDS } from "./countryCoords.js";
import { subsolar } from "./regionTime.js";

const DOT = { red: "#E5484D", yellow: "#F5A524", green: "#30A46C" };
const PAL = {
  light: { sea: "#FFFFFF", land: "#DAD5CD", line: "#E8621A", night: "#B4B9C9", nightMix: 0.5, rim: "#E8621A", rimA: 0.35 },
  dark: { sea: "#262733", land: "#4A4B5E", line: "#F07A35", night: "#0C0C12", nightMix: 0.52, rim: "#FF8A4A", rimA: 0.75 },
};
const HOME = [18, 122]; // 預設看向東亞
const v3 = (lat, lon, r = 1) => {
  const a = (lat * Math.PI) / 180, b = (lon * Math.PI) / 180;
  return new THREE.Vector3(r * Math.cos(a) * Math.cos(b), r * Math.sin(a), -r * Math.cos(a) * Math.sin(b));
};

// 陸地遮罩 → 兩張模糊程度不同的高度場（R：海岸線；G：離岸距離，用來畫等深線）
const TILT = 24; // 鏡頭刻意低於目標緯度，柱子才會斜斜立著、看得出高度
const TW = 1024, TH = 512;
function blur(src, rad) {
  let a = src, b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < TH; y++) { // 高緯度的經線比較密，水平半徑要放大才不會變形
      const r = Math.min(TW / 4, Math.round(rad / Math.max(0.12, Math.cos((((y + 0.5) / TH) - 0.5) * Math.PI)))), n = 2 * r + 1, o = y * TW;
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[o + ((i + TW) % TW)];
      for (let x = 0; x < TW; x++) { b[o + x] = s / n; s += a[o + ((x + r + 1) % TW)] - a[o + ((x - r + TW) % TW)]; }
    }
    const c = new Float32Array(src.length), n = 2 * rad + 1, cl = (y) => Math.max(0, Math.min(TH - 1, y));
    for (let x = 0; x < TW; x++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) s += b[cl(i) * TW + x];
      for (let y = 0; y < TH; y++) { c[y * TW + x] = s / n; s += b[cl(y + rad + 1) * TW + x] - b[cl(y - rad) * TW + x]; }
    }
    a = c;
  }
  return a;
}
let fieldCache = null;
function landField() {
  if (fieldCache) return fieldCache;
  const rows = LAND.split(";").map((row) => {
    const [lat, n, first, runs] = row.split(",");
    const cells = new Uint8Array(+n);
    let on = first === "1", i = 0;
    runs.split(".").forEach((k) => { if (on) cells.fill(1, i, i + +k); i += +k; on = !on; });
    return { lat: +lat, cells };
  }).sort((a, b) => a.lat - b.lat);
  const mask = new Float32Array(TW * TH);
  for (let y = 0; y < TH; y++) {
    const lat = ((y + 0.5) / TH) * 180 - 90;
    let best = rows[0];
    for (const r of rows) if (Math.abs(r.lat - lat) < Math.abs(best.lat - lat)) best = r;
    const inside = Math.abs(best.lat - lat) < 1.2;
    for (let x = 0; x < TW; x++) mask[y * TW + x] = inside ? best.cells[Math.floor((x / TW) * best.cells.length)] : lat < -68 ? 1 : 0;
  }
  const near = blur(mask, 2), far = blur(mask, 13), out = new Uint16Array(TW * TH * 4);
  for (let i = 0; i < near.length; i++) {
    out[i * 4] = THREE.DataUtils.toHalfFloat(near[i]); out[i * 4 + 1] = THREE.DataUtils.toHalfFloat(far[i]);
    out[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  fieldCache = out;
  return out;
}

const VERT = `uniform sampler2D f; varying vec2 u; varying vec3 n; varying vec3 vp;
  void main(){ u=uv; n=normalize(position); float h=smoothstep(.35,.7,texture2D(f,uv).r);
    vec4 p=modelViewMatrix*vec4(position*(1.+.012*h),1.); vp=p.xyz; gl_Position=projectionMatrix*p; }`;
const FRAG = `uniform sampler2D f; uniform vec3 sun,sea,land,line,night,rim; uniform float nightMix,rimA;
  varying vec2 u; varying vec3 n; varying vec3 vp;
  void main(){
    vec2 t=texture2D(f,u).rg; float aa=max(fwidth(t.r),.0001);
    float isLand=smoothstep(.5-aa,.5+aa,t.r);
    float coast=1.-smoothstep(.8,1.7,abs(t.r-.5)/aa);
    float v=t.g*13., w=max(fwidth(v),.0001);
    float iso=(1.-smoothstep(.35,1.25,abs(fract(v-.5)-.5)/w))*smoothstep(.012,.10,t.g)*(1.-isLand)*(1.-smoothstep(.35,.8,w));
    // 用高度場的梯度做浮雕光影
    float dx=texture2D(f,u+vec2(1.5/1024.,0.)).r-texture2D(f,u-vec2(1.5/1024.,0.)).r;
    float dy=texture2D(f,u+vec2(0.,1.5/512.)).r-texture2D(f,u-vec2(0.,1.5/512.)).r;
    vec3 N=normalize(n), V=normalize(-vp), Nv=normalize(normalMatrix_*N);
    float emb=clamp((dx-dy)*.55,-.22,.22);
    vec3 c=mix(sea,land,isLand);
    c=mix(c,line,iso*.42); c=mix(c,line,coast*.75);
    float key=dot(Nv,normalize(vec3(-.45,.6,.75)));      // 固定的主光：保證任何時間都有球體的立體感
    c*=mix(.80,1.05,smoothstep(-.1,.95,key)); c-=emb*.35*isLand+emb*.12*(1.-isLand);
    float day=smoothstep(-.10,.16,dot(N,sun));
    c=mix(mix(c,night,nightMix),c,day);
    float fr=pow(1.-max(dot(Nv,V),0.),3.2);
    c=mix(c,rim,fr*rimA);
    gl_FragColor=vec4(c,1.); }`.replace("normalMatrix_", "mat3(viewM)").replace("uniform float nightMix", "uniform mat4 viewM; uniform float nightMix");

export default function GlobeStage({ regions, dark, active, hovered, onRegion, onHover, onLeave, reduced }) {
  const boxRef = useRef(null), api = useRef(null), cb = useRef({});
  useEffect(() => { cb.current = { onRegion, onHover, onLeave }; });
  const init = useRef({ dark, reduced });
  init.current = { dark, reduced }; // eslint-disable-line react-hooks/refs

  useEffect(() => {
    const box = boxRef.current;
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return undefined; }
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const cv = renderer.domElement;
    Object.assign(cv.style, { position: "absolute", inset: "0", width: "100%", height: "100%", cursor: "grab", touchAction: "pan-y" });
    box.prepend(cv);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    const col = (h) => new THREE.Color().setStyle(h || "#000", THREE.LinearSRGBColorSpace); // 不轉色域，畫面顏色＝色碼
    const tex = new THREE.DataTexture(landField(), TW, TH, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.wrapS = THREE.RepeatWrapping; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
    const U = { f: { value: tex }, sun: { value: new THREE.Vector3() }, viewM: { value: new THREE.Matrix4() }, sea: { value: col(0) }, land: { value: col(0) }, line: { value: col(0) }, night: { value: col(0) }, rim: { value: col(0) }, nightMix: { value: 0 }, rimA: { value: 0 } };
    const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG }));
    scene.add(globe);
    // 球後面一圈柔和的大氣光
    const haloMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: col("#E8621A") }, a: { value: 0.2 } },
      vertexShader: "varying vec2 q; void main(){ q=position.xy; gl_Position=projectionMatrix*(modelViewMatrix*vec4(0.,0.,0.,1.)+vec4(position.xy,0.,0.)); }",
      fragmentShader: "varying vec2 q; uniform vec3 c; uniform float a; void main(){ float r=length(q); float g=smoothstep(1.24,1.0,r); gl_FragColor=vec4(c,g*g*a*(.55+.45*smoothstep(-1.,1.,(q.y-q.x)*.7))); }" });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), haloMat); halo.renderOrder = -1; scene.add(halo);
    const pillars = new THREE.Group(); scene.add(pillars);

    const ctl = new OrbitControls(cam, cv);
    ctl.enablePan = false; ctl.enableZoom = false; ctl.enableDamping = true; ctl.dampingFactor = 0.09; ctl.rotateSpeed = 0.55;
    ctl.minPolarAngle = 0.5; ctl.maxPolarAngle = 2.5;

    let marks = [], raf = 0, fly = null, on = true, W = 1, H = 1;
    const kick = () => { if (!raf && on) raf = requestAnimationFrame(frame); };
    const p = new THREE.Vector3(), d = new THREE.Vector3();
    const place = () => {
      const taken = [];
      d.copy(cam.position).normalize();
      for (const m of marks) {
        p.copy(m.top).project(cam);
        const x = ((p.x + 1) * W) / 2, y = ((1 - p.y) * H) / 2, face = m.dir.dot(d) > 0.3;
        // 依序試：右、左、右上、右下，挑第一個不撞到的位置
        const w = m.w, h = 24, opt = [[x + 11, y - 12], [x - 11 - w, y - 12], [x + 8, y - 36], [x + 8, y + 12], [x - 8 - w, y + 12], [x - 8 - w, y - 36]];
        const hit = (o) => o[0] < 2 || o[0] + w > W - 2 || taken.some((t) => o[0] < t[2] + 3 && o[0] + w + 3 > t[0] && o[1] < t[3] + 2 && o[1] + h + 2 > t[1]);
        const o = face && opt.find((q) => !hit(q));
        m.el.style.visibility = o ? "visible" : "hidden";
        if (o) { m.el.style.transform = `translate(${o[0].toFixed(1)}px,${o[1].toFixed(1)}px)`; taken.push([o[0], o[1], o[0] + w, o[1] + h]); taken.push([x - 6, y - 6, x + 6, y + 6]); }
        if (m.pulse) { m.pulse.style.visibility = face ? "visible" : "hidden"; m.pulse.style.transform = `translate(${x}px,${y}px)`; }
      }
    };
    function frame(t) {
      raf = 0;
      let more = false;
      if (fly) {
        const k = Math.min(1, (t - (fly.t0 ??= t)) / fly.ms), e = 1 - (1 - k) ** 3;
        const s = new THREE.Spherical(cam.position.length(), fly.a.phi + (fly.b.phi - fly.a.phi) * e, fly.a.theta + (fly.b.theta - fly.a.theta) * e);
        cam.position.setFromSpherical(s); cam.lookAt(0, 0, 0);
        if (k < 1) more = true; else fly = null;
      }
      if (ctl.update()) more = true;
      cam.updateMatrixWorld();
      U.viewM.value.copy(cam.matrixWorldInverse);
      renderer.render(scene, cam); place();
      if (more) kick();
    }
    ctl.addEventListener("start", () => { fly = null; cv.style.cursor = "grabbing"; kick(); });
    ctl.addEventListener("end", () => { cv.style.cursor = "grab"; kick(); });
    ctl.addEventListener("change", kick);
    const flyTo = (lat, lon, ms = 700) => {
      const b = new THREE.Spherical().setFromVector3(v3(Math.max(-35, Math.min(45, lat - TILT)), lon - 8)), a = new THREE.Spherical().setFromVector3(cam.position);
      while (b.theta - a.theta > Math.PI) b.theta -= 2 * Math.PI;
      while (b.theta - a.theta < -Math.PI) b.theta += 2 * Math.PI;
      fly = { a, b, ms: init.current.reduced ? 1 : ms }; kick();
    };
    const setSun = () => { const s = subsolar(); U.sun.value.copy(v3(s.lat, s.lon)); kick(); };
    const theme = (isDark) => {
      const c = PAL[isDark ? "dark" : "light"];
      ["sea", "land", "line", "night", "rim"].forEach((k) => U[k].value.copy(col(c[k])));
      U.nightMix.value = c.nightMix; U.rimA.value = c.rimA; haloMat.uniforms.a.value = isDark ? 0.5 : 0.3; kick();
    };
    const clear = () => { pillars.children.forEach((o) => { o.geometry.dispose(); o.material.dispose(); }); pillars.clear(); marks.forEach((m) => { m.el.remove(); m.pulse?.remove(); }); marks = []; };
    const setRegions = (list) => {
      clear();
      const rank = { red: 2, yellow: 1, green: 0 };
      const plotted = list.filter((r) => COUNTRY_COORDS[r.region]).sort((a, b) => rank[b.level] - rank[a.level] || b.count - a.count);
      const max = Math.max(1, ...plotted.map((r) => r.count)), seg = Math.min(0.075, 0.42 / max); // 最高的柱子不超過 0.42 個地球半徑
      plotted.forEach((r) => {
        const dir = v3(...COUNTRY_COORDS[r.region]).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        let y = 1.008;
        [["green", r.green], ["yellow", r.yellow], ["red", r.red]].forEach(([lv, n]) => {
          for (let i = 0; i < n; i++) {
            const o = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, seg * 0.84, 20), new THREE.MeshBasicMaterial({ color: col(DOT[lv]) }));
            o.position.copy(dir).multiplyScalar(y + seg / 2); o.quaternion.copy(q); pillars.add(o); y += seg;
          }
        });
        const el = document.createElement("button");
        el.type = "button"; el.className = "hv3-tag"; el.dataset.region = r.region;
        el.append(r.region); const b = document.createElement("b"); b.textContent = r.count; el.append(b);
        el.onclick = () => cb.current.onRegion?.(r.region);
        el.onmouseenter = el.onfocus = () => cb.current.onHover?.(r.region);
        el.onmouseleave = el.onblur = () => cb.current.onLeave?.(r.region);
        box.append(el);
        const m = { dir, top: dir.clone().multiplyScalar(y), el, w: el.offsetWidth };
        if (r.red) { m.pulse = document.createElement("i"); m.pulse.className = "hv3-pulse"; box.append(m.pulse); }
        marks.push(m);
      });
      kick();
    };
    const size = () => {
      W = box.clientWidth || 300; H = box.clientHeight || 300;
      renderer.setSize(W, H, false);
      cam.aspect = W / H; cam.updateProjectionMatrix();
      const half = (cam.fov * Math.PI) / 360, fit = Math.min(half, Math.atan(Math.tan(half) * cam.aspect));
      cam.position.setLength(1.25 / Math.sin(fit)); kick();
    };
    cam.position.copy(v3(HOME[0] - TILT, init.current.reduced ? HOME[1] - 8 : 40, 5)); size();
    theme(init.current.dark); setSun();
    const ro = new ResizeObserver(size); ro.observe(box);
    const io = new IntersectionObserver((e) => { on = e[e.length - 1].isIntersecting; if (on) kick(); }); io.observe(box);
    const timer = setInterval(setSun, 60000);
    document.fonts?.ready.then(() => { marks.forEach((m) => { m.w = m.el.offsetWidth; }); kick(); });
    api.current = { theme, setRegions, flyTo, marks: () => marks };
    if (!init.current.reduced) flyTo(...HOME, 1500);
    return () => {
      on = false; cancelAnimationFrame(raf); clearInterval(timer); ro.disconnect(); io.disconnect(); clear(); ctl.dispose();
      globe.geometry.dispose(); globe.material.dispose(); halo.geometry.dispose(); haloMat.dispose(); tex.dispose(); renderer.dispose(); cv.remove(); api.current = null;
    };
  }, []);

  useEffect(() => { api.current?.theme(dark); }, [dark]);
  useEffect(() => { api.current?.setRegions(regions); }, [regions]);
  useEffect(() => {
    api.current?.marks().forEach((m) => { m.el.dataset.on = m.el.dataset.region === active; m.el.dataset.hot = m.el.dataset.region === hovered; });
  }, [active, hovered, regions]);
  useEffect(() => { const c = COUNTRY_COORDS[active]; if (c) api.current?.flyTo(...c); }, [active]);

  return <div ref={boxRef} style={{ position: "absolute", inset: 0, overflow: "hidden" }} role="group" aria-label="專案地區分布，選擇標籤可篩選該地區"/>;
}

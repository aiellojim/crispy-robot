// 產生首頁背景 public/canvas/terrain-{light,dark}.webp（2026-12-22）。
// 真的 3D 地形（three.js 位移網格＋等高線 shader＋遮擋），算一次輸出成靜態圖，執行時不佔 GPU。
// 用法：npm run dev → 開 /dev/terrain-render.html?theme=light（或 dark）→ 右鍵另存畫布，轉成 webp 放進 public/canvas/。
// 調整：CONTOURS = 等高線密度；ridge() = 山的位置與高度（左右兩側高、中間低 = 內容區留白）。
import * as THREE from "three";
THREE.ColorManagement.enabled = false; // 直接用 sRGB 混色，線條才是品牌橘，不會偏粉
const dark = new URLSearchParams(location.search).get("theme") === "dark";
const W = 2560, H = 1600, CONTOURS = 25;
const BG = dark ? "#17171E" : "#F6F5F3";

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi;
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10), a = f(u), b = f(v);
  return (hash(xi, yi) * (1 - a) + hash(xi + 1, yi) * a) * (1 - b) + (hash(xi, yi + 1) * (1 - a) + hash(xi + 1, yi + 1) * a) * b;
};
const fbm = (x, y) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < 4; i++) { s += a * noise(x * f + i * 17.3, y * f - i * 9.1); a *= 0.42; f *= 2.05; } return s; };
const bump = (x, z, cx, cz, rx, rz) => Math.exp(-(((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2));
const ridge = (x, z) => 0.10
  + 1.35 * bump(x, z, 6.9, 0.2, 2.4, 3.1) + 0.95 * bump(x, z, 4.0, -3.6, 2.8, 1.5)
  + 1.15 * bump(x, z, -7.4, 1.6, 2.2, 2.8) + 0.7 * bump(x, z, -6.0, -3.8, 2.4, 1.5) + 0.45 * bump(x, z, 1.5, 4.8, 3.5, 1.2);

const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.outputColorSpace = THREE.LinearSRGBColorSpace; r.setPixelRatio(1); r.setSize(W, H); document.body.appendChild(r.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(BG);
const cam = new THREE.PerspectiveCamera(34, W / H, 0.1, 60);
cam.position.set(0, 11.2, 8.6); cam.lookAt(0, 0, 0.1);
const g = new THREE.PlaneGeometry(26, 18, 1100, 760); g.rotateX(-Math.PI / 2);
const p = g.attributes.position;
for (let i = 0; i < p.count; i++) {
  const x = p.getX(i), z = p.getZ(i);
  p.setY(i, ridge(x, z) * (0.25 + 2.5 * fbm(x * 0.36 + 3.1, z * 0.36 + 7.7)));
}
g.computeVertexNormals();
const m = new THREE.ShaderMaterial({
  uniforms: { bg: { value: new THREE.Color(BG) }, line: { value: new THREE.Color("#E8621A") }, n: { value: CONTOURS }, dark: { value: dark ? 1 : 0 } },
  vertexShader: `varying float h; varying vec3 nn; void main(){ h=position.y; nn=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying float h; varying vec3 nn; uniform vec3 bg,line; uniform float n,dark;
    float iso(float v,float w){ float f=abs(fract(v-.5)-.5)/fwidth(v); return 1.-smoothstep(w-.6,w+.6,f); }
    void main(){
      float v=h*n, amp=smoothstep(.12,1.1,h);
      float minor=iso(v,.75), major=iso(v/5.,1.25);
      float lit=dot(normalize(nn),normalize(vec3(-.55,.75,-.35)));
      float relief=(lit-.75)*amp;                       // 受光面／背光面的明暗，讓起伏看得出來
      vec3 c=bg+relief*(dark>.5?vec3(.075,.075,.095):vec3(.13,.14,.155));
      float a=max(minor*mix(.10,.34,amp),major*mix(.18,.66,amp))*smoothstep(.05,.2,h);
      c=mix(c,line,a*(dark>.5?.62:.56));
      gl_FragColor=vec4(c,1.);
    }`,
});
scene.add(new THREE.Mesh(g, m));
r.render(scene, cam);
document.title = "done";

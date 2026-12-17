// 首頁右側的小地球（程式版，Jim 2026-12-17 定案）。只在新版首頁、桌機寬度、沒開「減少動態效果」時載入，
// 由 HomePageV2 用 React.lazy 動態 import，所以 three.js 不會進主程式包。
// 每個地區一根標記：高度／顏色看該地區最差的健康度，紅燈多一圈脈動；點標記 → onRegion(地區) 讓首頁套用地區篩選。
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LAND } from "./landDots.js";
import { COUNTRY_COORDS } from "./countryCoords.js";

const LEVEL_COLOR = { red: "#E5484D", yellow: "#F5A524", green: "#30A46C" };

const v3 = (lat, lon, r) => {
  const a = (lat * Math.PI) / 180, b = (lon * Math.PI) / 180;
  return new THREE.Vector3(r * Math.cos(a) * Math.cos(b), r * Math.sin(a), -r * Math.cos(a) * Math.sin(b));
};

function canvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), c);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const dotTex = () => canvasTexture(32, 32, (g) => { g.fillStyle = "#fff"; g.beginPath(); g.arc(16, 16, 14, 0, 7); g.fill(); });
const glowTex = (hex) => canvasTexture(256, 256, (g) => {
  const gr = g.createRadialGradient(128, 128, 60, 128, 128, 128);
  gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.42, hex + "44"); gr.addColorStop(1, hex + "00");
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
});
function textSprite(txt, color) {
  const font = '600 56px "Noto Sans TC", sans-serif';
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = font;
  const w = Math.ceil(probe.measureText(txt).width) + 40;
  const tex = canvasTexture(w, 84, (g) => { g.font = font; g.fillStyle = color; g.textBaseline = "middle"; g.fillText(txt, 20, 44); });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set((w / 84) * 0.3, 0.3, 1);
  return s;
}

export default function ProjectGlobe({ regions, dark, onRegion, height = 220 }) {
  const boxRef = useRef(null);
  const onRegionRef = useRef(onRegion);
  useEffect(() => { onRegionRef.current = onRegion; }, [onRegion]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return undefined; // 沒有 WebGL：父層已經有 2D 清單，不另外處理
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    box.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.cursor = "grab";

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    const plotted = regions.filter((r) => COUNTRY_COORDS[r.region]);
    const focus = plotted[0] ? COUNTRY_COORDS[plotted[0].region] : [18, 124];
    cam.position.copy(v3(focus[0], focus[1], 3.2));
    scene.add(cam);

    const ctl = new OrbitControls(cam, renderer.domElement);
    ctl.enablePan = false; ctl.enableZoom = true; ctl.minDistance = 2.2; ctl.maxDistance = 4.2;
    ctl.enableDamping = true; ctl.dampingFactor = 0.08;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    ctl.autoRotate = !reduced; ctl.autoRotateSpeed = 0.5;
    ctl.addEventListener("start", () => { ctl.autoRotate = false; });

    const disposables = [];
    const track = (o) => { disposables.push(o); return o; };

    const base = new THREE.Mesh(track(new THREE.SphereGeometry(1, 64, 48)), track(new THREE.MeshBasicMaterial({ color: dark ? "#262632" : "#F1EFEC" })));
    scene.add(base);
    const pts = [];
    LAND.split(";").forEach((row) => {
      const [lat, n, first, runs] = row.split(",");
      let on = first === "1", i = 0;
      runs.split(".").forEach((k) => {
        k = +k;
        if (on) for (let j = 0; j < k; j++) { const v = v3(+lat, -180 + ((i + j + 0.5) * 360) / +n, 1.004); pts.push(v.x, v.y, v.z); }
        i += k; on = !on;
      });
    });
    const dg = track(new THREE.BufferGeometry());
    dg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const dmap = track(dotTex());
    scene.add(new THREE.Points(dg, track(new THREE.PointsMaterial({ size: 0.017, map: dmap, alphaTest: 0.5, color: dark ? "#6A6A80" : "#B3ADA4" }))));
    const halo = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: track(glowTex("#E8621A")), transparent: true, depthWrite: false })));
    halo.scale.set(2.9, 2.9, 1);
    scene.add(halo);

    const hits = [], rings = [], labels = [];
    plotted.forEach((r) => {
      const [lat, lon] = COUNTRY_COORDS[r.region];
      const dir = v3(lat, lon, 1).normalize();
      const color = new THREE.Color(LEVEL_COLOR[r.level] || LEVEL_COLOR.green);
      const ht = r.level === "red" ? 0.17 : r.level === "yellow" ? 0.13 : 0.1;
      const mat = track(new THREE.MeshBasicMaterial({ color }));
      const sp = new THREE.Mesh(track(new THREE.CylinderGeometry(0.006, 0.006, ht, 6)), mat);
      sp.position.copy(dir.clone().multiplyScalar(1 + ht / 2));
      sp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const hd = new THREE.Mesh(track(new THREE.SphereGeometry(0.026 + Math.min(r.count, 10) * 0.002, 16, 12)), mat);
      hd.position.copy(dir.clone().multiplyScalar(1 + ht));
      const hit = new THREE.Mesh(track(new THREE.SphereGeometry(0.09, 8, 6)), track(new THREE.MeshBasicMaterial({ visible: false })));
      hit.position.copy(hd.position);
      hit.userData.region = r.region;
      const lb = textSprite(`${r.region} ${r.count}`, dark ? "#C8C8D2" : "#444444");
      track(lb.material.map); track(lb.material);
      lb.position.copy(dir.clone().multiplyScalar(1 + ht + 0.11));
      lb.userData.dir = dir;
      scene.add(sp, hd, hit, lb);
      hits.push(hit); labels.push(lb);
      if (r.level === "red") {
        const rg = new THREE.Mesh(track(new THREE.RingGeometry(0.032, 0.04, 32)), track(new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false })));
        rg.position.copy(hd.position);
        scene.add(rg); rings.push(rg);
      }
    });

    const size = () => {
      const w = box.clientWidth || 300, h = box.clientHeight || height;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = w + "px";
      renderer.domElement.style.height = h + "px";
      cam.aspect = w / h; cam.updateProjectionMatrix();
    };
    size();
    const ro = window.ResizeObserver ? new ResizeObserver(size) : null;
    ro?.observe(box);

    // 點一下（不是拖曳）→ 找最近的地區標記
    let down = null;
    const ray = new THREE.Raycaster();
    const onDown = (e) => { down = [e.clientX, e.clientY]; renderer.domElement.style.cursor = "grabbing"; };
    const onUp = (e) => {
      renderer.domElement.style.cursor = "grab";
      if (!down) return;
      const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]);
      down = null;
      if (moved > 8) return;
      const rc = renderer.domElement.getBoundingClientRect();
      const v = new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
      ray.setFromCamera(v, cam);
      const hs = ray.intersectObjects(hits, false);
      if (hs[0]) onRegionRef.current?.(hs[0].object.userData.region);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    let visible = true, raf = 0, alive = true;
    const io = window.IntersectionObserver ? new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; }) : null;
    io?.observe(box);
    const camDir = new THREE.Vector3();
    const loop = (t) => {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      ctl.update();
      camDir.copy(cam.position).normalize();
      labels.forEach((lb) => { lb.visible = lb.userData.dir.dot(camDir) > 0.15; });
      rings.forEach((rg) => {
        rg.quaternion.copy(cam.quaternion);
        const k = reduced ? 0.5 : (t / 1400) % 1;
        rg.scale.setScalar(1 + k * 1.8);
        rg.material.opacity = 0.9 * (1 - k);
      });
      renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro?.disconnect(); io?.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      ctl.dispose();
      disposables.forEach((d) => d.dispose?.());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [regions, dark, height]);

  return <div ref={boxRef} style={{ width: "100%", height, position: "relative" }} aria-label="專案地區分布地球，點標記可篩選該地區"/>;
}

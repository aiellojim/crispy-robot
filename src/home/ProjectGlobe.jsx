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
// 地區標籤：字縮小（Jim 12-17：原本太大、擠在一起），文字從標記右側開始；顏色跟主題走，換主題時重畫貼圖。
// 光暈半徑與鏡頭取景：預設距離讓整個光暈（含外緣淡出）都在畫面裡，地球不會被方框切到（Jim 12-17）。
const HALO_R = 1.38;
const FIT_R = HALO_R + 0.04;
const LABEL_H = 0.075; // 世界座標高度；地球半徑 1、預設鏡頭距離下約 12px 字
const THEME = {
  light: { base: "#F1EFEC", land: "#B3ADA4", text: "#3A3A3A", outline: "rgba(255,255,255,0.9)" },
  dark: { base: "#262632", land: "#6A6A80", text: "#D2D2DC", outline: "rgba(20,20,28,0.9)" },
};
function drawLabel(sprite, txt, pal) {
  const font = '600 44px "Noto Sans TC", sans-serif';
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = font;
  const w = Math.ceil(probe.measureText(txt).width) + 24;
  const tex = canvasTexture(w, 64, (g) => {
    g.font = font; g.textBaseline = "middle"; g.lineJoin = "round";
    g.lineWidth = 10; g.strokeStyle = pal.outline; g.strokeText(txt, 12, 34);
    g.fillStyle = pal.text; g.fillText(txt, 12, 34);
  });
  sprite.material.map?.dispose();
  sprite.material.map = tex;
  sprite.material.needsUpdate = true;
  sprite.scale.set((w / 64) * LABEL_H, LABEL_H, 1);
}
function textSprite(txt, pal) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false }));
  s.center.set(0, 0.5); // 左緣對齊標記，字往右長
  s.renderOrder = 10;
  drawLabel(s, txt, pal);
  return s;
}

export default function ProjectGlobe({ regions, dark, onRegion, height = 220 }) {
  const boxRef = useRef(null);
  const onRegionRef = useRef(onRegion);
  useEffect(() => { onRegionRef.current = onRegion; }, [onRegion]);
  // 主題只換顏色，不重建場景（重建會讓地球轉回起始角度）。這個 effect 排在建場景的 effect 前面，
  // 第一次掛載時先把 darkRef 設好，建場景時就用正確的顏色。
  const darkRef = useRef(dark);
  const applyThemeRef = useRef(null);
  useEffect(() => {
    darkRef.current = dark;
    applyThemeRef.current?.(dark);
  }, [dark]);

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
    // 畫布絕對定位：不撐開外框，卡片變矮時才收得回去（Jim 12-17：切換我的／全部後卡片不收合）
    Object.assign(renderer.domElement.style, { display: "block", position: "absolute", top: "0", left: "0" });
    renderer.domElement.style.cursor = "grab";

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    const plotted = regions.filter((r) => COUNTRY_COORDS[r.region]);
    const focus = plotted[0] ? COUNTRY_COORDS[plotted[0].region] : [18, 124];
    cam.position.copy(v3(focus[0], focus[1], 3.2));
    scene.add(cam);

    const ctl = new OrbitControls(cam, renderer.domElement);
    ctl.enablePan = false; ctl.enableZoom = true; ctl.minDistance = 2.2; ctl.maxDistance = 6;
    let fitLen = null; // 使用者自己縮放過（距離和上次取景不同）就不再自動取景
    ctl.enableDamping = true; ctl.dampingFactor = 0.08;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    ctl.autoRotate = !reduced; ctl.autoRotateSpeed = 0.5;
    ctl.addEventListener("start", () => { ctl.autoRotate = false; });

    const disposables = [];
    const track = (o) => { disposables.push(o); return o; };

    const pal0 = THEME[darkRef.current ? "dark" : "light"];
    const baseMat = track(new THREE.MeshBasicMaterial({ color: pal0.base }));
    const base = new THREE.Mesh(track(new THREE.SphereGeometry(1, 64, 48)), baseMat);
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
    const landMat = track(new THREE.PointsMaterial({ size: 0.017, map: dmap, alphaTest: 0.5, color: pal0.land }));
    scene.add(new THREE.Points(dg, landMat));
    const halo = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: track(glowTex("#E8621A")), transparent: true, depthWrite: false })));
    halo.scale.set(HALO_R * 2, HALO_R * 2, 1);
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
      const lb = textSprite(`${r.region} ${r.count}`, pal0);
      track(lb.material);
      lb.position.copy(dir.clone().multiplyScalar(1 + ht)).addScaledVector(new THREE.Vector3(0, 1, 0).cross(dir).normalize(), 0.04);
      lb.userData = { dir, txt: `${r.region} ${r.count}`, rank: (r.level === "red" ? 2000 : r.level === "yellow" ? 1000 : 0) + r.count };
      scene.add(sp, hd, hit, lb);
      hits.push(hit); labels.push(lb);
      if (r.level === "red") {
        const rg = new THREE.Mesh(track(new THREE.RingGeometry(0.032, 0.04, 32)), track(new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false })));
        rg.position.copy(hd.position);
        scene.add(rg); rings.push(rg);
      }
    });

    applyThemeRef.current = (isDark) => {
      const pal = THEME[isDark ? "dark" : "light"];
      baseMat.color.set(pal.base);
      landMat.color.set(pal.land);
      labels.forEach((lb) => drawLabel(lb, lb.userData.txt, pal));
    };
    const byRank = [...labels].sort((a, b) => b.userData.rank - a.userData.rank);

    const size = () => {
      const w = box.clientWidth || 300, h = box.clientHeight || height;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = w + "px";
      renderer.domElement.style.height = h + "px";
      cam.aspect = w / h; cam.updateProjectionMatrix();
      if (fitLen === null || Math.abs(cam.position.length() - fitLen) < 0.02) {
        const half = (cam.fov * Math.PI) / 360;
        const halfH = Math.min(half, Math.atan(Math.tan(half) * cam.aspect));
        fitLen = FIT_R / Math.sin(halfH);
        cam.position.setLength(fitLen);
      }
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
    const camDir = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), camRight = new THREE.Vector3();
    const loop = (t) => {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      ctl.update();
      camDir.copy(cam.position).normalize();
      // 背面的標籤藏起來；正面互相重疊時，紅燈／專案多的地區優先顯示，其餘藏起來
      const rect = renderer.domElement;
      const W = rect.clientWidth, H = rect.clientHeight, placed = [];
      byRank.forEach((lb) => {
        if (lb.userData.dir.dot(camDir) <= 0.15) { lb.visible = false; return; }
        tmpA.copy(lb.position).project(cam);
        tmpB.copy(lb.position).addScaledVector(camRight.setFromMatrixColumn(cam.matrixWorld, 0), lb.scale.x).project(cam);
        const x = (tmpA.x + 1) * W / 2, y = (1 - tmpA.y) * H / 2, w = (tmpB.x - tmpA.x) * W / 2;
        const hh = (lb.scale.y / lb.scale.x) * w;
        const box = [x, y - hh / 2, x + w, y + hh / 2];
        const hit = placed.some((b) => box[0] < b[2] + 4 && box[2] + 4 > b[0] && box[1] < b[3] && box[3] > b[1]);
        lb.visible = !hit;
        if (!hit) placed.push(box);
      });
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
      applyThemeRef.current = null;
      labels.forEach((lb) => lb.material.map?.dispose());
      disposables.forEach((d) => d.dispose?.());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [regions, height]);

  return <div ref={boxRef} style={{ width: "100%", flex: 1, minHeight: height, position: "relative" }} aria-label="專案地區分布地球，點標記可篩選該地區"/>;
}

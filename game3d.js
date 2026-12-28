import * as THREE from 'three';
import { OrbitControls } from './vendor/three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from './vendor/three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from './vendor/three/examples/jsm/loaders/GLTFLoader.js';
import {
  buildProceduralCar3D,
  createRearBadgeTexture,
  extractDominantColor,
  inferBodyType,
  isEvVehicle,
  pickModelKind,
  getModelKindLabel,
} from './carBuilder3d.js';

export { pickModelKind, getModelKindLabel, extractDominantColor, inferBodyType };

function createAsphaltTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  // 深層柏油底色（微暖炭灰，讓烤漆與車尾紅光更立體）
  cCtx.fillStyle = '#2c2f34';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218,218,218)';
  rCtx.fillRect(0, 0, size, size);

  // 細微骨材顆粒與路面明暗變化
  for (let i = 0; i < 24000; i += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 32 + Math.floor(Math.random() * 34);
    const s = Math.random() < 0.72 ? 1.5 : 2.5;
    cCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    cCtx.fillRect(x, y, s, s);
    const rv = 195 + Math.floor(Math.random() * 50);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, s, s);
  }

  // 車輪行駛軌跡（略光滑，讓夕陽與夜燈產生真實柏油光澤）
  const tracks = [size * 0.24, size * 0.41, size * 0.59, size * 0.76];
  for (const tx of tracks) {
    const gColor = cCtx.createLinearGradient(tx - 24, 0, tx + 24, 0);
    gColor.addColorStop(0, 'rgba(18,20,24,0)');
    gColor.addColorStop(0.5, 'rgba(18,20,24,0.22)');
    gColor.addColorStop(1, 'rgba(18,20,24,0)');
    cCtx.fillStyle = gColor;
    cCtx.fillRect(tx - 24, 0, 48, size);

    const gRough = rCtx.createLinearGradient(tx - 26, 0, tx + 26, 0);
    gRough.addColorStop(0, 'rgba(140,140,140,0)');
    gRough.addColorStop(0.5, 'rgba(128,128,128,0.65)');
    gRough.addColorStop(1, 'rgba(140,140,140,0)');
    rCtx.fillStyle = gRough;
    rCtx.fillRect(tx - 26, 0, 52, size);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 22);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 22);
  roughnessMap.anisotropy = 4;

  return { map, roughnessMap };
}

// 細緻金屬銀粉漆微粒貼圖（讓金油層下方呈現 Forza Horizon 等級烤漆層次）
function createMetallicFlakeBumpTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 6000; i += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 112 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 1, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

// Forza Horizon 風格程序化天空＋地平線＋柔光燈帶環境反射貼圖（大幅提升車漆與玻璃真實反光）
function createForzaEnvironmentMap(pmrem, themeName = 'day') {
  const envScene = new THREE.Scene();
  const isNight = themeName === 'night';
  const isDusk = themeName === 'dusk';

  const topHex = isNight ? '#07122b' : isDusk ? '#26396b' : '#2c77d6';
  const midHex = isNight ? '#13244a' : isDusk ? '#df7649' : '#89c4f7';
  const horizonHex = isNight ? '#243a68' : isDusk ? '#ffd38e' : '#f4f8ff';

  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.MeshBasicMaterial({
    map: createSkyTexture(topHex, midHex, horizonHex),
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // 乾淨明亮的地面反射，避免低角度旋轉時車側反射成死黑
  const floorMat = new THREE.MeshBasicMaterial({ color: isNight ? 0x202a3d : isDusk ? 0x5c4f49 : 0x6e7782 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.2;
  envScene.add(floor);

  // 俐落的高光天棚柔光條，沿車身曲面拉出流暢反光帶
  const stripColor = isNight ? 0x8db8ff : isDusk ? 0xffdfb0 : 0xffffff;
  const stripIntensity = isNight ? 0.95 : isDusk ? 1.2 : 1.05;
  const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(stripColor).multiplyScalar(stripIntensity) });
  for (const [x, y, z, w, h, ry] of [
    [0, 8.5, 0, 12, 1.8, 0],
    [7.5, 4.8, 4.5, 8.0, 1.4, -Math.PI / 3],
    [-7.5, 4.8, -4.5, 8.0, 1.4, (2 * Math.PI) / 3],
  ]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, h), stripMat);
    strip.position.set(x, y, z);
    strip.lookAt(0, 0, 0);
    if (ry) strip.rotateZ(ry * 0.05);
    envScene.add(strip);
  }

  // 主太陽／暖光高光點，映在烤漆與後擋風玻璃上
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(isDusk ? 2.4 : 1.6, 20),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(isNight ? 0xaed0ff : isDusk ? 0xffc87a : 0xfff8e6).multiplyScalar(isNight ? 1.4 : 2.6),
    })
  );
  sunDisc.position.set(isDusk ? -9 : 8, isDusk ? 2.6 : 9.5, isDusk ? -11 : 7);
  sunDisc.lookAt(0, 0, 0);
  envScene.add(sunDisc);

  const rt = pmrem.fromScene(envScene, 0.025);
  domeGeo.dispose();
  domeMat.map?.dispose();
  domeMat.dispose();
  floor.geometry.dispose();
  floorMat.dispose();
  stripMat.dispose();
  sunDisc.geometry.dispose();
  sunDisc.material.dispose();
  return rt;
}

const DISTANCE_COLORS = {
  safe: 0x248256,
  mild: 0x3b8f68,
  warn: 0xd98218,
  high: 0xcf3829,
  danger: 0x991b3b,
};

const CAMERA_PRESETS = {
  rear: { pos: new THREE.Vector3(0, 1.55, 7.2), target: new THREE.Vector3(0, 0.85, 0.2) },
  iso45: { pos: new THREE.Vector3(4.3, 2.55, 5.4), target: new THREE.Vector3(0, 0.82, 0.0) },
  top: { pos: new THREE.Vector3(0.0, 7.8, 4.4), target: new THREE.Vector3(0, 0.5, 0.0) },
  side: { pos: new THREE.Vector3(6.6, 1.45, 0.35), target: new THREE.Vector3(0, 0.82, 0.0) },
};

function createSkyTexture(topHex, midHex, bottomHex) {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, topHex);
  grad.addColorStop(0.46, midHex);
  grad.addColorStop(0.68, bottomHex);
  grad.addColorStop(1.0, bottomHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getMoonPhase(date = new Date()) {
  // 朔望月週期（29.530588853 天），基準新月：2000-01-06T18:14:00Z
  const synodic = 29.530588853;
  const knownNewMoonMs = Date.UTC(2000, 0, 6, 18, 14, 0);
  const daysSince = (date.getTime() - knownNewMoonMs) / 86400000;
  const phase = (((daysSince / synodic) % 1) + 1) % 1; // 0 = 新月, 0.25 = 上弦, 0.5 = 滿月, 0.75 = 下弦
  return phase;
}

function createMoonPhaseTexture(date = new Date()) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.34;
  const phase = getMoonPhase(date);

  // 柔和月暈（強度隨照明比例微調）
  const illum = 0.5 * (1 - Math.cos(phase * Math.PI * 2));
  const halo = ctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, size * 0.5);
  halo.addColorStop(0, `rgba(255, 244, 206, ${0.18 + illum * 0.32})`);
  halo.addColorStop(1, 'rgba(255, 244, 206, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // 逐像素計算 3D 球面晨昏線（精準呈現朔／眉月／上弦／盈凸／滿月／虧凸／下弦／殘月）
  const angle = phase * Math.PI * 2;
  const lx = Math.sin(angle); // >0 盈月（右側亮），<0 虧月（左側亮）
  const lz = -Math.cos(angle);
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;

  for (let y = 0; y < size; y += 1) {
    const ny = (cy - y) / r;
    for (let x = 0; x < size; x += 1) {
      const nx = (x - cx) / r;
      const dist2 = nx * nx + ny * ny;
      if (dist2 > 1.0) continue;

      const nz = Math.sqrt(1.0 - dist2);
      const dot = nx * lx + nz * lz;
      const idx = (y * size + x) * 4;
      const edgeAA = Math.min(1, (1 - Math.sqrt(dist2)) * r * 0.5);

      // 細微月海／紋理起伏
      const maria =
        0.92 +
        0.08 * Math.sin(nx * 5.2 + ny * 3.1) * Math.cos(ny * 4.4 - nx * 2.6);

      if (dot > -0.04) {
        const shade = Math.min(1, (dot + 0.04) / 0.16);
        const litR = Math.round((255 * shade + 30 * (1 - shade)) * maria);
        const litG = Math.round((244 * shade + 38 * (1 - shade)) * maria);
        const litB = Math.round((204 * shade + 64 * (1 - shade)) * maria);
        d[idx] = Math.min(255, litR);
        d[idx + 1] = Math.min(255, litG);
        d[idx + 2] = Math.min(255, litB);
        d[idx + 3] = Math.max(d[idx + 3], Math.round(255 * edgeAA));
      } else {
        // 暗部微弱地球照（Earthshine），依舊看得出圓輪廓
        d[idx] = 22;
        d[idx + 1] = 32;
        d[idx + 2] = 58;
        d[idx + 3] = Math.max(d[idx + 3], Math.round(165 * edgeAA));
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getCurrentTimeTheme() {
  const h = new Date().getHours();
  if (h >= 6 && h < 17) return 'day';
  if (h >= 17 && h < 19) return 'dusk';
  return 'night';
}

const TIME_THEMES = {
  day: {
    sky: ['#3278cf', '#83c0f2', '#e4f2ff'],
    fogColor: 0xd9ecfb,
    fogDensity: 0.0155,
    groundColor: 0x8fa87e,
    railColor: 0xc2beb6,
    hillColor: 0x7c9cb8,
    cityColor: 0x9bb2c7,
    hemiTop: 0xf4f9ff,
    hemiBot: 0x5c6e58,
    hemiInt: 1.15,
    sunColor: 0xfff5e0,
    sunInt: 1.65,
    sunPos: [10, 18, 12],
    rimColor: 0xbddaff,
    rimInt: 0.55,
    exposure: 1.08,
    lampColor: 0xe6e6e0,
    lampGlowOpacity: 0.0,
    starsVisible: false,
    moonVisible: false,
    cloudsVisible: true,
  },
  dusk: {
    sky: ['#2a396c', '#cf6e48', '#fad092'],
    fogColor: 0xe3a878,
    fogDensity: 0.018,
    groundColor: 0x6f6858,
    railColor: 0x9a8f82,
    hillColor: 0x68526e,
    cityColor: 0x524058,
    hemiTop: 0xffd2a6,
    hemiBot: 0x453a44,
    hemiInt: 0.85,
    sunColor: 0xffa860,
    sunInt: 1.35,
    sunPos: [-12, 6, -18],
    rimColor: 0xffc796,
    rimInt: 0.75,
    exposure: 1.02,
    lampColor: 0xffdc96,
    lampGlowOpacity: 0.22,
    starsVisible: false,
    moonVisible: false,
    cloudsVisible: true,
  },
  night: {
    sky: ['#050a18', '#0f1c3b', '#1c2f57'],
    fogColor: 0x101c36,
    fogDensity: 0.022,
    groundColor: 0x18212e,
    railColor: 0x4c5360,
    hillColor: 0x121d33,
    cityColor: 0x0d1526,
    hemiTop: 0x3b588f,
    hemiBot: 0x11151d,
    hemiInt: 0.65,
    sunColor: 0x8fb0e8,
    sunInt: 0.62,
    sunPos: [-8, 16, -10],
    rimColor: 0xffb366,
    rimInt: 0.45,
    exposure: 1.22,
    lampColor: 0xffdf99,
    lampGlowOpacity: 0.42,
    starsVisible: true,
    moonVisible: true,
    cloudsVisible: false,
  },
};

export function initGame3D(container) {
  if (!container) return null;

  const scene = new THREE.Scene();
  const initialThemeName = getCurrentTimeTheme();
  const initTheme = TIME_THEMES[initialThemeName];
  scene.background = new THREE.Color(initTheme.fogColor);
  scene.fog = new THREE.FogExp2(initTheme.fogColor, initTheme.fogDensity);

  const width = container.clientWidth || 390;
  const height = container.clientHeight || 320;

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 160);
  camera.position.copy(CAMERA_PRESETS.rear.pos);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = initTheme.exposure;
  container.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMaps = {
    day: createForzaEnvironmentMap(pmrem, 'day'),
    dusk: createForzaEnvironmentMap(pmrem, 'dusk'),
    night: createForzaEnvironmentMap(pmrem, 'night'),
  };
  pmrem.dispose();
  scene.environment = envMaps[initialThemeName].texture;
  const flakeBumpTex = createMetallicFlakeBumpTexture();

  // Gradient sky dome
  const skyGeo = new THREE.SphereGeometry(95, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    map: createSkyTexture(...initTheme.sky),
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Night starfield
  const starPositions = new Float32Array(260 * 3);
  for (let i = 0; i < 260; i += 1) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.42;
    const r = 82;
    starPositions[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
    starPositions[i * 3 + 1] = Math.cos(phi) * r + 8;
    starPositions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starPoints = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: 0xf6f8ff, size: 0.55, transparent: true, opacity: 0.9, fog: false })
  );
  scene.add(starPoints);

  // Night moon disc（依實際日期動態繪製真實月相圓缺）
  let lastMoonDateKey = new Date().toISOString().slice(0, 10);
  const moonMat = new THREE.MeshBasicMaterial({
    map: createMoonPhaseTexture(new Date()),
    transparent: true,
    fog: false,
    depthWrite: false,
  });
  const moonMesh = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 8.8), moonMat);
  moonMesh.position.set(11, 14.8, -64);
  moonMesh.renderOrder = 2;
  scene.add(moonMesh);

  // Daytime/dusk soft clouds
  const clouds = [];
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, fog: false });
  const cloudGroup = new THREE.Group();
  for (let i = 0; i < 8; i += 1) {
    const cg = new THREE.Group();
    const puffs = 3 + (i % 2);
    for (let p = 0; p < puffs; p += 1) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(2.0 + (p % 2) * 0.9, 10, 8), cloudMat);
      puff.scale.set(1.8, 0.55, 1.0);
      puff.position.set((p - 1.2) * 2.4, (p % 2) * 0.55, 0);
      cg.add(puff);
    }
    cg.position.set((i % 2 === 0 ? -1 : 1) * (10 + (i * 7) % 28), 16 + (i % 3) * 4.5, -58 + (i * 9) % 45);
    cloudGroup.add(cg);
    clouds.push(cg);
  }
  scene.add(cloudGroup);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 4.2;
  controls.maxDistance = 12.5;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minPolarAngle = Math.PI * 0.18;
  controls.target.copy(CAMERA_PRESETS.rear.target);

  // Lights
  const hemi = new THREE.HemisphereLight(initTheme.hemiTop, initTheme.hemiBot, initTheme.hemiInt);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(initTheme.sunColor, initTheme.sunInt);
  sun.position.set(...initTheme.sunPos);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.02;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 36;
  const d = 7.2;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(initTheme.rimColor, initTheme.rimInt);
  rim.position.set(-6, 5, -9);
  scene.add(rim);

  // 360° 柔和環繞補光，確保旋轉視角到車身任何角度都不會發黑或出現死角陰影
  const sideFill = new THREE.DirectionalLight(0xf4f7ff, 0.72);
  sideFill.position.set(-9, 4.5, 7.5);
  scene.add(sideFill);

  const rearFill = new THREE.DirectionalLight(0xf4f7ff, 0.58);
  rearFill.position.set(8, 3.8, -8.5);
  scene.add(rearFill);

  // Ground & asphalt road
  const groundMat = new THREE.MeshStandardMaterial({ color: initTheme.groundColor, roughness: 0.96, metalness: 0.0 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  const { map: roadTex, roughnessMap: roadRoughTex } = createAsphaltTextures();
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(8.8, 130),
    new THREE.MeshStandardMaterial({
      map: roadTex,
      roughnessMap: roadRoughTex,
      roughness: 0.92,
      metalness: 0.08,
      envMapIntensity: 0.85,
    })
  );
  road.rotation.x = -Math.PI / 2;
  road.receiveShadow = true;
  scene.add(road);

  const edgeGeo = new THREE.PlaneGeometry(0.16, 130);
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0xf4f2ed });
  for (const sx of [-3.95, 3.95]) {
    const line = new THREE.Mesh(edgeGeo, edgeMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(sx, 0.01, 0);
    scene.add(line);
  }

  const dashes = [];
  const dashGeo = new THREE.PlaneGeometry(0.14, 1.8);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf2ede2, transparent: true, opacity: 0.85 });
  for (let i = 0; i < 18; i += 1) {
    const dashL = new THREE.Mesh(dashGeo, dashMat);
    dashL.rotation.x = -Math.PI / 2;
    dashL.position.set(-1.35, 0.012, -38 + i * 4.6);
    scene.add(dashL);
    dashes.push(dashL);

    const dashR = new THREE.Mesh(dashGeo, dashMat);
    dashR.rotation.x = -Math.PI / 2;
    dashR.position.set(1.35, 0.012, -38 + i * 4.6);
    scene.add(dashR);
    dashes.push(dashR);
  }

  const railGeo = new THREE.BoxGeometry(0.18, 0.42, 130);
  const railMat = new THREE.MeshStandardMaterial({ color: initTheme.railColor, roughness: 0.55, metalness: 0.4 });
  for (const sx of [-4.6, 4.6]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(sx, 0.42, 0);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }

  // Distant layered mountains & skyline for atmospheric depth (景深)
  const hillMat = new THREE.MeshStandardMaterial({ color: initTheme.hillColor, roughness: 1.0, metalness: 0.0 });
  const hillsGroup = new THREE.Group();
  const hillSpecs = [
    [-26, 6.5, -54, 14, 13], [-12, 8.2, -62, 18, 16], [8, 7.2, -60, 16, 15],
    [25, 6.0, -52, 15, 12], [-34, 4.8, -38, 11, 10], [34, 5.2, -40, 12, 11],
  ];
  for (const [hx, hy, hz, rad, heightH] of hillSpecs) {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(rad, heightH, 7), hillMat);
    hill.position.set(hx, hy * 0.65, hz);
    hill.rotation.y = hx * 0.1;
    hillsGroup.add(hill);
  }
  scene.add(hillsGroup);

  const cityMat = new THREE.MeshBasicMaterial({ color: initTheme.cityColor });
  const cityGroup = new THREE.Group();
  const cityWinMat = new THREE.MeshBasicMaterial({ color: 0xffe4a8 });
  const cityWindows = [];
  for (let i = 0; i < 14; i += 1) {
    const bx = -24 + i * 3.7 + (i % 2) * 0.8;
    if (Math.abs(bx) < 6.2) continue;
    const bh = 4 + ((i * 7) % 9);
    const bw = 2.0 + (i % 3) * 0.9;
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 2.5), cityMat);
    bldg.position.set(bx, bh / 2 - 0.1, -46 - (i % 3) * 5);
    cityGroup.add(bldg);
    for (let w = 0; w < 3; w += 1) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.32), cityWinMat);
      win.position.set(bx + (w - 1) * 0.55, 1.8 + ((i + w * 2) % Math.max(1, Math.floor(bh - 2))), bldg.position.z + 1.28);
      cityGroup.add(win);
      cityWindows.push(win);
    }
  }
  scene.add(cityGroup);

  // 夜晚遠方山坡與地平線的點點房屋燈光（營造夜間景深層次）
  const houseLightCount = 160;
  const hlPos = new Float32Array(houseLightCount * 3);
  const hlCol = new Float32Array(houseLightCount * 3);
  const palette = [
    new THREE.Color(0xffd27d), // 暖黃燈
    new THREE.Color(0xffb454), // 琥珀橘燈
    new THREE.Color(0xfff1cc), // 柔和白黃燈
    new THREE.Color(0xc9e4ff), // 遠方微冷白燈
  ];
  for (let i = 0; i < houseLightCount; i += 1) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * (6.2 + Math.random() * 34);
    const z = -34 - Math.random() * 32;
    // 越靠近山腳越密集，少量延伸至半山腰
    const y = 0.45 + Math.pow(Math.random(), 1.6) * 5.8;
    hlPos[i * 3] = x;
    hlPos[i * 3 + 1] = y;
    hlPos[i * 3 + 2] = z;
    const col = palette[i % palette.length];
    hlCol[i * 3] = col.r;
    hlCol[i * 3 + 1] = col.g;
    hlCol[i * 3 + 2] = col.b;
  }
  const hlGeo = new THREE.BufferGeometry();
  hlGeo.setAttribute('position', new THREE.BufferAttribute(hlPos, 3));
  hlGeo.setAttribute('color', new THREE.BufferAttribute(hlCol, 3));
  const houseLightsMat = new THREE.PointsMaterial({
    size: 0.52,
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
    fog: false,
    depthWrite: false,
  });
  const houseLights = new THREE.Points(hlGeo, houseLightsMat);
  scene.add(houseLights);

  // Roadside trees passing in parallax
  const trees = [];
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x544032, roughness: 0.95 });
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x3b6e3f, roughness: 0.9 });
  for (let i = 0; i < 12; i += 1) {
    const tg = new THREE.Group();
    const side = i % 2 === 0 ? -1 : 1;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.5, 6), trunkMat);
    trunk.position.y = 0.75;
    tg.add(trunk);
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15 + (i % 3) * 0.2, 0), foliageMat);
    crown.position.y = 2.15;
    crown.scale.set(1.0, 1.15, 1.0);
    tg.add(crown);
    tg.position.set(side * (7.2 + (i % 3) * 1.4), 0, -40 + i * 7.2);
    scene.add(tg);
    trees.push(tg);
  }

  // Streetlamps with night glow cones + road light pools
  const poles = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c5b57, roughness: 0.5, metalness: 0.55 });
  const lampMat = new THREE.MeshBasicMaterial({ color: initTheme.lampColor });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffd78c,
    transparent: true,
    opacity: initTheme.lampGlowOpacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const poolMat = new THREE.MeshBasicMaterial({
    color: 0xffd280,
    transparent: true,
    opacity: initTheme.lampGlowOpacity * 0.65,
    depthWrite: false,
  });
  for (let i = 0; i < 8; i += 1) {
    const group = new THREE.Group();
    const side = i % 2 === 0 ? -4.9 : 4.9;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.8, 8), poleMat);
    post.position.y = 2.4;
    group.add(post);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.1), poleMat);
    arm.position.set(side < 0 ? 0.65 : -0.65, 4.75, 0);
    group.add(arm);

    const lampX = side < 0 ? 1.1 : -1.1;
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.09, 0.2), lampMat);
    bulb.position.set(lampX, 4.68, 0);
    group.add(bulb);

    // Volumetric light cone for dusk/night
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.2, 4.65, 16, 1, true), beamMat);
    cone.position.set(lampX, 2.34, 0);
    group.add(cone);

    // Road light pool
    const pool = new THREE.Mesh(new THREE.CircleGeometry(2.05, 16), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(lampX, 0.02, 0);
    group.add(pool);

    group.position.set(side, 0, -28 + i * 9);
    scene.add(group);
    poles.push(group);
  }

  // 路面貼地接觸陰影貼圖（讓車子看起來沉穩貼地、不飄浮）
  function createContactShadowTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(128, 64, 18, 128, 64, 120);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  const contactShadowTex = createContactShadowTexture();
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  });
  const contactShadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 5.4), contactShadowMat);
  contactShadowMesh.rotation.x = -Math.PI / 2;
  contactShadowMesh.position.y = 0.018;
  scene.add(contactShadowMesh);

  // 黃昏／夜晚車尾燈映在柏油路上的柔和紅光
  const tailGlowMat = new THREE.MeshBasicMaterial({
    color: 0xff2a1c,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const tailRoadGlow = new THREE.Mesh(new THREE.CircleGeometry(1.55, 24), tailGlowMat);
  tailRoadGlow.rotation.x = -Math.PI / 2;
  tailRoadGlow.scale.set(1.15, 1.35, 1);
  tailRoadGlow.position.set(0, 0.028, 2.75);
  tailRoadGlow.visible = false;
  scene.add(tailRoadGlow);

  // 傍晚與夜晚自動開啟的車頭大燈光束（跟隨 carPivot 前進方向 -Z 照射路面）
  const headlightGroup = new THREE.Group();
  const hlBeamMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const hlPoolMat = new THREE.MeshBasicMaterial({
    color: 0xfff0be,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const hlBulbMat = new THREE.MeshBasicMaterial({
    color: 0xfffbe6,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  for (const sx of [-0.53, 0.53]) {
    // 頭燈燈光光暈球（配合內縮大燈位置貼齊車頭內側）
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), hlBulbMat);
    glow.scale.set(1.3, 0.52, 0.5);
    glow.position.set(sx, 0.68, -2.12);
    headlightGroup.add(glow);

    // 往前投射的立體光錐（-Z 方向）
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.12, 7.6, 16, 1, true), hlBeamMat);
    cone.rotation.x = -Math.PI / 2 - 0.08;
    cone.position.set(sx * 1.15, 0.42, -5.92);
    headlightGroup.add(cone);

    // 路面照亮光斑
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.42, 20), hlPoolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.scale.set(0.95, 2.55, 1);
    pool.position.set(sx * 1.12, 0.03, -6.08);
    headlightGroup.add(pool);
  }
  headlightGroup.visible = false;
  scene.add(headlightGroup);

  let currentThemeMode = 'auto';
  function applyTimeTheme(themeName) {
    const t = TIME_THEMES[themeName] || TIME_THEMES.day;
    const nextSkyTex = createSkyTexture(...t.sky);
    if (skyMat.map) skyMat.map.dispose();
    skyMat.map = nextSkyTex;
    skyMat.needsUpdate = true;

    scene.background.setHex(t.fogColor);
    scene.fog.color.setHex(t.fogColor);
    scene.fog.density = t.fogDensity;
    if (envMaps[themeName]) {
      scene.environment = envMaps[themeName].texture;
    }

    groundMat.color.setHex(t.groundColor);
    railMat.color.setHex(t.railColor);
    hillMat.color.setHex(t.hillColor);
    cityMat.color.setHex(t.cityColor);
    foliageMat.color.setHex(themeName === 'night' ? 0x1a2e22 : themeName === 'dusk' ? 0x3b4d32 : 0x3b6e3f);

    hemi.color.setHex(t.hemiTop);
    hemi.groundColor.setHex(t.hemiBot);
    hemi.intensity = t.hemiInt;
    sun.color.setHex(t.sunColor);
    sun.intensity = t.sunInt;
    sun.position.set(...t.sunPos);
    rim.color.setHex(t.rimColor);
    rim.intensity = t.rimInt;
    renderer.toneMappingExposure = t.exposure;

    lampMat.color.setHex(t.lampColor);
    beamMat.opacity = t.lampGlowOpacity;
    poolMat.opacity = t.lampGlowOpacity * 0.55;
    starPoints.visible = t.starsVisible;
    moonMesh.visible = t.moonVisible;
    cloudGroup.visible = t.cloudsVisible;
    for (const w of cityWindows) w.visible = themeName !== 'day';
    houseLights.visible = themeName !== 'day';
    houseLightsMat.opacity = themeName === 'night' ? 0.92 : 0.42;

    // 傍晚與夜晚自動開啟車頭大燈與車尾紅光地面反射
    const lightsOn = themeName === 'dusk' || themeName === 'night';
    headlightGroup.visible = lightsOn;
    hlBeamMat.opacity = themeName === 'night' ? 0.24 : themeName === 'dusk' ? 0.11 : 0;
    hlPoolMat.opacity = themeName === 'night' ? 0.36 : themeName === 'dusk' ? 0.16 : 0;
    hlBulbMat.opacity = themeName === 'night' ? 0.9 : themeName === 'dusk' ? 0.55 : 0;
    tailRoadGlow.visible = lightsOn;
    tailGlowMat.opacity = themeName === 'night' ? 0.28 : themeName === 'dusk' ? 0.12 : 0;
    contactShadowMat.opacity = themeName === 'night' ? 0.72 : 0.92;
  }

  function setTimeTheme(mode = 'auto') {
    currentThemeMode = mode;
    applyTimeTheme(mode === 'auto' ? getCurrentTimeTheme() : mode);
  }
  applyTimeTheme(initialThemeName);
  const themeInterval = setInterval(() => {
    if (currentThemeMode === 'auto') applyTimeTheme(getCurrentTimeTheme());
    const todayKey = new Date().toISOString().slice(0, 10);
    if (todayKey !== lastMoonDateKey) {
      lastMoonDateKey = todayKey;
      const nextMoonTex = createMoonPhaseTexture(new Date());
      if (moonMat.map) moonMat.map.dispose();
      moonMat.map = nextMoonTex;
      moonMat.needsUpdate = true;
    }
  }, 60000);

  // Dynamic safe distance bars behind the car
  const distanceGroup = new THREE.Group();
  const distBars = [];
  const distMat = new THREE.MeshBasicMaterial({
    color: DISTANCE_COLORS.mild,
    transparent: true,
    opacity: 0.72,
  });
  for (let i = 0; i < 3; i += 1) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.35 - i * 0.25, 0.18), distMat);
    bar.rotation.x = -Math.PI / 2;
    bar.position.set(0, 0.025, 2.85 + i * 0.72);
    distanceGroup.add(bar);
    distBars.push(bar);
  }
  scene.add(distanceGroup);

  const carPivot = new THREE.Group();
  scene.add(carPivot);

  // Floating 3D warning label ("離它遠一點") above expensive cars
  const warnCanvas = document.createElement('canvas');
  warnCanvas.width = 768;
  warnCanvas.height = 256;
  const warnCtx = warnCanvas.getContext('2d');
  const warnTex = new THREE.CanvasTexture(warnCanvas);
  warnTex.colorSpace = THREE.SRGBColorSpace;
  const warnMat = new THREE.SpriteMaterial({
    map: warnTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const warnSprite = new THREE.Sprite(warnMat);
  warnSprite.visible = false;
  warnSprite.renderOrder = 20;
  scene.add(warnSprite);

  let warnState = { visible: false, baseScaleW: 2.0, baseScaleH: 0.5, baseY: 2.35, pulseAmp: 0.03, pulseSpeed: 0.004 };

  function updateWarningLabel(priceMidWan, level, priceLabel = '') {
    const mid =
      typeof priceMidWan === 'number' && !Number.isNaN(priceMidWan)
        ? priceMidWan
        : level === 'danger'
          ? 1200
          : level === 'high'
            ? 500
            : level === 'warn'
              ? 220
              : 60;

    // 依車價區間決定文案、顏色與字級縮放
    let labelText = '離它遠一點';
    let fontSize = 104;
    let factor;
    let fillColor;
    let strokeColor = 'rgba(255, 255, 255, 0.96)';
    let strokeWidth = 22;
    let glowColor;
    let pulseAmp;
    let pulseSpeed;

    if (mid < 20) {
      // 低於 20 萬：藍字黑框「別人的愛車」，下方同樣顯示折舊後現值價格
      labelText = '別人的愛車';
      fontSize = 96;
      factor = 0.88;
      fillColor = '#38bdf8';
      strokeColor = 'rgba(15, 18, 24, 0.96)';
      strokeWidth = 20;
      glowColor = 'rgba(0, 0, 0, 0.22)';
      pulseAmp = 0.015;
      pulseSpeed = 0.0028;
    } else if (mid >= 800) {
      labelText = '離它遠一點';
      factor = 1.9 + Math.min(0.55, (mid - 800) / 2200);
      fillColor = '#b00018';
      glowColor = 'rgba(204, 0, 24, 0.45)';
      pulseAmp = 0.075;
      pulseSpeed = 0.0085;
    } else if (mid >= 350) {
      labelText = '離它遠一點';
      factor = 1.38 + ((mid - 350) / 450) * 0.47;
      fillColor = '#d61c1c';
      glowColor = 'rgba(220, 38, 38, 0.32)';
      pulseAmp = 0.05;
      pulseSpeed = 0.006;
    } else if (mid >= 150) {
      labelText = '離它遠一點';
      factor = 0.95 + Math.max(0, (mid - 150) / 200) * 0.38;
      fillColor = '#e04838';
      glowColor = 'rgba(224, 72, 56, 0.22)';
      pulseAmp = 0.03;
      pulseSpeed = 0.0042;
    } else if (mid >= 100) {
      // 100–149 萬：黃字黑框「離它遠一點」
      labelText = '離它遠一點';
      factor = 0.92;
      fillColor = '#ffd000';
      strokeColor = 'rgba(20, 20, 20, 0.95)';
      strokeWidth = 20;
      glowColor = 'rgba(0, 0, 0, 0.2)';
      pulseAmp = 0.025;
      pulseSpeed = 0.0038;
    } else if (mid >= 50) {
      // 50–99 萬：黃字黑框「不要離太近」
      labelText = '不要離太近';
      factor = 0.88;
      fillColor = '#ffd000';
      strokeColor = 'rgba(20, 20, 20, 0.95)';
      strokeWidth = 20;
      glowColor = 'rgba(0, 0, 0, 0.18)';
      pulseAmp = 0.02;
      pulseSpeed = 0.0034;
    } else {
      // 20–49 萬：黃字黑框「有沒有第三人財損」
      labelText = '有沒有第三人財損';
      fontSize = 76;
      factor = 0.98;
      fillColor = '#ffd000';
      strokeColor = 'rgba(20, 20, 20, 0.95)';
      strokeWidth = 18;
      glowColor = 'rgba(0, 0, 0, 0.16)';
      pulseAmp = 0.018;
      pulseSpeed = 0.003;
    }

    warnCtx.clearRect(0, 0, warnCanvas.width, warnCanvas.height);
    warnCtx.save();
    warnCtx.textAlign = 'center';
    warnCtx.textBaseline = 'middle';
    warnCtx.font = `900 ${fontSize}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
    warnCtx.lineJoin = 'round';
    warnCtx.miterLimit = 2;

    const hasPrice = Boolean(priceLabel);
    const titleY = hasPrice ? 96 : warnCanvas.height / 2;

    // 外層柔光陰影提升淺色天空與背景辨識度
    warnCtx.shadowColor = glowColor;
    warnCtx.shadowBlur = 18;
    warnCtx.strokeStyle = strokeColor;
    warnCtx.lineWidth = strokeWidth;
    warnCtx.strokeText(labelText, warnCanvas.width / 2, titleY);

    warnCtx.shadowBlur = 0;
    warnCtx.fillStyle = fillColor;
    warnCtx.fillText(labelText, warnCanvas.width / 2, titleY);

    // 在警示文字正下方、車頂正上方顯示折舊後現值
    if (hasPrice) {
      warnCtx.font = '900 58px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
      warnCtx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      warnCtx.shadowBlur = 10;
      warnCtx.strokeStyle = 'rgba(15, 18, 24, 0.94)';
      warnCtx.lineWidth = 15;
      warnCtx.strokeText(priceLabel, warnCanvas.width / 2, 198);
      warnCtx.shadowBlur = 0;
      warnCtx.fillStyle = '#ffffff';
      warnCtx.fillText(priceLabel, warnCanvas.width / 2, 198);
    }

    warnCtx.restore();
    warnTex.needsUpdate = true;

    const baseW = 2.45 * factor;
    const baseH = baseW * (warnCanvas.height / warnCanvas.width);
    warnState = {
      visible: true,
      baseScaleW: baseW,
      baseScaleH: baseH,
      baseY: 1.95 + baseH * 0.36,
      pulseAmp,
      pulseSpeed,
    };
    warnSprite.visible = true;
    warnSprite.scale.set(baseW, baseH, 1);
  }

  let activeRenderKey = null;
  let activeCar = null;
  let activeWheels = [];
  let targetCarZ = 0;
  let lerpCamPreset = null;
  let hornBounce = 0;
  let audioCtx = null;

  function ensureAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(ctx, { freq, type = 'sawtooth', start = 0, duration = 0.22, gainPeak = 0.14, filterFreq = 1800 }) {
    const t0 = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.018);
    gain.gain.setValueAtTime(gainPeak * 0.9, t0 + Math.max(0.02, duration - 0.05));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playVehicleHorn(car) {
    const ctx = ensureAudioCtx();
    if (!ctx || !car) return;

    const kind = pickModelKind(car);
    if (car.isTransit) {
      // 捷運／輕軌：清脆「叮—咚！」提示鐘聲
      playTone(ctx, { freq: 659.25, type: 'sine', start: 0, duration: 0.34, gainPeak: 0.18, filterFreq: 3600 });
      playTone(ctx, { freq: 523.25, type: 'triangle', start: 0.24, duration: 0.48, gainPeak: 0.16, filterFreq: 3200 });
    } else if (kind === 'supercar') {
      // 超跑／稀有車：高亢雙音義式跑車喇叭「嗶—叭！」
      for (const s of [0, 0.22]) {
        const dur = s === 0 ? 0.14 : 0.3;
        playTone(ctx, { freq: 440, type: 'sawtooth', start: s, duration: dur, gainPeak: 0.11, filterFreq: 2400 });
        playTone(ctx, { freq: 554.37, type: 'sawtooth', start: s, duration: dur, gainPeak: 0.1, filterFreq: 2600 });
      }
    } else if (kind === 'truck') {
      // 皮卡／貨卡：渾厚長鳴氣動卡車喇叭
      playTone(ctx, { freq: 185, type: 'sawtooth', start: 0, duration: 0.56, gainPeak: 0.14, filterFreq: 950 });
      playTone(ctx, { freq: 233, type: 'square', start: 0, duration: 0.56, gainPeak: 0.08, filterFreq: 880 });
      playTone(ctx, { freq: 277, type: 'sawtooth', start: 0, duration: 0.56, gainPeak: 0.07, filterFreq: 1000 });
    } else if (kind === 'ev' || kind === 'ev_suv') {
      // 電動車：科技感柔和電子雙音提醒
      playTone(ctx, { freq: 523.25, type: 'triangle', start: 0, duration: 0.18, gainPeak: 0.15, filterFreq: 2200 });
      playTone(ctx, { freq: 659.25, type: 'sine', start: 0.11, duration: 0.26, gainPeak: 0.14, filterFreq: 2400 });
    } else if (kind === 'suv' || kind === 'mpv' || kind === 'van' || kind === 'jeep') {
      // 休旅／商旅：中低沉穩雙音喇叭
      for (const s of [0, 0.26]) {
        playTone(ctx, { freq: 293.66, type: 'sawtooth', start: s, duration: 0.18, gainPeak: 0.11, filterFreq: 1450 });
        playTone(ctx, { freq: 369.99, type: 'sawtooth', start: s, duration: 0.18, gainPeak: 0.1, filterFreq: 1550 });
      }
    } else {
      // 轎車／旅行車／掀背：經典輕快雙音「叭—叭！」
      for (const s of [0, 0.24]) {
        playTone(ctx, { freq: 349.23, type: 'sawtooth', start: s, duration: 0.16, gainPeak: 0.11, filterFreq: 1750 });
        playTone(ctx, { freq: 440, type: 'sawtooth', start: s, duration: 0.16, gainPeak: 0.1, filterFreq: 1850 });
      }
    }
  }

  // 點擊／輕觸 3D 車身播放對應喇叭聲（與拖曳旋轉視角區分，避免誤觸）
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let downPos = null;
  let downTime = 0;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    downPos = { x: e.clientX, y: e.clientY };
    downTime = performance.now();
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downPos || !activeCar) return;
    const dx = e.clientX - downPos.x;
    const dy = e.clientY - downPos.y;
    const dtClick = performance.now() - downTime;
    downPos = null;
    if (Math.hypot(dx, dy) > 8 || dtClick > 350) return;

    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObject(carPivot, true);
    if (hits.length > 0) {
      playVehicleHorn(activeCar);
      hornBounce = 1.0;
    }
  });

  // Blender .glb 混合載入管線（有檔案時自動切換高質感模型，無檔案／載入中則無縫退回 Three.js 程式建模）
  const AVAILABLE_GLB_KINDS = new Set(['cross', 'ev', 'ev_suv', 'hatch', 'jeep', 'mpv', 'sedan', 'supercar', 'suv', 'truck', 'van', 'wagon']);
  const gltfLoader = new GLTFLoader();
  const gltfTemplateCache = new Map();
  const gltfFailed = new Set();

  // 依夾角門檻平滑法線（僅合併夾角 < 48° 的相鄰曲面，保留銳利車身稜線且徹底杜絕旋轉時發黑／髒污陰影）
  function smoothGeometryNormalsByAngle(geometry, maxAngleDeg = 48) {
    if (!geometry || !geometry.attributes?.position) return geometry;
    // 若原始 GLB 已具備高品質作者法線，優先保留並在必要時重新計算
    if (geometry.attributes.normal && geometry.attributes.normal.count === geometry.attributes.position.count) {
      return geometry;
    }
    const g = geometry.clone();
    g.computeVertexNormals();
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const cosLimit = Math.cos((maxAngleDeg * Math.PI) / 180);
    const quant = (v) => Math.round(v * 1000);
    const groups = new Map();
    for (let i = 0; i < pos.count; i += 1) {
      const k = `${quant(pos.getX(i))},${quant(pos.getY(i))},${quant(pos.getZ(i))}`;
      let list = groups.get(k);
      if (!list) {
        list = [];
        groups.set(k, list);
      }
      list.push(i);
    }
    const out = new Float32Array(norm.array.length);
    for (const list of groups.values()) {
      for (const i of list) {
        const nx = norm.getX(i);
        const ny = norm.getY(i);
        const nz = norm.getZ(i);
        let sx = nx;
        let sy = ny;
        let sz = nz;
        for (const j of list) {
          if (i === j) continue;
          const ox = norm.getX(j);
          const oy = norm.getY(j);
          const oz = norm.getZ(j);
          if (nx * ox + ny * oy + nz * oz >= cosLimit) {
            sx += ox;
            sy += oy;
            sz += oz;
          }
        }
        const len = Math.hypot(sx, sy, sz) || 1;
        out[i * 3] = sx / len;
        out[i * 3 + 1] = sy / len;
        out[i * 3 + 2] = sz / len;
      }
    }
    norm.array.set(out);
    norm.needsUpdate = true;
    return g;
  }

  function prepareGltfInstance(template, car, overrideColor, kind) {
    const clone = template.clone(true);
    const paintColor = new THREE.Color(overrideColor || car?.colorHex || '#dcdad4');
    const targetLen =
      kind === 'truck' || kind === 'van'
        ? 4.85
        : kind === 'mpv'
          ? 4.65
          : kind === 'suv' || kind === 'ev_suv'
            ? 4.55
            : kind === 'cross'
              ? 4.25
              : kind === 'hatch'
                ? 4.05
                : 4.45;
    const wheels = [];
    const wheelSet = new Set();

    clone.traverse((obj) => {
      const objName = obj.name || '';
      const lname = objName.toLowerCase();
      // 只收集最外層輪組節點，避免父節點與子網格重複加入導致轉速翻倍或歪斜
      if (objName.startsWith('Wheel_') || lname.includes('wheel')) {
        let hasWheelAncestor = false;
        let p = obj.parent;
        while (p && p !== clone) {
          const pn = (p.name || '').toLowerCase();
          if ((p.name || '').startsWith('Wheel_') || pn.includes('wheel')) {
            hasWheelAncestor = true;
            break;
          }
          p = p.parent;
        }
        if (!hasWheelAncestor && !wheelSet.has(obj)) {
          wheelSet.add(obj);
          wheels.push(obj);
        }
      }
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.geometry) {
        obj.geometry = smoothGeometryNormalsByAngle(obj.geometry, 48);
      }
      if (obj.material) {
        const origMat = obj.material;
        const mName = `${origMat.name || ''} ${objName}`.toLowerCase();
        const isWheelMesh = lname.includes('wheel');
        if (
          mName.includes('carpaint') ||
          mName.includes('paint') ||
          mName.includes('car_shell') ||
          mName.includes('white.002') ||
          mName === 'orange' ||
          mName.startsWith('orange ')
        ) {
          // 直接還原實拍車漆原色（不做額外 HSL 偏移），搭配柔和清漆光澤與低金屬感確保白／灰／軍綠／米色／黑都與實車一致
          const paintLum = 0.299 * paintColor.r + 0.587 * paintColor.g + 0.114 * paintColor.b;
          obj.material = new THREE.MeshPhysicalMaterial({
            color: paintColor,
            metalness: paintLum > 0.65 ? 0.08 : paintLum > 0.35 ? 0.12 : 0.16,
            roughness: 0.20,
            clearcoat: 0.92,
            clearcoatRoughness: 0.04,
            ior: 1.5,
            reflectivity: 0.95,
            flatShading: false,
            envMapIntensity: paintLum > 0.65 ? 0.95 : 1.15,
          });
        } else if (mName.includes('caraccent') || mName.includes('darkorange')) {
          obj.material = new THREE.MeshPhysicalMaterial({
            color: paintColor.clone().multiplyScalar(0.82),
            metalness: 0.16,
            roughness: 0.22,
            clearcoat: 0.95,
            clearcoatRoughness: 0.04,
            flatShading: false,
            envMapIntensity: 1.2,
          });
        } else if (mName.includes('window') || mName.includes('glass')) {
          // Tomica 經典深煙燻透明塑料車窗（光亮俐落、柔和天空倒影）
          obj.material = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color('#131d2e'),
            metalness: 0.08,
            roughness: 0.03,
            clearcoat: 1.0,
            clearcoatRoughness: 0.02,
            flatShading: false,
            envMapIntensity: 1.75,
          });
        } else if (mName.includes('taillight')) {
          // Tomica 鮮紅琺瑯尾燈塗裝（乾淨飽和、帶亮面透明漆層）
          obj.material = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color('#e01818'),
            emissive: new THREE.Color('#ff2418'),
            emissiveIntensity: 1.55,
            roughness: 0.14,
            metalness: 0.04,
            clearcoat: 1.0,
            clearcoatRoughness: 0.03,
          });
        } else if (mName.includes('headlight')) {
          // Tomica 晶亮象牙白琺瑯頭燈
          obj.material = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color('#fffdf5'),
            emissive: new THREE.Color('#fff3cf'),
            emissiveIntensity: 1.5,
            roughness: 0.1,
            metalness: 0.06,
            clearcoat: 1.0,
            clearcoatRoughness: 0.03,
          });
        } else if (mName.includes('grey') || mName.includes('rim')) {
          // Tomica 經典亮銀電鍍輪圈
          obj.material = new THREE.MeshStandardMaterial({
            color: new THREE.Color('#eaedf2'),
            metalness: 0.92,
            roughness: 0.14,
            envMapIntensity: 1.65,
          });
        } else if (mName.includes('black') || mName.includes('tire')) {
          // Tomica 俐落緞面黑輪胎與塑膠底盤飾件
          obj.material = new THREE.MeshStandardMaterial({
            color: new THREE.Color(isWheelMesh ? '#1e2228' : '#262b34'),
            roughness: isWheelMesh ? 0.72 : 0.42,
            metalness: isWheelMesh ? 0.06 : 0.18,
          });
        } else {
          obj.material = origMat.clone();
        }
      }
    });

    // 依包圍盒自動正規化尺寸、轉正 180°（車尾朝 +Z，正向往前行駛）並貼齊路面 y = 0
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxHoriz = Math.max(size.x, size.z, 0.001);
    const scale = targetLen / maxHoriz;
    clone.scale.setScalar(scale);

    // 長軸在 X 方向則轉 90°；已在 Z 方向則轉 180° 避免倒退走
    if (size.x > size.z * 1.15) {
      clone.rotation.y = Math.PI / 2;
    } else {
      clone.rotation.y = Math.PI;
    }

    const box2 = new THREE.Box3().setFromObject(clone);
    const center2 = new THREE.Vector3();
    const size2 = new THREE.Vector3();
    box2.getCenter(center2);
    box2.getSize(size2);
    clone.position.set(-center2.x, -box2.min.y, -center2.z);

    // 保持乾淨圓潤的正常原廠車體（無尾翼、無大包、無霓虹底盤燈）
    const wrapper = new THREE.Group();
    wrapper.add(clone);

    const isEv = isEvVehicle(car);
    const badgeTex = createRearBadgeTexture(car, isEv);
    const badgeW = Math.min(1.65, size2.x * 0.86);
    const badgeH = badgeW * 0.25;
    const badgePanel = new THREE.Mesh(
      new THREE.PlaneGeometry(badgeW, badgeH),
      new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, depthWrite: false })
    );
    const badgeY =
      kind === 'van'
        ? size2.y * 0.60
        : kind === 'mpv' || kind === 'suv' || kind === 'ev_suv' || kind === 'jeep'
          ? size2.y * 0.62
          : kind === 'cross'
            ? size2.y * 0.64
            : size2.y * 0.68;
    badgePanel.position.set(0, badgeY, size2.z / 2 + 0.06);
    badgePanel.renderOrder = 6;
    wrapper.add(badgePanel);

    return { group: wrapper, wheels };
  }

  function tryLoadBlenderGlb(car, key, options) {
    const kind = pickModelKind(car);
    if (!AVAILABLE_GLB_KINDS.has(kind) || car?.isTransit) return;
    const url = `./assets/models/${kind}.glb`;
    if (gltfFailed.has(url)) return;

    const mount = (template) => {
      if (key !== activeRenderKey) return;
      const { group: glbGroup, wheels } = prepareGltfInstance(template, car, options.overrideColor, kind);
      while (carPivot.children.length > 0) {
        carPivot.remove(carPivot.children[0]);
      }
      carPivot.add(glbGroup);
      activeWheels = wheels;
    };

    if (gltfTemplateCache.has(url)) {
      mount(gltfTemplateCache.get(url));
      return;
    }

    gltfLoader.load(
      url,
      (gltf) => {
        gltfTemplateCache.set(url, gltf.scene);
        mount(gltf.scene);
      },
      undefined,
      () => {
        gltfFailed.add(url);
      }
    );
  }

  function showCar(car, advice, options = {}) {
    if (!car) return;
    activeCar = car;
    const level = advice?.level || 'mild';
    distMat.color.setHex(DISTANCE_COLORS[level] || DISTANCE_COLORS.mild);
    targetCarZ =
      level === 'danger' ? -2.2 : level === 'high' ? -1.4 : level === 'warn' ? -0.7 : 0.0;
    updateWarningLabel(options.priceMidWan, level, options.priceLabel || '');

    const photoKey = options.photoDataUrl ? options.photoDataUrl.slice(-32) : 'none';
    const key = `${car.id}:${photoKey}:${options.overrideColor || ''}`;
    if (key === activeRenderKey) return;
    activeRenderKey = key;

    // 1) 立即顯示 Three.js 程式建模（0 延遲、無白畫面）
    while (carPivot.children.length > 0) {
      carPivot.remove(carPivot.children[0]);
    }
    const built = buildProceduralCar3D(car, options);
    carPivot.add(built.group);
    activeWheels = built.wheels;
    carPivot.position.z = -10;

    // 2) 背景優先嘗試載入 Blender .glb 模型（載入後自動快取並無縫替換）
    tryLoadBlenderGlb(car, key, options);
  }

  function setCameraPreset(presetName) {
    const preset = CAMERA_PRESETS[presetName];
    if (!preset) return;
    lerpCamPreset = preset;
  }

  controls.addEventListener('start', () => {
    lerpCamPreset = null;
  });

  const ro = new ResizeObserver(() => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w > 0 && h > 0) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
  });
  ro.observe(container);

  let rafId = 0;
  let lastT = performance.now();
  const roadSpeed = 14.0;

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;

    roadTex.offset.y -= (roadSpeed * dt) / 4.3;
    roadRoughTex.offset.y = roadTex.offset.y;
    for (const dMesh of dashes) {
      dMesh.position.z += roadSpeed * dt;
      if (dMesh.position.z > 24) dMesh.position.z -= 73.6;
    }

    for (const pole of poles) {
      pole.position.z += roadSpeed * dt;
      if (pole.position.z > 22) pole.position.z -= 72;
    }

    for (const tree of trees) {
      tree.position.z += roadSpeed * dt * 0.92;
      if (tree.position.z > 24) tree.position.z -= 86.4;
    }

    if (cloudGroup.visible) {
      for (const cg of clouds) {
        cg.position.x += dt * 0.35;
        if (cg.position.x > 42) cg.position.x = -42;
      }
    }

    if (moonMesh.visible) {
      moonMesh.lookAt(camera.position);
    }

    if (hornBounce > 0) {
      hornBounce = Math.max(0, hornBounce - dt * 4.5);
    }
    const bounceLift = Math.sin(hornBounce * Math.PI) * 0.11;
    carPivot.position.z += (targetCarZ - carPivot.position.z) * Math.min(1, dt * 4.5);
    carPivot.position.y = Math.sin(now * 0.008) * 0.015 + bounceLift;
    carPivot.rotation.z = Math.sin(now * 0.0022) * 0.006;

    if (warnState.visible) {
      const pulse = 1 + Math.sin(now * warnState.pulseSpeed) * warnState.pulseAmp;
      warnSprite.position.set(
        carPivot.position.x,
        warnState.baseY + Math.sin(now * 0.0038) * 0.06,
        carPivot.position.z
      );
      warnSprite.scale.set(warnState.baseScaleW * pulse, warnState.baseScaleH * pulse, 1);
    }

    distanceGroup.position.z = carPivot.position.z;
    contactShadowMesh.position.set(carPivot.position.x, 0.018, carPivot.position.z);
    if (tailRoadGlow.visible) {
      tailRoadGlow.position.set(carPivot.position.x, 0.028, carPivot.position.z + 2.55);
    }
    if (headlightGroup.visible) {
      headlightGroup.position.set(carPivot.position.x, carPivot.position.y, carPivot.position.z);
    }
    distBars.forEach((bar, i) => {
      const pulse = 0.45 + 0.4 * Math.sin(now * 0.005 - i * 0.9);
      bar.scale.x = 0.96 + 0.04 * Math.sin(now * 0.004 - i * 0.7);
      distMat.opacity = Math.max(0.35, pulse);
    });

    for (const w of activeWheels) {
      w.rotation.x -= dt * 12;
    }

    if (lerpCamPreset) {
      camera.position.lerp(lerpCamPreset.pos, Math.min(1, dt * 6));
      controls.target.lerp(lerpCamPreset.target, Math.min(1, dt * 6));
      if (camera.position.distanceTo(lerpCamPreset.pos) < 0.05) {
        lerpCamPreset = null;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }

  rafId = requestAnimationFrame(tick);

  return {
    showCar,
    setCameraPreset,
    setTimeTheme,
    destroy: () => {
      cancelAnimationFrame(rafId);
      clearInterval(themeInterval);
      ro.disconnect();
      warnTex.dispose();
      warnMat.dispose();
      controls.dispose();
      renderer.dispose();
    },
  };
}

export function initMiniViewer3D(container) {
  if (!container) return null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf0ece3);

  const width = container.clientWidth || 440;
  const height = container.clientHeight || 240;

  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
  camera.position.set(3.8, 2.0, 4.9);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  container.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = createForzaEnvironmentMap(pmrem, 'day');
  pmrem.dispose();
  scene.environment = envMap.texture;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.8;
  controls.minDistance = 3.8;
  controls.maxDistance = 9.0;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.target.set(0, 0.78, 0);

  scene.add(new THREE.HemisphereLight(0xfffaf0, 0x7c766b, 1.15));
  const key = new THREE.DirectionalLight(0xfff2dc, 1.5);
  key.position.set(6, 10, 7);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xd9e8ff, 0.55);
  fill.position.set(-6, 4, -6);
  scene.add(fill);

  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(2.95, 3.1, 0.08, 40),
    new THREE.MeshStandardMaterial({ color: 0xe2ddd1, roughness: 0.85, metalness: 0.05 })
  );
  pad.position.y = -0.04;
  scene.add(pad);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.75, 2.86, 48),
    new THREE.MeshBasicMaterial({ color: 0xd44424, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.006;
  scene.add(ring);

  const pivot = new THREE.Group();
  scene.add(pivot);

  let activeRenderKey = null;

  function showCar(car, options = {}) {
    if (!car) return 'sedan';
    const photoKey = options.photoDataUrl ? options.photoDataUrl.slice(-32) : 'none';
    const key = `${car.id}:${photoKey}:${options.overrideColor || ''}`;
    if (key === activeRenderKey) return pickModelKind(car);
    activeRenderKey = key;
    while (pivot.children.length > 0) pivot.remove(pivot.children[0]);
    const built = buildProceduralCar3D(car, options);
    pivot.add(built.group);
    return built.kind;
  }

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w > 0 && h > 0) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
  }

  const ro = new ResizeObserver(resize);
  ro.observe(container);

  let rafId = 0;
  function tick() {
    rafId = requestAnimationFrame(tick);
    controls.update();
    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(tick);

  return {
    showCar,
    resize,
    destroy: () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
    },
  };
}

import * as THREE from 'three';
import { OrbitControls } from './vendor/three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from './vendor/three/examples/jsm/environments/RoomEnvironment.js';
import {
  buildProceduralCar3D,
  extractDominantColor,
  pickModelKind,
  getModelKindLabel,
} from './carBuilder3d.js';

export { pickModelKind, getModelKindLabel, extractDominantColor };

function createAsphaltTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#33363b';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i += 1) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 38 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 28);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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

export function initGame3D(container) {
  if (!container) return null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xece6da);
  scene.fog = new THREE.Fog(0xece6da, 20, 62);

  const width = container.clientWidth || 390;
  const height = container.clientHeight || 320;

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
  camera.position.copy(CAMERA_PRESETS.rear.pos);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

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
  const hemi = new THREE.HemisphereLight(0xfffaf0, 0x706c64, 1.0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff2dc, 1.5);
  sun.position.set(8, 14, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 36;
  const d = 10;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xffcab0, 0.65);
  rim.position.set(-6, 5, -9);
  scene.add(rim);

  // Ground & asphalt road
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140),
    new THREE.MeshStandardMaterial({ color: 0xd9d2c4, roughness: 0.96, metalness: 0.0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  const roadTex = createAsphaltTexture();
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(8.8, 120),
    new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.88, metalness: 0.06 })
  );
  road.rotation.x = -Math.PI / 2;
  road.receiveShadow = true;
  scene.add(road);

  const edgeGeo = new THREE.PlaneGeometry(0.16, 120);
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
  for (let i = 0; i < 16; i += 1) {
    const dashL = new THREE.Mesh(dashGeo, dashMat);
    dashL.rotation.x = -Math.PI / 2;
    dashL.position.set(-1.35, 0.012, -32 + i * 4.6);
    scene.add(dashL);
    dashes.push(dashL);

    const dashR = new THREE.Mesh(dashGeo, dashMat);
    dashR.rotation.x = -Math.PI / 2;
    dashR.position.set(1.35, 0.012, -32 + i * 4.6);
    scene.add(dashR);
    dashes.push(dashR);
  }

  const railGeo = new THREE.BoxGeometry(0.18, 0.42, 120);
  const railMat = new THREE.MeshStandardMaterial({ color: 0xb7b1a5, roughness: 0.55, metalness: 0.4 });
  for (const sx of [-4.6, 4.6]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(sx, 0.42, 0);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }

  const poles = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c5b57, roughness: 0.5, metalness: 0.55 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff0cc });
  for (let i = 0; i < 8; i += 1) {
    const group = new THREE.Group();
    const side = i % 2 === 0 ? -4.9 : 4.9;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.8, 8), poleMat);
    post.position.y = 2.4;
    group.add(post);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.1), poleMat);
    arm.position.set(side < 0 ? 0.65 : -0.65, 4.75, 0);
    group.add(arm);

    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.07, 0.18), lampMat);
    bulb.position.set(side < 0 ? 1.1 : -1.1, 4.68, 0);
    group.add(bulb);

    group.position.set(side, 0, -28 + i * 9);
    scene.add(group);
    poles.push(group);
  }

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
  warnCanvas.height = 192;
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

  function updateWarningLabel(priceMidWan, level) {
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

    if (mid < 20) {
      warnState.visible = false;
      warnSprite.visible = false;
      return;
    }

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

    if (mid >= 800) {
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

    // 外層柔光陰影提升淺色天空與背景辨識度
    warnCtx.shadowColor = glowColor;
    warnCtx.shadowBlur = 18;
    warnCtx.strokeStyle = strokeColor;
    warnCtx.lineWidth = strokeWidth;
    warnCtx.strokeText(labelText, warnCanvas.width / 2, warnCanvas.height / 2 + 4);

    warnCtx.shadowBlur = 0;
    warnCtx.fillStyle = fillColor;
    warnCtx.fillText(labelText, warnCanvas.width / 2, warnCanvas.height / 2 + 4);
    warnCtx.restore();
    warnTex.needsUpdate = true;

    const baseW = 2.45 * factor;
    const baseH = baseW * (warnCanvas.height / warnCanvas.width);
    warnState = {
      visible: true,
      baseScaleW: baseW,
      baseScaleH: baseH,
      baseY: 2.15 + baseH * 0.42,
      pulseAmp,
      pulseSpeed,
    };
    warnSprite.visible = true;
    warnSprite.scale.set(baseW, baseH, 1);
  }

  let activeRenderKey = null;
  let activeWheels = [];
  let targetCarZ = 0;
  let lerpCamPreset = null;

  function showCar(car, advice, options = {}) {
    if (!car) return;
    const level = advice?.level || 'mild';
    distMat.color.setHex(DISTANCE_COLORS[level] || DISTANCE_COLORS.mild);
    targetCarZ =
      level === 'danger' ? -2.2 : level === 'high' ? -1.4 : level === 'warn' ? -0.7 : 0.0;
    updateWarningLabel(options.priceMidWan, level);

    const photoKey = options.photoDataUrl ? options.photoDataUrl.slice(-32) : 'none';
    const key = `${car.id}:${photoKey}:${options.overrideColor || ''}`;
    if (key === activeRenderKey) return;
    activeRenderKey = key;

    while (carPivot.children.length > 0) {
      carPivot.remove(carPivot.children[0]);
    }
    const built = buildProceduralCar3D(car, options);
    carPivot.add(built.group);
    activeWheels = built.wheels;
    carPivot.position.z = -10;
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
    for (const dMesh of dashes) {
      dMesh.position.z += roadSpeed * dt;
      if (dMesh.position.z > 24) dMesh.position.z -= 73.6;
    }

    for (const pole of poles) {
      pole.position.z += roadSpeed * dt;
      if (pole.position.z > 22) pole.position.z -= 72;
    }

    carPivot.position.z += (targetCarZ - carPivot.position.z) * Math.min(1, dt * 4.5);
    carPivot.position.y = Math.sin(now * 0.008) * 0.015;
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
    destroy: () => {
      cancelAnimationFrame(rafId);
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
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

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

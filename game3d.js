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

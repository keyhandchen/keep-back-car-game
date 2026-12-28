import * as THREE from 'three';

const EV_IDS = new Set([
  'tesla-model-3',
  'tesla-model-y',
  'kia-ev6',
  'luxgen-n7',
  'porsche-taycan',
]);

export function isEvVehicle(car) {
  if (!car) return false;
  return car.powertrain === 'ev' || EV_IDS.has(car.id);
}

const JEEP_NAME_RE =
  /\b(jeep|wrangler|gladiator|jimny|defender|g-class|g\s*class|g\s*63|g\s*500|g\s*350|g\s*400|g\s*580|g63|g500|g350|g400|g580|bronco|land\s*cruiser|prado|fj\s*cruiser|pajero|grenadier)\b|吉普|越野/i;

const CROSS_NAME_RE =
  /\b(corolla\s*cross|yaris\s*cross|eclipse\s*cross|crossover|cross|hr-v|hrv|zr-v|cx-3|cx-30|kicks|juke|t-cross|t-roc|venue|kona|stonic|kamiq|karoq|ux|q2|gla|x1|x2|ix1|ex30|mg\s*zs|\bzs\b|asx|crosstrek|\bxv\b|c-hr|chr|countryman|u5|u6)\b/i;

const SUV_NAME_RE =
  /\b(suv|crossover|cross|rav4|cr-v|crv|hr-v|hrv|zr-v|cx-3|cx-30|cx-5|cx-60|cx-9|cx-90|kicks|x-trail|xtrail|juke|qashqai|tucson|santa\s*fe|venue|kona|sportage|sorento|stonic|forester|xv|crosstrek|outback|tiguan|t-roc|t-cross|touareg|karoq|kodiaq|kamiq|rx|nx|ux|lx|gx|tx|rz|glc|gle|gls|gla|glb|eqa|eqb|eqe\s*suv|eqs\s*suv|g-class|g\s*class|g\s*63|g\s*500|g\s*350|g\s*400|g\s*580|g63|g500|g350|g400|g580|x1|x2|x3|x4|x5|x6|x7|ix|ix1|ix3|q2|q3|q5|q7|q8|cayenne|macan|urus|cullinan|bentayga|purosangue|dbx|levante|grecale|stelvio|xc40|xc60|xc90|ex30|model\s*y|n7|urx|u6|u7|eclipse\s*cross|outlander|asx|zinger|mg\s*hs|mg\s*zs|hs|zs|defend|defender|evoque|velar|range\s*rover|discovery|wrangler|grand\s*cherokee)\b/i;

const WAGON_NAME_RE =
  /wagon|touring|avant|combi|variant|estate|shooting\s*brake|levorg|v60|v90|allroad|sw\b/i;

const HATCH_NAME_RE =
  /\b(hatch|hatchback|5d|5\s*door|five\s*door|yaris(?!\s*cross)|fit|jazz|golf|polo|focus(?!\s*wagon)|fiesta|fabia|scala|mazda\s*2|mazda2|swift|ignis|baleno|picanto|rio|i10|i20|i30|a-class|a180|a200|a250|a35|a45|1\s*series|118i|120i|m135i|mini|cooper|civic\s*hatch|type\s*r|gr\s*yaris|208|308|clio|megane|colt\s*plus|tiida|corolla\s*sport|auris|prius|ct\s*200h|ct200h|v40)\b|五門/i;

const VAN_NAME_RE =
  /\b(van|hiace|granvia|town\s*ace|veryca|j\s*space|caravelle|california|transporter|kombi|crafter|multivan|tourneo|starex|sprinter|every|kangoo|trafic|v-class|v\s*class|vito|id\.?\s*buzz)\b|廂型車|廂車/i;

const MPV_NAME_RE =
  /\b(mpv|alphard|vellfire|lm|sienna|sienta|wish|previa|odyssey|carnival|staria|custin|caddy|berlingo|rifter|sharan|touran|sportsvan|b-class|b\s*class|b\s*180|b\s*200|b180|b200|2\s*series\s*active|active\s*tourer|delica|zinger|livina|m7)\b/i;

const TRUCK_NAME_RE =
  /\b(truck|pickup|hilux|ranger|amarok|navara|triton|tacoma|tundra|f-150|f150|colorado|d-max|dmax)\b/i;

export function inferBodyType(car) {
  if (!car) return 'sedan';
  const text = `${car.brand || ''} ${car.model || ''} ${car.generation || ''} ${car.silhouetteHint || ''}`;
  // 吉普／硬派越野車優先於一般休旅
  if (JEEP_NAME_RE.test(text)) return 'jeep';
  // 跨界小休旅 (Cross) 必須優先於 Yaris / Corolla / Focus 等同名房車或掀背關鍵字
  if (CROSS_NAME_RE.test(text)) return 'cross';
  if (SUV_NAME_RE.test(text)) return 'suv';
  if (WAGON_NAME_RE.test(text)) return 'wagon';
  if (TRUCK_NAME_RE.test(text)) return 'truck';
  if (VAN_NAME_RE.test(text)) return 'van';
  if (MPV_NAME_RE.test(text)) return 'mpv';
  if (HATCH_NAME_RE.test(text)) return 'hatch';
  return car.body || 'sedan';
}

export function pickModelKind(car) {
  if (!car) return 'sedan';
  const rawBody = car.isCustom || !car.body ? inferBodyType(car) : car.body;
  const text = `${car.brand || ''} ${car.model || ''} ${car.silhouetteHint || ''}`;

  // 車體型態永遠優先於稀有度 SSR（G-Class、Defender、Jimny、Wrangler、Urus 等都正確對應專屬車型）
  if (rawBody === 'jeep' || JEEP_NAME_RE.test(text)) return 'jeep';
  if (isEvVehicle(car) && (rawBody === 'suv' || rawBody === 'cross')) return 'ev_suv';
  if (rawBody === 'cross' || ((rawBody === 'suv' || rawBody === 'hatch') && CROSS_NAME_RE.test(text))) {
    return 'cross';
  }
  if (rawBody === 'suv') return 'suv';
  if (rawBody === 'wagon' || WAGON_NAME_RE.test(text)) return 'wagon';
  if (rawBody === 'truck') return 'truck';
  if (rawBody === 'van' || (!car.isTransit && VAN_NAME_RE.test(text))) return 'van';
  if (rawBody === 'mpv') return 'mpv';
  if (rawBody === 'hatch') return 'hatch';
  if (rawBody === 'coupe' || (car.rarity === 'SSR' && !car.isTransit && rawBody !== 'sedan')) return 'supercar';
  if (isEvVehicle(car)) return 'ev';
  return 'sedan';
}

export function getModelKindLabel(kind) {
  return (
    {
      sedan: '房車 Three.js 建模',
      cross: '跨界小休旅 Three.js 建模',
      wagon: '旅行車 Three.js 建模',
      suv: '休旅 Three.js 建模',
      ev_suv: '純電休旅 Three.js 建模',
      jeep: '吉普越野 Three.js 建模',
      hatch: '五門掀背 Three.js 建模',
      mpv: '商旅 Three.js 建模',
      van: '廂型車 Three.js 建模',
      truck: '皮卡貨卡 Three.js 建模',
      ev: '純電 Three.js 建模',
      supercar: '超跑 Three.js 建模',
    }[kind] || 'Three.js 建模'
  );
}

function makeRoundedShape(points) {
  // Smooth closed curve using quadratic midpoints
  const shape = new THREE.Shape();
  const n = points.length;
  const firstMidX = (points[n - 1][0] + points[0][0]) / 2;
  const firstMidY = (points[n - 1][1] + points[0][1]) / 2;
  shape.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < n; i += 1) {
    const curr = points[i];
    const next = points[(i + 1) % n];
    const midX = (curr[0] + next[0]) / 2;
    const midY = (curr[1] + next[1]) / 2;
    shape.quadraticCurveTo(curr[0], curr[1], midX, midY);
  }
  shape.closePath();
  return shape;
}

function createExtrudedBody(points, width, material, bevel = 0.14) {
  const shape = makeRoundedShape(points);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.78,
    bevelSegments: 6,
    curveSegments: 20,
  });
  // Center along Z, then rotate so profile (x=front->rear, y=up) aligns with car (+Z=rear, +Y=up)
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);

  // 3D 流線曲面雕塑：讓所有 Three.js 車型（含旅行車／備援車模）都具有流線現代感
  const pos = geo.attributes.position;
  let xMax = 0.1;
  let zMin = Infinity;
  let zMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < pos.count; i += 1) {
    const px = Math.abs(pos.getX(i));
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    if (px > xMax) xMax = px;
    if (py < yMin) yMin = py;
    if (py > yMax) yMax = py;
    if (pz < zMin) zMin = pz;
    if (pz > zMax) zMax = pz;
  }
  const zMid = (zMin + zMax) * 0.5;
  const halfLen = Math.max((zMax - zMin) * 0.5, 0.1);
  const ySpan = Math.max(yMax - yMin, 0.1);
  const beltY = yMin + ySpan * 0.48;

  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    const zn = (z - zMid) / halfLen; // -1 = 前臉, +1 = 車尾
    const xn = Math.abs(x) / xMax;

    // 1) 俯視前後收窄弧度
    let endCurve = 1.0 - 0.17 * Math.pow(zn, 4);
    if (zn < -0.35) {
      const tf = Math.min(1, (-zn - 0.35) / 0.65);
      endCurve *= 1.0 - 0.06 * tf * tf;
    }

    // 2) 腰線以上車窗／車頂內收（Tumblehome）
    let tumble = 1.0;
    if (y > beltY) {
      const ty = Math.min(1, (y - beltY) / Math.max(0.25, yMax - beltY));
      tumble = 1.0 - 0.14 * Math.pow(ty, 1.3);
    }

    // 3) 下門檻內縮 + 前後輪拱微外擴
    let rocker = 1.0;
    if (y < yMin + ySpan * 0.24) {
      const tr = 1.0 - (y - yMin) / (ySpan * 0.24);
      rocker = 1.0 - 0.07 * Math.pow(tr, 1.4);
    }
    let flare = 1.0;
    if (y > yMin + ySpan * 0.2 && y < beltY + 0.08) {
      const arch = Math.max(0, 1 - Math.min(Math.abs(zn + 0.62), Math.abs(zn - 0.62)) / 0.28);
      flare = 1.0 + 0.04 * arch * arch;
    }

    x = x * endCurve * tumble * rocker * flare;
    // 4) 車頂／引擎蓋柔和穹頂弧度
    if (y > beltY - 0.06) {
      y += (1.0 - xn * xn) * 0.04;
    }
    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function hashCarId(id = '') {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * 專屬經典／代表性車型 3D 輪廓覆寫（一眼看出是這台車的車身比例與專屬部件）
 */
const CAR_SHAPE_OVERRIDES = {
  // 方盒子越野：G-Class / Jimny（垂直尾門 + 外掛全尺寸備胎）
  'mb-g-class': {
    base: 'suv',
    pts: [
      [-2.32, 0.42], [-2.28, 1.06], [-1.96, 1.18], [-1.02, 1.24],
      [-0.78, 1.92], [1.96, 1.92], [2.16, 1.82], [2.18, 0.48], [2.04, 0.36], [-2.12, 0.36],
    ],
    glassPts: [
      [-0.90, 1.28], [-0.72, 1.82], [1.90, 1.82], [2.06, 1.72], [2.08, 1.28], [-0.82, 1.24],
    ],
    wheelR: 0.44,
    spareTire: true,
    rails: false,
    spokeCount: 6,
    widthScale: 1.08,
  },
  'suzuki-jimny': {
    base: 'suv',
    pts: [
      [-1.78, 0.38], [-1.74, 0.92], [-1.42, 1.04], [-0.78, 1.10],
      [-0.58, 1.66], [1.46, 1.66], [1.62, 1.56], [1.64, 0.44], [1.50, 0.34], [-1.62, 0.34],
    ],
    glassPts: [
      [-0.68, 1.14], [-0.52, 1.58], [1.40, 1.58], [1.52, 1.50], [1.54, 1.14], [-0.62, 1.10],
    ],
    wheelY: [-1.14, 1.14],
    wheelR: 0.36,
    rearZ: 1.72,
    spareTire: true,
    rails: false,
    lengthScale: 0.92,
    widthScale: 0.88,
  },
  'kia-ev9': {
    base: 'ev',
    pts: [
      [-2.42, 0.34], [-2.38, 0.90], [-2.02, 1.06], [-1.05, 1.14],
      [-0.52, 1.74], [1.86, 1.74], [2.28, 1.58], [2.36, 0.98], [2.38, 0.42], [2.20, 0.30], [-2.22, 0.30],
    ],
    glassPts: [
      [-0.96, 1.18], [-0.46, 1.66], [1.80, 1.66], [2.18, 1.52], [2.24, 1.14], [-0.84, 1.14],
    ],
    wheelY: [-1.52, 1.52],
    wheelR: 0.42,
    rearZ: 2.46,
    tailY: 1.08,
    widthScale: 1.06,
  },
  // 經典 90s 低寬房車：Cefiro A32 / Civic K8 / E39 / E46
  'nissan-cefiro-a32': {
    base: 'sedan',
    pts: [
      [-2.36, 0.28], [-2.30, 0.62], [-1.96, 0.80], [-1.05, 0.90],
      [-0.32, 1.36], [0.76, 1.37], [1.46, 0.98], [2.24, 0.90],
      [2.36, 0.74], [2.36, 0.36], [2.16, 0.24], [-2.16, 0.24],
    ],
    rearZ: 2.44,
    tailY: 0.76,
    spokeCount: 7,
    sharkFin: null,
  },
  'honda-civic-k8': {
    base: 'sedan',
    pts: [
      [-2.14, 0.24], [-2.08, 0.54], [-1.72, 0.72], [-0.94, 0.82],
      [-0.28, 1.28], [0.68, 1.28], [1.28, 0.92], [1.98, 0.84],
      [2.14, 0.68], [2.14, 0.32], [1.94, 0.22], [-1.94, 0.22],
    ],
    rearZ: 2.22,
    tailY: 0.72,
    wing: true,
    wingHeight: 0.98,
    sharkFin: null,
    spokeCount: 6,
  },
  'subaru-impreza-gc8': {
    base: 'sedan',
    wing: true,
    wingHeight: 1.24,
    sharkFin: null,
    spokeCount: 6,
    caliperColor: 0xd9a11e,
  },
  'porsche-911-gt3': {
    base: 'supercar',
    pts: [
      [-2.24, 0.20], [-2.16, 0.50], [-1.78, 0.72], [-1.06, 0.80],
      [-0.36, 1.22], [0.58, 1.20], [1.56, 0.90], [2.16, 0.82],
      [2.24, 0.62], [2.24, 0.28], [2.04, 0.18], [-2.02, 0.18],
    ],
    wing: true,
    wingHeight: 1.24,
    widthScale: 1.06,
    spokeCount: 7,
    caliperColor: 0xe3b319,
  },
  'nissan-gtr-r35': {
    base: 'supercar',
    pts: [
      [-2.32, 0.24], [-2.26, 0.56], [-1.90, 0.78], [-1.08, 0.86],
      [-0.34, 1.32], [0.64, 1.30], [1.46, 0.96], [2.22, 0.90],
      [2.32, 0.70], [2.32, 0.32], [2.12, 0.22], [-2.10, 0.22],
    ],
    wing: true,
    wingHeight: 1.18,
    spokeCount: 6,
    caliperColor: 0xe6841c,
  },
  // 可愛短軸距迷你掀背
  'nissan-march-k11': {
    base: 'hatch',
    pts: [
      [-1.78, 0.28], [-1.72, 0.62], [-1.42, 0.84], [-0.72, 0.96],
      [-0.18, 1.44], [1.08, 1.44], [1.52, 1.26], [1.74, 0.78],
      [1.74, 0.36], [1.56, 0.24], [-1.58, 0.24],
    ],
    wheelY: [-1.10, 1.10],
    wheelR: 0.30,
    rearZ: 1.82,
    roofSpoiler: null,
    sharkFin: null,
    widthScale: 0.90,
  },
  'mini-cooper-se': {
    base: 'ev',
    pts: [
      [-1.82, 0.26], [-1.76, 0.62], [-1.42, 0.84], [-0.76, 0.94],
      [-0.26, 1.38], [1.14, 1.38], [1.58, 1.26], [1.78, 0.78],
      [1.78, 0.34], [1.60, 0.22], [-1.60, 0.22],
    ],
    wheelY: [-1.16, 1.16],
    wheelR: 0.32,
    rearZ: 1.86,
    widthScale: 0.93,
  },
  // 高頂豪華 MPV：Alphard / LM / Delica
  'toyota-alphard-40': {
    base: 'mpv',
    widthScale: 1.04,
    spokeCount: 7,
  },
  'lexus-lm': {
    base: 'mpv',
    widthScale: 1.06,
    spokeCount: 8,
  },
  // 弓形超低風阻純電：EQS / EQE / IONIQ 6
  'mb-eqs': {
    base: 'ev',
    pts: [
      [-2.44, 0.26], [-2.36, 0.62], [-1.96, 0.84], [-1.12, 1.02],
      [-0.36, 1.44], [0.68, 1.48], [1.58, 1.28], [2.28, 0.96],
      [2.42, 0.76], [2.42, 0.34], [2.20, 0.24], [-2.20, 0.24],
    ],
    rearZ: 2.50,
    widthScale: 1.05,
    spokeCount: 7,
  },
  'hyundai-ioniq-6': {
    base: 'ev',
    wing: true,
    wingHeight: 0.98,
    spokeCount: 6,
  },
  // Tesla Cybertruck 不鏽鋼三角楔形皮卡
  'tesla-cybertruck': {
    base: 'truck',
    pts: [
      [-2.58, 0.42], [-2.52, 0.96], [-0.42, 1.88], [2.46, 1.24],
      [2.54, 1.12], [2.52, 0.46], [2.32, 0.36], [-2.38, 0.36],
    ],
    glassPts: [
      [-1.78, 1.26], [-0.40, 1.80], [1.08, 1.48], [1.08, 1.26], [-1.72, 1.20],
    ],
    wheelY: [-1.62, 1.62],
    wheelR: 0.46,
    rearZ: 2.60,
    tailY: 1.12,
    widthScale: 1.09,
    spokeCount: 7,
    sharkFin: null,
  },
  // Land Rover Defender 硬派方盒越野（外掛備胎）
  'land-rover-defender': {
    base: 'suv',
    pts: [
      [-2.28, 0.40], [-2.24, 1.04], [-1.92, 1.16], [-0.98, 1.22],
      [-0.72, 1.90], [1.94, 1.90], [2.16, 1.80], [2.18, 0.46], [2.04, 0.34], [-2.10, 0.34],
    ],
    glassPts: [
      [-0.86, 1.26], [-0.68, 1.80], [1.88, 1.80], [2.04, 1.70], [2.06, 1.26], [-0.78, 1.22],
    ],
    wheelR: 0.44,
    spareTire: true,
    rails: true,
    spokeCount: 5,
    widthScale: 1.06,
  },
};

function buildWheel(radius, width, isSport, mats, spokeCount = 5) {
  const hub = new THREE.Group();
  hub.name = 'Wheel_Assembly';

  // Rounded tire profile
  const tGeo = new THREE.CylinderGeometry(radius, radius, width, 32);
  tGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tGeo, mats.tire);
  tire.castShadow = true;
  tire.receiveShadow = true;
  hub.add(tire);

  // Dark inner barrel
  const bGeo = new THREE.CylinderGeometry(radius * 0.7, radius * 0.7, width * 0.88, 28);
  bGeo.rotateZ(Math.PI / 2);
  hub.add(new THREE.Mesh(bGeo, mats.cavity));

  // Brake disc
  const dGeo = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, 0.05, 24);
  dGeo.rotateZ(Math.PI / 2);
  const disc = new THREE.Mesh(dGeo, mats.brake);
  disc.position.x = width * 0.08;
  hub.add(disc);

  // Outer alloy lip & dynamic multi-spoke pattern
  for (const s of [-1, 1]) {
    const lipGeo = new THREE.TorusGeometry(radius * 0.66, 0.024, 12, 32);
    lipGeo.rotateY(Math.PI / 2);
    const lip = new THREE.Mesh(lipGeo, mats.rim);
    lip.position.x = s * (width * 0.46);
    hub.add(lip);

    for (let i = 0; i < spokeCount; i += 1) {
      const ang = (i / spokeCount) * Math.PI * 2;
      const twin = spokeCount <= 6 ? [-0.085, 0.085] : [0];
      for (const off of twin) {
        const a = ang + off;
        const spoke = new THREE.Mesh(
          new THREE.BoxGeometry(0.032, 0.036, radius * 0.58),
          mats.rim
        );
        spoke.position.set(
          s * (width * 0.45),
          Math.sin(a) * radius * 0.34,
          Math.cos(a) * radius * 0.34
        );
        spoke.rotation.x = -a;
        hub.add(spoke);
      }
    }

    const capGeo = new THREE.CylinderGeometry(radius * 0.14, radius * 0.14, 0.045, 16);
    capGeo.rotateZ(Math.PI / 2);
    const cap = new THREE.Mesh(capGeo, mats.rim);
    cap.position.x = s * (width * 0.47);
    hub.add(cap);
  }

  if (isSport) {
    const cal = new THREE.Mesh(new THREE.BoxGeometry(0.11, radius * 0.28, radius * 0.18), mats.caliper);
    cal.position.set(width * 0.14, radius * 0.26, radius * 0.32);
    hub.userData.hasCaliper = true;
    hub.add(cal);
  }

  return hub;
}

function addTailLights(group, car, spec, mats) {
  const { rearZ, tailY, halfW } = spec;
  const style = car?.taillight || 'narrow-bar';

  // Dark smoked housing base
  const housingW = style === 'vertical-l' ? 0.34 : halfW * 1.72;
  if (style === 'vertical-l') {
    for (const sx of [-1, 1]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.52, 0.12), mats.tailHousing);
      h.position.set(sx * (halfW - 0.14), tailY + 0.12, rearZ);
      group.add(h);

      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.44, 0.05), mats.tailGlow);
      vBar.position.set(sx * (halfW - 0.12), tailY + 0.14, rearZ + 0.055);
      group.add(vBar);

      const lBar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.075, 0.05), mats.tailGlow);
      lBar.position.set(sx * (halfW - 0.22), tailY - 0.06, rearZ + 0.055);
      group.add(lBar);
    }
    return;
  }

  const housing = new THREE.Mesh(new THREE.BoxGeometry(housingW, 0.16, 0.12), mats.tailHousing);
  housing.position.set(0, tailY, rearZ);
  group.add(housing);

  if (style === 'quad-circle') {
    for (const sx of [-1, 1]) {
      for (const [dx, r] of [[0.20, 0.072], [0.39, 0.062]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.018, 10, 24), mats.tailGlow);
        ring.position.set(sx * (halfW - dx), tailY, rearZ + 0.06);
        group.add(ring);
      }
    }
  } else if (style === 'pixel-bar') {
    const count = 14;
    for (let i = 0; i < count; i += 1) {
      const px = -housingW * 0.45 + (i / (count - 1)) * housingW * 0.9;
      if (Math.abs(px) < 0.22) continue;
      const cell = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.075, 0.05), mats.tailGlow);
      cell.position.set(px, tailY, rearZ + 0.055);
      group.add(cell);
    }
  } else if (style === 'y-supercar') {
    for (const sx of [-1, 1]) {
      const main = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.05), mats.tailGlow);
      main.position.set(sx * (halfW - 0.34), tailY, rearZ + 0.055);
      group.add(main);
      const up = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.05), mats.tailGlow);
      up.position.set(sx * (halfW - 0.18), tailY + 0.055, rearZ + 0.055);
      up.rotation.z = sx * 0.55;
      group.add(up);
      const dn = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.05), mats.tailGlow);
      dn.position.set(sx * (halfW - 0.18), tailY - 0.055, rearZ + 0.055);
      dn.rotation.z = -sx * 0.55;
      group.add(dn);
    }
  } else if (style === 'full-blade' || style === 'porsche-bar' || style === 'gt-wing') {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(housingW - 0.08, 0.052, 0.05), mats.tailGlow);
    blade.position.set(0, tailY, rearZ + 0.055);
    group.add(blade);
  } else {
    // Classic dual tail lamps + center garnish (e.g., Cefiro burgundy bar, Altis chrome)
    for (const sx of [-1, 1]) {
      const red = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.075, 0.05), mats.tailGlow);
      red.position.set(sx * (halfW - 0.36), tailY + 0.025, rearZ + 0.055);
      group.add(red);
      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.045), mats.reverseLight);
      rev.position.set(sx * (halfW - 0.44), tailY - 0.042, rearZ + 0.052);
      group.add(rev);
    }
    const garnish = new THREE.Mesh(new THREE.BoxGeometry(housingW * 0.44, 0.028, 0.04), mats.chrome);
    garnish.position.set(0, tailY, rearZ + 0.055);
    group.add(garnish);
  }
}

/**
 * 高解析動態車尾廠徽與車型銘牌貼圖（讓每台 3D 車尾都能一眼認出品牌與車型）
 */
export function createRearBadgeTexture(car, isEv) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);

  const brand = (car?.brand || 'CAR').toUpperCase();
  const model = (car?.model || '').toUpperCase();
  const cx = c.width / 2;

  // 若為 Cefiro A32 等經典貫穿酒紅飾板車款，畫出經典白字銘牌
  if (car?.id === 'nissan-cefiro-a32') {
    ctx.fillStyle = 'rgba(110, 22, 30, 0.96)';
    ctx.fillRect(0, 122, c.width, 108);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = '900 78px "Space Grotesk", sans-serif';
    ctx.strokeStyle = 'rgba(16, 16, 20, 0.92)';
    ctx.lineWidth = 12;
    ctx.strokeText('C  E  F  I  R  O', cx, 176);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('C  E  F  I  R  O', cx, 176);

    ctx.font = '900 58px "Space Grotesk", sans-serif';
    ctx.strokeText('N I S S A N', cx, 66);
    ctx.fillStyle = '#ffd400';
    ctx.fillText('N I S S A N', cx, 66);
  } else {
    // 放大＋高對比黑框黃白字（無論白車、銀車或黑車都一眼清晰）
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    const spacedBrand = brand.split('').join(' ');
    ctx.font = '900 62px "Space Grotesk", "Noto Sans TC", sans-serif';
    ctx.strokeStyle = 'rgba(16, 18, 22, 0.96)';
    ctx.lineWidth = 16;
    ctx.strokeText(spacedBrand, cx, 72);
    ctx.fillStyle = '#ffd400';
    ctx.fillText(spacedBrand, cx, 72);

    // 車型主標
    ctx.font = '900 92px "Space Grotesk", "Noto Sans TC", sans-serif';
    ctx.lineWidth = 20;
    ctx.strokeText(model.slice(0, 16), cx, 164);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(model.slice(0, 16), cx, 164);
  }

  // 右下角動力／性能副標
  ctx.shadowBlur = 4;
  ctx.textAlign = 'right';
  ctx.font = '800 32px "Space Grotesk", sans-serif';
  if (isEv) {
    ctx.fillStyle = '#53c2ff';
    ctx.fillText('EV', c.width - 54, 218);
  } else if (car?.rarity === 'SR' || car?.rarity === 'SSR') {
    ctx.fillStyle = '#ff4b3a';
    ctx.fillText(car.rarity === 'SSR' ? 'GT' : 'SPORT', c.width - 54, 218);
  } else if ((car?.model || '').includes('Hybrid') || (car?.model || '').includes('e:HEV')) {
    ctx.fillStyle = '#53c2ff';
    ctx.fillText('HYBRID', c.width - 54, 218);
  }

  // 左下角世代年份小標
  if (car?.yearRange) {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(240, 240, 236, 0.88)';
    ctx.font = '600 24px "Space Grotesk", sans-serif';
    ctx.fillText(car.yearRange, 54, 218);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 台灣風格裝飾車牌貼圖（純視覺情境用，不含真實個資）
 */
function createPlateTexture(car, isEv) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 224;
  const ctx = c.getContext('2d');
  // 電動車使用藍底白字識別；一般車使用白底黑字
  ctx.fillStyle = isEv ? '#1565c0' : '#f5f5f2';
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = isEv ? '#ffffff' : '#252629';
  ctx.lineWidth = isEv ? 14 : 10;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);

  ctx.fillStyle = isEv ? '#ffffff' : '#18191b';
  ctx.font = '700 26px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isEv ? '電 動 車' : '離 它 遠 一 點', c.width / 2, 48);

  const code = isEv ? 'E A A' : 'K E P';
  const num = String(((car?.minWan || 45) * 137 + (car?.maxWan || 88) * 19) % 8999 + 1000);
  ctx.font = '900 110px "Space Grotesk", monospace';
  ctx.fillText(`${code.replace(/\s+/g, '')}-${num}`, c.width / 2, 158);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 立體品牌小圓徽章貼圖（置於尾門上方中央）
 */
function createEmblemTexture(car, isEv) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const initial = (car?.brand || 'C').charAt(0).toUpperCase();
  ctx.beginPath();
  ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.fillStyle = '#1b1d21';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = isEv ? '#45b6ff' : '#dce0e6';
  ctx.stroke();

  ctx.fillStyle = '#f5f6f8';
  ctx.font = '800 58px "Space Grotesk", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initial, 64, 67);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 從實拍照片的車身板件區域以顏色直方圖分群取出最接近實車的烤漆主色
 * （避開天空、後擋風玻璃、車牌與路面陰影；正確保留白車、黑車、銀車與飽和車色）
 */
export function extractDominantColor(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.startsWith('data:image/svg')) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        const sw = 48;
        const sh = 48;
        c.width = sw;
        c.height = sh;
        const ctx = c.getContext('2d');
        // 取車身中下段區域（避開上方後擋玻璃與最下方柏油影子）
        const sx = img.width * 0.22;
        const sy = img.height * 0.42;
        const rw = img.width * 0.56;
        const rh = img.height * 0.30;
        ctx.drawImage(img, sx, sy, rw, rh, 0, 0, sw, sh);
        const data = ctx.getImageData(0, 0, sw, sh).data;

        const bucketStep = 24;
        const buckets = new Map();
        let darkPixels = 0;
        let brightPixels = 0;
        let validTotal = 0;

        for (let y = 0; y < sh; y += 1) {
          for (let x = 0; x < sw; x += 1) {
            // 跳過中央偏下常見車牌矩形區域（x: 34%~66%, y: 40%~82%）
            const nx = x / sw;
            const ny = y / sh;
            if (nx > 0.34 && nx < 0.66 && ny > 0.40 && ny < 0.82) continue;

            const idx = (y * sw + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const lum = r * 0.299 + g * 0.587 + b * 0.114;
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const sat = maxC - minC;

            validTotal += 1;
            if (lum < 48) darkPixels += 1;
            if (lum > 205 && sat < 35) brightPixels += 1;

            // 中央權重略高於邊緣，降低背景干擾
            const edgeDist = Math.abs(nx - 0.5);
            let weight = edgeDist < 0.32 ? 1.25 : 0.8;
            // 有彩度的車漆給予適度加權，避免被大面積灰暗陰影搶走
            if (sat > 42) weight *= 1.3;
            // 略微降權過亮死白反光與極暗死黑
            if (lum > 246 || lum < 14) weight *= 0.45;

            const br = Math.min(10, Math.round(r / bucketStep));
            const bg = Math.min(10, Math.round(g / bucketStep));
            const bb = Math.min(10, Math.round(b / bucketStep));
            const key = `${br},${bg},${bb}`;
            let entry = buckets.get(key);
            if (!entry) {
              entry = { br, bg, bb, w: 0, rs: 0, gs: 0, bs: 0, count: 0 };
              buckets.set(key, entry);
            }
            entry.w += weight;
            entry.rs += r * weight;
            entry.gs += g * weight;
            entry.bs += b * weight;
            entry.count += 1;
          }
        }

        if (validTotal === 0 || buckets.size === 0) {
          resolve(null);
          return;
        }

        // 若明顯是純黑／深炭車，直接回傳自然金屬深色避免誤吸反光白斑
        if (darkPixels / validTotal > 0.62) {
          resolve('#1c2026');
          return;
        }
        // 若明顯是珍珠白／純白車，確保亮度乾淨不發灰
        if (brightPixels / validTotal > 0.52) {
          resolve('#eef0f2');
          return;
        }

        let best = null;
        for (const entry of buckets.values()) {
          if (!best || entry.w > best.w) best = entry;
        }

        // 合併主色群周圍相鄰色階取得更平順精準的真實車漆 RGB
        let totalW = 0;
        let rs = 0;
        let gs = 0;
        let bs = 0;
        for (const entry of buckets.values()) {
          if (
            Math.abs(entry.br - best.br) <= 1 &&
            Math.abs(entry.bg - best.bg) <= 1 &&
            Math.abs(entry.bb - best.bb) <= 1
          ) {
            totalW += entry.w;
            rs += entry.rs;
            gs += entry.gs;
            bs += entry.bs;
          }
        }

        const rr = Math.min(248, Math.max(18, Math.round(rs / totalW)));
        const gg = Math.min(248, Math.max(18, Math.round(gs / totalW)));
        const bb = Math.min(248, Math.max(18, Math.round(bs / totalW)));
        resolve(
          `#${rr.toString(16).padStart(2, '0')}${gg.toString(16).padStart(2, '0')}${bb.toString(16).padStart(2, '0')}`
        );
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function buildProceduralCar3D(car, options = {}) {
  const { overrideColor = null } = options;
  const kind = pickModelKind(car);
  const isEv = isEvVehicle(car);
  const isSport = car?.rarity === 'SR' || car?.rarity === 'SSR' || kind === 'supercar';
  // 直接套用實拍車漆原色，不做額外飽和度／亮度偏移
  const bodyColor = new THREE.Color(overrideColor || car?.colorHex || '#dcdad4');
  const bodyLum = 0.299 * bodyColor.r + 0.587 * bodyColor.g + 0.114 * bodyColor.b;

  const mats = {
    paint: new THREE.MeshPhysicalMaterial({
      name: 'CarPaint',
      color: bodyColor,
      metalness: bodyLum > 0.65 ? 0.08 : 0.14,
      roughness: 0.2,
      clearcoat: 0.9,
      clearcoatRoughness: 0.04,
      envMapIntensity: bodyLum > 0.65 ? 0.95 : 1.15,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      name: 'Glass',
      color: 0x0b121a,
      metalness: 0.2,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.8,
    }),
    trim: new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.55, metalness: 0.2 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.9, metalness: 0.0 }),
    cavity: new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.95, metalness: 0.0 }),
    brake: new THREE.MeshStandardMaterial({ color: 0x8b8e93, roughness: 0.32, metalness: 0.88 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.16, metalness: 0.94, envMapIntensity: 1.6 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe6e9ed, roughness: 0.12, metalness: 0.96, envMapIntensity: 1.6 }),
    caliper: new THREE.MeshStandardMaterial({ color: 0xd43124, roughness: 0.32, metalness: 0.3 }),
    plate: new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.48, metalness: 0.05 }),
    tailHousing: new THREE.MeshPhysicalMaterial({
      color: 0x240707,
      roughness: 0.15,
      metalness: 0.25,
      clearcoat: 1.0,
    }),
    tailGlow: new THREE.MeshStandardMaterial({
      color: 0xff2b1f,
      emissive: 0xff1e12,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    }),
    reverseLight: new THREE.MeshStandardMaterial({
      color: 0xf2eee4,
      emissive: 0xffeccf,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    }),
    headGlow: new THREE.MeshStandardMaterial({
      color: 0xfff8e6,
      emissive: 0xfff0cc,
      emissiveIntensity: 1.6,
      roughness: 0.1,
    }),
    evAccent: new THREE.MeshStandardMaterial({
      color: 0x2ca2f0,
      emissive: 0x1c84d4,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }),
  };

  // Profile specs: [x=-front ... x=+rear, y=up]
  const specs = {
    sedan: {
      pts: [
        [-2.24, 0.28], [-2.18, 0.62], [-1.85, 0.82], [-1.02, 0.92],
        [-0.25, 1.38], [0.72, 1.40], [1.38, 1.02], [2.10, 0.94],
        [2.26, 0.78], [2.26, 0.36], [2.06, 0.24], [-2.04, 0.24],
      ],
      glassPts: [
        [-0.92, 0.95], [-0.22, 1.31], [0.68, 1.33], [1.30, 0.99], [1.14, 0.91], [-0.82, 0.91],
      ],
      width: 1.62,
      glassW: 1.46,
      wheelY: [-1.36, 1.38],
      wheelR: 0.34,
      wheelX: 0.88,
      rearZ: 2.34,
      tailY: 0.78,
      plateY: 0.56,
      halfW: 0.92,
      wing: false,
      trunkLip: true,
      sharkFin: [0, 1.48, 0.54],
      mirrorY: 0.96,
      mirrorZ: -0.58,
      doors: 4,
    },
    wagon: {
      pts: [
        [-2.28, 0.27], [-2.22, 0.62], [-1.88, 0.82], [-1.04, 0.92],
        [-0.28, 1.42], [1.58, 1.41], [2.04, 1.24], [2.26, 0.84],
        [2.28, 0.36], [2.08, 0.24], [-2.06, 0.24],
      ],
      glassPts: [
        [-0.94, 0.96], [-0.22, 1.35], [1.52, 1.34], [1.96, 1.20], [2.08, 0.95], [-0.82, 0.92],
      ],
      width: 1.66,
      glassW: 1.50,
      wheelY: [-1.38, 1.40],
      wheelR: 0.35,
      wheelX: 0.90,
      rearZ: 2.36,
      tailY: 0.84,
      plateY: 0.54,
      halfW: 0.94,
      rails: true,
      railY: 1.49,
      railLen: 2.28,
      railZ: 0.62,
      roofSpoiler: [0, 1.48, 1.98],
      sharkFin: [0, 1.50, 1.28],
      mirrorY: 0.96,
      mirrorZ: -0.58,
      doors: 4,
    },
    suv: {
      pts: [
        [-2.28, 0.34], [-2.22, 0.76], [-1.92, 0.98], [-0.95, 1.08],
        [-0.26, 1.68], [1.46, 1.68], [1.96, 1.52], [2.24, 1.04],
        [2.28, 0.44], [2.10, 0.30], [-2.08, 0.30],
      ],
      glassPts: [
        [-0.86, 1.12], [-0.22, 1.58], [1.40, 1.60], [1.86, 1.46], [2.02, 1.10], [-0.74, 1.08],
      ],
      width: 1.72,
      glassW: 1.56,
      wheelY: [-1.4, 1.4],
      wheelR: 0.40,
      wheelX: 0.93,
      rearZ: 2.36,
      tailY: 1.02,
      plateY: 0.82,
      halfW: 0.97,
      wing: false,
      rails: true,
      sharkFin: [0, 1.76, 1.24],
      mirrorY: 1.18,
      mirrorZ: -0.60,
    },
    hatch: {
      pts: [
        [-1.96, 0.28], [-1.90, 0.64], [-1.62, 0.84], [-0.82, 0.96],
        [-0.18, 1.44], [1.26, 1.46], [1.74, 1.28], [1.96, 0.82],
        [1.96, 0.36], [1.78, 0.24], [-1.78, 0.24],
      ],
      glassPts: [
        [-0.72, 1.00], [-0.14, 1.38], [1.22, 1.39], [1.66, 1.24], [1.76, 0.96], [-0.62, 0.94],
      ],
      width: 1.60,
      glassW: 1.44,
      wheelY: [-1.22, 1.24],
      wheelR: 0.34,
      wheelX: 0.87,
      rearZ: 2.04,
      tailY: 0.84,
      plateY: 0.54,
      halfW: 0.91,
      roofSpoiler: [0, 1.52, 1.74],
      sharkFin: [0, 1.54, 1.02],
      mirrorY: 0.98,
      mirrorZ: -0.52,
    },
    mpv: {
      pts: [
        [-2.34, 0.30], [-2.30, 0.80], [-2.02, 1.06], [-1.42, 1.18],
        [-0.92, 1.82], [1.92, 1.84], [2.26, 1.70], [2.36, 1.02],
        [2.36, 0.38], [2.16, 0.28], [-2.14, 0.28],
      ],
      glassPts: [
        [-1.34, 1.22], [-0.88, 1.74], [1.86, 1.75], [2.18, 1.62], [2.26, 1.18], [-1.24, 1.16],
      ],
      width: 1.70,
      glassW: 1.58,
      wheelY: [-1.48, 1.48],
      wheelR: 0.36,
      wheelX: 0.92,
      rearZ: 2.44,
      tailY: 1.08,
      plateY: 0.78,
      halfW: 0.96,
      mirrorY: 1.20,
      mirrorZ: -0.84,
    },
    truck: {
      pts: [
        [-2.48, 0.38], [-2.42, 0.94], [-2.18, 1.10], [-1.36, 1.16],
        [-0.86, 1.74], [0.46, 1.74], [0.64, 1.18], [2.42, 1.18],
        [2.50, 0.98], [2.48, 0.42], [2.30, 0.34], [-2.28, 0.34],
      ],
      glassPts: [
        [-1.26, 1.20], [-0.80, 1.66], [0.38, 1.66], [0.52, 1.20], [-1.16, 1.16],
      ],
      width: 1.74,
      glassW: 1.56,
      wheelY: [-1.56, 1.56],
      wheelR: 0.43,
      wheelX: 0.95,
      rearZ: 2.58,
      tailY: 0.90,
      plateY: 0.48,
      halfW: 0.98,
      bedLiner: true,
      sharkFin: [0, 1.82, 0.06],
      mirrorY: 1.26,
      mirrorZ: -0.78,
    },
    ev: {
      pts: [
        [-2.28, 0.28], [-2.20, 0.64], [-1.82, 0.84], [-1.18, 0.94],
        [-0.42, 1.40], [0.62, 1.44], [1.46, 1.24], [2.18, 0.96],
        [2.28, 0.78], [2.28, 0.36], [2.08, 0.24], [-2.08, 0.24],
      ],
      glassPts: [
        [-1.08, 0.98], [-0.38, 1.34], [0.58, 1.38], [1.38, 1.20], [1.66, 0.98], [-0.96, 0.94],
      ],
      width: 1.68,
      glassW: 1.52,
      wheelY: [-1.38, 1.40],
      wheelR: 0.36,
      wheelX: 0.91,
      rearZ: 2.36,
      tailY: 0.84,
      plateY: 0.56,
      halfW: 0.95,
      mirrorY: 0.96,
      mirrorZ: -0.58,
    },
    supercar: {
      pts: [
        [-2.28, 0.20], [-2.20, 0.48], [-1.82, 0.68], [-1.14, 0.78],
        [-0.38, 1.18], [0.62, 1.16], [1.48, 0.90], [2.18, 0.84],
        [2.28, 0.64], [2.28, 0.28], [2.08, 0.18], [-2.08, 0.18],
      ],
      glassPts: [
        [-1.02, 0.82], [-0.36, 1.12], [0.54, 1.11], [1.20, 0.88], [-0.92, 0.78],
      ],
      width: 1.78,
      glassW: 1.44,
      wheelY: [-1.36, 1.40],
      wheelR: 0.35,
      wheelX: 0.97,
      rearZ: 2.36,
      tailY: 0.74,
      plateY: 0.50,
      halfW: 1.0,
      wing: true,
      mirrorY: 0.88,
      mirrorZ: -0.58,
    },
  };

  const override = CAR_SHAPE_OVERRIDES[car?.id] || {};
  const seed = hashCarId(car?.id || car?.model || 'default');
  const baseSpec = specs[override.base || kind] || specs.sedan;
  const s = { ...baseSpec, ...override };
  const spokeCount = s.spokeCount || [5, 6, 7][seed % 3];
  const widthScale = s.widthScale || (0.96 + ((seed >> 3) % 9) * 0.012);
  const lengthScale = s.lengthScale || (0.97 + ((seed >> 5) % 7) * 0.011);

  if (s.caliperColor) {
    mats.caliper.color.setHex(s.caliperColor);
  }

  const group = new THREE.Group();

  // Sculpted body & greenhouse glass
  group.add(createExtrudedBody(s.pts, s.width * widthScale, mats.paint, 0.12));
  group.add(createExtrudedBody(s.glassPts, s.glassW * widthScale, mats.glass, 0.04));

  // Rear diffuser / lower trim
  const diffuser = new THREE.Mesh(
    new THREE.BoxGeometry(s.halfW * 1.78, 0.18, 0.18),
    mats.trim
  );
  diffuser.position.set(0, 0.30, s.rearZ - 0.06);
  group.add(diffuser);

  // Tail lights matching car.taillight
  addTailLights(group, car, s, mats);

  // Headlights
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.10, 0.09), mats.headGlow);
    hl.position.set(sx * (s.halfW - 0.28), s.tailY - 0.08, -s.rearZ + 0.06);
    group.add(hl);
  }

  // License plate recess + plate
  const plateRecess = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.21, 0.03), mats.cavity);
  plateRecess.position.set(0, s.plateY, s.rearZ + 0.015);
  group.add(plateRecess);

  const plateTex = createPlateTexture(car, isEv);
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.20, 0.03),
    new THREE.MeshBasicMaterial({ map: plateTex })
  );
  plate.position.set(0, s.plateY, s.rearZ + 0.04);
  group.add(plate);

  // 高解析動態車型銘牌字標（不顯示車商圓形 Mark）
  const badgeTex = createRearBadgeTexture(car, isEv);
  const badgePanel = new THREE.Mesh(
    new THREE.PlaneGeometry(s.halfW * 1.66, 0.48),
    new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true })
  );
  badgePanel.position.set(0, s.tailY + (kind === 'mpv' ? 0.34 : 0.25), s.rearZ + 0.075);
  group.add(badgePanel);

  // 第三煞車燈（高位 LED 條）
  const thirdBrakeY =
    kind === 'mpv' ? 1.78 : kind === 'suv' ? 1.64 : kind === 'hatch' ? 1.46 : kind === 'supercar' ? 1.12 : 1.32;
  const thirdBrake = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.032, 0.04),
    mats.tailGlow
  );
  thirdBrake.position.set(0, thirdBrakeY, s.rearZ - (kind === 'sedan' || kind === 'ev' ? 0.92 : 0.42));
  group.add(thirdBrake);

  // 後保桿金屬防刮飾板（休旅／商旅／房車層次細節）
  const sillTrim = new THREE.Mesh(
    new THREE.BoxGeometry(s.halfW * 1.18, 0.03, 0.06),
    mats.chrome
  );
  sillTrim.position.set(0, 0.40, s.rearZ + 0.02);
  group.add(sillTrim);

  // Rear bumper reflectors
  for (const sx of [-1, 1]) {
    const refl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.04), mats.tailGlow);
    refl.position.set(sx * (s.halfW - 0.24), 0.38, s.rearZ + 0.01);
    group.add(refl);
  }

  // Sculpted side skirts & wheel arch flares
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.10, 0.12, Math.abs(s.wheelY[1] - s.wheelY[0]) - s.wheelR * 1.4),
      mats.trim
    );
    skirt.position.set(sx * (s.halfW - 0.03), 0.28, (s.wheelY[0] + s.wheelY[1]) / 2);
    group.add(skirt);

    for (const wz of s.wheelY) {
      const archGeo = new THREE.TorusGeometry(s.wheelR + 0.055, 0.042, 8, 22, Math.PI);
      archGeo.rotateY(Math.PI / 2);
      const arch = new THREE.Mesh(archGeo, mats.trim);
      arch.position.set(sx * (s.wheelX + 0.03), s.wheelR + 0.02, wz);
      group.add(arch);
    }

    // Flush door handles
    for (const dz of [-0.18, 0.68]) {
      if (kind === 'supercar' && dz > 0.2) continue;
      if (kind === 'truck' && dz > 0.45) continue;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.22), mats.chrome);
      handle.position.set(sx * (s.halfW - 0.01), s.mirrorY - 0.08, dz);
      group.add(handle);
    }
  }

  // Panoramic dark glass roof (looks awesome from 45° & top-down view)
  const roofY = kind === 'mpv' ? 1.88 : kind === 'suv' ? 1.72 : kind === 'truck' ? 1.78 : kind === 'supercar' ? 1.22 : 1.45;
  const roofLen = kind === 'mpv' ? 2.2 : kind === 'suv' ? 1.8 : kind === 'truck' ? 0.92 : 1.32;
  const roofZ = kind === 'truck' ? -0.25 : 0.26;
  const sunroof = new THREE.Mesh(
    new THREE.BoxGeometry(s.glassW * 0.78, 0.04, roofLen),
    mats.glass
  );
  sunroof.position.set(0, roofY, roofZ);
  group.add(sunroof);

  // Rear wiper on SUV / Hatch / MPV
  if (kind === 'suv' || kind === 'hatch' || kind === 'mpv') {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.025, 0.03), mats.trim);
    wiper.position.set(0.18, s.tailY + 0.28, s.rearZ - 0.06);
    wiper.rotation.z = 0.08;
    group.add(wiper);
  }

  // Pillar blackout trim (adds crisp side-view definition)
  for (const sx of [-1, 1]) {
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.42, 0.14), mats.cavity);
    bPillar.position.set(sx * (s.glassW / 2 + 0.03), roofY - 0.24, 0.06);
    group.add(bPillar);
  }

  // EV cyan trim vs ICE chrome exhaust tips
  if (isEv) {
    const evBar = new THREE.Mesh(new THREE.BoxGeometry(s.halfW * 1.32, 0.032, 0.03), mats.evAccent);
    evBar.position.set(0, 0.33, s.rearZ + 0.03);
    group.add(evBar);
  } else if (kind === 'supercar') {
    for (const sx of [-0.34, -0.18, 0.18, 0.34]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.16, 18), mats.chrome);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(sx, 0.26, s.rearZ + 0.01);
      group.add(pipe);
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.17, 16), mats.cavity);
      hole.rotation.x = Math.PI / 2;
      hole.position.set(sx, 0.26, s.rearZ + 0.015);
      group.add(hole);
    }
  } else if (kind === 'suv' || kind === 'hatch') {
    for (const sx of [-0.52, 0.52]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.18, 18), mats.chrome);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(sx, 0.28, s.rearZ + 0.01);
      group.add(pipe);
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.19, 16), mats.cavity);
      hole.rotation.x = Math.PI / 2;
      hole.position.set(sx, 0.28, s.rearZ + 0.015);
      group.add(hole);
    }
  } else {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.18, 18), mats.chrome);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(0.54, 0.27, s.rearZ + 0.01);
    group.add(pipe);
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.19, 16), mats.cavity);
    hole.rotation.x = Math.PI / 2;
    hole.position.set(0.54, 0.27, s.rearZ + 0.015);
    group.add(hole);
  }

  // Optional wing / roof rails / spoiler / bed liner / shark fin / rear spare tire
  if (s.spareTire) {
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.24, 28), mats.trim);
    cover.rotation.x = Math.PI / 2;
    cover.position.set(0.06, 1.02, s.rearZ + 0.14);
    group.add(cover);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.03, 10, 28), mats.chrome);
    ring.position.set(0.06, 1.02, s.rearZ + 0.26);
    group.add(ring);
  }

  if (s.wing || car?.taillight === 'gt-wing') {
    const wingY = s.wingHeight || 1.18;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.9 * widthScale, 0.045, 0.34), mats.trim);
    blade.position.set(0, wingY, s.rearZ - 0.26);
    blade.rotation.x = 0.08;
    group.add(blade);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, Math.max(0.18, wingY - 0.82), 0.14), mats.trim);
      post.position.set(sx * 0.52 * widthScale, wingY - Math.max(0.09, (wingY - 0.82) / 2), s.rearZ - 0.34);
      group.add(post);
      const endp = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.18, 0.40), mats.trim);
      endp.position.set(sx * 0.95 * widthScale, wingY, s.rearZ - 0.26);
      group.add(endp);
    }
  }

  if (s.roofSpoiler) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 0.26), mats.trim);
    sp.position.set(...s.roofSpoiler);
    group.add(sp);
  }

  if (s.rails) {
    const ry = s.railY || 1.76;
    const rLen = s.railLen || 2.05;
    const rz = s.railZ || 0.62;
    for (const sx of [-0.68 * widthScale, 0.68 * widthScale]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, rLen), mats.chrome);
      rail.position.set(sx, ry, rz);
      group.add(rail);
      for (const sz of [rz - rLen * 0.4, rz, rz + rLen * 0.4]) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.1), mats.trim);
        foot.position.set(sx, ry - 0.055, sz);
        group.add(foot);
      }
    }
  }

  // SUV 專屬防刮側裙與銀色後下護板
  if (kind === 'suv') {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(1.12 * widthScale, 0.14, 0.08), mats.chrome);
    skid.position.set(0, 0.31, s.rearZ + 0.01);
    group.add(skid);
    for (const sx of [-s.halfW * widthScale + 0.02, s.halfW * widthScale - 0.02]) {
      const cladding = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 2.5), mats.trim);
      cladding.position.set(sx, 0.37, 0);
      group.add(cladding);
    }
  }

  // 房車行李廂小鴨尾／鍍鉻飾條
  if (s.trunkLip) {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.38 * widthScale, 0.035, 0.08), mats.paint);
    lip.position.set(0, 0.99, s.rearZ - 0.1);
    lip.rotation.x = 0.22;
    group.add(lip);
  }

  // 皮卡專屬：高辨識度貨斗護欄、防滾架（Sports Bar）與尾門把手
  if (s.bedLiner) {
    const liner = new THREE.Mesh(new THREE.BoxGeometry(1.68 * widthScale, 0.18, 1.72), mats.trim);
    liner.position.set(0, 1.12, 1.54);
    group.add(liner);

    // 貨斗左右護板與防刮上沿
    for (const sx of [-0.82 * widthScale, 0.82 * widthScale]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 1.78), mats.trim);
      cap.position.set(sx, 1.24, 1.54);
      group.add(cap);
    }

    // 車斗防滾架（Sports Bar）
    const barMat = mats.trim;
    const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 1.48 * widthScale, 12), barMat);
    topBar.rotation.z = Math.PI / 2;
    topBar.position.set(0, 1.72, 0.84);
    group.add(topBar);
    for (const sx of [-0.72 * widthScale, 0.72 * widthScale]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.56, 12), barMat);
      pillar.position.set(sx, 1.45, 0.84);
      group.add(pillar);
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.88, 12), barMat);
      brace.rotation.x = -0.95;
      brace.position.set(sx, 1.46, 1.24);
      group.add(brace);
    }

    // 尾門把手與後踏板保桿
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.04), mats.trim);
    handle.position.set(0, 1.07, s.rearZ + 0.02);
    group.add(handle);
    const stepBumper = new THREE.Mesh(new THREE.BoxGeometry(1.76 * widthScale, 0.14, 0.2), mats.trim);
    stepBumper.position.set(0, 0.36, s.rearZ + 0.06);
    group.add(stepBumper);
  }

  // 車側門把與 B 柱分界飾條（外移至 ExtrudeGeometry bevel 外緣，確保 45 度與車側清晰可見）
  const doorHandleXs =
    s.doors === 4 || kind === 'sedan' || kind === 'wagon' || kind === 'suv' || kind === 'mpv' || kind === 'truck'
      ? [-0.14, 0.82]
      : [0.32];
  const handleY = s.mirrorY ? s.mirrorY - 0.06 : 0.9;
  const bodyOuterX = (s.width / 2 + 0.122) * widthScale;
  const glassOuterX = (s.glassW / 2 + 0.122) * widthScale;
  for (const sx of [-1, 1]) {
    for (const hz of doorHandleXs) {
      const dh = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.04, 0.18), mats.trim);
      dh.position.set(sx * bodyOuterX, handleY, hz);
      group.add(dh);
    }
    if (doorHandleXs.length === 2) {
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.36, 0.10), mats.trim);
      bPillar.position.set(sx * glassOuterX, handleY + 0.34, 0.18);
      group.add(bPillar);
    }
  }

  if (s.sharkFin) {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 4), mats.paint);
    fin.scale.set(0.55, 1.0, 2.1);
    fin.position.set(...s.sharkFin);
    group.add(fin);
  }

  // Side mirrors
  for (const sx of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.06), mats.trim);
    stalk.position.set(sx * (s.halfW - 0.02), s.mirrorY - 0.03, s.mirrorZ);
    group.add(stalk);
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.11, 0.16), mats.paint);
    shell.position.set(sx * (s.halfW + 0.08), s.mirrorY, s.mirrorZ + 0.02);
    group.add(shell);
  }

  // Wheels (custom spoke count per car model)
  const wheels = [];
  for (const wz of s.wheelY) {
    for (const sx of [-1, 1]) {
      const w = buildWheel(s.wheelR, 0.28, isSport, mats, spokeCount);
      w.position.set(sx * s.wheelX * widthScale, s.wheelR, wz);
      group.add(w);
      wheels.push(w);
    }
  }

  group.scale.z = lengthScale;
  return { group, wheels, kind };
}

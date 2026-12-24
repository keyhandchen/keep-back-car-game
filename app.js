import {
  BASE_SCAN_POINTS,
  CAR_CATALOG,
  CHECKIN_POINTS,
  CONDITION_FACTORS,
  DAILY_GOAL,
  DAILY_QUEST_TEMPLATES,
  FIRST_UNLOCK_BONUS,
  LEVEL_TIERS,
  MILEAGE_FACTORS,
  RARITY_META,
  REPEAT_SCAN_BONUS,
  ROUTES,
  buildTailIllustration,
  checkRouteBonus,
  computeResidualValuation,
  getCarGenerations,
  getCarTrims,
  getDualViewAnalysis,
  getOriginalNewCarPriceRange,
  getSafeDistanceAdvice,
} from './data.js';
import {
  initGame3D,
  initMiniViewer3D,
  pickModelKind,
  getModelKindLabel,
  extractDominantColor,
  inferBodyType,
} from './game3d.js';

const STORAGE_KEY = 'cartail_dex_state_v1';
const API_KEY_STORAGE = 'cartail_gemini_key_v1';
const AI_MODEL_STORAGE = 'cartail_gemini_model_v1';
const DEFAULT_AI_MODEL = 'gemini-3.5-flash-lite';

// 日期工具：使用本機時區 YYYY-MM-DD
function formatLocalDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return formatLocalDate(dt);
}

function getWeekdayShort(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()];
}

function defaultState() {
  const today = formatLocalDate();
  return {
    dayOffset: 0, // 用於「模擬跨日」測試
    totalPoints: 0,
    streak: 0,
    lastActiveDate: null,
    dailyCheckinDate: null,
    activeRouteId: ROUTES[0].id,
    routeProgress: {
      // [routeId]: { count: 0, claimedDate: null }
    },
    history: {}, // { 'YYYY-MM-DD': points }
    todayStats: {
      date: today,
      scansToday: 0,
      newUnlocksToday: 0,
      rareScansToday: 0,
      claimedQuests: [],
    },
    garage: {
      // [carId]: { count, firstDate, lastDate, coords, placeName, photoDataUrl, mileage, condition, genKey }
    },
    dailyLog: {
      // ['YYYY-MM-DD']: [{ carId, priceMid, time, coords, placeName }]
    },
    customCars: {}, // 若透過真實 AI 辨識出不在內建圖鑑的新車，可保留基本資訊
  };
}

let state = loadState();
let currentFilter = 'all';
let currentBrand = 'all';
let currentEra = 'all';
let currentRouteRegion = 'all';
let currentSearch = '';
let activeCarContext = null; // { car, isNew, photoDataUrl, isCorrectionTarget, receipt }
let toastTimer = null;

function getEffectiveToday() {
  const base = formatLocalDate();
  return state.dayOffset ? addDays(base, state.dayOffset) : base;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ...defaultState(),
      ...parsed,
      todayStats: {
        ...defaultState().todayStats,
        ...(parsed.todayStats || {}),
      },
      garage: parsed.garage || {},
      dailyLog: parsed.dailyLog || {},
      history: parsed.history || {},
      customCars: parsed.customCars || {},
      routeProgress: parsed.routeProgress || {},
      activeRouteId: parsed.activeRouteId || ROUTES[0].id,
    };
  } catch {
    return defaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showToast('儲存空間已滿，建議清除部分舊紀錄');
  }
}

function ensureTodayRolledOver() {
  const today = getEffectiveToday();
  if (state.todayStats.date !== today) {
    const yesterday = addDays(today, -1);
    if (state.lastActiveDate && state.lastActiveDate !== yesterday && state.lastActiveDate !== today) {
      state.streak = 0;
    }
    state.todayStats = {
      date: today,
      scansToday: 0,
      newUnlocksToday: 0,
      rareScansToday: 0,
      claimedQuests: [],
    };
    // 每日刷新各路線的打卡進度，讓每天都可以重新走路線集點
    state.routeProgress = {};
    saveState();
  }
}

function getActiveRoute() {
  return ROUTES.find((r) => r.id === state.activeRouteId) || ROUTES[0];
}

function getRouteProgress(routeId) {
  if (!state.routeProgress[routeId]) {
    state.routeProgress[routeId] = { count: 0, claimed: false };
  }
  return state.routeProgress[routeId];
}

function getCurrentLevel(totalPoints) {
  let current = LEVEL_TIERS[0];
  for (const tier of LEVEL_TIERS) {
    if (totalPoints >= tier.minTotal) {
      current = tier;
    }
  }
  return current;
}

function addPoints(amount) {
  const today = getEffectiveToday();
  const yesterday = addDays(today, -1);

  if (state.lastActiveDate !== today) {
    if (state.lastActiveDate === yesterday) {
      state.streak += 1;
    } else {
      state.streak = 1;
    }
    state.lastActiveDate = today;
  }

  state.totalPoints += amount;
  state.history[today] = (state.history[today] || 0) + amount;
  saveState();
}

function formatWanUnit(n) {
  if (n >= 10000) {
    const yi = n / 10000;
    return `${Number.isInteger(yi) ? yi : yi.toFixed(yi >= 10 ? 1 : 2)}億`;
  }
  return Number.isInteger(n) ? `${n}萬` : `${n.toFixed(1)}萬`;
}

function formatWanRangeText(low, high) {
  if (low >= 10000 || high >= 10000) {
    const l = (low / 10000).toFixed(low % 10000 === 0 ? 0 : 1);
    const h = (high / 10000).toFixed(high % 10000 === 0 ? 0 : 1);
    return `NT$ ${l}–${h} 億`;
  }
  const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  return `NT$ ${fmt(low)}–${fmt(high)} 萬`;
}

function formatWanRange(car, mileage = 'mid', condition = 'good', genKey = null, trimKey = null) {
  const gens = getCarGenerations(car);
  const pickedGen = (genKey && gens.find((g) => g.key === genKey)) || gens[gens.length - 1];
  const val = computeResidualValuation(car, pickedGen, mileage, condition, trimKey);
  return {
    ...val,
    text: formatWanRangeText(val.low, val.high),
    genLabel: pickedGen.label,
    genKey: pickedGen.key,
  };
}

function getAllCatalogCars() {
  return [...CAR_CATALOG, ...Object.values(state.customCars)];
}

function getApiKey() {
  return (localStorage.getItem(API_KEY_STORAGE) || '').trim();
}

function getAiModel() {
  const saved = (localStorage.getItem(AI_MODEL_STORAGE) || '').trim();
  if (
    !saved ||
    saved === 'gemini-2.5-pro' ||
    saved === 'gemini-2.5-flash' ||
    saved === 'gemini-2.0-flash'
  ) {
    return DEFAULT_AI_MODEL;
  }
  return saved;
}

// DOM Refs
const el = {
  levelBadge: document.getElementById('levelBadge'),
  levelTitle: document.getElementById('levelTitle'),
  todayPointsText: document.getElementById('todayPointsText'),
  dailyProgressBar: document.getElementById('dailyProgressBar'),
  dailyProgressFill: document.getElementById('dailyProgressFill'),
  totalPointsText: document.getElementById('totalPointsText'),
  streakText: document.getElementById('streakText'),
  dexCountText: document.getElementById('dexCountText'),
  todayValueText: document.getElementById('todayValueText'),
  garageValueText: document.getElementById('garageValueText'),
  todayLogSummary: document.getElementById('todayLogSummary'),
  dailyLogList: document.getElementById('dailyLogList'),
  checkinBtn: document.getElementById('checkinBtn'),
  todayDateLabel: document.getElementById('todayDateLabel'),
  carLaunchUrlInput: document.getElementById('carLaunchUrlInput'),
  copyCarLaunchUrlBtn: document.getElementById('copyCarLaunchUrlBtn'),
  locateMapBtn: document.getElementById('locateMapBtn'),
  toggleMapFullscreenBtn: document.getElementById('toggleMapFullscreenBtn'),
  mapSection: document.getElementById('mapSection'),
  mapRangeBar: document.getElementById('mapRangeBar'),
  mapLayerBar: document.getElementById('mapLayerBar'),
  mapCountBadge: document.getElementById('mapCountBadge'),
  streetMap: document.getElementById('streetMap'),
  mapEmptyHint: document.getElementById('mapEmptyHint'),
  mapRecentList: document.getElementById('mapRecentList'),
  questList: document.getElementById('questList'),
  weekChart: document.getElementById('weekChart'),
  dexSearchInput: document.getElementById('dexSearchInput'),
  eraFilterSelect: document.getElementById('eraFilterSelect'),
  brandFilterSelect: document.getElementById('brandFilterSelect'),
  filterBar: document.getElementById('filterBar'),
  dexGrid: document.getElementById('dexGrid'),
  cameraInput: document.getElementById('cameraInput'),
  galleryInput: document.getElementById('galleryInput'),
  demoScanBtn: document.getElementById('demoScanBtn'),
  aiModeNote: document.getElementById('aiModeNote'),
  stage3d: document.getElementById('stage3d'),
  hudLeadMeta: document.getElementById('hudLeadMeta'),
  hudLeadName: document.getElementById('hudLeadName'),
  hudDistanceChip: document.getElementById('hudDistanceChip'),

  scanDialog: document.getElementById('scanDialog'),
  scanPreviewImg: document.getElementById('scanPreviewImg'),
  scanStatusText: document.getElementById('scanStatusText'),

  cropDialog: document.getElementById('cropDialog'),
  cropCanvas: document.getElementById('cropCanvas'),
  cropZoomRange: document.getElementById('cropZoomRange'),
  cropZoomValue: document.getElementById('cropZoomValue'),
  cropEnhanceCheck: document.getElementById('cropEnhanceCheck'),
  cropMaskPlateCheck: document.getElementById('cropMaskPlateCheck'),
  cropPlatePosWrap: document.getElementById('cropPlatePosWrap'),
  cropPlateYRange: document.getElementById('cropPlateYRange'),
  cropPlateYValue: document.getElementById('cropPlateYValue'),
  cancelCropBtn: document.getElementById('cancelCropBtn'),
  skipCropBtn: document.getElementById('skipCropBtn'),
  confirmCropBtn: document.getElementById('confirmCropBtn'),

  resultDialog: document.getElementById('resultDialog'),
  resultModalBody: document.getElementById('resultModalBody'),
  notCarBox: document.getElementById('notCarBox'),
  closeResultBtn: document.getElementById('closeResultBtn'),
  deleteCarBtn: document.getElementById('deleteCarBtn'),
  doneResultBtn: document.getElementById('doneResultBtn'),
  resultRarityPill: document.getElementById('resultRarityPill'),
  resultUnlockTag: document.getElementById('resultUnlockTag'),
  resultConfidencePill: document.getElementById('resultConfidencePill'),
  tabMedia3d: document.getElementById('tabMedia3d'),
  tabMediaCompare: document.getElementById('tabMediaCompare'),
  tabMediaPhoto: document.getElementById('tabMediaPhoto'),
  resultModelKindBadge: document.getElementById('resultModelKindBadge'),
  result3dWrap: document.getElementById('result3dWrap'),
  resultCompareWrap: document.getElementById('resultCompareWrap'),
  compareUserPhoto: document.getElementById('compareUserPhoto'),
  comparePlateMask: document.getElementById('comparePlateMask'),
  compareRefLabel: document.getElementById('compareRefLabel'),
  compareRefImg: document.getElementById('compareRefImg'),
  miniStage3d: document.getElementById('miniStage3d'),
  resultPhotoWrap: document.getElementById('resultPhotoWrap'),
  resultPhoto: document.getElementById('resultPhoto'),
  resultPlateMask: document.getElementById('resultPlateMask'),
  simWarningBox: document.getElementById('simWarningBox'),
  simWarningTitle: document.getElementById('simWarningTitle'),
  simWarningDesc: document.getElementById('simWarningDesc'),
  jumpToSettingsBtn: document.getElementById('jumpToSettingsBtn'),
  candidatesBox: document.getElementById('candidatesBox'),
  candidatesList: document.getElementById('candidatesList'),
  rescanBox: document.getElementById('rescanBox'),
  extraAngleInput: document.getElementById('extraAngleInput'),
  resultBrand: document.getElementById('resultBrand'),
  resultTitle: document.getElementById('resultTitle'),
  resultMeta: document.getElementById('resultMeta'),
  resultPriceRange: document.getElementById('resultPriceRange'),
  resultNewPriceRange: document.getElementById('resultNewPriceRange'),
  resultTradeInRange: document.getElementById('resultTradeInRange'),
  distanceBanner: document.getElementById('distanceBanner'),
  distanceBadge: document.getElementById('distanceBadge'),
  distanceDetail: document.getElementById('distanceDetail'),
  pointsReceipt: document.getElementById('pointsReceipt'),
  receiptRows: document.getElementById('receiptRows'),
  receiptTotalText: document.getElementById('receiptTotalText'),
  genSelect: document.getElementById('genSelect'),
  trimSelect: document.getElementById('trimSelect'),
  mileageSelect: document.getElementById('mileageSelect'),
  conditionSelect: document.getElementById('conditionSelect'),
  resultClues: document.getElementById('resultClues'),
  resultSideClues: document.getElementById('resultSideClues'),
  resultYearTip: document.getElementById('resultYearTip'),
  correctRow: document.getElementById('correctRow'),
  manualCarSearch: document.getElementById('manualCarSearch'),
  manualCarSelect: document.getElementById('manualCarSelect'),
  applyCorrectionBtn: document.getElementById('applyCorrectionBtn'),

  settingsDialog: document.getElementById('settingsDialog'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  collabBtn: document.getElementById('collabBtn'),
  threadsBtn: document.getElementById('threadsBtn'),
  topbarContactPanel: document.getElementById('topbarContactPanel'),
  collabInfo: document.getElementById('collabInfo'),
  threadsInfo: document.getElementById('threadsInfo'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  aiModelSelect: document.getElementById('aiModelSelect'),
  saveApiKeyBtn: document.getElementById('saveApiKeyBtn'),
  testApiKeyBtn: document.getElementById('testApiKeyBtn'),
  apiTestStatus: document.getElementById('apiTestStatus'),
  clearApiKeyBtn: document.getElementById('clearApiKeyBtn'),
  simulateNextDayBtn: document.getElementById('simulateNextDayBtn'),
  resetGameBtn: document.getElementById('resetGameBtn'),

  toast: document.getElementById('toast'),
};

function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2600);
}

// 壓縮圖片：辨識用 1024px 高解析保留銘牌清晰度；圖鑑縮圖用 560px 避免塞爆 localStorage
function compressImageFile(file, maxW = 1024, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('無法讀取圖片檔案'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('圖片格式不支援'));
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('圖片載入失敗'));
    img.src = src;
  });
}

function downscaleDataUrl(dataUrl, maxW = 560, quality = 0.72) {
  return loadImageElement(dataUrl).then((img) => {
    const scale = Math.min(1, maxW / img.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  });
}

// 簡易裁切＋夜間增亮互動視窗，回傳高解析 1024px 辨識用圖片（取消回傳 null）
function openCropDialog(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = async () => {
      let img;
      try {
        img = await loadImageElement(reader.result);
      } catch {
        resolve(null);
        return;
      }

      const canvas = el.cropCanvas;
      const ctx = canvas.getContext('2d');
      let zoom = 1;
      let offsetX = 0;
      let offsetY = 0;
      let dragging = false;
      let lastX = 0;
      let lastY = 0;

      el.cropZoomRange.value = '1';
      el.cropZoomValue.textContent = '1.0×';
      el.cropEnhanceCheck.checked = false;
      el.cropMaskPlateCheck.checked = true;
      el.cropPlateYRange.value = '72';
      el.cropPlateYValue.textContent = '72%';
      el.cropPlatePosWrap.hidden = false;

      function drawPlateMask(targetCtx, w, h, yPercent) {
        const mw = w * 0.28;
        const mh = h * 0.13;
        const mx = (w - mw) / 2;
        const my = (h * yPercent) / 100 - mh / 2;

        targetCtx.save();
        // 像素化馬賽克質感遮蔽塊
        targetCtx.fillStyle = 'rgba(28, 30, 34, 0.92)';
        targetCtx.fillRect(mx, my, mw, mh);
        const cols = 10;
        const rows = 4;
        const cw = mw / cols;
        const ch = mh / rows;
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const shade = (r + c) % 2 === 0 ? 'rgba(220,224,230,0.22)' : 'rgba(130,136,146,0.22)';
            targetCtx.fillStyle = shade;
            targetCtx.fillRect(mx + c * cw, my + r * ch, cw - 1, ch - 1);
          }
        }
        targetCtx.fillStyle = '#f4f4f0';
        targetCtx.font = `700 ${Math.round(mh * 0.4)}px "Noto Sans TC", sans-serif`;
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'middle';
        targetCtx.fillText('車牌已遮蔽', mx + mw / 2, my + mh / 2);
        targetCtx.restore();
      }

      function draw() {
        ctx.save();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#1b1d21';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const baseScale = Math.max(canvas.width / img.width, canvas.height / img.height);
        const drawW = img.width * baseScale * zoom;
        const drawH = img.height * baseScale * zoom;

        // 限制平移範圍不要露出黑邊
        const maxOffX = Math.max(0, (drawW - canvas.width) / 2);
        const maxOffY = Math.max(0, (drawH - canvas.height) / 2);
        offsetX = Math.max(-maxOffX, Math.min(maxOffX, offsetX));
        offsetY = Math.max(-maxOffY, Math.min(maxOffY, offsetY));

        if (el.cropEnhanceCheck.checked) {
          ctx.filter = 'brightness(1.22) contrast(1.18) saturate(1.06)';
        } else {
          ctx.filter = 'none';
        }

        const x = (canvas.width - drawW) / 2 + offsetX;
        const y = (canvas.height - drawH) / 2 + offsetY;
        ctx.drawImage(img, x, y, drawW, drawH);
        ctx.restore();

        if (el.cropMaskPlateCheck.checked) {
          drawPlateMask(ctx, canvas.width, canvas.height, Number(el.cropPlateYRange.value));
        }
      }

      function renderExport(outW = 960, quality = 0.84, applyMask = false) {
        const outH = Math.round((outW * canvas.height) / canvas.width);
        const out = document.createElement('canvas');
        out.width = outW;
        out.height = outH;
        const octx = out.getContext('2d');
        const ratio = outW / canvas.width;

        const baseScale = Math.max(canvas.width / img.width, canvas.height / img.height);
        const drawW = img.width * baseScale * zoom * ratio;
        const drawH = img.height * baseScale * zoom * ratio;
        const x = (outW - drawW) / 2 + offsetX * ratio;
        const y = (outH - drawH) / 2 + offsetY * ratio;

        if (el.cropEnhanceCheck.checked) {
          octx.filter = 'brightness(1.22) contrast(1.18) saturate(1.06)';
        }
        octx.drawImage(img, x, y, drawW, drawH);
        octx.filter = 'none';
        if (applyMask) {
          drawPlateMask(octx, outW, outH, Number(el.cropPlateYRange.value));
        }
        return out.toDataURL('image/jpeg', quality);
      }

      const onPointerDown = (e) => {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture?.(e.pointerId);
      };
      const onPointerMove = (e) => {
        if (!dragging) return;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / Math.max(1, rect.width);
        const scaleY = canvas.height / Math.max(1, rect.height);
        offsetX += (e.clientX - lastX) * scaleX;
        offsetY += (e.clientY - lastY) * scaleY;
        lastX = e.clientX;
        lastY = e.clientY;
        draw();
      };
      const onPointerUp = () => {
        dragging = false;
      };
      const onZoom = () => {
        zoom = Number(el.cropZoomRange.value);
        el.cropZoomValue.textContent = `${zoom.toFixed(1)}×`;
        draw();
      };
      const onEnhance = () => draw();
      const onMaskToggle = () => {
        el.cropPlatePosWrap.hidden = !el.cropMaskPlateCheck.checked;
        draw();
      };
      const onPlateY = () => {
        el.cropPlateYValue.textContent = `${el.cropPlateYRange.value}%`;
        draw();
      };

      function cleanup() {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        el.cropZoomRange.removeEventListener('input', onZoom);
        el.cropEnhanceCheck.removeEventListener('change', onEnhance);
        el.cropMaskPlateCheck.removeEventListener('change', onMaskToggle);
        el.cropPlateYRange.removeEventListener('input', onPlateY);
        el.cancelCropBtn.removeEventListener('click', onCancel);
        el.skipCropBtn.removeEventListener('click', onSkip);
        el.confirmCropBtn.removeEventListener('click', onConfirm);
        if (el.cropDialog.open) el.cropDialog.close();
      }

      const onCancel = () => {
        cleanup();
        resolve(null);
      };
      const onSkip = async () => {
        cleanup();
        try {
          const clean = await compressImageFile(file, 960, 0.84);
          resolve({ aiUrl: clean, storedUrl: renderExport(560, 0.74, true) });
        } catch {
          resolve(null);
        }
      };
      const onConfirm = () => {
        // 高精度低延遲：960px / 0.84 讓細小廠徽、銘牌文字清晰可讀，搭配短 JSON 維持低等待時間
        const aiUrl = renderExport(960, 0.84, false);
        const storedUrl = renderExport(560, 0.74, true);
        cleanup();
        resolve({ aiUrl, storedUrl });
      };

      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', onPointerUp);
      el.cropZoomRange.addEventListener('input', onZoom);
      el.cropEnhanceCheck.addEventListener('change', onEnhance);
      el.cropMaskPlateCheck.addEventListener('change', onMaskToggle);
      el.cropPlateYRange.addEventListener('input', onPlateY);
      el.cancelCropBtn.addEventListener('click', onCancel);
      el.skipCropBtn.addEventListener('click', onSkip);
      el.confirmCropBtn.addEventListener('click', onConfirm);

      draw();
      el.cropDialog.showModal();
    };
    reader.readAsDataURL(file);
  });
}

// 挑選示範辨識車款（優先挑未解鎖的車）
function pickSimulatedCar() {
  const locked = CAR_CATALOG.filter((c) => !state.garage[c.id]);
  const pool = locked.length > 0 && Math.random() < 0.8 ? locked : CAR_CATALOG;
  const weights = { N: 4, R: 3.5, SR: 2.2, SSR: 1.4 };
  const totalWeight = pool.reduce((sum, car) => sum + (weights[car.rarity] || 1), 0);
  let r = Math.random() * totalWeight;
  for (const car of pool) {
    r -= weights[car.rarity] || 1;
    if (r <= 0) return car;
  }
  return pool[0];
}

// 產生 Top 3 相近候選清單（同車身類型優先，讓玩家能直覺比對）
function buildFallbackCandidates(mainCar, mainConfidence) {
  const similar = CAR_CATALOG.filter(
    (c) => c.id !== mainCar.id && (c.body === mainCar.body || c.brand === mainCar.brand)
  );
  const shuffled = [...similar].sort(() => Math.random() - 0.5).slice(0, 2);
  const remain = Math.max(4, 100 - mainConfidence);
  const p2 = Math.round(remain * 0.65);
  const p3 = Math.max(2, remain - p2);
  return [
    { car: mainCar, prob: mainConfidence },
    ...shuffled.map((c, idx) => ({ car: c, prob: idx === 0 ? p2 : p3 })),
  ];
}

function extractJsonFromText(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new Error('AI 未回傳文字內容');
  }
  const cleaned = raw
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('AI 回傳格式不是 JSON，請重試');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function callGeminiOnce(modelName, parts, apiKey, useFastThinking = true, timeoutMs = 4500) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const noThinkKey = `cartail_no_think_${modelName}`;
  const skipThink = localStorage.getItem(noThinkKey) === '1';
  const genConfig = {
    temperature: 0.0,
    maxOutputTokens: 160,
    responseMimeType: 'application/json',
  };
  // 關閉冗長 thinking 推理，讓車尾 OCR + 極短 JSON 回覆壓在 5 秒內
  if (
    useFastThinking &&
    !skipThink &&
    (modelName.includes('3.8') || modelName.includes('3.5') || modelName.includes('2.5'))
  ) {
    genConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: genConfig,
      }),
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error(`辨識超過 ${(timeoutMs / 1000).toFixed(1)} 秒逾時，請重試或手動選車`);
      timeoutErr.status = 408;
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    // 若特定模型不支援 thinkingConfig 回傳 400，記住後自動移除重試一次
    if (res.status === 400 && genConfig.thinkingConfig) {
      try {
        localStorage.setItem(noThinkKey, '1');
      } catch {
        // ignore storage errors
      }
      return callGeminiOnce(modelName, parts, apiKey, false, timeoutMs);
    }
    let detail = '';
    try {
      const errJson = await res.json();
      detail = errJson?.error?.message || '';
    } catch {
      detail = '';
    }
    const friendly =
      res.status === 503
        ? 'Google AI 伺服器目前尖峰壅塞 (503)，請稍候幾秒再試，或先於下方手動校正。'
        : `(${res.status}) ${detail || 'API 請求失敗'}`;
    const err = new Error(friendly);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const candidateParts = data?.candidates?.[0]?.content?.parts || [];
  // 排除 gemini-2.5 系列可能附帶的 thought 區塊
  const text = candidateParts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();

  if (!text) {
    const blockReason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason;
    throw new Error(blockReason ? `AI 拒絕或中斷 (${blockReason})` : 'AI 回傳空白內容');
  }

  return extractJsonFromText(text);
}

/**
 * 在指定 Data URL 圖片上，依據 AI 偵測的正規化座標 [ymin, xmin, ymax, xmax] (0-1000)
 * 進行精準車牌馬賽克打碼（外擴安全邊距確保不漏字）
 */
function applyPlateBoxMaskToDataUrl(dataUrl, plateBox, outMaxW = 560, quality = 0.78) {
  if (!dataUrl || !Array.isArray(plateBox) || plateBox.length !== 4) {
    return Promise.resolve(dataUrl);
  }
  const [ymin, xmin, ymax, xmax] = plateBox.map(Number);
  if (
    [ymin, xmin, ymax, xmax].some((n) => !Number.isFinite(n)) ||
    ymax <= ymin ||
    xmax <= xmin
  ) {
    return Promise.resolve(dataUrl);
  }

  return loadImageElement(dataUrl)
    .then((img) => {
      // 單次 Canvas 完成縮圖＋高強度車牌馬賽克，省去二次解碼／編碼延遲
      const scale = outMaxW > 0 && img.width > outMaxW ? outMaxW / img.width : 1;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);

      // 外擴安全邊距（上下左右多包 18%）避免斜拍邊角露出
      const boxW = ((xmax - xmin) / 1000) * c.width;
      const boxH = ((ymax - ymin) / 1000) * c.height;
      const padX = boxW * 0.18;
      const padY = boxH * 0.24;
      const x = Math.max(0, (xmin / 1000) * c.width - padX);
      const y = Math.max(0, (ymin / 1000) * c.height - padY);
      const w = Math.min(c.width - x, boxW + padX * 2);
      const h = Math.min(c.height - y, boxH + padY * 2);

      // 高強度實心馬賽克遮蔽
      ctx.fillStyle = '#181a1e';
      ctx.fillRect(x, y, w, h);
      const cols = 8;
      const rows = 3;
      const cw = w / cols;
      const ch = h / rows;
      for (let r = 0; r < rows; r += 1) {
        for (let col = 0; col < cols; col += 1) {
          ctx.fillStyle = (r + col) % 2 === 0 ? '#3a3f47' : '#23262b';
          ctx.fillRect(x + col * cw + 1, y + r * ch + 1, Math.max(1, cw - 2), Math.max(1, ch - 2));
        }
      }
      ctx.fillStyle = '#f5f5f0';
      ctx.font = `700 ${Math.max(11, Math.round(h * 0.42))}px "Noto Sans TC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('車牌已遮蔽', x + w / 2, y + h / 2);

      return c.toDataURL('image/jpeg', quality);
    })
    .catch(() => dataUrl);
}

function normalizeCarText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
}

function parseYearMid(text) {
  const nums = String(text || '').match(/\d{4}/g);
  if (!nums || !nums.length) return null;
  if (nums.length >= 2) return (Number(nums[0]) + Number(nums[nums.length - 1])) / 2;
  return Number(nums[0]);
}

const BRAND_ALIAS_MAP = {
  vw: 'volkswagen',
  benz: 'mercedesbenz',
  mercedes: 'mercedesbenz',
  mb: 'mercedesbenz',
  skoda: 'škoda',
  citroen: 'citroën',
  landrover: 'landrover',
  alfaromeo: 'alfaromeo',
  rollsroyce: 'rollsroyce',
};

const MODEL_ALIAS_MAP = {
  altis: 'corollaaltis',
  cc: 'corollacross',
  yc: 'yariscross',
};

function findCatalogMatch(brand, model, yearRange) {
  let nb = normalizeCarText(brand);
  let nm = normalizeCarText(model);
  if (BRAND_ALIAS_MAP[nb]) nb = normalizeCarText(BRAND_ALIAS_MAP[nb]);
  if (MODEL_ALIAS_MAP[nm]) nm = MODEL_ALIAS_MAP[nm];
  if (!nm) return null;
  const targetYear = parseYearMid(yearRange);

  let best = null;
  let bestScore = -1;
  for (const c of CAR_CATALOG) {
    const cb = normalizeCarText(c.brand);
    const cm = normalizeCarText(c.model);
    let score = 0;
    if (cm === nm) score += 60;
    else if (cm.includes(nm) || nm.includes(cm)) score += 38;
    else continue;

    if (nb && (cb === nb || cb.includes(nb) || nb.includes(cb))) score += 32;
    const cy = parseYearMid(c.yearRange);
    if (targetYear !== null && cy !== null) {
      const diff = Math.abs(targetYear - cy);
      score += Math.max(0, 18 - diff * 1.2);
    }
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return bestScore >= 60 ? best : null;
}

// 選填 Gemini API Key 時呼叫真實多模態辨識（高準確率規則 + 極短 JSON 輸出維持快速）
async function recognizeWithGemini(dataUrls, apiKey) {
  const urls = Array.isArray(dataUrls) ? dataUrls : [dataUrls];
  const prompt = [
    '你是台灣交通工具(含1986–2026汽車、EV電動車、以及捷運與輕軌車頭)辨識專家。請嚴格依序判斷：',
    '0.如果照片主體不是汽車、也不是捷運或輕軌(例如人、食物、寵物、風景、建築、玩具、文件等)，請直接回傳 {"b":"NONE","m":"NOT_VEHICLE"}。',
    '1.若為台灣捷運或輕軌車頭(如 台北捷運高運量、台北捷運文湖線、新北捷運環狀線、淡海/安坑輕軌、桃園機場捷運、台中捷運綠線、高雄捷運紅橘線、高雄輕軌)，b請填系統中文名(如 台北捷運)，m填車型中文名。',
    '2.若為汽車，先精讀廠徽與銘牌/副標文字(CEFIRO、V6 24V、ALTIS、CAMRY、COROLLA CROSS、YARIS CROSS、CIVIC、RAV4、CR-V、HR-V、CX-5、CX-30、GTI、Hybrid、EV)，有文字一律以文字為準。',
    '3.務必先判別「車體型態」再決定車型：休旅車/SUV(高底盤、黑色防刮輪拱或下側裙、尾門與後擋玻璃一體上掀、無凸出獨立後行李廂平台、後窗較直立) vs 房車/Sedan(低底盤、有明顯凸出三廂獨立後行李廂與傾斜後擋)。特別區分：Corolla Cross vs Altis、Yaris Cross vs Yaris、RAV4 vs Camry、CR-V/HR-V vs Civic、CX-5/CX-30 vs Mazda3、GLC/GLE vs C/E-Class、X1/X3/X5 vs 3/5系列、NX/RX/UX vs ES/IS、Model Y vs Model 3、Cefiro A32/A33 vs Camry。',
    '4.看有無排氣管區分油車/EV；無明確性能徽章勿猜性能版；精準標出車牌框 p:[ymin,xmin,ymax,xmax]（0-1000整數，無則null）。',
    '只回傳純JSON(短欄位加速)：b=品牌/系統,m=車型,t=車體(sedan|cross|suv|jeep|hatch|wagon|mpv|van|truck|coupe),k=實車烤漆色碼(#RRGGBB),g=世代,y=年份區間,r=N|R|SR|SSR,w=[最低萬,最高萬],c=信心25-98,p=車牌框：',
    '{"b":"","m":"","t":"cross","k":"#eef0f2","g":"","y":"2019-2024","r":"N","w":[50,68],"c":85,"p":[0,0,0,0]}',
  ].join('\n');

  const imageParts = urls.map((u) => {
    const mimeMatch = u.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    return {
      inline_data: { mime_type: mimeType, data: u.split(',')[1] },
    };
  });
  const parts = [{ text: prompt }, ...imageParts];

  const preferred = getAiModel();
  // 只在 404（模型下架）時自動降級到備援；超時／503 直接快速結束
  const candidatesOrder =
    preferred === 'gemini-3.5-flash-lite'
      ? [preferred]
      : [...new Set([preferred, 'gemini-3.5-flash-lite'])];

  let parsed = null;
  let firstErr = null;
  for (const modelName of candidatesOrder) {
    try {
      parsed = await callGeminiOnce(modelName, parts, apiKey, true, 7000);
      if (modelName !== preferred) {
        localStorage.setItem(AI_MODEL_STORAGE, modelName);
        updateAiModeNote();
      }
      break;
    } catch (err) {
      if (!firstErr) firstErr = err;
      if (err.isTimeout || err.status === 400 || err.status === 401 || err.status === 403 || err.status === 429 || err.status === 503) {
        break;
      }
    }
  }

  if (!parsed) {
    throw firstErr || new Error('模型辨識失敗');
  }

  // 兼容極短欄位（b/m/g/y/r/w/c/p）與標準完整欄位
  const brand = parsed.b ?? parsed.brand ?? '';
  const model = parsed.m ?? parsed.model ?? '';
  if (
    String(brand).toUpperCase() === 'NONE' ||
    String(model).toUpperCase() === 'NOT_VEHICLE' ||
    parsed.notCar === true
  ) {
    return { notCar: true };
  }
  const generation = parsed.g ?? parsed.generation ?? '';
  const yearRange = parsed.y ?? parsed.yearRange ?? '';
  const rarity = parsed.r ?? parsed.rarity ?? 'R';
  const wArr = Array.isArray(parsed.w) ? parsed.w : null;
  const minWan = Number(wArr?.[0] ?? parsed.minWan) || 60;
  const maxWan = Number(wArr?.[1] ?? parsed.maxWan) || Math.max(minWan + 10, 85);
  const confidence = Math.max(25, Math.min(98, Number(parsed.c ?? parsed.confidence) || 72));
  const plateBoxRaw = parsed.p ?? parsed.plateBox ?? null;
  const plateBox = Array.isArray(plateBoxRaw) && plateBoxRaw.length === 4 ? plateBoxRaw : null;

  const VALID_BODIES = new Set(['sedan', 'cross', 'suv', 'jeep', 'hatch', 'wagon', 'mpv', 'van', 'truck', 'coupe']);
  const rawBodyField = String(parsed.t ?? parsed.body ?? '').toLowerCase().trim();
  const rawColorField = String(parsed.k ?? parsed.colorHex ?? '').trim();
  const detectedColor = /^#[0-9a-fA-F]{6}$/.test(rawColorField) ? rawColorField.toLowerCase() : null;
  let mainCar = findCatalogMatch(brand, model, yearRange);

  if (!mainCar) {
    const slug = `${brand || 'car'}-${model || Date.now()}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const inferredBody = VALID_BODIES.has(rawBodyField)
      ? rawBodyField
      : inferBodyType({ brand, model, generation });

    mainCar = {
      id: `custom-${slug || Date.now()}`,
      brand: brand || '未知品牌',
      model: model || '未命名車型',
      generation: generation || 'AI 辨識',
      yearRange: yearRange || '年份待確認',
      body: inferredBody,
      rarity: RARITY_META[rarity] ? rarity : 'R',
      minWan,
      maxWan,
      colorHex: '#d5d2ca',
      taillight: inferredBody === 'suv' ? 'wide-twin' : 'narrow-bar',
      clues: Array.isArray(parsed.clues) && parsed.clues.length ? parsed.clues : ['依據車尾輪廓與尾燈造型辨識'],
      silhouetteHint: 'AI 即時新增圖鑑',
      isCustom: true,
    };
    state.customCars[mainCar.id] = mainCar;
    saveState();
  }

  const candidates = buildFallbackCandidates(mainCar, confidence);

  return {
    car: mainCar,
    confidence,
    candidates,
    plateBox,
    detectedColor,
  };
}

// 執行掃描流程
async function runScanFlow({ isDemo = false, file = null }) {
  ensureTodayRolledOver();

  let previewUrl = '';
  let uploadedDataUrl = null;
  let storedThumbUrl = null;
  let pickedCar = null;
  let confidence = isDemo ? 88 + Math.floor(Math.random() * 8) : 64 + Math.floor(Math.random() * 20);
  let candidates = [];

  if (isDemo) {
    pickedCar = pickSimulatedCar();
    previewUrl = buildTailIllustration(pickedCar, false);
    candidates = buildFallbackCandidates(pickedCar, confidence);
  } else if (file) {
    // 拍照／選圖當下立即在背景更新最新 GPS 並放大地圖（與裁切／AI 辨識同步進行，不增加等待時間）
    requestFreshLocation({ zoomOnMap: true, silent: true });
    const cropped = await openCropDialog(file);
    if (!cropped) return;
    uploadedDataUrl = cropped.aiUrl;
    storedThumbUrl = cropped.storedUrl;
    previewUrl = storedThumbUrl;
  }

  el.scanPreviewImg.src = previewUrl;
  const scanStart = performance.now();
  const baseScanMsg =
    getApiKey() && !isDemo
      ? `正在透過 ${getAiModel()} 辨識車尾…`
      : '比對尾燈光條、廠徽比例與改款世代…';
  el.scanStatusText.textContent = baseScanMsg;

  el.scanDialog.showModal();
  const timerId = setInterval(() => {
    const sec = ((performance.now() - scanStart) / 1000).toFixed(1);
    el.scanStatusText.textContent = `${baseScanMsg}（${sec}s）`;
  }, 150);

  let usedFallback = false;
  let apiErrorMsg = '';
  let usedSimulationForUpload = false;
  let detectedPlateBox = null;
  let detectedPaintColor = null;

  let isNotCar = false;

  if (!isDemo && uploadedDataUrl && getApiKey()) {
    try {
      const result = await recognizeWithGemini([uploadedDataUrl], getApiKey());
      if (result?.notCar) {
        isNotCar = true;
      } else {
        pickedCar = result.car;
        confidence = result.confidence;
        candidates = result.candidates;
        detectedPlateBox = result.plateBox || null;
        detectedPaintColor = result.detectedColor || null;
      }
    } catch (err) {
      usedFallback = true;
      apiErrorMsg = err?.message || 'API 呼叫失敗';
      pickedCar = pickSimulatedCar();
      confidence = 0;
      candidates = [];
    }
  } else {
    await new Promise((r) => setTimeout(r, 220));
    if (!pickedCar) {
      usedSimulationForUpload = !isDemo;
      pickedCar = pickSimulatedCar();
      confidence = usedSimulationForUpload ? null : confidence;
      candidates = usedSimulationForUpload ? [] : candidates;
    }
  }

  clearInterval(timerId);
  const elapsedSec = ((performance.now() - scanStart) / 1000).toFixed(1);
  el.scanDialog.close();

  if (isNotCar) {
    openNotCarModal();
    return;
  }

  if (usedFallback) {
    showToast(`AI API 呼叫失敗：${apiErrorMsg}`);
  } else if (!isDemo && uploadedDataUrl && getApiKey()) {
    showToast(`辨識完成（${elapsedSec} 秒）`);
  }

  let finalPhoto = storedThumbUrl || uploadedDataUrl || buildTailIllustration(pickedCar, false);
  let plateAutoMasked = false;

  // 若 AI 成功精準偵測到車牌座標 plateBox，單次 Canvas 完成縮圖＋高強度打碼！
  if (!isDemo && uploadedDataUrl && detectedPlateBox) {
    finalPhoto = await applyPlateBoxMaskToDataUrl(uploadedDataUrl, detectedPlateBox, 560, 0.78);
    plateAutoMasked = true;
  }

  recordCarCapture(pickedCar, finalPhoto, !isDemo, confidence, candidates, {
    usedSimulationForUpload,
    apiErrorMsg,
    plateAutoMasked,
    detectedColor: detectedPaintColor,
  });
}

function stripAlleyFromAddress(text) {
  if (!text) return '';
  // 移除「巷、弄、號」及之後的細節（例如 忠孝東路四段101巷5弄 → 忠孝東路四段）
  return text
    .replace(/\d+巷.*$/, '')
    .replace(/\d+弄.*$/, '')
    .replace(/\d+號.*$/, '')
    .replace(/巷.*$/, '')
    .replace(/弄.*$/, '')
    .trim();
}

async function lookupPlaceName(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&accept-language=zh-TW`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const a = data.address || {};
    // 顯示為「城市行政區街道」，且去除巷弄門牌
    const city = a.city || a.county || '';
    const dist = a.city_district || a.suburb || a.town || '';
    const rawRoad = a.road || a.pedestrian || a.neighbourhood || '';
    const road = stripAlleyFromAddress(rawRoad);
    const label = `${city}${dist}${road}`.trim();
    return label || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  } catch {
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
}

function formatStreetOnly(placeName) {
  if (!placeName || placeName === '未記錄地點') return '未記錄地點';
  if (/^\d+\.\d+,\s*\d+\.\d+$/.test(placeName.trim())) return placeName.trim();
  // 去掉空白並移除巷弄門牌，只留「城市行政區街道」
  return stripAlleyFromAddress(placeName.trim().replace(/\s+/g, ''));
}

function recordCarCapture(
  car,
  photoDataUrl,
  allowManualCorrection,
  confidence = null,
  candidates = [],
  meta = {}
) {
  const today = getEffectiveToday();
  const existing = state.garage[car.id];
  const isNew = !existing;

  state.todayStats.scansToday += 1;
  if (isNew) state.todayStats.newUnlocksToday += 1;
  if (car.rarity !== 'N') state.todayStats.rareScansToday += 1;

  const rarityInfo = RARITY_META[car.rarity] || RARITY_META.N;
  const rows = [
    { label: '基礎車尾拍攝', points: BASE_SCAN_POINTS },
    { label: `「${rarityInfo.label}」加成`, points: rarityInfo.bonus },
    {
      label: isNew ? '首次解鎖新圖鑑' : '重複捕捉收藏獎勵',
      points: isNew ? FIRST_UNLOCK_BONUS : REPEAT_SCAN_BONUS,
    },
  ];

  // 連續打卡獎勵（第 2 天起每次額外 +15）
  if (state.streak >= 1 && state.lastActiveDate !== today) {
    rows.push({ label: '延續連續打卡加成', points: 15 });
  }

  const totalEarned = rows.reduce((s, r) => s + r.points, 0);
  addPoints(totalEarned);

  // 記下當下拍攝位置
  const captureCoords = lastUserCoords
    ? { lat: lastUserCoords.lat, lng: lastUserCoords.lng }
    : existing?.coords || null;

  const savedMileage = existing?.mileage || 'mid';
  const savedCondition = existing?.condition || 'good';
  const savedGenKey = existing?.genKey || null;
  const { low, high } = formatWanRange(car, savedMileage, savedCondition, savedGenKey);
  const priceMid = Math.round((low + high) / 2);
  const nowTime = new Date();
  const timeStr = `${String(nowTime.getHours()).padStart(2, '0')}:${String(nowTime.getMinutes()).padStart(2, '0')}`;

  state.garage[car.id] = {
    count: (existing?.count || 0) + 1,
    firstDate: existing?.firstDate || today,
    lastDate: today,
    lastTime: timeStr,
    coords: captureCoords,
    placeName: captureCoords ? existing?.placeName || `${captureCoords.lat.toFixed(4)}, ${captureCoords.lng.toFixed(4)}` : '未記錄地點',
    photoDataUrl: photoDataUrl || existing?.photoDataUrl || buildTailIllustration(car, false),
    detectedColor: meta.detectedColor || existing?.detectedColor || null,
    plateAutoMasked: Boolean(meta.plateAutoMasked),
    mileage: savedMileage,
    condition: savedCondition,
    genKey: savedGenKey,
  };

  if (!state.dailyLog[today]) state.dailyLog[today] = [];
  const logEntry = {
    carId: car.id,
    priceMid,
    time: timeStr,
    coords: captureCoords,
    placeName: state.garage[car.id].placeName,
  };
  state.dailyLog[today].unshift(logEntry);
  saveState();

  // 若已有 GPS 座標但尚未取得街道路名，背景免費反查 OpenStreetMap 地名
  const fillPlace = (lat, lng) => {
    lookupPlaceName(lat, lng).then((place) => {
      if (!place) return;
      if (state.garage[car.id]) {
        state.garage[car.id].placeName = place;
      }
      logEntry.placeName = place;
      saveState();
      renderDailyLogs();
      renderDex();
      renderCaptureMap();
    });
  };

  if (captureCoords) {
    fillPlace(captureCoords.lat, captureCoords.lng);
  } else if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        lastUserCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (state.garage[car.id]) {
          state.garage[car.id].coords = { ...lastUserCoords };
          state.garage[car.id].placeName = `${lastUserCoords.lat.toFixed(4)}, ${lastUserCoords.lng.toFixed(4)}`;
        }
        logEntry.coords = { ...lastUserCoords };
        logEntry.placeName = `${lastUserCoords.lat.toFixed(4)}, ${lastUserCoords.lng.toFixed(4)}`;
        saveState();
        fillPlace(lastUserCoords.lat, lastUserCoords.lng);
      },
      () => {
        // 使用者未授權定位則不強制紀錄
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
  }

  activeCarContext = {
    car,
    isNew,
    photoDataUrl: state.garage[car.id].photoDataUrl,
    receipt: { rows, totalEarned },
    allowManualCorrection,
    confidence,
    candidates,
    assistClaimed: false,
    extraAngleUsed: false,
    usedSimulationForUpload: Boolean(meta.usedSimulationForUpload),
    apiErrorMsg: meta.apiErrorMsg || '',
  };

  renderAll();
  openResultModal(activeCarContext);
}

function swapActiveCarTo(newCar, { rewardAssist = false } = {}) {
  if (!activeCarContext || !newCar) return;
  const oldCar = activeCarContext.car;
  const photo = activeCarContext.photoDataUrl;
  const today = getEffectiveToday();

  if (newCar.id !== oldCar.id) {
    if (state.garage[oldCar.id]) {
      state.garage[oldCar.id].count -= 1;
      if (state.garage[oldCar.id].count <= 0) {
        delete state.garage[oldCar.id];
      }
    }
    const existingNew = state.garage[newCar.id];
    const oldEntry = state.garage[oldCar.id];
    state.garage[newCar.id] = {
      count: (existingNew?.count || 0) + 1,
      firstDate: existingNew?.firstDate || today,
      lastDate: today,
      lastRouteName: getActiveRoute().name,
      lastSegmentName: oldEntry?.lastSegmentName || getActiveRoute().segments[0],
      photoDataUrl: photo,
      mileage: existingNew?.mileage || 'mid',
      condition: existingNew?.condition || 'good',
    };
    activeCarContext.car = newCar;
    activeCarContext.isNew = !existingNew;
  }

  if (rewardAssist && !activeCarContext.assistClaimed) {
    activeCarContext.assistClaimed = true;
    addPoints(15);
    if (activeCarContext.receipt) {
      activeCarContext.receipt.rows.push({ label: '協助確認正確車型', points: 15 });
      activeCarContext.receipt.totalEarned += 15;
    }
    showToast(`感謝協助鑑定！已確認為 ${newCar.brand} ${newCar.model}（+15 分）`);
  } else {
    showToast(`已切換為 ${newCar.brand} ${newCar.model}`);
  }

  saveState();
  renderAll();
  openResultModal(activeCarContext);
}

function openResultModal(ctx) {
  if (el.resultModalBody) {
    el.resultModalBody.classList.remove('is-not-car');
  }
  if (el.notCarBox) {
    el.notCarBox.hidden = true;
  }
  if (el.doneResultBtn) {
    el.doneResultBtn.textContent = '收入車庫圖鑑';
  }
  const { car, isNew, photoDataUrl, receipt, allowManualCorrection, confidence, candidates } = ctx;
  const entry = state.garage[car.id];
  const rarityInfo = RARITY_META[car.rarity] || RARITY_META.N;

  el.resultRarityPill.className = `rarity-pill rarity-${rarityInfo.code}`;
  el.resultRarityPill.textContent = rarityInfo.label;

  if (ctx.apiErrorMsg) {
    el.simWarningBox.hidden = false;
    el.simWarningTitle.textContent = '真實 AI 辨識失敗，目前暫以模擬結果代替';
    el.simWarningDesc.textContent = `原因：${ctx.apiErrorMsg}。請確認 API Key 是否正確或額度是否足夠，或於下方手動校正車型。`;
  } else if (ctx.usedSimulationForUpload) {
    el.simWarningBox.hidden = false;
    el.simWarningTitle.textContent = '尚未啟用真實 AI 看圖辨識（目前為隨機模擬）';
    el.simWarningDesc.textContent = '本機未填入 Gemini API Key，系統不會讀取照片上的廠徽與車型字樣。請填入免費 Key 啟用真實辨識，或先手動校正。';
  } else {
    el.simWarningBox.hidden = true;
  }

  if (typeof confidence === 'number' && confidence > 0) {
    el.resultConfidencePill.hidden = false;
    el.resultConfidencePill.textContent = `信心度 ${confidence}%`;
    el.resultConfidencePill.classList.toggle('is-low', confidence < 75);
  } else {
    el.resultConfidencePill.hidden = true;
  }

  if (Array.isArray(candidates) && candidates.length > 1) {
    el.candidatesBox.hidden = false;
    el.candidatesList.innerHTML = '';
    for (const item of candidates) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `candidate-btn${item.car.id === car.id ? ' is-active' : ''}`;
      const nm = document.createElement('span');
      nm.className = 'candidate-name';
      nm.textContent = `${item.car.brand} ${item.car.model}`;
      const pr = document.createElement('span');
      pr.className = 'candidate-prob';
      pr.textContent = `相似度 ${item.prob}%`;
      btn.append(nm, pr);
      btn.addEventListener('click', () => {
        swapActiveCarTo(item.car, { rewardAssist: true });
      });
      el.candidatesList.appendChild(btn);
    }
  } else {
    el.candidatesBox.hidden = true;
  }

  el.rescanBox.hidden = !(typeof confidence === 'number' && confidence < 80 && !ctx.extraAngleUsed);

  if (receipt) {
    el.resultUnlockTag.textContent = isNew ? '新圖鑑解鎖' : `重複捕捉 · 第 ${entry.count} 次`;
    el.resultUnlockTag.className = isNew ? 'result-tag' : 'result-tag is-repeat';
    el.pointsReceipt.hidden = false;
    el.receiptRows.innerHTML = '';
    for (const r of receipt.rows) {
      const rowDiv = document.createElement('div');
      rowDiv.className = 'receipt-row';
      const labelSpan = document.createElement('span');
      labelSpan.textContent = r.label;
      const valSpan = document.createElement('span');
      valSpan.textContent = `+${r.points}`;
      rowDiv.append(labelSpan, valSpan);
      el.receiptRows.appendChild(rowDiv);
    }
    el.receiptTotalText.textContent = `+${receipt.totalEarned} 分`;
    el.doneResultBtn.textContent = '收入車庫圖鑑';
  } else {
    el.resultUnlockTag.textContent = `已遇見 ${entry?.count || 1} 次`;
    el.resultUnlockTag.className = 'result-tag is-repeat';
    el.pointsReceipt.hidden = true;
    el.doneResultBtn.textContent = '完成';
  }

  const resolvedPhoto = photoDataUrl || entry?.photoDataUrl || buildTailIllustration(car, false);
  const isRealPhoto =
    resolvedPhoto.startsWith('data:image/') && !resolvedPhoto.startsWith('data:image/svg');
  el.resultPhoto.src = resolvedPhoto;
  el.compareUserPhoto.src = resolvedPhoto;
  // 若已由 AI 精準座標直接打碼進圖片像素，就不再疊加固定中央位置的多餘 CSS 遮蔽條
  const needsFallbackMask = isRealPhoto && !entry?.plateAutoMasked;
  if (el.resultPlateMask) el.resultPlateMask.hidden = !needsFallbackMask;
  if (el.comparePlateMask) el.comparePlateMask.hidden = !needsFallbackMask;
  el.compareRefLabel.textContent = `${car.brand} ${car.model} 參考圖`;
  el.compareRefImg.src = buildTailIllustration(car, false);
  const kind = pickModelKind(car);
  el.resultModelKindBadge.textContent = getModelKindLabel(kind);
  setResultMediaTab('3d');

  el.resultBrand.textContent = car.brand;
  el.resultTitle.textContent = car.model;
  const dtText = entry?.lastDate
    ? ` · 拍攝於 ${entry.lastDate}${entry.lastTime ? ` ${entry.lastTime}` : ''}`
    : '';
  const placeNote =
    entry?.placeName && entry.placeName !== '未記錄地點'
      ? ` · ${formatStreetOnly(entry.placeName)}`
      : entry?.coords
        ? ` · ${entry.coords.lat.toFixed(4)}, ${entry.coords.lng.toFixed(4)}`
        : '';
  el.resultMeta.textContent = `${car.generation} · ${car.yearRange}${dtText}${placeNote}`;

  const gens = getCarGenerations(car);
  el.genSelect.innerHTML = '';
  for (const g of gens) {
    const opt = document.createElement('option');
    opt.value = g.key;
    opt.textContent = `${g.label} — NT$ ${g.minWan}–${g.maxWan} 萬`;
    el.genSelect.appendChild(opt);
  }
  const savedGenKey = entry?.genKey;
  el.genSelect.value =
    savedGenKey && gens.some((g) => g.key === savedGenKey)
      ? savedGenKey
      : gens[gens.length - 1].key;

  const pickedGen = gens.find((g) => g.key === el.genSelect.value) || gens[gens.length - 1];
  populateTrimSelect(car, pickedGen, entry?.trimKey || null);

  el.mileageSelect.value = entry?.mileage || 'mid';
  el.conditionSelect.value = entry?.condition || 'good';
  updateResultPricePreview();

  const dual = getDualViewAnalysis(car);
  el.resultClues.innerHTML = '';
  for (const clue of dual.rearClues) {
    const li = document.createElement('li');
    li.textContent = clue;
    el.resultClues.appendChild(li);
  }

  el.resultSideClues.innerHTML = '';
  for (const clue of dual.sideClues) {
    const li = document.createElement('li');
    li.textContent = clue;
    el.resultSideClues.appendChild(li);
  }

  el.resultYearTip.textContent = dual.yearTip;

  // 有收錄在圖鑑內的車型才顯示「從圖鑑刪除」按鈕
  el.deleteCarBtn.hidden = !state.garage[car.id];

  // 無論是否有填 API Key 或從圖鑑開啟，永遠開放手動校正車型
  el.correctRow.hidden = false;
  if (el.manualCarSearch) {
    el.manualCarSearch.value = '';
  }
  populateManualCarSelect(car.id, '');

  if (!el.resultDialog.open) {
    el.resultDialog.showModal();
  }
  ensureMiniViewer3D();
  if (miniViewer3D) {
    const useRealPhoto =
      photoDataUrl && photoDataUrl.startsWith('data:image/') && !photoDataUrl.startsWith('data:image/svg')
        ? photoDataUrl
        : null;
    const savedColor = entry?.detectedColor || null;
    if (savedColor) {
      miniViewer3D.showCar(car, { photoDataUrl: useRealPhoto, overrideColor: savedColor });
      updateStage3DCar(car, { photoDataUrl: useRealPhoto, overrideColor: savedColor });
      requestAnimationFrame(() => miniViewer3D.resize());
    } else {
      resolvePhotoColor(useRealPhoto).then((dominantColor) => {
        miniViewer3D.showCar(car, { photoDataUrl: useRealPhoto, overrideColor: dominantColor });
        updateStage3DCar(car, { photoDataUrl: useRealPhoto, overrideColor: dominantColor });
        requestAnimationFrame(() => miniViewer3D.resize());
      });
    }
  }
}

function populateManualCarSelect(selectedCarId, filterText = '') {
  const q = filterText.trim().toLowerCase();
  const sorted = [...CAR_CATALOG].sort((a, b) =>
    `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`)
  );
  const filtered = q
    ? sorted.filter((c) => `${c.brand} ${c.model} ${c.generation} ${c.yearRange}`.toLowerCase().includes(q))
    : sorted;

  el.manualCarSelect.innerHTML = '';
  if (filtered.length === 0) {
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = '找不到符合的車型';
    el.manualCarSelect.appendChild(emptyOpt);
    return;
  }

  for (const c of filtered) {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = `${c.brand} ${c.model} — ${c.generation} (${c.yearRange}) [${RARITY_META[c.rarity]?.label || '常見'}]`;
    if (c.id === selectedCarId) opt.selected = true;
    el.manualCarSelect.appendChild(opt);
  }
}

function openNotCarModal() {
  if (el.resultModalBody) {
    el.resultModalBody.classList.add('is-not-car');
  }
  if (el.notCarBox) {
    el.notCarBox.hidden = false;
  }
  if (el.doneResultBtn) {
    el.doneResultBtn.textContent = '知道了';
  }
  if (!el.resultDialog.open) {
    el.resultDialog.showModal();
  }
}

function populateTrimSelect(car, pickedGen, preferredTrimKey = null) {
  if (!el.trimSelect) return;
  const trims = getCarTrims(car, pickedGen);
  el.trimSelect.innerHTML = '';
  for (const t of trims) {
    const opt = document.createElement('option');
    opt.value = t.key;
    opt.textContent = `${t.label} — ${formatWanRangeText(t.minWan, t.maxWan)}`;
    el.trimSelect.appendChild(opt);
  }
  const fallbackKey = car?.isTransit ? trims[0]?.key || '' : trims[Math.min(1, trims.length - 1)]?.key || '';
  el.trimSelect.value =
    preferredTrimKey && trims.some((t) => t.key === preferredTrimKey)
      ? preferredTrimKey
      : fallbackKey;
}

function updateResultPricePreview() {
  if (!activeCarContext) return;
  const { car } = activeCarContext;
  const genKey = el.genSelect.value;
  const trimKey = el.trimSelect ? el.trimSelect.value : null;
  const mileage = el.mileageSelect.value;
  const condition = el.conditionSelect.value;
  const val = formatWanRange(car, mileage, condition, genKey, trimKey);
  const { low, high, text, tradeLow, tradeHigh, spreadNote, newRange, retentionPct } = val;
  el.resultPriceRange.textContent = text;
  const gens = getCarGenerations(car);
  if (el.resultNewPriceRange) {
    const labelPrefix = car?.isTransit
      ? '單列採購參考造價'
      : newRange.isCurated
        ? '當年新車參考價'
        : '當年新車價（估）';
    const pctNote = !car?.isTransit && retentionPct > 0 && retentionPct <= 150 ? ` · 保值約 ${retentionPct}%` : '';
    el.resultNewPriceRange.textContent = `${labelPrefix} ${formatWanRangeText(newRange.low, newRange.high)}${pctNote}`;
  }
  if (el.resultTradeInRange) {
    if (car?.isTransit) {
      el.resultTradeInRange.textContent = '公共軌道運輸車輛依招標編組與規格估算（僅供娛樂參考）';
    } else {
      const minAll = Math.min(...gens.map((g) => g.minWan));
      const maxAll = Math.max(...gens.map((g) => g.maxWan));
      const spreadTxt = gens.length > 1 ? ` · 全世代 ${formatWanUnit(minAll)}–${formatWanUnit(maxAll)}` : '';
      el.resultTradeInRange.textContent = `車商收購約 ${formatWanRangeText(tradeLow, tradeHigh)}（${spreadNote}）${spreadTxt}`;
    }
  }

  const advice = getSafeDistanceAdvice(low, high);
  el.distanceBanner.className = `distance-banner is-${advice.level}`;
  el.distanceBadge.textContent = `離它多遠：${advice.badge}`;
  el.distanceDetail.textContent = advice.detail;

  if (state.garage[car.id]) {
    state.garage[car.id].genKey = genKey;
    if (trimKey) state.garage[car.id].trimKey = trimKey;
    state.garage[car.id].mileage = mileage;
    state.garage[car.id].condition = condition;
    saveState();
    renderStats();
    renderDex();
  }

  updateStage3DCar(car);
}

// 渲染所有區塊
function renderAll() {
  ensureTodayRolledOver();
  renderStats();
  renderCaptureMap();
  renderDailyLogs();
  renderQuests();
  renderWeekChart();
  renderBrandOptions();
  renderDex();
  updateAiModeNote();
}

function renderDailyLogs() {
  if (!el.dailyLogList) return;
  const allCars = getAllCatalogCars();
  const today = getEffectiveToday();
  const dates = Object.keys(state.dailyLog || {}).sort((a, b) => b.localeCompare(a));

  const todayEntries = state.dailyLog?.[today] || [];
  const todaySum = todayEntries.reduce((s, item) => s + (Number(item.priceMid) || 0), 0);
  if (el.todayLogSummary) {
    el.todayLogSummary.textContent = `今日 ${todayEntries.length} 台 · ${todaySum.toLocaleString()} 萬`;
  }

  el.dailyLogList.innerHTML = '';
  if (dates.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'mode-note';
    empty.textContent = '目前還沒有拍攝紀錄。拍車尾或按「遇見下一台」後，這裡會自動列出每天拍了哪些車與當日總價。';
    el.dailyLogList.appendChild(empty);
    return;
  }

  for (const dateStr of dates.slice(0, 14)) {
    const items = state.dailyLog[dateStr] || [];
    if (items.length === 0) continue;
    const sumWan = items.reduce((s, item) => s + (Number(item.priceMid) || 0), 0);

    const group = document.createElement('div');
    group.className = 'daily-log-group';

    const head = document.createElement('div');
    head.className = 'daily-log-head';
    const dTitle = document.createElement('strong');
    dTitle.textContent = dateStr === today ? `${dateStr}（今天）` : dateStr;
    const total = document.createElement('span');
    total.className = 'daily-log-total';
    total.textContent = `共 ${items.length} 台 · 總價 ${sumWan.toLocaleString()} 萬`;
    head.append(dTitle, total);

    const list = document.createElement('div');
    list.className = 'daily-log-items';
    for (const item of items) {
      const car = allCars.find((c) => c.id === item.carId);
      if (!car) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'map-pin-chip';
      const placeTxt = item.placeName && item.placeName !== '未記錄地點' ? ` · ${formatStreetOnly(item.placeName)}` : '';
      chip.textContent = `${item.time || ''} ${car.brand} ${car.model}（${item.priceMid} 萬${placeTxt}）`;
      chip.addEventListener('click', () => {
        const entry = state.garage[car.id];
        activeCarContext = {
          car,
          isNew: false,
          photoDataUrl: entry?.photoDataUrl,
          receipt: null,
          allowManualCorrection: true,
        };
        openResultModal(activeCarContext);
      });
      list.appendChild(chip);
    }

    group.append(head, list);
    el.dailyLogList.appendChild(group);
  }
}

function renderBrandOptions() {
  const brands = [...new Set(getAllCatalogCars().map((c) => c.brand))].sort((a, b) => a.localeCompare(b));
  const prev = currentBrand;
  el.brandFilterSelect.innerHTML = '';
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = `全部品牌 (${brands.length})`;
  el.brandFilterSelect.appendChild(allOpt);
  for (const b of brands) {
    const opt = document.createElement('option');
    opt.value = b;
    opt.textContent = b;
    if (b === prev) opt.selected = true;
    el.brandFilterSelect.appendChild(opt);
  }
}

let leafletMap = null;
let leafletMarkers = [];
let userLocationMarker = null;
let leafletTileLayers = null;
let currentMapRange = 'today'; // 'today' | 'all'
let currentMapLayer = 'satellite'; // 'satellite' | 'roadmap'

function updateUserLocationMarker(lat, lng) {
  const map = ensureLeafletMap();
  if (!map || typeof window.L === 'undefined') return;
  if (userLocationMarker) {
    userLocationMarker.setLatLng([lat, lng]);
  } else {
    userLocationMarker = window.L.marker([lat, lng], {
      icon: window.L.divIcon({
        className: '',
        html: '<div class="user-loc-dot" aria-label="目前位置"></div>',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      }),
      zIndexOffset: 500,
    })
      .addTo(map)
      .bindPopup('<strong>目前位置</strong>');
  }
}

function requestFreshLocation({ zoomOnMap = true, silent = true } = {}) {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      if (!silent) showToast('目前瀏覽器不支援定位功能');
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        lastUserCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        updateUserLocationMarker(lastUserCoords.lat, lastUserCoords.lng);
        if (zoomOnMap && leafletMap) {
          leafletMap.setView([lastUserCoords.lat, lastUserCoords.lng], 18);
        }
        resolve({ ...lastUserCoords });
      },
      (err) => {
        if (!silent) {
          if (err?.code === err?.PERMISSION_DENIED) {
            showToast('請允許瀏覽器存取位置權限，才能自動定位並放大地圖');
          } else {
            showToast('暫時無法取得定位，請稍後再試');
          }
        }
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 10000 }
    );
  });
}

function getGoogleStreetViewUrl(lat, lng) {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(lat)},${encodeURIComponent(lng)}`;
}

function applyMapLayer() {
  if (!leafletMap || !leafletTileLayers) return;
  const { satellite, labels, roadmap } = leafletTileLayers;
  if (currentMapLayer === 'roadmap') {
    if (leafletMap.hasLayer(satellite)) leafletMap.removeLayer(satellite);
    if (leafletMap.hasLayer(labels)) leafletMap.removeLayer(labels);
    if (!leafletMap.hasLayer(roadmap)) roadmap.addTo(leafletMap);
  } else {
    if (leafletMap.hasLayer(roadmap)) leafletMap.removeLayer(roadmap);
    if (!leafletMap.hasLayer(satellite)) satellite.addTo(leafletMap);
    if (!leafletMap.hasLayer(labels)) labels.addTo(leafletMap);
  }
}

function ensureLeafletMap() {
  if (leafletMap || !el.streetMap || typeof window.L === 'undefined') return leafletMap;
  leafletMap = window.L.map(el.streetMap, {
    center: [25.036, 121.564],
    zoom: 13,
    scrollWheelZoom: true,
  });

  // 底層 1：Google 純淨衛星圖（無商店、無景點、無大眾運輸路線）
  const satellite = window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
    subdomains: ['0', '1', '2', '3'],
    attribution: '&copy; Google Maps',
    maxZoom: 20,
  });

  // 頂層：Google 透明街道名稱與路網圖層（隱藏商店／景點 s.t:2 與大眾運輸 s.t:4，保留繁體中文街名）
  const labels = window.L.tileLayer(
    'https://mt{s}.google.com/vt/lyrs=h&hl=zh-TW&apistyle=s.t%3A2%7Cp.v%3Aoff%2Cs.t%3A4%7Cp.v%3Aoff&x={x}&y={y}&z={z}',
    {
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 20,
      opacity: 0.95,
    }
  );

  // 底層 2：Google 純淨街道平面圖（隱藏商店／景點與大眾運輸，保留繁體中文街名）
  const roadmap = window.L.tileLayer(
    'https://mt{s}.google.com/vt/lyrs=m&hl=zh-TW&apistyle=s.t%3A2%7Cp.v%3Aoff%2Cs.t%3A4%7Cp.v%3Aoff&x={x}&y={y}&z={z}',
    {
      subdomains: ['0', '1', '2', '3'],
      attribution: '&copy; Google Maps',
      maxZoom: 20,
    }
  );

  leafletTileLayers = { satellite, labels, roadmap };
  applyMapLayer();
  return leafletMap;
}

function getAllMapPinPoints() {
  const allCars = getAllCatalogCars();
  const today = getEffectiveToday();
  const points = [];
  const usedKeys = new Set();

  // 優先列出 dailyLog 中每一筆拍攝紀錄（同一台車在不同街道拍多次，每個點都會各自定位！）
  const dates = Object.keys(state.dailyLog || {}).sort((a, b) => b.localeCompare(a));
  for (const dateStr of dates) {
    if (currentMapRange === 'today' && dateStr !== today) continue;
    const items = state.dailyLog[dateStr] || [];
    for (const item of items) {
      if (!item.coords || typeof item.coords.lat !== 'number') continue;
      const car = allCars.find((c) => c.id === item.carId);
      if (!car) continue;
      points.push({
        car,
        date: dateStr,
        time: item.time || '',
        coords: item.coords,
        placeName: formatStreetOnly(item.placeName),
        priceMid: item.priceMid,
      });
      usedKeys.add(`${item.carId}:${dateStr}:${item.coords.lat.toFixed(4)}:${item.coords.lng.toFixed(4)}`);
    }
  }

  // 補齊舊版 garage 中可能沒有寫進 dailyLog 的定位紀錄
  for (const [id, entry] of Object.entries(state.garage || {})) {
    if (!entry || !entry.coords || typeof entry.coords.lat !== 'number') continue;
    const d = entry.lastDate || entry.firstDate || today;
    if (currentMapRange === 'today' && d !== today) continue;
    const k = `${id}:${d}:${entry.coords.lat.toFixed(4)}:${entry.coords.lng.toFixed(4)}`;
    if (usedKeys.has(k)) continue;
    const car = allCars.find((c) => c.id === id);
    if (!car) continue;
    const { low, high } = formatWanRange(car, entry.mileage, entry.condition, entry.genKey);
    points.push({
      car,
      date: d,
      time: entry.lastTime || '',
      coords: entry.coords,
      placeName: formatStreetOnly(entry.placeName),
      priceMid: Math.round((low + high) / 2),
    });
  }

  return points;
}

function renderCaptureMap() {
  const pinned = getAllMapPinPoints();
  const rangeLabel = currentMapRange === 'today' ? '今日' : '全部';

  if (el.mapCountBadge) {
    el.mapCountBadge.textContent = `${rangeLabel} ${pinned.length} 點`;
  }
  if (el.mapEmptyHint) {
    el.mapEmptyHint.hidden = pinned.length > 0;
    el.mapEmptyHint.textContent =
      currentMapRange === 'today'
        ? '今日尚未有含定位紀錄的拍攝點。開啟定位後拍車，或切換上方「全部」查看歷史捕獲點。'
        : '尚未有含定位紀錄的拍攝點。開啟定位後拍車，每個點都會顯示在 Google 衛星圖上。';
  }

  // 下方快捷晶片清單（附一鍵開啟 Google 街景圖）
  if (el.mapRecentList) {
    el.mapRecentList.innerHTML = '';
    for (const pt of pinned) {
      const wrap = document.createElement('div');
      wrap.className = 'map-pin-chip-wrap';

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'map-pin-chip';
      const timeTxt = pt.time ? ` ${pt.time}` : '';
      chip.textContent = `${pt.car.brand} ${pt.car.model} · ${pt.placeName} (${pt.date}${timeTxt})`;
      chip.addEventListener('click', () => {
        if (leafletMap) {
          leafletMap.setView([pt.coords.lat, pt.coords.lng], 17);
        }
        const matched = leafletMarkers.find(
          (m) =>
            Math.abs(m.getLatLng().lat - pt.coords.lat) < 1e-6 &&
            Math.abs(m.getLatLng().lng - pt.coords.lng) < 1e-6
        );
        if (matched) matched.openPopup();
      });

      const svLink = document.createElement('a');
      svLink.className = 'map-streetview-link';
      svLink.href = getGoogleStreetViewUrl(pt.coords.lat, pt.coords.lng);
      svLink.target = '_blank';
      svLink.rel = 'noopener noreferrer';
      svLink.textContent = '街景';
      svLink.title = `開啟 ${pt.placeName} 的 Google 街景`;

      wrap.appendChild(chip);
      wrap.appendChild(svLink);
      el.mapRecentList.appendChild(wrap);
    }
  }

  const map = ensureLeafletMap();
  if (!map) return;

  for (const m of leafletMarkers) {
    map.removeLayer(m);
  }
  leafletMarkers = [];

  const bounds = [];
  for (const pt of pinned) {
    const { lat, lng } = pt.coords;
    const marker = window.L.marker([lat, lng]).addTo(map);
    const timeTxt = pt.time ? ` ${pt.time}` : '';

    const popupEl = document.createElement('div');
    const titleEl = document.createElement('strong');
    titleEl.textContent = `${pt.car.brand} ${pt.car.model}`;
    popupEl.appendChild(titleEl);
    popupEl.appendChild(document.createElement('br'));
    popupEl.appendChild(document.createTextNode(`${pt.date}${timeTxt}`));
    popupEl.appendChild(document.createElement('br'));
    popupEl.appendChild(document.createTextNode(pt.placeName || '未標註街道'));
    popupEl.appendChild(document.createElement('br'));
    popupEl.appendChild(document.createTextNode(`估價約 NT$ ${pt.priceMid} 萬`));

    const actionsEl = document.createElement('div');
    actionsEl.className = 'map-popup-actions';

    const openDexBtn = document.createElement('button');
    openDexBtn.type = 'button';
    openDexBtn.className = 'map-popup-btn is-primary';
    openDexBtn.textContent = '看圖鑑';
    openDexBtn.addEventListener('click', () => {
      const entry = state.garage[pt.car.id];
      activeCarContext = {
        car: pt.car,
        isNew: false,
        photoDataUrl: entry?.photoDataUrl,
        receipt: null,
        allowManualCorrection: true,
      };
      openResultModal(activeCarContext);
    });

    const svBtn = document.createElement('a');
    svBtn.className = 'map-popup-btn';
    svBtn.href = getGoogleStreetViewUrl(lat, lng);
    svBtn.target = '_blank';
    svBtn.rel = 'noopener noreferrer';
    svBtn.textContent = 'Google 街景';

    actionsEl.appendChild(openDexBtn);
    actionsEl.appendChild(svBtn);
    popupEl.appendChild(actionsEl);

    marker.bindPopup(popupEl);
    leafletMarkers.push(marker);
    bounds.push([lat, lng]);
  }

  if (bounds.length === 1) {
    map.setView(bounds[0], 18);
  } else if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 18 });
  } else if (lastUserCoords) {
    map.setView([lastUserCoords.lat, lastUserCoords.lng], 18);
  }
}

function updateAiModeNote() {
  if (getApiKey()) {
    el.aiModeNote.textContent = `已連線 ${getAiModel()}：拍照上傳將直接啟用真實 AI 車尾辨識。`;
  } else {
    el.aiModeNote.textContent = '目前為 MVP 本機模擬辨識模式，可於「設定」填入 Gemini API Key 啟用真實 AI 辨識。';
  }
}

function renderStats() {
  const today = getEffectiveToday();
  const todayPts = state.history[today] || 0;
  const level = getCurrentLevel(state.totalPoints);
  const allCars = getAllCatalogCars();
  const unlockedIds = Object.keys(state.garage).filter((id) => state.garage[id]);
  const unlockedCount = unlockedIds.length;

  let garageMidTotal = 0;
  for (const id of unlockedIds) {
    const car = allCars.find((c) => c.id === id);
    if (!car) continue;
    const entry = state.garage[id];
    const { low, high } = formatWanRange(car, entry.mileage, entry.condition, entry.genKey);
    garageMidTotal += Math.round((low + high) / 2);
  }

  const todayEntries = state.dailyLog?.[today] || [];
  const todayValueSum = todayEntries.reduce((s, item) => s + (Number(item.priceMid) || 0), 0);

  el.levelBadge.textContent = `Lv.${level.level}`;
  el.levelTitle.textContent = level.title;
  el.todayPointsText.textContent = String(todayPts);
  el.totalPointsText.textContent = String(state.totalPoints);
  el.streakText.textContent = String(state.streak);
  el.dexCountText.textContent = `${unlockedCount} / ${allCars.length}`;
  if (el.todayValueText) {
    el.todayValueText.textContent = `${todayValueSum.toLocaleString()} 萬`;
  }
  el.garageValueText.textContent = `${garageMidTotal.toLocaleString()} 萬`;
  el.todayDateLabel.textContent = today;

  const pct = Math.min(1, todayPts / DAILY_GOAL);
  el.dailyProgressFill.style.width = '100%';
  el.dailyProgressFill.style.transform = `scaleX(${pct})`;
  el.dailyProgressBar.setAttribute('aria-valuenow', String(Math.min(todayPts, DAILY_GOAL)));

  const claimed = state.dailyCheckinDate === today;
  el.checkinBtn.disabled = claimed;
  el.checkinBtn.classList.toggle('is-claimed', claimed);
  el.checkinBtn.textContent = claimed ? '今日已簽到' : `每日簽到 +${CHECKIN_POINTS}`;
}

function renderQuests() {
  el.questList.innerHTML = '';
  for (const q of DAILY_QUEST_TEMPLATES) {
    const progress = state.todayStats[q.type] || 0;
    const completed = progress >= q.target;
    const claimed = state.todayStats.claimedQuests.includes(q.id);

    const item = document.createElement('div');
    item.className = 'quest-item';

    const info = document.createElement('div');
    info.className = 'quest-info';
    const name = document.createElement('span');
    name.className = 'quest-name';
    name.textContent = q.title;
    const desc = document.createElement('span');
    desc.className = 'quest-desc';
    desc.textContent = q.desc;
    info.append(name, desc);

    const action = document.createElement('div');
    action.className = 'quest-action';
    const prog = document.createElement('span');
    prog.className = 'quest-progress-text';
    prog.textContent = `${Math.min(progress, q.target)}/${q.target}`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-claim';
    if (claimed) {
      btn.textContent = '已領取';
      btn.disabled = true;
      btn.classList.add('is-done');
    } else if (completed) {
      btn.textContent = `領 +${q.reward}`;
      btn.addEventListener('click', () => {
        state.todayStats.claimedQuests.push(q.id);
        addPoints(q.reward);
        showToast(`任務完成！獲得 +${q.reward} 積分`);
        renderAll();
      });
    } else {
      btn.textContent = `+${q.reward}`;
      btn.disabled = true;
    }

    action.append(prog, btn);
    item.append(info, action);
    el.questList.appendChild(item);
  }
}

function renderWeekChart() {
  const today = getEffectiveToday();
  const days = [];
  for (let i = -6; i <= 0; i += 1) {
    const dateStr = addDays(today, i);
    days.push({
      dateStr,
      label: i === 0 ? '今天' : getWeekdayShort(dateStr),
      points: state.history[dateStr] || 0,
      isToday: i === 0,
    });
  }

  const maxPts = Math.max(DAILY_GOAL, ...days.map((d) => d.points));
  el.weekChart.innerHTML = '';

  for (const d of days) {
    const col = document.createElement('div');
    col.className = `bar-col${d.isToday ? ' is-today' : ''}`;

    const val = document.createElement('span');
    val.className = 'bar-val';
    val.textContent = d.points > 0 ? String(d.points) : '';

    const track = document.createElement('div');
    track.className = 'bar-track';

    const fill = document.createElement('div');
    fill.className = 'bar-fill';
    const ratio = d.points > 0 ? Math.max(0.08, d.points / maxPts) : 0;
    fill.style.height = '100%';
    fill.style.transform = `scaleY(${ratio})`;

    track.appendChild(fill);

    const dayLabel = document.createElement('span');
    dayLabel.className = 'bar-day';
    dayLabel.textContent = d.label;

    col.append(val, track, dayLabel);
    el.weekChart.appendChild(col);
  }
}

function matchesEra(car, era) {
  if (era === 'all') return true;
  const nums = (car.yearRange || '').match(/\d{4}/g);
  if (!nums || nums.length === 0) return true;
  const startY = Number(nums[0]);
  const endY = Number(nums[nums.length - 1]);
  if (era === 'vintage') return startY <= 1995;
  if (era === 'classic') return endY >= 1996 && startY <= 2005;
  if (era === 'golden') return endY >= 2006 && startY <= 2015;
  if (era === 'modern') return endY >= 2016;
  return true;
}

function isEvCar(car) {
  return (
    car.powertrain === 'ev' ||
    ['tesla-model-3', 'tesla-model-y', 'kia-ev6', 'luxgen-n7', 'porsche-taycan'].includes(car.id)
  );
}

const BRAND_CN_ALIASES = {
  Ferrari: '法拉利 躍馬',
  Lamborghini: '藍寶堅尼 藍寶 蠻牛 大牛 小牛',
  McLaren: '麥拉倫 拉倫',
  Porsche: '保時捷 蛙王',
  'Mercedes-Benz': '賓士 三芒星 大水牛 大g',
  'Mercedes-AMG': '賓士 amg',
  'Mercedes-EQ': '賓士 eq 電動車',
  BMW: '寶馬 米漿',
  Tesla: '特斯拉',
  Toyota: '豐田 牛頭牌',
  Honda: '本田 喜美',
  Nissan: '日產 裕隆',
  Mazda: '馬自達 馬三',
  Ford: '福特',
  Lexus: '凌志',
  Audi: '奧迪 四環',
  Volvo: '富豪',
  Maserati: '瑪莎拉蒂 海神',
  'Aston Martin': '奧斯頓馬丁 馬丁',
  Bugatti: '布加迪 山豬王 億元',
  Pagani: '帕加尼 義式',
  'Rolls-Royce': '勞斯萊斯 幻影 庫里南 移動宮殿',
  Bentley: '賓利 歐陸 添越',
  Luxgen: '納智捷',
  Hyundai: '現代',
  Kia: '起亞',
  Volkswagen: '福斯 vw',
  Škoda: 'skoda 捷克 斯柯達',
  Peugeot: '寶獅 獅王 法系',
  Citroën: '雪鐵龍 布丁狗 法系',
  'Land Rover': '荒原路華 路虎 衛士 攬勝 defender',
  'Alfa Romeo': '愛快羅密歐 愛快',
  Fiat: '飛雅特 義式',
  Opel: '歐寶 閃電標',
  Subaru: '速霸陸 硬皮鯊',
  Suzuki: '鈴木',
  Mitsubishi: '三菱 菱利',
  CMC: '中華 菱利',
  'Yue Loong': '裕隆 飛羚',
};

function renderDex() {
  const allCars = getAllCatalogCars();
  const today = getEffectiveToday();
  const q = currentSearch.trim().toLowerCase();
  const filtered = allCars.filter((car) => {
    const entry = state.garage[car.id];
    const unlocked = Boolean(entry);
    // 讓圖鑑版面簡潔：尚未拍攝解鎖的車輛不顯示
    if (!unlocked) return false;
    if (currentFilter === 'today' && entry.lastDate !== today) return false;
    if (currentFilter === 'ev' && !isEvCar(car)) return false;
    if (['N', 'R', 'SR', 'SSR'].includes(currentFilter) && car.rarity !== currentFilter) return false;
    if (currentBrand !== 'all' && car.brand !== currentBrand) return false;
    if (!matchesEra(car, currentEra)) return false;
    if (q) {
      const alias = BRAND_CN_ALIASES[car.brand] || '';
      const hay = `${car.brand} ${alias} ${car.model} ${car.generation} ${car.yearRange} ${car.silhouetteHint || ''} ${isEvCar(car) ? 'ev 電動車 純電' : ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  el.dexGrid.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'mode-note';
    const hasAnyUnlocked = Object.keys(state.garage || {}).length > 0;
    empty.textContent = hasAnyUnlocked
      ? '找不到符合篩選條件的已拍車款，試著切換條件或清除搜尋關鍵字。'
      : '尚未拍攝任何車款。點上方「拍車尾／車側」或「遇見下一台」即可開始收集你的圖鑑！';
    el.dexGrid.appendChild(empty);
    return;
  }

  for (const car of filtered) {
    const entry = state.garage[car.id];
    const unlocked = Boolean(entry);
    const rarityInfo = RARITY_META[car.rarity] || RARITY_META.N;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `car-card${unlocked ? '' : ' is-locked'}`;
    if (!unlocked) {
      card.setAttribute('aria-disabled', 'true');
    }

    const media = document.createElement('div');
    media.className = 'car-media';

    const img = document.createElement('img');
    const cardPhotoSrc = unlocked
      ? entry.photoDataUrl || buildTailIllustration(car, false)
      : buildTailIllustration(car, true);
    img.src = cardPhotoSrc;
    img.alt = unlocked ? `${car.brand} ${car.model} 車尾圖鑑` : '未解鎖車款剪影';
    img.loading = 'lazy';
    media.appendChild(img);

    // 雙保險：尚未經過 AI 精準座標打碼的實拍照片，才疊加 CSS 固定遮蔽層
    if (
      unlocked &&
      !entry?.plateAutoMasked &&
      cardPhotoSrc.startsWith('data:image/') &&
      !cardPhotoSrc.startsWith('data:image/svg')
    ) {
      const mask = document.createElement('span');
      mask.className = 'plate-privacy-overlay';
      mask.textContent = '車牌已遮蔽';
      media.appendChild(mask);
    }

    const badge = document.createElement('span');
    badge.className = `rarity-pill rarity-${rarityInfo.code} car-rarity-float`;
    badge.textContent = rarityInfo.label;
    media.appendChild(badge);

    if (unlocked && entry.count > 1) {
      const countTag = document.createElement('span');
      countTag.className = 'car-count-float';
      countTag.textContent = `×${entry.count}`;
      media.appendChild(countTag);
    }

    const body = document.createElement('div');
    body.className = 'car-body';

    const brand = document.createElement('span');
    brand.className = 'car-brand';
    brand.textContent = unlocked ? car.brand : '未解鎖圖鑑';

    const name = document.createElement('span');
    name.className = 'car-name';
    name.textContent = unlocked ? car.model : '？？？';

    const year = document.createElement('span');
    year.className = 'car-year';
    year.textContent = unlocked
      ? `${car.generation} · ${car.yearRange}`
      : car.silhouetteHint;

    const captureMeta = document.createElement('span');
    captureMeta.className = 'car-capture-meta';
    if (unlocked) {
      const place = formatStreetOnly(entry.placeName);
      const timePart = entry.lastTime ? ` ${entry.lastTime}` : '';
      captureMeta.textContent = `拍攝：${entry.lastDate || entry.firstDate || '—'}${timePart} · 地點：${place}`;
    } else {
      captureMeta.textContent = '';
    }

    const priceRow = document.createElement('div');
    priceRow.className = 'car-price-row';
    if (unlocked) {
      const { text } = formatWanRange(car, entry.mileage, entry.condition, entry.genKey);
      priceRow.textContent = text;
    } else {
      priceRow.textContent = `解鎖可得 +${FIRST_UNLOCK_BONUS + BASE_SCAN_POINTS + rarityInfo.bonus} 分起`;
    }

    body.append(brand, name, year, captureMeta, priceRow);
    card.append(media, body);

    if (unlocked) {
      card.addEventListener('click', () => {
        activeCarContext = {
          car,
          isNew: false,
          photoDataUrl: entry.photoDataUrl,
          receipt: null,
          allowManualCorrection: false,
        };
        openResultModal(activeCarContext);
      });
    }

    el.dexGrid.appendChild(card);
  }
}

// 事件綁定
// 計算兩點經緯度直線距離（公里）
function calcDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

let lastUserCoords = null;

if (el.mapLayerBar) {
  el.mapLayerBar.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-map-layer]');
    if (!btn) return;
    currentMapLayer = btn.dataset.mapLayer === 'roadmap' ? 'roadmap' : 'satellite';
    for (const pill of el.mapLayerBar.querySelectorAll('.cam-pill')) {
      pill.classList.toggle('is-active', pill === btn);
    }
    ensureLeafletMap();
    applyMapLayer();
  });
}

if (el.mapRangeBar) {
  el.mapRangeBar.addEventListener('click', (e) => {
    const btn = e.target.closest('.cam-pill');
    if (!btn) return;
    currentMapRange = btn.dataset.mapRange === 'all' ? 'all' : 'today';
    for (const pill of el.mapRangeBar.querySelectorAll('.cam-pill')) {
      pill.classList.toggle('is-active', pill === btn);
    }
    renderCaptureMap();
  });
}

if (el.toggleMapFullscreenBtn && el.mapSection) {
  const syncMapFullscreen = (isFull) => {
    el.mapSection.classList.toggle('is-fullscreen', isFull);
    el.toggleMapFullscreenBtn.textContent = isFull ? '結束全螢幕' : '全螢幕';
    if (leafletMap) {
      setTimeout(() => leafletMap.invalidateSize(), 120);
    }
  };

  el.toggleMapFullscreenBtn.addEventListener('click', () => {
    const next = !el.mapSection.classList.contains('is-fullscreen');
    syncMapFullscreen(next);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && el.mapSection.classList.contains('is-fullscreen')) {
      syncMapFullscreen(false);
    }
  });
}

el.locateMapBtn.addEventListener('click', async () => {
  if (!('geolocation' in navigator)) {
    showToast('目前瀏覽器不支援定位功能');
    return;
  }

  const origText = el.locateMapBtn.textContent;
  el.locateMapBtn.disabled = true;
  el.locateMapBtn.textContent = '定位中…';

  const coords = await requestFreshLocation({ zoomOnMap: true, silent: false });
  el.locateMapBtn.disabled = false;
  if (coords) {
    showToast('已定位目前位置並放大地圖！接下來拍車將自動標記在此街道上');
    el.locateMapBtn.textContent = '重新定位';
    renderCaptureMap();
  } else {
    el.locateMapBtn.textContent = origText;
  }
});

el.deleteCarBtn.addEventListener('click', () => {
  if (!activeCarContext?.car) return;
  const car = activeCarContext.car;
  if (!state.garage[car.id]) return;
  if (!window.confirm(`確定要從圖鑑中刪除「${car.brand} ${car.model}」嗎？`)) return;

  delete state.garage[car.id];
  // 同步從每日拍攝紀錄移除該車款，讓每日總價即時正確
  for (const d of Object.keys(state.dailyLog || {})) {
    state.dailyLog[d] = (state.dailyLog[d] || []).filter((item) => item.carId !== car.id);
    if (state.dailyLog[d].length === 0) {
      delete state.dailyLog[d];
    }
  }
  if (car.isCustom && state.customCars[car.id]) {
    delete state.customCars[car.id];
  }
  saveState();
  el.resultDialog.close();
  renderAll();
  showToast(`已從圖鑑刪除：${car.brand} ${car.model}`);
});

el.checkinBtn.addEventListener('click', () => {
  ensureTodayRolledOver();
  const today = getEffectiveToday();
  if (state.dailyCheckinDate === today) return;
  state.dailyCheckinDate = today;
  addPoints(CHECKIN_POINTS);
  showToast(`每日簽到成功！獲得 +${CHECKIN_POINTS} 積分`);
  renderAll();
});

el.demoScanBtn.addEventListener('click', () => {
  runScanFlow({ isDemo: true });
});

el.cameraInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) runScanFlow({ file });
});

el.galleryInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) runScanFlow({ file });
});

el.dexSearchInput.addEventListener('input', (e) => {
  currentSearch = e.target.value;
  renderDex();
});

el.eraFilterSelect.addEventListener('change', (e) => {
  currentEra = e.target.value;
  renderDex();
});

el.brandFilterSelect.addEventListener('change', (e) => {
  currentBrand = e.target.value;
  renderDex();
});

el.filterBar.addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-pill');
  if (!btn) return;
  currentFilter = btn.dataset.filter;
  for (const pill of el.filterBar.querySelectorAll('.filter-pill')) {
    const active = pill === btn;
    pill.classList.toggle('is-active', active);
    pill.setAttribute('aria-selected', String(active));
  }
  renderDex();
});

el.genSelect.addEventListener('change', () => {
  if (activeCarContext) {
    const gens = getCarGenerations(activeCarContext.car);
    const pickedGen = gens.find((g) => g.key === el.genSelect.value) || gens[gens.length - 1];
    const prevTrim = el.trimSelect ? el.trimSelect.value : null;
    populateTrimSelect(activeCarContext.car, pickedGen, prevTrim);
  }
  updateResultPricePreview();
});
if (el.trimSelect) {
  el.trimSelect.addEventListener('change', updateResultPricePreview);
}
el.mileageSelect.addEventListener('change', updateResultPricePreview);
el.conditionSelect.addEventListener('change', updateResultPricePreview);

el.extraAngleInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !activeCarContext) return;

  try {
    const secondUrl = await compressImageFile(file);
    el.resultDialog.close();
    el.scanPreviewImg.src = secondUrl;
    el.scanStatusText.textContent = getApiKey()
      ? '正在合併車尾＋第 2 張角度照片進行雙圖聯合辨識…'
      : '已收到第 2 張角度，正在交叉比對車型特徵…';
    el.scanDialog.showModal();

    let nextCar = activeCarContext.car;
    let nextConfidence = Math.min(95, (activeCarContext.confidence || 65) + 18);
    let nextCandidates = activeCarContext.candidates || [];

    if (getApiKey() && activeCarContext.photoDataUrl.startsWith('data:image/jpeg')) {
      try {
        const res = await recognizeWithGemini([activeCarContext.photoDataUrl, secondUrl], getApiKey());
        nextCar = res.car;
        nextConfidence = Math.max(res.confidence, 82);
        nextCandidates = res.candidates;
      } catch {
        // 保留既有模擬結果並提升信心度
      }
    } else {
      await new Promise((r) => setTimeout(r, 850));
    }

    el.scanDialog.close();
    activeCarContext.extraAngleUsed = true;
    activeCarContext.confidence = nextConfidence;
    activeCarContext.candidates = nextCandidates;
    addPoints(20);
    if (activeCarContext.receipt) {
      activeCarContext.receipt.rows.push({ label: '雙角度補拍加成', points: 20 });
      activeCarContext.receipt.totalEarned += 20;
    }
    swapActiveCarTo(nextCar, { rewardAssist: false });
    showToast(`雙角度辨識完成！信心度提升至 ${nextConfidence}%（+20 分）`);
  } catch (err) {
    showToast(err.message || '第 2 張照片讀取失敗');
  }
});

el.manualCarSearch.addEventListener('input', (e) => {
  populateManualCarSelect(activeCarContext?.car?.id, e.target.value);
});

el.applyCorrectionBtn.addEventListener('click', () => {
  if (!activeCarContext) return;
  const targetId = el.manualCarSelect.value;
  const newCar = CAR_CATALOG.find((c) => c.id === targetId);
  if (!newCar || newCar.id === activeCarContext.car.id) {
    showToast('已維持目前車型');
    return;
  }
  swapActiveCarTo(newCar, { rewardAssist: true });
});

el.closeResultBtn.addEventListener('click', () => el.resultDialog.close());
el.doneResultBtn.addEventListener('click', () => el.resultDialog.close());
el.jumpToSettingsBtn.addEventListener('click', () => {
  el.resultDialog.close();
  el.apiKeyInput.value = getApiKey();
  el.settingsDialog.showModal();
});

if (el.collabBtn && el.threadsBtn && el.topbarContactPanel) {
  const toggleTopbarInfo = (which) => {
    const target = which === 'collab' ? el.collabInfo : el.threadsInfo;
    const other = which === 'collab' ? el.threadsInfo : el.collabInfo;
    const nextOpen = target.hidden;
    target.hidden = !nextOpen;
    if (nextOpen) other.hidden = true;
    el.topbarContactPanel.hidden = el.collabInfo.hidden && el.threadsInfo.hidden;
  };
  el.collabBtn.addEventListener('click', () => toggleTopbarInfo('collab'));
  el.threadsBtn.addEventListener('click', () => toggleTopbarInfo('threads'));
}

el.openSettingsBtn.addEventListener('click', () => {
  el.apiKeyInput.value = getApiKey();
  el.aiModelSelect.value = getAiModel();
  el.settingsDialog.showModal();
});
el.closeSettingsBtn.addEventListener('click', () => el.settingsDialog.close());

el.aiModelSelect.addEventListener('change', () => {
  localStorage.setItem(AI_MODEL_STORAGE, el.aiModelSelect.value);
  updateAiModeNote();
});

el.saveApiKeyBtn.addEventListener('click', () => {
  const val = el.apiKeyInput.value.trim();
  if (!val) {
    showToast('請先輸入 API Key');
    return;
  }
  localStorage.setItem(API_KEY_STORAGE, val);
  localStorage.setItem(AI_MODEL_STORAGE, el.aiModelSelect.value);
  updateAiModeNote();
  showToast(`已儲存金鑰並設定模型：${el.aiModelSelect.value}`);
  el.settingsDialog.close();
});

el.testApiKeyBtn.addEventListener('click', async () => {
  const key = el.apiKeyInput.value.trim() || getApiKey();
  if (!key) {
    el.apiTestStatus.textContent = '請先貼上 Gemini API Key 再測試。';
    return;
  }
  const modelName = el.aiModelSelect.value || getAiModel();
  el.testApiKeyBtn.disabled = true;
  el.apiTestStatus.textContent = `正在測試連線 ${modelName}…`;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: '請只回覆 JSON：{"ok":true}' }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) {
      let msg = '';
      try {
        const ej = await res.json();
        msg = ej?.error?.message || '';
      } catch {
        msg = '';
      }
      el.apiTestStatus.textContent = `連線失敗 (${res.status})：${msg || '請檢查金鑰與模型名稱'}`;
    } else {
      el.apiTestStatus.textContent = `連線成功！${modelName} 可以正常辨識。`;
    }
  } catch (err) {
    el.apiTestStatus.textContent = `網路錯誤：${err?.message || '無法連線至 Google API'}`;
  } finally {
    el.testApiKeyBtn.disabled = false;
  }
});

el.clearApiKeyBtn.addEventListener('click', () => {
  localStorage.removeItem(API_KEY_STORAGE);
  el.apiKeyInput.value = '';
  updateAiModeNote();
  showToast('已清除 API Key，切換回模擬辨識');
});

el.simulateNextDayBtn.addEventListener('click', () => {
  state.dayOffset += 1;
  saveState();
  renderAll();
  el.settingsDialog.close();
  showToast(`已模擬跨日：目前日期 ${getEffectiveToday()}`);
});

el.resetGameBtn.addEventListener('click', () => {
  if (!window.confirm('確定要清除所有圖鑑與積分紀錄嗎？')) return;
  localStorage.removeItem(STORAGE_KEY);
  state = defaultState();
  renderAll();
  el.settingsDialog.close();
  showToast('已重置全部遊戲紀錄');
});

// 初始化 3D 公路遊戲舞台與開卡 3D 轉盤檢視器
let game3D = null;
let miniViewer3D = null;

function ensureMiniViewer3D() {
  if (miniViewer3D || !el.miniStage3d) return;
  try {
    miniViewer3D = initMiniViewer3D(el.miniStage3d);
  } catch {
    miniViewer3D = null;
  }
}

function setResultMediaTab(mode) {
  const show3d = mode === '3d';
  const showCompare = mode === 'compare';
  const showPhoto = mode === 'photo';
  el.result3dWrap.hidden = !show3d;
  el.resultCompareWrap.hidden = !showCompare;
  el.resultPhotoWrap.hidden = !showPhoto;
  el.tabMedia3d.classList.toggle('is-active', show3d);
  el.tabMedia3d.setAttribute('aria-selected', String(show3d));
  el.tabMediaCompare.classList.toggle('is-active', showCompare);
  el.tabMediaCompare.setAttribute('aria-selected', String(showCompare));
  el.tabMediaPhoto.classList.toggle('is-active', showPhoto);
  el.tabMediaPhoto.setAttribute('aria-selected', String(showPhoto));
  if (show3d && miniViewer3D) {
    requestAnimationFrame(() => miniViewer3D.resize());
  }
}

el.tabMedia3d.addEventListener('click', () => setResultMediaTab('3d'));
el.tabMediaCompare.addEventListener('click', () => setResultMediaTab('compare'));
el.tabMediaPhoto.addEventListener('click', () => setResultMediaTab('photo'));

try {
  game3D = initGame3D(el.stage3d);
} catch {
  game3D = null;
}

const photoColorCache = new Map();
let stageColorReqId = 0;

function getPhotoCacheKey(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  return `${dataUrl.length}:${dataUrl.slice(-48)}`;
}

function getCachedPhotoColor(dataUrl) {
  const key = getPhotoCacheKey(dataUrl);
  return key ? photoColorCache.get(key) || null : null;
}

function resolvePhotoColor(dataUrl) {
  const key = getPhotoCacheKey(dataUrl);
  if (!key) return Promise.resolve(null);
  if (photoColorCache.has(key)) return Promise.resolve(photoColorCache.get(key));
  return extractDominantColor(dataUrl).then((color) => {
    if (color) photoColorCache.set(key, color);
    return color;
  });
}

function updateStage3DCar(car, options = {}) {
  if (!car) return;
  const entry = state.garage[car.id];
  const { low, high } = formatWanRange(
    car,
    entry?.mileage || 'mid',
    entry?.condition || 'good',
    entry?.genKey || null
  );
  const advice = getSafeDistanceAdvice(low, high);

  const kind = pickModelKind(car);
  const shortBodyLabel = getModelKindLabel(kind).replace(/\s*Three\.js\s*建模\s*/g, '');
  if (el.hudLeadMeta) {
    el.hudLeadMeta.textContent = `${car.yearRange} · ${shortBodyLabel} · ${formatWanRangeText(low, high)}`;
  }
  if (el.hudLeadName) {
    el.hudLeadName.textContent = `${car.brand} ${car.model}`;
  }
  if (el.hudDistanceChip) {
    el.hudDistanceChip.textContent = `${advice.badge} · ${advice.detail.split('，')[0]}`;
    el.hudDistanceChip.className = `stage-distance-chip is-${advice.level}`;
  }
  if (game3D) {
    const photo =
      options.photoDataUrl !== undefined
        ? options.photoDataUrl
        : entry?.photoDataUrl && entry.photoDataUrl.startsWith('data:image/')
          ? entry.photoDataUrl
          : null;
    const isRealPhoto =
      Boolean(photo) && photo.startsWith('data:image/') && !photo.startsWith('data:image/svg');
    const cachedColor = isRealPhoto ? getCachedPhotoColor(photo) : null;
    const initialColor = options.overrideColor || entry?.detectedColor || cachedColor || null;
    const priceMidWan = Math.round((low + high) / 2);
    const priceLabel = formatWanRangeText(low, high);
    const reqId = ++stageColorReqId;

    game3D.showCar(car, advice, {
      photoDataUrl: photo,
      overrideColor: initialColor,
      priceMidWan,
      priceLabel,
    });

    if (isRealPhoto && !initialColor) {
      resolvePhotoColor(photo).then((dominantColor) => {
        if (dominantColor && reqId === stageColorReqId && game3D) {
          game3D.showCar(car, advice, {
            photoDataUrl: photo,
            overrideColor: dominantColor,
            priceMidWan,
            priceLabel,
          });
        }
      });
    }
  }
}

document.querySelectorAll('.cam-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.cam-pill').forEach((b) => b.classList.toggle('is-active', b === btn));
    if (game3D) {
      game3D.setCameraPreset(btn.dataset.cam);
    }
  });
});

// 手機往上滑（頁面往下捲動）時，頂部導覽列只保留標題
const topbarEl = document.querySelector('.topbar');
if (topbarEl) {
  let ticking = false;
  const syncTopbarCompact = () => {
    ticking = false;
    const isMobile = window.innerWidth <= 720;
    const scrolledDown = window.scrollY > 48;
    topbarEl.classList.toggle('is-compact', isMobile && scrolledDown);
  };
  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(syncTopbarCompact);
      }
    },
    { passive: true }
  );
  window.addEventListener('resize', syncTopbarCompact, { passive: true });
}

// 車用藍牙自動化啟動網址（供 iPhone 捷徑／Android 模式與日常行程使用）
const carLaunchUrl = `${location.origin}${location.pathname}?autoloc=1`;
if (el.carLaunchUrlInput) {
  el.carLaunchUrlInput.value = carLaunchUrl;
}
if (el.copyCarLaunchUrlBtn) {
  el.copyCarLaunchUrlBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(carLaunchUrl);
      showToast('已複製車用藍牙啟動網址！可貼至手機自動化設定');
    } catch {
      if (el.carLaunchUrlInput) {
        el.carLaunchUrlInput.select();
        document.execCommand('copy');
        showToast('已複製車用藍牙啟動網址');
      }
    }
  });
}

// 手機底部快捷導覽點擊時，自動展開對應的收合區塊
document.querySelectorAll('.mobile-nav-item').forEach((link) => {
  link.addEventListener('click', () => {
    const href = link.getAttribute('href') || '';
    if (href === '#dailySection') {
      const t = document.getElementById('dailyTasksDetails');
      const w = document.getElementById('weekPointsDetails');
      if (t) t.open = true;
      if (w) w.open = true;
    } else if (href === '#dexSection') {
      const d = document.getElementById('dexDetails');
      if (d) d.open = true;
    }
  });
});

const THEME_MODE_STORAGE = 'cartail_theme_mode_v1';

function resolveThemeName(mode) {
  if (mode === 'day' || mode === 'night') return mode;
  const h = new Date().getHours();
  return h >= 6 && h < 18 ? 'day' : 'night';
}

function getThemeMode() {
  const saved = localStorage.getItem(THEME_MODE_STORAGE);
  return saved === 'day' || saved === 'night' ? saved : 'auto';
}

function applyUiTheme(mode = getThemeMode()) {
  const resolved = resolveThemeName(mode);
  document.documentElement.dataset.theme = resolved;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', resolved === 'night' ? '#0e141f' : '#d44424');
  }
  const btn = document.getElementById('themeToggleBtn');
  if (btn) {
    btn.textContent =
      mode === 'day'
        ? '白天'
        : mode === 'night'
          ? '夜晚'
          : resolved === 'night'
            ? '自動・夜'
            : '自動・日';
  }
  if (typeof game3D !== 'undefined' && game3D?.setTimeTheme) {
    game3D.setTimeTheme(mode);
  }
}

const themeToggleBtn = document.getElementById('themeToggleBtn');
if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', () => {
    const cur = getThemeMode();
    const next = cur === 'auto' ? 'day' : cur === 'day' ? 'night' : 'auto';
    localStorage.setItem(THEME_MODE_STORAGE, next);
    applyUiTheme(next);
    showToast(
      next === 'auto'
        ? '已切回自動晝夜模式（依系統時間）'
        : next === 'day'
          ? '已切換為白天模式'
          : '已切換為夜晚模式'
    );
  });
}

// 頁面載入立即套用晝夜主題，每分鐘自動檢查
applyUiTheme();
setInterval(() => {
  if (getThemeMode() === 'auto') applyUiTheme('auto');
}, 60000);

// 初始化
renderAll();
window.addEventListener('load', () => {
  renderCaptureMap();
  if (new URLSearchParams(location.search).get('autoloc') === '1') {
    showToast('車用模式已啟動，正在自動定位並放大地圖…');
    requestFreshLocation({ zoomOnMap: true, silent: false }).then((coords) => {
      if (coords) renderCaptureMap();
    });
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});
const initialLead =
  CAR_CATALOG.find((c) => state.garage[c.id]) ||
  CAR_CATALOG.find((c) => c.id === 'nissan-cefiro-a32') ||
  CAR_CATALOG[0];
updateStage3DCar(initialLead);

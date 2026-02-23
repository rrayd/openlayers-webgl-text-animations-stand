import OlMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import VectorSource from 'ol/source/Vector';
import WebGLVectorLayer from 'ol/layer/WebGLVector';
import { fromLonLat } from 'ol/proj';
import type { FlatStyle, FlatStyleLike } from 'ol/style/flat';

type ObservableFeatureData = {
  id: string;
  latitude?: number;
  longitude?: number;
  fullName?: string;
  state?: 0 | 3;
};

let mapInstance: OlMap | null = null;
const observableSource = new VectorSource();
const DEFAULT_ANIMATION_MS = 250;
const MIN_PIXEL_MOVE = 0.5;
const FRAME_INTERVAL_SMOOTHING = 0.2;
const FRAME_INTERVAL_MULTIPLIER = 1.5;
const MAX_FRAME_INTERVAL_MS = 1000;
const TEXT_PANEL_UPDATE_MS = 250;
const TEXT_PANEL_STALE_MS = 1500;
const TEXT_PANEL_HZ_SMOOTHING = 0.2;
// Цели анимации: старт/конец/время для каждой точки.
const animationTargets = new Map<
  string,
  {
    feature: Feature<Point>;
    start: [number, number];
    end: [number, number];
    startTime: number;
    duration: number;
  }
>();
let animationFrameId = 0;
let lastAnimationStepTime = 0;
let adaptiveFrameIntervalMs = 0;
let animationStepAvgMs = 0;
let textProfilingPanel: HTMLDivElement | null = null;
let textProfilingTimerId: number | null = null;
let textRenderHzAvg = 0;
let textRebuildHzAvg = 0;
let lastTextRenderStamp = -Infinity;
let lastTextRebuildStamp = -Infinity;

type TextProfilingRenderer = {
  currentFpsAvg_?: number;
  textRebuildDurationAvgMs_?: number;
  textRenderDurationAvgMs_?: number;
  textRenderThrottleMs_?: number;
  textOverlayRenderThrottleMs_?: number;
  lastTextRenderTime_?: number;
  lastTextOverlayRenderTime_?: number;
  gpuStaticLabelReady_?: boolean;
};

const svgToDataUrl = (svg: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

const iconOkSrc = svgToDataUrl(
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16">' +
    '<circle cx="8" cy="8" r="7" fill="#2f855a" />' +
    '<circle cx="8" cy="8" r="3" fill="#e6fffa" />' +
    '</svg>'
);
const iconAlertSrc = svgToDataUrl(
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16">' +
    '<rect x="3" y="3" width="10" height="10" fill="#d97706" transform="rotate(45 8 8)" />' +
    '<circle cx="8" cy="8" r="2.2" fill="#fff7ed" />' +
    '</svg>'
);
const baseStyle: FlatStyle = {
  'icon-width': 16,
  'icon-height': 16,
  'icon-opacity': 1,
  'icon-declutter-mode': 'none',
  'text-value': ['get', 'fullName'],
  'text-offset-x': 14,
  'text-offset-y': 2,
  'text-font': '12px sans-serif',
  'text-fill-color': '#08121b',
  'text-background-fill-color': 'rgba(255, 255, 255, 0.55)',
  'text-padding': [2, 4, 2, 4],
  'text-align': 'left',
  'text-declutter-mode': 'none',
};

const observableStyle: FlatStyleLike = [
  {
    filter: ['==', ['get', 'state'], 3],
    style: {
      ...baseStyle,
      'icon-src': iconAlertSrc,
    },
  },
  {
    else: true,
    style: {
      ...baseStyle,
      'icon-src': iconOkSrc,
    },
  },
];

// Троттлинг текста теперь авто-адаптивный и живет в библиотеке (textRenderThrottleMs = 'auto').
const observableLayer = new WebGLVectorLayer({
  source: observableSource,
  style: observableStyle,
  // Hit-detection нам не нужен, отключаем ради производительности.
  disableHitDetection: true,
  // "Мягкий" static-label: текст в GPU-атласе, с обновлением при add/remove/property changes.
  gpuStaticLabel: 'glyph-soft',
});

export function initializeMap(containerId: string) {
  if (mapInstance) {
    return mapInstance;
  }

  mapInstance = new OlMap({
    target: containerId,
    pixelRatio: 1,
    layers: [
      new TileLayer({
        source: new OSM(),
      }),
      observableLayer,
    ],
    view: new View({
      center: [0, 0],
      zoom: 2,
    }),
  });

  ensureTextProfilingPanel();

  return mapInstance;
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now();
}

function toFiniteNumber(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : fallback;
}

function updateHzAverage(previousStamp: number, nextStamp: number, average: number) {
  if (!Number.isFinite(previousStamp) || previousStamp <= 0) {
    return average;
  }
  if (!Number.isFinite(nextStamp) || nextStamp <= previousStamp) {
    return average;
  }

  const delta = nextStamp - previousStamp;
  if (delta <= 0) {
    return average;
  }

  const hz = 1000 / delta;
  return average
    ? average * (1 - TEXT_PANEL_HZ_SMOOTHING) + hz * TEXT_PANEL_HZ_SMOOTHING
    : hz;
}

function refreshTextProfilingPanel() {
  if (!textProfilingPanel || !mapInstance) {
    return;
  }

  const renderer = observableLayer.getRenderer() as
    | TextProfilingRenderer
    | null;
  if (!renderer) {
    textProfilingPanel.textContent = 'text: renderer init...';
    return;
  }

  const overlayRenderStamp = toFiniteNumber(renderer.lastTextOverlayRenderTime_, -Infinity);
  if (overlayRenderStamp > lastTextRenderStamp) {
    textRenderHzAvg = updateHzAverage(lastTextRenderStamp, overlayRenderStamp, textRenderHzAvg);
    lastTextRenderStamp = overlayRenderStamp;
  }

  const rebuildStamp = toFiniteNumber(renderer.lastTextRenderTime_, -Infinity);
  if (rebuildStamp > lastTextRebuildStamp) {
    textRebuildHzAvg = updateHzAverage(lastTextRebuildStamp, rebuildStamp, textRebuildHzAvg);
    lastTextRebuildStamp = rebuildStamp;
  }

  const now = nowMs();
  const renderHz =
    now - lastTextRenderStamp > TEXT_PANEL_STALE_MS ? 0 : textRenderHzAvg;
  const rebuildHz =
    now - lastTextRebuildStamp > TEXT_PANEL_STALE_MS ? 0 : textRebuildHzAvg;
  const mapFps = toFiniteNumber(renderer.currentFpsAvg_);
  const renderAvgMs = toFiniteNumber(renderer.textRenderDurationAvgMs_);
  const rebuildAvgMs = toFiniteNumber(renderer.textRebuildDurationAvgMs_);
  const rebuildThrottle = toFiniteNumber(renderer.textRenderThrottleMs_);
  const overlayThrottle = toFiniteNumber(renderer.textOverlayRenderThrottleMs_);
  const textMode = renderer.gpuStaticLabelReady_ ? 'gpu-atlas' : 'overlay';

  textProfilingPanel.textContent = [
    `text:${textMode}`,
    `map:${mapFps.toFixed(1)}fps`,
    `render:${renderAvgMs.toFixed(1)}ms ${renderHz.toFixed(1)}Hz`,
    `rebuild:${rebuildAvgMs.toFixed(1)}ms ${rebuildHz.toFixed(1)}Hz`,
    `thr:${rebuildThrottle.toFixed(0)}/${overlayThrottle.toFixed(0)}ms`,
  ].join(' | ');
}

function ensureTextProfilingPanel() {
  if (
    typeof document === 'undefined' ||
    typeof window === 'undefined' ||
    !mapInstance ||
    textProfilingPanel
  ) {
    return;
  }

  const target = mapInstance.getTargetElement();
  if (!target) {
    return;
  }

  if (window.getComputedStyle(target).position === 'static') {
    target.style.position = 'relative';
  }

  const panel = document.createElement('div');
  panel.style.position = 'absolute';
  panel.style.left = '8px';
  panel.style.bottom = '8px';
  panel.style.zIndex = '20';
  panel.style.pointerEvents = 'none';
  panel.style.font = '12px/1.25 monospace';
  panel.style.color = '#d5ffef';
  panel.style.background = 'rgba(6, 12, 18, 0.74)';
  panel.style.border = '1px solid rgba(95, 255, 193, 0.35)';
  panel.style.borderRadius = '6px';
  panel.style.padding = '6px 8px';
  panel.style.maxWidth = '95%';
  panel.style.whiteSpace = 'nowrap';
  panel.textContent = 'text: waiting metrics...';
  target.appendChild(panel);

  textProfilingPanel = panel;
  refreshTextProfilingPanel();

  if (textProfilingTimerId === null) {
    textProfilingTimerId = window.setInterval(
      refreshTextProfilingPanel,
      TEXT_PANEL_UPDATE_MS
    );
  }
}

function updateAdaptiveFrameInterval(stepDurationMs: number) {
  if (!Number.isFinite(stepDurationMs) || stepDurationMs <= 0) {
    return;
  }
  animationStepAvgMs = animationStepAvgMs
    ? animationStepAvgMs * (1 - FRAME_INTERVAL_SMOOTHING) +
      stepDurationMs * FRAME_INTERVAL_SMOOTHING
    : stepDurationMs;
  adaptiveFrameIntervalMs = Math.min(
    MAX_FRAME_INTERVAL_MS,
    Math.max(
      0,
      Math.ceil(animationStepAvgMs * FRAME_INTERVAL_MULTIPLIER)
    )
  );
}

function setFeatureLabel(feature: Feature, data: ObservableFeatureData) {
  if (typeof data.fullName === 'string') {
    if (feature.get('fullName') !== data.fullName) {
      feature.set('fullName', data.fullName);
    }
  } else if (feature.get('fullName') == null) {
    feature.set('fullName', '');
  }
}

function setFeatureState(feature: Feature, data: ObservableFeatureData) {
  if (data.state === 0 || data.state === 3) {
    if (feature.get('state') !== data.state) {
      feature.set('state', data.state);
    }
  }
}

function setFeatureTarget(feature: Feature<Point>, data: ObservableFeatureData) {
  if (typeof data.longitude !== 'number' || typeof data.latitude !== 'number') {
    return;
  }

  // Новая целевая позиция в проекции карты.
  const target = fromLonLat([data.longitude, data.latitude]) as [number, number];
  const geometry = feature.getGeometry();
  const id = String(feature.getId());
  const now = nowMs();
  const existing = animationTargets.get(id);
  let current = geometry ? geometry.getCoordinates() : target;

  if (existing) {
    const progress = Math.min(
      1,
      (now - existing.startTime) / existing.duration
    );
    current = [
      existing.start[0] + (existing.end[0] - existing.start[0]) * progress,
      existing.start[1] + (existing.end[1] - existing.start[1]) * progress,
    ];
  }

  const resolution = mapInstance?.getView().getResolution();
  if (resolution) {
    const minDelta = resolution * MIN_PIXEL_MOVE;
    if (
      Math.abs(target[0] - current[0]) < minDelta &&
      Math.abs(target[1] - current[1]) < minDelta
    ) {
      return;
    }
  }

  animationTargets.set(id, {
    feature,
    start: [current[0], current[1]],
    end: target,
    startTime: now,
    duration: DEFAULT_ANIMATION_MS,
  });

  if (!animationFrameId) {
    animationFrameId = requestAnimationFrame(stepAnimations);
  }
}

function stepAnimations(timestamp: number) {
  animationFrameId = 0;
  const frameInterval = adaptiveFrameIntervalMs;

  // Если предыдущие шаги были тяжёлыми, автоматически снижаем частоту обновления.
  if (frameInterval > 0 && timestamp - lastAnimationStepTime < frameInterval) {
    animationFrameId = requestAnimationFrame(stepAnimations);
    return;
  }
  lastAnimationStepTime = timestamp;

  const stepStart = nowMs();

  // Плавно интерполируем позицию и обновляем геометрию.
  // WebGL-слой сам обновит GPU-буферы, а текст будет обновляться с авто-троттлингом.
  for (const [id, animation] of animationTargets) {
    const { feature, start, end, startTime, duration } = animation;
    const geometry = feature.getGeometry();
    if (!geometry) {
      animationTargets.delete(id);
      continue;
    }

    const t = Math.min(1, (timestamp - startTime) / duration);
    const x = start[0] + (end[0] - start[0]) * t;
    const y = start[1] + (end[1] - start[1]) * t;
    geometry.setCoordinates([x, y]);

    if (t >= 1) {
      animationTargets.delete(id);
    }
  }

  updateAdaptiveFrameInterval(nowMs() - stepStart);

  if (animationTargets.size > 0) {
    animationFrameId = requestAnimationFrame(stepAnimations);
  }
}

function createFeature(data: ObservableFeatureData) {
  if (typeof data.longitude !== 'number' || typeof data.latitude !== 'number') {
    return null;
  }

  const feature = new Feature({
    geometry: new Point(fromLonLat([data.longitude, data.latitude])),
    fullName: data.fullName ?? '',
    state: data.state ?? 0,
  });

  feature.setId(data.id);
  return feature;
}

export function upsertObservableFeature(data: ObservableFeatureData) {
  if (!data?.id) {
    return;
  }

  const existing = observableSource.getFeatureById(data.id);
  if (existing) {
    const feature = existing as Feature<Point>;
    setFeatureLabel(feature, data);
    setFeatureState(feature, data);
    setFeatureTarget(feature, data);
    return;
  }

  const feature = createFeature(data);
  if (feature) {
    observableSource.addFeature(feature);
  }
}

export function addObservableBatch(observables: ObservableFeatureData[]) {
  if (!Array.isArray(observables) || observables.length === 0) {
    return;
  }

  const toAdd: Feature[] = [];

  for (const data of observables) {
    if (!data?.id) {
      continue;
    }

    const existing = observableSource.getFeatureById(data.id);
    if (existing) {
      const feature = existing as Feature<Point>;
      setFeatureLabel(feature, data);
      setFeatureState(feature, data);
      setFeatureTarget(feature, data);
      continue;
    }

    const feature = createFeature(data);
    if (feature) {
      toAdd.push(feature);
    }
  }

  if (toAdd.length > 0) {
    observableSource.addFeatures(toAdd);
  }
}

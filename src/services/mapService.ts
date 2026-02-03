import OlMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import VectorSource from 'ol/source/Vector';
import WebGLVectorLayer from 'ol/layer/WebGLVector';
import { fromLonLat } from 'ol/proj';

type ObservableFeatureData = {
  id: string;
  latitude?: number;
  longitude?: number;
  fullName?: string;
};

let mapInstance: OlMap | null = null;
const observableSource = new VectorSource();
const DEFAULT_ANIMATION_MS = 250;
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

const iconSvg = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16">' +
    '<rect width="16" height="16" fill="black" />' +
    '</svg>'
);
const iconSrc = `data:image/svg+xml;utf8,${iconSvg}`;
const observableLayer = new WebGLVectorLayer({
  source: observableSource,
  style: {
    'icon-src': iconSrc,
    'icon-width': 16,
    'icon-height': 16,
    'icon-opacity': 1,
    'text-value': ['get', 'fullName'],
    'text-offset-x': 12,
    'text-offset-y': 2,
    'text-font': '12px "Segoe UI", Arial, sans-serif',
    'text-fill-color': '#111111',
    'text-stroke-color': '#ffffff',
    'text-declutter-mode': 'none',
    'text-stroke-width': 2,
  },
});

export function initializeMap(containerId: string) {
  if (mapInstance) {
    return mapInstance;
  }

  mapInstance = new OlMap({
    target: containerId,
    // Workaround for WebGL text overlay drift on HiDPI displays.
    // Forces a 1:1 pixel ratio so text and icons stay aligned while zooming.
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

  return mapInstance;
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now();
}

function setFeatureLabel(feature: Feature, data: ObservableFeatureData) {
  if (typeof data.fullName === 'string') {
    feature.set('fullName', data.fullName);
  } else if (feature.get('fullName') == null) {
    feature.set('fullName', '');
  }
}

function setFeatureTarget(feature: Feature<Point>, data: ObservableFeatureData) {
  if (typeof data.longitude !== 'number' || typeof data.latitude !== 'number') {
    return;
  }

  const target = fromLonLat([data.longitude, data.latitude]) as [number, number];
  const geometry = feature.getGeometry();
  const current = geometry ? geometry.getCoordinates() : target;
  const id = String(feature.getId());

  animationTargets.set(id, {
    feature,
    start: [current[0], current[1]],
    end: target,
    startTime: nowMs(),
    duration: DEFAULT_ANIMATION_MS,
  });

  if (!animationFrameId) {
    animationFrameId = requestAnimationFrame(stepAnimations);
  }
}

function stepAnimations(timestamp: number) {
  animationFrameId = 0;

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

import Map from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';

let mapInstance: Map | null = null;

export function initializeMap(containerId: string) {
  if (mapInstance) {
    return mapInstance;
  }

  mapInstance = new Map({
    target: containerId,
    layers: [
      new TileLayer({
        source: new OSM(),
      }),
    ],
    view: new View({
      center: [0, 0],
      zoom: 2,
    }),
  });

  return mapInstance;
}

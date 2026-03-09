import { addMarkerBatch, upsertMarkerFeature } from './mapService';

type MarkerPayload = {
  marker?: {
    id: string;
    latitude?: number;
    longitude?: number;
    fullName?: string;
  };
};

type MarkerBatchPayload = {
  markers?: Array<{
    id: string;
    latitude?: number;
    longitude?: number;
    fullName?: string;
  }>;
};

let eventSource: EventSource | null = null;

function resolveRealtimeUrl(endpoint = '/realtime') {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    return endpoint;
  }

  const { protocol, hostname } = window.location;
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${protocol}//${hostname}:3000${normalizedEndpoint}`;
}

export function startRealtimeStream(endpoint = '/realtime') {
  if (eventSource) {
    return () => {
      eventSource?.close();
      eventSource = null;
    };
  }

  const url = resolveRealtimeUrl(endpoint);
  eventSource = new EventSource(url);

  eventSource.addEventListener('open', () => {
    console.info(`[realtime] connected: ${url}`);
  });

  eventSource.addEventListener('update_marker', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as MarkerPayload;
      if (payload?.marker) {
        upsertMarkerFeature(payload.marker);
      }
    } catch (error) {
      console.warn('[realtime] failed to parse update_marker event', error);
    }
  });

  eventSource.addEventListener('update_marker_batch', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as MarkerBatchPayload;
      if (payload?.markers?.length) {
        addMarkerBatch(payload.markers);
      }
    } catch (error) {
      console.warn('[realtime] failed to parse update_marker_batch event', error);
    }
  });

  eventSource.addEventListener('error', (event) => {
    console.warn('[realtime] error:', event);
  });

  return () => {
    eventSource?.close();
    eventSource = null;
    console.info('[realtime] disconnected');
  };
}

import { addObservableBatch, upsertObservableFeature } from './mapService';

type ObservablePayload = {
  observable?: {
    id: string;
    latitude?: number;
    longitude?: number;
    fullName?: string;
  };
};

type ObservableBatchPayload = {
  observables?: Array<{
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

  eventSource.addEventListener('observable', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as ObservablePayload;
      if (payload?.observable) {
        console.log('payload?.observable', payload?.observable);
        upsertObservableFeature(payload.observable);
      }
    } catch (error) {
      console.warn('[realtime] failed to parse observable event', error);
    }
  });

  eventSource.addEventListener('observable-batch', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as ObservableBatchPayload;
      if (payload?.observables?.length) {
        addObservableBatch(payload.observables);
      }
    } catch (error) {
      console.warn('[realtime] failed to parse observable-batch event', error);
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

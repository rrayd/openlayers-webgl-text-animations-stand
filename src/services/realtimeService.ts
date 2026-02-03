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

  eventSource.addEventListener('message', (event) => {
    console.info('[realtime] message:', event.data);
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

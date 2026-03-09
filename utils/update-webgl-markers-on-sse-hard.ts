/**
 * Heavier SSE mock server for reproducing animated WebGL marker updates.
 *
 * Compared to the simple version, this one keeps the configurable init/update
 * modes:
 * - streamed init or one large init batch
 * - single updates or periodic update batches
 *
 * Events:
 * - `update_marker`
 * - `update_marker_batch`
 *
 * Quick start:
 * `COUNT=10000 INIT_RATE=1000 UPDATE_RATE=40 npx tsx ./utils/update-webgl-markers-on-sse-hard.ts`
 */

import express, {Request, Response} from 'express';
import cors from 'cors';

const PORT = Number(process.env.PORT || 3000);
const TOTAL_MARKERS = Number.parseInt(process.env.COUNT || '10000', 10);

const parseBool = (value: unknown) =>
  value === 'true' || value === '1' || value === true;

const USE_INIT_BATCH =
  parseBool(process.env.INIT_BATCH) || parseBool(process.env.USE_INIT_BATCH);
const USE_UPDATE_BATCH =
  parseBool(process.env.UPDATE_BATCH) || parseBool(process.env.USE_UPDATE_BATCH);

const INIT_RATE_PER_SEC = Number.parseInt(process.env.INIT_RATE || '1000', 10);
const UPDATE_RATE_PER_SEC = Number.parseInt(process.env.UPDATE_RATE || '40', 10);

const INIT_TIMER_INTERVAL_MS = 50;
const INIT_TICKS_PER_SEC = 1000 / INIT_TIMER_INTERVAL_MS;
const ITEMS_PER_INIT_TICK = Math.max(
  1,
  Math.ceil(INIT_RATE_PER_SEC / INIT_TICKS_PER_SEC),
);

const UPDATE_INTERVAL_SINGLE_MS = Math.max(
  1,
  Math.floor(1000 / Math.max(1, UPDATE_RATE_PER_SEC)),
);
const UPDATE_INTERVAL_BATCH_MS = 1000;
const ITEMS_PER_UPDATE_BATCH = Math.max(
  1,
  Math.ceil(UPDATE_RATE_PER_SEC * (UPDATE_INTERVAL_BATCH_MS / 1000)),
);

interface Marker {
  id: string;
  fullName: string;
  latitude: number;
  longitude: number;
}

interface MarkerPayload {
  marker: Marker;
}

interface MarkerBatchPayload {
  markers: Marker[];
}

const markerDb: Marker[] = [];

const LISAKOVSK_LAT = 52.545;
const LISAKOVSK_LON = 62.497;
const randomLat = () => LISAKOVSK_LAT + (Math.random() - 0.5) * 0.1;
const randomLon = () => LISAKOVSK_LON + (Math.random() - 0.5) * 0.1;
const randomId = () => Math.random().toString(36).slice(2, 11);

const firstNames = [
  'Aleksey',
  'Ilya',
  'Maksim',
  'Nikita',
  'Sergey',
  'Timur',
  'Aidar',
  'Serik',
  'Aruzhan',
  'Dana',
  'Amina',
  'Yermek',
];

const lastNames = [
  'Ivanov',
  'Petrov',
  'Smirnov',
  'Volkov',
  'Kuznetsov',
  'Akhmetov',
  'Saparov',
  'Iskakov',
  'Nurgaliyev',
  'Bekov',
  'Kim',
  'Suleimenov',
];

const randomFrom = (list: string[]) =>
  list[Math.floor(Math.random() * list.length)];

const generateFullName = () => `${randomFrom(firstNames)} ${randomFrom(lastNames)}`;

for (let i = 0; i < TOTAL_MARKERS; i++) {
  markerDb.push({
    id: randomId(),
    fullName: generateFullName(),
    latitude: randomLat(),
    longitude: randomLon(),
  });
}

const app = express();
app.use(cors());

app.get('/realtime', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendMarker = (marker: Marker) => {
    const payload: MarkerPayload = {marker};
    res.write('event: update_marker\n');
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const sendMarkerBatch = (markers: Marker[]) => {
    const payload: MarkerBatchPayload = {markers};
    res.write('event: update_marker_batch\n');
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const generateUpdate = (): Marker => {
    const randomIndex = Math.floor(Math.random() * markerDb.length);
    const target = markerDb[randomIndex];

    target.latitude += (Math.random() - 0.5) * 0.002;
    target.longitude += (Math.random() - 0.5) * 0.002;

    return target;
  };

  let initInterval: NodeJS.Timeout | null = null;
  let updateInterval: NodeJS.Timeout | null = null;

  const startLiveUpdates = () => {
    if (USE_UPDATE_BATCH) {
      updateInterval = setInterval(() => {
        const markers: Marker[] = [];
        for (let i = 0; i < ITEMS_PER_UPDATE_BATCH; i++) {
          markers.push(generateUpdate());
        }
        if (markers.length > 0) {
          sendMarkerBatch(markers);
        }
      }, UPDATE_INTERVAL_BATCH_MS);
      return;
    }

    updateInterval = setInterval(() => {
      sendMarker(generateUpdate());
    }, UPDATE_INTERVAL_SINGLE_MS);
  };

  if (USE_INIT_BATCH) {
    sendMarkerBatch(markerDb);
    startLiveUpdates();
  } else {
    let currentIndex = 0;

    initInterval = setInterval(() => {
      for (let i = 0; i < ITEMS_PER_INIT_TICK; i++) {
        if (currentIndex >= markerDb.length) {
          break;
        }
        sendMarker(markerDb[currentIndex]);
        currentIndex++;
      }

      if (currentIndex >= markerDb.length) {
        if (initInterval) {
          clearInterval(initInterval);
        }
        startLiveUpdates();
      }
    }, INIT_TIMER_INTERVAL_MS);
  }

  req.on('close', () => {
    if (initInterval) {
      clearInterval(initInterval);
    }
    if (updateInterval) {
      clearInterval(updateInterval);
    }
    res.end();
  });
});

app.listen(PORT, () => {
  console.log('--- SSE mock started ---');
  console.log(`Endpoint: http://localhost:${PORT}/realtime`);
  console.log(`Markers: ${TOTAL_MARKERS}`);
  console.log(
    `Init mode: ${USE_INIT_BATCH ? 'batch' : 'stream'} @ ${INIT_RATE_PER_SEC} / sec`,
  );
  console.log(
    `Update mode: ${USE_UPDATE_BATCH ? 'batch' : 'single'} @ ${UPDATE_RATE_PER_SEC} / sec`,
  );
});

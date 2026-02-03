// Сервер создаёт случайный набор из observable-объектов и отдаёт их по SSE с периодичностью
// указанной в переменных INIT_RATE_PER_SEC (инициализация) и UPDATE_RATE_PER_SEC (обновление).
// Так же можно управлять общим количеством объектов через переменную COUNT.

// Как запустить
// bash: $ COUNT=X INIT_RATE=Y UPDATE_RATE=Z npx tsx ~/src/utils/observable-sse-mockup.ts

import express, { Request, Response } from 'express';
import cors from 'cors';
import { fakerRU } from '@faker-js/faker';

// --- КОНФИГУРАЦИЯ ЧЕРЕЗ ENV ---
const PORT = process.env.PORT || 3000;
const TOTAL_OBSERVABLES = parseInt(process.env.COUNT || '10000', 10);

// Парсинг булевых значений (понимает true, 1, 'true', USE_ префиксы)
const parseBool = (val: any) => val === 'true' || val === '1' || val === true;
const USE_INIT_BATCH = parseBool(process.env.INIT_BATCH) || parseBool(process.env.USE_INIT_BATCH);
const USE_UPDATE_BATCH =
  parseBool(process.env.UPDATE_BATCH) || parseBool(process.env.USE_UPDATE_BATCH);

// Настройки скорости (Event/sec)
const INIT_RATE_PER_SEC = parseInt(process.env.INIT_RATE || '1000', 10);
const UPDATE_RATE_PER_SEC = parseInt(process.env.UPDATE_RATE || '40', 10);

// --- ВНУТРЕННИЕ НАСТРОЙКИ ТАЙМЕРОВ ---

// Для "обычной" инициализации (INIT_BATCH = false):
const INIT_TIMER_INTERVAL_MS = 50;
const TICKS_PER_SEC = 1000 / INIT_TIMER_INTERVAL_MS; // 20
const ITEMS_PER_INIT_TICK = Math.ceil(INIT_RATE_PER_SEC / TICKS_PER_SEC);

// Для обновлений:
const UPDATE_INTERVAL_SINGLE_MS = Math.max(1, Math.floor(1000 / UPDATE_RATE_PER_SEC));
const UPDATE_INTERVAL_BATCH_MS = 1000; // 1 раз в секунду
const ITEMS_PER_UPDATE_BATCH = Math.ceil(UPDATE_RATE_PER_SEC * (UPDATE_INTERVAL_BATCH_MS / 1000));

// --- ТИПЫ ---
interface IObservable {
  id: string;
  fullName?: string;
  latitude?: number;
  longitude?: number;
  lastActivity?: string | number;
  jobType?: string;
  state?: 0 | 3;
  altitude?: number;
  speed?: number;
  device?: 0;
}

interface IObservablePayload {
  observable: Partial<IObservable>;
}

interface IObservableBatchPayload {
  observables: Partial<IObservable>[];
}

// --- ГЕНЕРАТОР ДАННЫХ ---
const observableDb: IObservable[] = [];

const randomLat = () => 55.75 + (Math.random() - 0.5) * 0.1;
const randomLon = () => 37.61 + (Math.random() - 0.5) * 0.1;
const randomId = () => Math.random().toString(36).substring(2, 11);
const elvenFirstNames = [
  'Элронд',
  'Галадриэль',
  'Леголас',
  'Трандуил',
  'Арвен',
  'Лютиэн',
  'Феанор',
  'Маэглин',
  'Финголфин',
  'Эарендил',
];
const elvenLastNames = [
  'Серебролист',
  'Звездный',
  'Лесной',
  'Лунный',
  'Светлый',
  'Певец Ветра',
  'Тихий Ручей',
  'Лунный Страж',
  'Сумеречный',
  'Зеленолист',
];
const randomFrom = (list: string[]) => list[Math.floor(Math.random() * list.length)];
const generateFullName = () =>
  Math.random() < 0.35
    ? `${randomFrom(elvenFirstNames)} ${randomFrom(elvenLastNames)}`
    : fakerRU.person.fullName();

console.log('--- PREPARING DATA ---');
console.log(`Generating ${TOTAL_OBSERVABLES} observables...`);

for (let i = 0; i < TOTAL_OBSERVABLES; i++) {
  observableDb.push({
    id: randomId(),
    fullName: generateFullName(),
    latitude: randomLat(),
    longitude: randomLon(),
    lastActivity: Date.now(),
    jobType: 'delivery',
    state: Math.random() < 0.25 ? 3 : 0,
    altitude: 150,
    speed: 0,
    device: 0,
  });
}
console.log('Database ready.');

// --- СЕРВЕР ---
const app = express();
app.use(cors());

app.get('/realtime', (req: Request, res: Response) => {
  console.log(`[${new Date().toISOString()}] Client connected. Starting stream...`);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (payload: IObservablePayload) => {
    res.write(`event: observable\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const sendBatchEvent = (payload: IObservableBatchPayload) => {
    res.write(`event: observable-batch\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const generateUpdate = (): Partial<IObservable> => {
    const randomIndex = Math.floor(Math.random() * observableDb.length);
    const target = observableDb[randomIndex];

    const newLat = (target.latitude || 0) + (Math.random() - 0.5) * 0.002;
    const newLon = (target.longitude || 0) + (Math.random() - 0.5) * 0.002;
    target.latitude = newLat;
    target.longitude = newLon;

    if (Math.random() < 0.05) {
      target.state = target.state === 0 ? 3 : 0;
    }

    return {
      id: target.id,
      latitude: newLat,
      longitude: newLon,
      state: target.state,
    };
  };

  let initInterval: NodeJS.Timeout | null = null;
  let updateInterval: NodeJS.Timeout | null = null;

  // Функция запуска обновлений (вызывается после инициализации)
  const startLiveUpdates = () => {
    if (USE_UPDATE_BATCH) {
      console.log(
        `Starting Batch Updates: ${ITEMS_PER_UPDATE_BATCH} items every ${UPDATE_INTERVAL_BATCH_MS}ms`
      );
      updateInterval = setInterval(() => {
        const batch: Partial<IObservable>[] = [];
        for (let i = 0; i < ITEMS_PER_UPDATE_BATCH; i++) {
          batch.push(generateUpdate());
        }
        if (batch.length > 0) sendBatchEvent({ observables: batch });
      }, UPDATE_INTERVAL_BATCH_MS);
    } else {
      console.log(`Starting Single Updates: 1 item every ${UPDATE_INTERVAL_SINGLE_MS}ms`);
      updateInterval = setInterval(() => {
        sendEvent({ observable: generateUpdate() });
      }, UPDATE_INTERVAL_SINGLE_MS);
    }
  };

  // --- ЭТАП 1: Логика инициализации ---

  if (USE_INIT_BATCH) {
    // === ВАРИАНТ 1: ONE BIG BATCH ===
    // Отправляем всё сразу одним событием и переходим к updates
    console.log(
      `[Batch Mode] Sending all ${observableDb.length} items in one 'observable-batch' event...`
    );

    sendBatchEvent({ observables: observableDb });

    // Сразу запускаем обновления
    startLiveUpdates();
  } else {
    // === ВАРИАНТ 2: STREAMING SINGLE EVENTS ===
    // Старая логика: таймер и поштучная отправка
    console.log(`[Stream Mode] Sending items one by one (${ITEMS_PER_INIT_TICK} per tick)...`);
    let currentIndex = 0;

    initInterval = setInterval(() => {
      for (let i = 0; i < ITEMS_PER_INIT_TICK; i++) {
        if (currentIndex >= observableDb.length) break;
        sendEvent({ observable: observableDb[currentIndex] });
        currentIndex++;
      }

      if (currentIndex >= observableDb.length) {
        if (initInterval) clearInterval(initInterval);
        console.log(`[${new Date().toISOString()}] Stream init finished. Switching to updates.`);
        startLiveUpdates();
      }
    }, INIT_TIMER_INTERVAL_MS);
  }

  // Очистка при разрыве соединения
  req.on('close', () => {
    console.log(`[${new Date().toISOString()}] Client disconnected.`);
    if (initInterval) clearInterval(initInterval);
    if (updateInterval) clearInterval(updateInterval);
    res.end();
  });
});

app.listen(PORT, () => {
  console.log('--- SERVER STARTED ---');
  console.log(`Endpoint: http://localhost:${PORT}/realtime`);
  console.log('--- SETTINGS ---');
  console.log(`Total Objects:           ${TOTAL_OBSERVABLES}`);
  console.log(
    `Init Mode:               ${USE_INIT_BATCH ? 'BATCH (One Event)' : 'STREAM (Single Events)'}`
  );
  if (!USE_INIT_BATCH) {
    console.log(`  -> Rate:               ${INIT_RATE_PER_SEC} /sec`);
  }
  console.log(`Update Mode:             ${USE_UPDATE_BATCH ? 'BATCH' : 'SINGLE'}`);
  console.log('----------------');
});

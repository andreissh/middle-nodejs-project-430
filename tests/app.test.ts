import test from 'node:test';
import assert from 'node:assert';
import { buildApp } from '../src/app.ts';
import { runMigrations, seedDatabase, getDb } from '../src/db/index.ts';
import * as schema from '../src/db/schema.ts';

function requireDatabaseUrl() {
  assert.ok(
    process.env.DATABASE_URL,
    'DATABASE_URL must be set to run integration tests',
  );
}

test('GET /api/health returns status ok', async () => {
  const app = buildApp();

  const response = await app.inject({
    method: 'GET',
    url: '/api/health',
  });

  assert.strictEqual(response.statusCode, 200);
  assert.deepStrictEqual(response.json(), { status: 'ok' });
  await app.close();
});

test('GET /lookup returns frontend index.html (SPA fallback)', async () => {
  const app = buildApp();

  const response = await app.inject({
    method: 'GET',
    url: '/lookup',
  });

  assert.strictEqual(response.statusCode, 200);
  assert.match(response.headers['content-type'] ?? '', /text\/html/);
  assert.ok(response.body.includes('<div id="root">'));
  await app.close();
});

test('GET /api/unknown returns 404 in JSON format', async () => {
  const app = buildApp();

  const response = await app.inject({
    method: 'GET',
    url: '/api/unknown',
  });

  assert.strictEqual(response.statusCode, 404);
  assert.deepStrictEqual(response.json(), { code: 'not_found', message: 'Unknown endpoint' });
  await app.close();
});

test('GET /api/cities returns seeded cities with correct sort order', async () => {
  requireDatabaseUrl();

  await runMigrations();
  await seedDatabase();

  const app = buildApp();

  const response = await app.inject({
    method: 'GET',
    url: '/api/cities',
  });

  assert.strictEqual(response.statusCode, 200);
  const cities = response.json();
  assert.ok(Array.isArray(cities));
  assert.strictEqual(cities.length, 7);
  assert.strictEqual(cities[0].code, 'MOW');
  assert.strictEqual(cities[1].code, 'LED');
  await app.close();
});

test('GET /api/flights handles search, empty results, and validation', async () => {
  requireDatabaseUrl();

  await runMigrations();
  await seedDatabase();

  const { db, pool } = getDb();
  const sampleFlight = await db.select().from(schema.flights).limit(1);
  await pool.end();

  if (sampleFlight.length === 0) return;

  const f = sampleFlight[0];
  const dateOnly = new Date(f.departureAt).toISOString().split('T')[0];

  const app = buildApp();

  // 1. Successful search
  const res1 = await app.inject({
    method: 'GET',
    url: `/api/flights?origin=${f.originCode}&destination=${f.destinationCode}&date=${dateOnly}`,
  });
  assert.strictEqual(res1.statusCode, 200);
  const flights = res1.json();
  assert.ok(Array.isArray(flights));
  assert.ok(flights.length > 0);
  assert.strictEqual(flights[0].id, f.id);

  // 2. Empty results (same city origin and destination)
  const res2 = await app.inject({
    method: 'GET',
    url: `/api/flights?origin=MOW&destination=MOW&date=${dateOnly}`,
  });
  assert.strictEqual(res2.statusCode, 200);
  assert.deepStrictEqual(res2.json(), []);

  // 3. Missing required parameter (date) -> 400
  const res3 = await app.inject({
    method: 'GET',
    url: `/api/flights?origin=MOW&destination=LED`,
  });
  assert.strictEqual(res3.statusCode, 400);
  assert.strictEqual(res3.json().code, 'validation_error');

  // 4. Get flight by ID success
  const res4 = await app.inject({
    method: 'GET',
    url: `/api/flights/${f.id}`,
  });
  assert.strictEqual(res4.statusCode, 200);
  assert.strictEqual(res4.json().id, f.id);

  // 5. Get flight by ID not found -> 404
  const res5 = await app.inject({
    method: 'GET',
    url: `/api/flights/NOPE`,
  });
  assert.strictEqual(res5.statusCode, 404);
  assert.strictEqual(res5.json().code, 'not_found');

  await app.close();
});

test('POST /api/bookings creates booking successfully with correct price calculation', async () => {
  requireDatabaseUrl();

  await runMigrations();
  await seedDatabase();

  const { db, pool } = getDb();
  const sampleFlight = await db.select().from(schema.flights).limit(1);
  await pool.end();

  if (sampleFlight.length === 0) return;
  const f = sampleFlight[0];

  const app = buildApp();

  // 1. Create booking with 1 passenger
  const payload1 = {
    flightId: f.id,
    contact: { email: 'ivan@example.com', phone: '+79991234567' },
    passengers: [
      {
        firstName: 'Иван',
        lastName: 'Петров',
        dateOfBirth: '1990-05-20',
        documentNumber: '1',
      },
    ],
  };

  const res1 = await app.inject({
    method: 'POST',
    url: '/api/bookings',
    payload: payload1,
  });

  assert.strictEqual(res1.statusCode, 201);
  const booking1 = res1.json();
  assert.strictEqual(booking1.status, 'confirmed');
  assert.match(booking1.code, /^[A-Z0-9]{6}$/);
  assert.strictEqual(booking1.totalPrice.amount, f.priceAmount);
  assert.strictEqual(booking1.passengers.length, 1);

  // 2. Create booking with 2 passengers (price doubled)
  const payload2 = {
    flightId: f.id,
    contact: { email: 'anna@example.com', phone: '+79997654321' },
    passengers: [
      {
        firstName: 'Анна',
        lastName: 'Смирнова',
        dateOfBirth: '1995-03-12',
        documentNumber: '2',
      },
      {
        firstName: 'Петр',
        lastName: 'Смирнов',
        dateOfBirth: '1992-08-15',
        documentNumber: '3',
      },
    ],
  };

  const res2 = await app.inject({
    method: 'POST',
    url: '/api/bookings',
    payload: payload2,
  });

  assert.strictEqual(res2.statusCode, 201);
  const booking2 = res2.json();
  assert.strictEqual(booking2.totalPrice.amount, f.priceAmount * 2);
  assert.strictEqual(booking2.passengers.length, 2);

  // 3. Validation error: empty passengers array -> 400
  const res3 = await app.inject({
    method: 'POST',
    url: '/api/bookings',
    payload: {
      flightId: f.id,
      contact: { email: 'test@example.com', phone: '+70000000000' },
      passengers: [],
    },
  });
  assert.strictEqual(res3.statusCode, 400);
  assert.strictEqual(res3.json().code, 'validation_error');

  // 4. Validation error: missing contact field -> 400
  const res4 = await app.inject({
    method: 'POST',
    url: '/api/bookings',
    payload: {
      flightId: f.id,
      contact: { email: '', phone: '+70000000000' },
      passengers: [
        { firstName: 'А', lastName: 'Б', dateOfBirth: '2000-01-01', documentNumber: '1' },
      ],
    },
  });
  assert.strictEqual(res4.statusCode, 400);
  assert.strictEqual(res4.json().code, 'validation_error');

  // 5. Unknown flightId -> 404
  const res5 = await app.inject({
    method: 'POST',
    url: '/api/bookings',
    payload: {
      flightId: 'non_existent_flight',
      contact: { email: 'test@example.com', phone: '+70000000000' },
      passengers: [
        { firstName: 'А', lastName: 'Б', dateOfBirth: '2000-01-01', documentNumber: '1' },
      ],
    },
  });
  assert.strictEqual(res5.statusCode, 404);
  assert.strictEqual(res5.json().code, 'not_found');

  await app.close();
});

test('GET and POST cancel bookings with code and lastName verification', async () => {
  requireDatabaseUrl();

  await runMigrations();
  await seedDatabase();

  const { db, pool } = getDb();
  const sampleFlight = await db.select().from(schema.flights).limit(1);
  await pool.end();

  if (sampleFlight.length === 0) return;
  const f = sampleFlight[0];

  const app = buildApp();

  // Create booking first
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/bookings',
    payload: {
      flightId: f.id,
      contact: { email: 'lookup@example.com', phone: '+79990000000' },
      passengers: [
        {
          firstName: 'Сергей',
          lastName: 'Иванов',
          dateOfBirth: '1985-10-10',
          documentNumber: '9999',
        },
      ],
    },
  });

  assert.strictEqual(createRes.statusCode, 201);
  const booking = createRes.json();
  const code = booking.code;

  // 1. Get booking success (exact last name)
  const get1 = await app.inject({
    method: 'GET',
    url: `/api/bookings/${code}?lastName=Иванов`,
  });
  assert.strictEqual(get1.statusCode, 200);
  assert.strictEqual(get1.json().code, code);

  // 2. Get booking success (different case & extra spaces)
  const get2 = await app.inject({
    method: 'GET',
    url: `/api/bookings/${code}?lastName=%20  иванов  %20`,
  });
  assert.strictEqual(get2.statusCode, 200);
  assert.strictEqual(get2.json().code, code);

  // 3. Get booking wrong last name -> 404
  const get3 = await app.inject({
    method: 'GET',
    url: `/api/bookings/${code}?lastName=Петров`,
  });
  assert.strictEqual(get3.statusCode, 404);
  assert.strictEqual(get3.json().code, 'not_found');

  // 4. Get booking missing last name -> 404
  const get4 = await app.inject({
    method: 'GET',
    url: `/api/bookings/${code}`,
  });
  assert.strictEqual(get4.statusCode, 404);
  assert.strictEqual(get4.json().code, 'not_found');

  // 5. Cancel booking success -> status cancelled
  const cancel1 = await app.inject({
    method: 'POST',
    url: `/api/bookings/${code}/cancel`,
    payload: { lastName: 'Иванов' },
  });
  assert.strictEqual(cancel1.statusCode, 200);
  assert.strictEqual(cancel1.json().status, 'cancelled');

  // 6. Repeat cancel already cancelled booking -> 200 and cancelled status
  const cancel2 = await app.inject({
    method: 'POST',
    url: `/api/bookings/${code}/cancel`,
    payload: { lastName: 'Иванов' },
  });
  assert.strictEqual(cancel2.statusCode, 200);
  assert.strictEqual(cancel2.json().status, 'cancelled');

  // 7. Cancel with wrong last name -> 404
  const cancel3 = await app.inject({
    method: 'POST',
    url: `/api/bookings/${code}/cancel`,
    payload: { lastName: 'Петров' },
  });
  assert.strictEqual(cancel3.statusCode, 404);
  assert.strictEqual(cancel3.json().code, 'not_found');

  // 8. Cancel missing lastName in body -> 404
  const cancel4 = await app.inject({
    method: 'POST',
    url: `/api/bookings/${code}/cancel`,
    payload: {},
  });
  assert.strictEqual(cancel4.statusCode, 404);
  assert.strictEqual(cancel4.json().code, 'not_found');

  await app.close();
});

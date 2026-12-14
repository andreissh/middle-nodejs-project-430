import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pkg from 'pg';
import type { PoolClient } from 'pg';
import * as schema from './schema.ts';

const { Pool } = pkg;

const LEGACY_FLIGHT_ID_PATTERN = '^fl_[A-Z]{3}_[A-Z]{3}_[0-9]+_[0-9]+$';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getDb(connectionString?: string) {
  const url = connectionString || process.env.DATABASE_URL || '';
  const isExplicitlySecure = url.includes('sslmode=require') || url.includes('sslmode=verify') || url.includes('ssl=true');
  const isRemote = url && !url.includes('localhost') && !url.includes('127.0.0.1') && !url.includes('db');
  
  const useSsl = isExplicitlySecure || (process.env.NODE_ENV === 'production' && isRemote);

  const pool = new Pool({
    connectionString: url,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });
  return { db: drizzle(pool, { schema }), pool };
}

export async function runMigrations(connectionString?: string) {
  const { db, pool } = getDb(connectionString);
  const migrationsFolder = path.resolve(__dirname, '../../drizzle');
  await migrate(db, { migrationsFolder });
  await pool.end();
}

async function migrateLegacyFlightIds(client: PoolClient) {
  // The old seed used `fl_ORIGIN_DEST_<dayOffset>_<fIdx>`. Those rows stayed in
  // the database after switching to date-based IDs and duplicated the new
  // flights. Rename/migrate them to date-based IDs before seeding again.
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('TimeZone', $1, false)", [timeZone]);
    await client.query(`
      CREATE TEMP TABLE legacy_flight_id_map ON COMMIT DROP AS
      SELECT
        id AS legacy_id,
        'fl_' ||
          split_part(id, '_', 2) || '_' ||
          split_part(id, '_', 3) || '_' ||
          to_char(departure_at, 'YYYY-MM-DD') || '_' ||
          split_part(id, '_', 5) AS target_id
      FROM flights
      WHERE id ~ $1
    `, [LEGACY_FLIGHT_ID_PATTERN]);

    await client.query(`
      INSERT INTO flights (
        id, flight_number, airline_code, origin_code, destination_code,
        departure_at, arrival_at, duration_minutes, price_amount,
        price_currency, seats_available
      )
      SELECT
        m.target_id, f.flight_number, f.airline_code, f.origin_code,
        f.destination_code, f.departure_at, f.arrival_at, f.duration_minutes,
        f.price_amount, f.price_currency, f.seats_available
      FROM flights f
      JOIN legacy_flight_id_map m ON m.legacy_id = f.id
      WHERE NOT EXISTS (
        SELECT 1 FROM flights existing WHERE existing.id = m.target_id
      )
      ON CONFLICT (id) DO NOTHING
    `);

    await client.query(`
      UPDATE bookings
      SET flight_id = m.target_id
      FROM legacy_flight_id_map m
      WHERE bookings.flight_id = m.legacy_id
    `);

    await client.query(`
      DELETE FROM flights
      USING legacy_flight_id_map m
      WHERE flights.id = m.legacy_id
    `);

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export async function seedDatabase(connectionString?: string) {
  const { db, pool } = getDb(connectionString);

  const client = await pool.connect();
  try {
    await migrateLegacyFlightIds(client);
  } finally {
    client.release();
  }

  // 1. Seed Cities
  const citiesData = [
    { code: 'MOW', name: 'Москва', country: 'Россия', sortOrder: 1 },
    { code: 'LED', name: 'Санкт-Петербург', country: 'Россия', sortOrder: 2 },
    { code: 'AER', name: 'Сочи', country: 'Россия', sortOrder: 3 },
    { code: 'KZN', name: 'Казань', country: 'Россия', sortOrder: 4 },
    { code: 'SVX', name: 'Екатеринбург', country: 'Россия', sortOrder: 5 },
    { code: 'OVB', name: 'Новосибирск', country: 'Россия', sortOrder: 6 },
    { code: 'KGD', name: 'Калининград', country: 'Россия', sortOrder: 7 },
  ];

  for (const c of citiesData) {
    await db.insert(schema.cities).values(c).onConflictDoUpdate({
      target: schema.cities.code,
      set: { name: c.name, country: c.country, sortOrder: c.sortOrder },
    });
  }

  // 2. Seed Airlines
  const airlinesData = [
    { code: 'SU', name: 'Аэрофлот' },
    { code: 'DP', name: 'Победа' },
    { code: 'S7', name: 'S7 Airlines' },
    { code: 'U6', name: 'Уральские авиалинии' },
  ];

  for (const a of airlinesData) {
    await db.insert(schema.airlines).values(a).onConflictDoNothing();
  }

  // 3. Seed Flights (30 days from today, using real date string in ID)
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let dayOffset = 0; dayOffset < 30; dayOffset++) {
    const flightDate = new Date(today);
    flightDate.setDate(today.getDate() + dayOffset);
    const dateString = [
      flightDate.getFullYear(),
      String(flightDate.getMonth() + 1).padStart(2, '0'),
      String(flightDate.getDate()).padStart(2, '0'),
    ].join('-'); // e.g. "2026-12-14", in the server's local timezone

    for (const origin of citiesData) {
      for (const dest of citiesData) {
        if (origin.code === dest.code) continue;

        // 2-3 flights per pair per day
        const flightCount = (origin.code.charCodeAt(0) + dest.code.charCodeAt(0) + dayOffset) % 2 === 0 ? 2 : 3;

        for (let fIdx = 0; fIdx < flightCount; fIdx++) {
          const airline = airlinesData[(origin.code.charCodeAt(0) + dest.code.charCodeAt(0) + fIdx) % airlinesData.length];
          const flightNumber = `${airline.code}${1000 + ((origin.code.charCodeAt(0) + dest.code.charCodeAt(0) + dayOffset * 10 + fIdx) % 8999)}`;
          const flightId = `fl_${origin.code}_${dest.code}_${dateString}_${fIdx}`;

          const departureHour = 6 + ((fIdx * 6) + (origin.code.charCodeAt(0) % 4));
          const depDate = new Date(flightDate);
          depDate.setHours(departureHour, 0, 0, 0);

          const durationMinutes = 90 + ((origin.code.charCodeAt(0) + dest.code.charCodeAt(0) + fIdx * 30) % 150);
          const arrDate = new Date(depDate.getTime() + durationMinutes * 60 * 1000);

          const priceAmount = 3000 + ((origin.code.charCodeAt(0) + dest.code.charCodeAt(0) + dayOffset * 13 + fIdx * 500) % 5500);
          const seatsAvailable = 40 + ((origin.code.charCodeAt(0) + dayOffset + fIdx) % 50);

          await db.insert(schema.flights).values({
            id: flightId,
            flightNumber,
            airlineCode: airline.code,
            originCode: origin.code,
            destinationCode: dest.code,
            departureAt: depDate,
            arrivalAt: arrDate,
            durationMinutes,
            priceAmount,
            priceCurrency: 'RUB',
            seatsAvailable,
          }).onConflictDoNothing();
        }
      }
    }
  }

  await pool.end();
}

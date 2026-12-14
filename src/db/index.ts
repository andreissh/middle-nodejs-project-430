import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pkg from 'pg';
import * as schema from './schema.ts';

const { Pool } = pkg;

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

export async function seedDatabase(connectionString?: string) {
  const { db, pool } = getDb(connectionString);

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

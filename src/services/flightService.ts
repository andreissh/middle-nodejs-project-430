import { getDb } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import { eq, and, gte, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ApiError, ValidationError, notFound } from '../errors.ts';

const originCities = alias(schema.cities, 'origin_cities');
const destinationCities = alias(schema.cities, 'destination_cities');

export async function getCities() {
  const { db, pool } = getDb();
  try {
    const allCities = await db.select().from(schema.cities).orderBy(schema.cities.sortOrder);
    return allCities.map((c) => ({
      code: c.code,
      name: c.name,
      ...(c.country ? { country: c.country } : {}),
    }));
  } finally {
    await pool.end();
  }
}

function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parts = dateStr.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);

  const date = new Date(`${dateStr}T00:00:00.000Z`);
  if (isNaN(date.getTime())) return false;

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day
  );
}

export async function searchFlights(query: { origin?: string; destination?: string; date?: string; passengers?: string | number }) {
  const origin = query.origin;
  const destination = query.destination;
  const dateStr = query.date;
  const passengersRaw = query.passengers ?? 1;

  if (!origin || typeof origin !== 'string') {
    throw new ValidationError('Отсутствует или некорректен параметр origin');
  }
  if (!destination || typeof destination !== 'string') {
    throw new ValidationError('Отсутствует или некорректен параметр destination');
  }
  if (!dateStr || typeof dateStr !== 'string' || !isValidIsoDate(dateStr)) {
    throw new ValidationError('Отсутствует или некорректен формат даты (ожидается YYYY-MM-DD)');
  }

  const passengers = Number(passengersRaw);
  if (Number.isNaN(passengers) || !Number.isInteger(passengers) || passengers < 1) {
    throw new ValidationError('Количество пассажиров должно быть целым числом не меньше 1');
  }

  const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
  const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);

  const { db, pool } = getDb();
  try {
    const flightsList = await db
      .select({
        flight: schema.flights,
        airline: schema.airlines,
        originCity: originCities,
        destCity: destinationCities,
      })
      .from(schema.flights)
      .innerJoin(schema.airlines, eq(schema.flights.airlineCode, schema.airlines.code))
      .innerJoin(originCities, eq(schema.flights.originCode, originCities.code))
      .innerJoin(destinationCities, eq(schema.flights.destinationCode, destinationCities.code))
      .where(
        and(
          eq(schema.flights.originCode, origin),
          eq(schema.flights.destinationCode, destination),
          gte(schema.flights.departureAt, startOfDay),
          lte(schema.flights.departureAt, endOfDay),
          sql`${schema.flights.seatsAvailable} >= ${passengers}`
        )
      );

    return flightsList.map((row) => formatFlightResponse(row));
  } finally {
    await pool.end();
  }
}

export async function getFlightById(id: string) {
  if (!id || typeof id !== 'string') {
    throw notFound('Рейс не найден');
  }

  const { db, pool } = getDb();
  try {
    const flightsList = await db
      .select({
        flight: schema.flights,
        airline: schema.airlines,
        originCity: originCities,
        destCity: destinationCities,
      })
      .from(schema.flights)
      .innerJoin(schema.airlines, eq(schema.flights.airlineCode, schema.airlines.code))
      .innerJoin(originCities, eq(schema.flights.originCode, originCities.code))
      .innerJoin(destinationCities, eq(schema.flights.destinationCode, destinationCities.code))
      .where(eq(schema.flights.id, id));

    if (flightsList.length === 0) {
      throw notFound('Рейс не найден');
    }

    return formatFlightResponse(flightsList[0]);
  } finally {
    await pool.end();
  }
}

function generateBookingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

interface PassengerInput {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  documentNumber: string;
}

interface BookingRequestBody {
  flightId: string;
  contact: {
    email: string;
    phone: string;
  };
  passengers: PassengerInput[];
}

export async function createBooking(body: unknown) {
  if (!body || typeof body !== 'object') {
    throw new ValidationError('Некорректное тело запроса');
  }

  const { flightId, contact, passengers } = body as BookingRequestBody;

  if (!flightId || typeof flightId !== 'string' || flightId.trim() === '') {
    throw new ValidationError('Отсутствует или некорректен flightId');
  }

  if (!contact || typeof contact !== 'object') {
    throw new ValidationError('Отсутствует контактная информация');
  }

  const { email, phone } = contact;
  if (!email || typeof email !== 'string' || email.trim() === '') {
    throw new ValidationError('Отсутствует email');
  }
  if (!phone || typeof phone !== 'string' || phone.trim() === '') {
    throw new ValidationError('Отсутствует телефон');
  }

  if (!Array.isArray(passengers) || passengers.length === 0) {
    throw new ValidationError('Список пассажиров пуст');
  }

  for (const p of passengers) {
    if (!p || typeof p !== 'object') {
      throw new ValidationError('Некорректные данные пассажира');
    }
    const { firstName, lastName, dateOfBirth, documentNumber } = p;
    if (!firstName || typeof firstName !== 'string' || firstName.trim() === '') {
      throw new ValidationError('Отсутствует имя пассажира');
    }
    if (!lastName || typeof lastName !== 'string' || lastName.trim() === '') {
      throw new ValidationError('Отсутствует фамилия пассажира');
    }
    if (!dateOfBirth || typeof dateOfBirth !== 'string' || !isValidIsoDate(dateOfBirth)) {
      throw new ValidationError('Некорректный формат dateOfBirth (ожидается YYYY-MM-DD)');
    }
    if (!documentNumber || typeof documentNumber !== 'string' || documentNumber.trim() === '') {
      throw new ValidationError('Отсутствует номер документа пассажира');
    }
  }

  const flight = await getFlightById(flightId.trim()).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) {
      throw new ValidationError('Рейс не найден');
    }
    throw error;
  });

  const { db, pool } = getDb();
  try {
    const unitPrice = flight.price.amount;
    const totalPriceAmount = unitPrice * passengers.length;

    let bookingCode = '';
    let success = false;
    let createdBookingRecord: unknown = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      bookingCode = generateBookingCode();
      const createdAt = new Date();

      try {
        await db.transaction(async (tx) => {
          await tx.insert(schema.bookings).values({
            code: bookingCode,
            status: 'confirmed',
            flightId: flight.id,
            totalPriceAmount,
            totalPriceCurrency: 'RUB',
            contactEmail: email.trim(),
            contactPhone: phone.trim(),
            createdAt,
          });

          const pRecords = [];
          for (let i = 0; i < passengers.length; i++) {
            const p = passengers[i];
            const pId = `p_${bookingCode}_${i + 1}`;
            const pVal = {
              id: pId,
              bookingCode,
              firstName: p.firstName.trim(),
              lastName: p.lastName.trim(),
              dateOfBirth: p.dateOfBirth,
              documentNumber: p.documentNumber.trim(),
            };
            await tx.insert(schema.passengers).values(pVal);
            pRecords.push({
              firstName: pVal.firstName,
              lastName: pVal.lastName,
              dateOfBirth: pVal.dateOfBirth,
              documentNumber: pVal.documentNumber,
            });
          }

          createdBookingRecord = {
            code: bookingCode,
            status: 'confirmed',
            flight,
            passengers: pRecords,
            contact: {
              email: email.trim(),
              phone: phone.trim(),
            },
            totalPrice: {
              amount: totalPriceAmount,
              currency: 'RUB',
            },
            createdAt: createdAt.toISOString(),
          };
        });

        success = true;
        break;
      } catch (err: unknown) {
        const errorRecord = err as { code?: string };
        if (errorRecord.code === '23505') {
          continue;
        }
        throw err;
      }
    }

    if (!success) {
      throw new Error('Не удалось сгенерировать уникальный код брони');
    }

    return createdBookingRecord;
  } finally {
    await pool.end();
  }
}

async function findBookingWithVerification(code: string, lastName: string) {
  if (!code || typeof code !== 'string' || !lastName || typeof lastName !== 'string') {
    throw notFound('Бронь не найдена');
  }

  const cleanCode = code.trim().toUpperCase();
  const cleanLastName = lastName.trim().toLowerCase();

  if (cleanCode === '' || cleanLastName === '') {
    throw notFound('Бронь не найдена');
  }

  const { db, pool } = getDb();
  try {
    const bookingRows = await db
      .select({
        booking: schema.bookings,
        flight: schema.flights,
        airline: schema.airlines,
        originCity: originCities,
        destCity: destinationCities,
      })
      .from(schema.bookings)
      .innerJoin(schema.flights, eq(schema.bookings.flightId, schema.flights.id))
      .innerJoin(schema.airlines, eq(schema.flights.airlineCode, schema.airlines.code))
      .innerJoin(originCities, eq(schema.flights.originCode, originCities.code))
      .innerJoin(destinationCities, eq(schema.flights.destinationCode, destinationCities.code))
      .where(eq(schema.bookings.code, cleanCode));

    if (bookingRows.length === 0) {
      throw notFound('Бронь не найдена');
    }

    const row = bookingRows[0];
    const b = row.booking;

    const passengerRows = await db
      .select()
      .from(schema.passengers)
      .where(eq(schema.passengers.bookingCode, b.code));

    const matched = passengerRows.some(
      (p) => p.lastName.trim().toLowerCase() === cleanLastName
    );

    if (!matched) {
      throw notFound('Бронь не найдена');
    }

    const flightObj = formatFlightResponse(row);

    return {
      code: b.code,
      status: b.status,
      flight: flightObj,
      passengers: passengerRows.map((p) => ({
        firstName: p.firstName,
        lastName: p.lastName,
        dateOfBirth: p.dateOfBirth,
        documentNumber: p.documentNumber,
      })),
      contact: {
        email: b.contactEmail,
        phone: b.contactPhone,
      },
      totalPrice: {
        amount: b.totalPriceAmount,
        currency: b.totalPriceCurrency,
      },
      createdAt: new Date(b.createdAt).toISOString(),
    };
  } finally {
    await pool.end();
  }
}

export async function getBookingByCodeAndLastName(code: string, lastName: string) {
  return await findBookingWithVerification(code, lastName);
}

export async function cancelBooking(code: string, lastName: string) {
  const booking = await findBookingWithVerification(code, lastName);

  const { db, pool } = getDb();
  try {
    await db
      .update(schema.bookings)
      .set({ status: 'cancelled' })
      .where(eq(schema.bookings.code, booking.code));

    booking.status = 'cancelled';
    return booking;
  } finally {
    await pool.end();
  }
}

function formatFlightResponse(row: {
  flight: typeof schema.flights.$inferSelect;
  airline: typeof schema.airlines.$inferSelect;
  originCity: typeof schema.cities.$inferSelect;
  destCity: typeof schema.cities.$inferSelect;
}) {
  const f = row.flight;
  const a = row.airline;
  const o = row.originCity;
  const d = row.destCity;

  return {
    id: f.id,
    flightNumber: f.flightNumber,
    airline: {
      code: a.code,
      name: a.name,
    },
    origin: {
      code: o.code,
      name: o.name,
      ...(o.country ? { country: o.country } : {}),
    },
    destination: {
      code: d.code,
      name: d.name,
      ...(d.country ? { country: d.country } : {}),
    },
    departureAt: new Date(f.departureAt).toISOString(),
    arrivalAt: new Date(f.arrivalAt).toISOString(),
    durationMinutes: f.durationMinutes,
    price: {
      amount: f.priceAmount,
      currency: f.priceCurrency,
    },
    seatsAvailable: f.seatsAvailable,
  };
}

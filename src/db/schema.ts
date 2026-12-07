import { pgTable, text, integer, timestamp, date } from "drizzle-orm/pg-core";

export const airlines = pgTable("airlines", {
	code: text().primaryKey().notNull(),
	name: text().notNull(),
});

export const cities = pgTable("cities", {
	code: text().primaryKey().notNull(),
	name: text().notNull(),
	country: text(),
	sortOrder: integer("sort_order").notNull(),
});

export const flights = pgTable("flights", {
	id: text().primaryKey().notNull(),
	flightNumber: text("flight_number").notNull(),
	airlineCode: text("airline_code").notNull().references(() => airlines.code),
	originCode: text("origin_code").notNull().references(() => cities.code),
	destinationCode: text("destination_code").notNull().references(() => cities.code),
	departureAt: timestamp("departure_at", { withTimezone: true }).notNull(),
	arrivalAt: timestamp("arrival_at", { withTimezone: true }).notNull(),
	durationMinutes: integer("duration_minutes").notNull(),
	priceAmount: integer("price_amount").notNull(),
	priceCurrency: text("price_currency").default('RUB').notNull(),
	seatsAvailable: integer("seats_available").notNull(),
});

export const bookings = pgTable("bookings", {
	code: text().primaryKey().notNull(),
	status: text().notNull(),
	flightId: text("flight_id").notNull().references(() => flights.id),
	totalPriceAmount: integer("total_price_amount").notNull(),
	totalPriceCurrency: text("total_price_currency").default('RUB').notNull(),
	contactEmail: text("contact_email").notNull(),
	contactPhone: text("contact_phone").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

export const passengers = pgTable("passengers", {
	id: text().primaryKey().notNull(),
	bookingCode: text("booking_code").notNull().references(() => bookings.code, { onDelete: "cascade" }),
	firstName: text("first_name").notNull(),
	lastName: text("last_name").notNull(),
	dateOfBirth: date("date_of_birth", { mode: 'string' }).notNull(),
	documentNumber: text("document_number").notNull(),
});

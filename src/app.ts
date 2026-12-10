import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { FastifyError } from 'fastify';
import * as Sentry from '@sentry/node';
import { ApiError, ValidationError } from './errors.ts';
import {
  getCities,
  searchFlights,
  getFlightById,
  createBooking,
  getBookingByCodeAndLastName,
  cancelBooking,
} from './services/flightService.ts';

const dsn = process.env.MONITORING_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request && event.request.headers) {
        delete event.request.headers['authorization'];
        delete event.request.headers['cookie'];
      }
      if (event.request && event.request.data && typeof event.request.data === 'string') {
        try {
          const body = JSON.parse(event.request.data) as { passengers?: Array<Record<string, unknown>> };
          if (body && Array.isArray(body.passengers)) {
            body.passengers = body.passengers.map((p) => ({
              ...p,
              documentNumber: '[Filtered]',
            }));
          }
          event.request.data = JSON.stringify(body);
        } catch {
          // ignore parsing error
        }
      }
      return event;
    },
  });
}

export function buildApp() {
  const publicDir = path.resolve(import.meta.dirname, '../public');
  const app = Fastify({ logger: true });

  app.register(fastifyStatic, { root: publicDir });

  app.get('/api/health', async () => ({ status: 'ok' }));

  app.get('/api/sentry-test', async () => {
    throw new Error(`Sentry test error ${Date.now()}`);
  });

  app.get('/api/cities', async (_request, _reply) => {
    return await getCities();
  });

  app.get('/api/flights', async (request, _reply) => {
    const query = request.query as { origin?: string; destination?: string; date?: string; passengers?: string };
    return await searchFlights(query);
  });

  app.get('/api/flights/:id', async (request, _reply) => {
    const params = request.params as { id: string };
    return await getFlightById(params.id);
  });

  app.post('/api/bookings', async (request, reply) => {
    const booking = await createBooking(request.body);
    reply.code(201);
    return booking;
  });

  app.get('/api/bookings/:code', async (request, _reply) => {
    const params = request.params as { code: string };
    const query = request.query as { lastName?: string };
    return await getBookingByCodeAndLastName(params.code, query.lastName ?? '');
  });

  app.post('/api/bookings/:code/cancel', async (request, _reply) => {
    const params = request.params as { code: string };
    const body = request.body as { lastName?: string };
    return await cancelBooking(params.code, body?.lastName ?? '');
  });

  const FRAMEWORK_CODES: Record<number, string> = {
    400: 'validation_error',
    403: 'forbidden',
    404: 'not_found',
    405: 'method_not_allowed',
    415: 'validation_error',
  };

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ValidationError) {
      reply.code(400).send({ code: 'validation_error', message: error.message });
      return;
    }

    if (error instanceof ApiError) {
      reply.code(error.status).send({ code: error.code, message: error.message });
      return;
    }

    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      reply.code(status).send({
        code: FRAMEWORK_CODES[status] ?? 'error',
        message: error.message,
      });
      return;
    }

    if (dsn) {
      Sentry.captureException(error);
    }

    request.log.error(error);
    reply.code(500).send({ code: 'internal_error', message: 'Внутренняя ошибка сервера' });
  });

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      reply.code(404).send({ code: 'not_found', message: 'Unknown endpoint' });
      return;
    }

    reply.sendFile('index.html');
  });

  return app;
}

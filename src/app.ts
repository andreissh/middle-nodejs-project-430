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

function sanitizeData(obj: unknown): unknown {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(sanitizeData);
  }
  const copy: Record<string, unknown> = { ...obj };
  for (const key of Object.keys(copy)) {
    if (key === 'documentNumber') {
      copy[key] = '[Filtered]';
    } else {
      copy[key] = sanitizeData(copy[key]);
    }
  }
  return copy;
}

if (dsn) {
  Sentry.init({
    dsn,
    tracesSampleRate: 0,
    beforeSend(event) {
      const req = event.request as { body?: unknown; data?: unknown; headers?: Record<string, string> };
      if (req && req.headers) {
        delete req.headers['authorization'];
        delete req.headers['cookie'];
      }
      if (req && req.body) {
        req.body = sanitizeData(req.body);
      }
      if (req && req.data && typeof req.data === 'string') {
        try {
          const parsed = JSON.parse(req.data);
          req.data = JSON.stringify(sanitizeData(parsed));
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

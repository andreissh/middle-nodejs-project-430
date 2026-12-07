import { buildApp } from './app.ts';
import { runMigrations, seedDatabase } from './db/index.ts';

const app = buildApp();
const port = Number(process.env.PORT) || 8080;

try {
  console.log('Running database migrations...');
  await runMigrations();
  console.log('Seeding reference and flight data...');
  await seedDatabase();

  await app.listen({ port, host: '0.0.0.0' });
  console.log(`Server listening on port ${port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

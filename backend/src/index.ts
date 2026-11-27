import path from 'node:path';
import { buildApp } from './app.js';

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATABASE_PATH = path.resolve(process.env.DATABASE_PATH ?? './data/pipelines.db');

async function main() {
  const { app } = await buildApp({
    databasePath: DATABASE_PATH,
    corsOrigin: process.env.CORS_ORIGIN,
    apiKey: process.env.API_KEY,
    jenkinsEnv: {
      url: process.env.JENKINS_URL,
      username: process.env.JENKINS_USER,
      token: process.env.JENKINS_TOKEN,
    },
    seedStarter: true,
  });

  await app.listen({ port: PORT, host: HOST });
  console.log(`Jenkins Drag & Drop BaaS listening at http://${HOST}:${PORT}`);
  console.log(`Interactive API docs available at http://localhost:${PORT}/docs`);
}

main().catch((err) => {
  console.error('Failed to start BaaS server:', err);
  process.exit(1);
});

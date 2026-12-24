import http from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { pool, query } from './db.js';
import { attachCallGateway } from './realtime/callGateway.js';
import { markStaleCallsOnStartup } from './services/calls.js';
import { verifyMailer } from './mail.js';

const app = createApp();
const server = http.createServer(app);
const io = attachCallGateway(server);

async function start() {
  await query('SELECT 1');

  const staleCalls = await markStaleCallsOnStartup();
  if (staleCalls > 0) {
    console.log(`[cove] Closed ${staleCalls} call(s) left open by a previous server run.`);
  }

  if (config.brevoApiKey || config.smtp) {
    const mode = config.brevoApiKey ? 'Brevo API' : 'SMTP';
    verifyMailer()
      .then(() => console.log(`[cove] ${mode} connection verified.`))
      .catch((error) => console.warn(`[cove] ${mode} check failed (OTP emails may not send): ${error.message}`));
  } else if (config.devOtp) {
    console.log('[cove] SMTP is not configured — development OTP mode is on (codes are printed here and returned to the local UI).');
  }

  server.listen(config.port, () => {
    console.log(`[cove] Server listening on http://localhost:${config.port} (${config.env})`);
  });
}

start().catch((error) => {
  console.error('[cove] Failed to start:', error.message);
  process.exit(1);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[cove] ${signal} received — shutting down.`);

  const forceExit = setTimeout(() => process.exit(1), 8000);
  forceExit.unref();

  io.close(() => {
    pool
      .end()
      .then(() => process.exit(0))
      .catch(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

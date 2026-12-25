require('dotenv').config();
const app = require('./src/app');
const connectDB = require('./src/config/db');
const { startExpiryWorker } = require('./src/jobs/releaseExpiredReservations');

const PORT = process.env.PORT || 3000;

async function start() {
  await connectDB();
  startExpiryWorker();
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Startup failed:', err);
  process.exit(1);
});
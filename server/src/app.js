const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const env = require('./config/env');
const routes = require('./routes');
const { globalLimiter, notFound, errorHandler } = require('./middleware/common');

const app = express();
app.set('trust proxy', 1); // Render / Vercel proxies

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin(origin, cb) {
      // same-origin tools / curl send no Origin header
      if (!origin || env.CLIENT_URLS.includes(origin.replace(/\/$/, ''))) return cb(null, true);
      return cb(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Id'],
    exposedHeaders: ['Content-Disposition'],
    maxAge: 600,
  })
);
// Authentication uses a Bearer token in the Authorization header (not cookies), so CSRF does not apply.
app.use(express.json({ limit: '1mb' }));
app.use('/api', globalLimiter, routes);
app.get('/', (req, res) => res.json({ name: 'DSA Examination Platform API', status: 'ok' }));
app.use(notFound);
app.use(errorHandler);

module.exports = app;

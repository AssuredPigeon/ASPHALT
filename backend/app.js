'use strict';
require('dotenv').config();

const express = require('express');
const cors    = require('cors');

const authRoutes        = require('./routes/auth.routes');
const vehiculosRoutes   = require('./routes/vehiculos.routes');
const viajesRoutes      = require('./routes/viajes.routes');
const anomaliasRoutes   = require('./routes/anomalias.routes');
const usersRoutes       = require('./routes/users.routes');
const gamificacionRoutes = require('./routes/gamificacion.routes');
const callesRoutes      = require('./routes/calles.routes');
const alertasRoutes     = require('./routes/alertas.routes');

const app = express();

app.use(cors());
app.use(express.json());

app.use('/auth',               authRoutes);
app.use('/api/vehiculos',      vehiculosRoutes);
app.use('/api/viajes',         viajesRoutes);
app.use('/api/anomalias',      anomaliasRoutes);
app.use('/api/users',          usersRoutes);
app.use('/api/gamificacion',   gamificacionRoutes);
app.use('/api/calles',         callesRoutes);
app.use('/api/alertas',        alertasRoutes);

// ── Manejador global de errores (JSON malformado → 400) ──────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.status === 400 || err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Bad Request: JSON malformado' });
  }
  next(err);
});

module.exports = app;

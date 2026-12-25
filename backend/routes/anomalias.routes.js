const express = require("express");
const db = require("../db");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authMiddleware);

function parseFiniteNumber(value) {
    if (value === null || value === undefined || value === "" || typeof value === "boolean") {
        return null;
    }
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
}

function parseAnomalyCoordinates(latValue, lngValue, idTipoValue) {
    const latitud = parseFiniteNumber(latValue);
    const longitud = parseFiniteNumber(lngValue);
    const id_tipo = parseFiniteNumber(idTipoValue);

    if (
        latitud === null ||
        longitud === null ||
        id_tipo === null ||
        !Number.isInteger(id_tipo) ||
        id_tipo <= 0 ||
        latitud < -90 ||
        latitud > 90 ||
        longitud < -180 ||
        longitud > 180
    ) {
        return null;
    }

    return { latitud, longitud, id_tipo };
}

function getInitialConfidence(severidad) {
    if (severidad === "severo") return 60;
    if (severidad === "moderado") return 45;
    return 30;
}

async function countDistinctNonCreatorValidations(client, idAnomalia) {
    const result = await client.query(
        `SELECT COUNT(DISTINCT h.id_usuario) AS total
         FROM historial_anomalia h
         WHERE h.id_anomalia = $1
           AND h.accion = 'validacion'
           AND NOT EXISTS (
             SELECT 1 FROM historial_anomalia c
             WHERE c.id_anomalia = h.id_anomalia
               AND c.id_usuario = h.id_usuario
               AND c.accion = 'creacion'
           )`,
        [idAnomalia]
    );
    return parseInt(result.rows[0].total, 10) || 0;
}

async function validateExistingAnomaly(client, existente, idUsuario) {
    const priorParticipation = await client.query(
        `SELECT accion
         FROM historial_anomalia
         WHERE id_anomalia = $1
           AND id_usuario = $2
           AND accion IN ('creacion', 'validacion')
         LIMIT 1`,
        [existente.id_anomalia, idUsuario]
    );

    if (priorParticipation.rows.length > 0) {
        const accion = priorParticipation.rows[0].accion;
        return {
            updated: false,
            reason: accion === "creacion" ? "creator" : "already_validated",
            confianza: existente.confianza,
            estado: existente.estado,
            anomalia: existente,
        };
    }

    const baseConfianza = Number.isFinite(Number(existente.confianza))
        ? Math.max(0, Math.min(100, Number(existente.confianza)))
        : 0;
    const nuevaConfianza = Math.min(baseConfianza + 5, 100);

    await client.query(
        `UPDATE anomalias SET confianza = $1 WHERE id_anomalia = $2`,
        [nuevaConfianza, existente.id_anomalia]
    );

    await client.query(
        `INSERT INTO historial_anomalia (id_anomalia, accion, id_usuario)
         VALUES ($1, 'validacion', $2)`,
        [existente.id_anomalia, idUsuario]
    );

    const totalValidaciones = await countDistinctNonCreatorValidations(client, existente.id_anomalia);
    let nuevoEstado = existente.estado;

    if (totalValidaciones >= 3 && nuevoEstado === "reportado") {
        nuevoEstado = "confirmado";
        await client.query(
            `UPDATE anomalias SET estado = 'confirmado' WHERE id_anomalia = $1`,
            [existente.id_anomalia]
        );
    }

    return {
        updated: true,
        validaciones: totalValidaciones,
        confianza: nuevaConfianza,
        estado: nuevoEstado,
        anomalia: { ...existente, confianza: nuevaConfianza, estado: nuevoEstado },
    };
}

async function processDetectedAnomaly(client, { latitud, longitud, id_tipo, severidad, id_viaje, id_usuario }) {
    // Buscar anomalía activa en un radio de 10 metros y bloquearla si existe
    const duplicado = await client.query(
        `SELECT * FROM anomalias
         WHERE ST_DWithin(
           ST_SetSRID(ST_MakePoint(longitud, latitud), 4326)::geography,
           ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
           10
         )
         AND id_tipo = $3
         AND estado != 'resuelto'
         LIMIT 1
         FOR UPDATE`,
        [longitud, latitud, id_tipo]
    );

    if (duplicado.rows.length > 0) {
        const validationResult = await validateExistingAnomaly(client, duplicado.rows[0], id_usuario);
        return {
            outcome: validationResult.updated ? "validated" : "skipped",
            reason: validationResult.reason,
            anomalia: validationResult.anomalia,
        };
    }

    // No existe duplicado cercano -> identificar calle más cercana y crear anomalía
    let id_calle = 1;
    const calleResult = await client.query(
        `SELECT id_calle FROM calles
         WHERE geometria IS NOT NULL
         ORDER BY geometria <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)
         LIMIT 1`,
        [longitud, latitud]
    );

    if (calleResult.rows.length > 0) {
        id_calle = calleResult.rows[0].id_calle;
    }

    const confianzaInicial = getInitialConfidence(severidad);

    const result = await client.query(
        `INSERT INTO anomalias (id_tipo, id_calle, origen, confianza, estado, latitud, longitud)
         VALUES ($1, $2, 'sensor', $3, 'reportado', $4, $5)
         RETURNING *`,
        [id_tipo, id_calle, confianzaInicial, latitud, longitud]
    );

    const anomalia = result.rows[0];

    await client.query(
        `INSERT INTO historial_anomalia (id_anomalia, accion, id_usuario)
         VALUES ($1, 'creacion', $2)`,
        [anomalia.id_anomalia, id_usuario]
    );

    if (id_viaje) {
        await client.query(
            `UPDATE estadisticas_viaje
             SET baches_detectados = baches_detectados + 1
             WHERE id_viaje = $1`,
            [id_viaje]
        );
    }

    return {
        outcome: "created",
        anomalia,
    };
}

/* CREAR DETECCIÓN / ANOMALÍA */
router.post("/", async (req, res) => {
    const { latitud, longitud, id_tipo, severidad, id_viaje } = req.body || {};
    const id_usuario = req.user.id_usuario;

    const coords = parseAnomalyCoordinates(latitud, longitud, id_tipo);
    if (!coords) {
        return res.status(400).json({ message: "latitud, longitud e id_tipo válidos son obligatorios" });
    }

    let client;
    try {
        client = await db.connect();
        await client.query("BEGIN");

        const processed = await processDetectedAnomaly(client, {
            ...coords,
            severidad,
            id_viaje,
            id_usuario,
        });

        if (processed.outcome === "created") {
            await client.query(
                `INSERT INTO estadisticas_usuario (id_usuario, total_baches)
                 VALUES ($1, 1)
                 ON CONFLICT (id_usuario) DO UPDATE
                 SET total_baches = estadisticas_usuario.total_baches + 1`,
                [id_usuario]
            );

            await client.query("COMMIT");
            return res.status(201).json({
                message: "Anomalía creada",
                anomalia: processed.anomalia,
                nueva: true,
            });
        }

        await client.query("COMMIT");

        if (processed.outcome === "skipped") {
            const msg = processed.reason === "creator"
                ? "No puedes validar tu propio reporte"
                : "Ya validaste esta anomalía";
            return res.json({
                message: msg,
                anomalia: processed.anomalia,
                nueva: false,
            });
        }

        return res.json({
            message: "Anomalía existente validada",
            anomalia: processed.anomalia,
            nueva: false,
        });
    } catch (error) {
        if (client) {
            try {
                await client.query("ROLLBACK");
            } catch (_) {}
        }
        console.error(error);
        return res.status(500).json({ message: "Error al crear detección" });
    } finally {
        if (client) {
            client.release();
        }
    }
});

/* INSERCIÓN MASIVA (sincronización offline) — SCRUM-50 */
router.post("/bulk", async (req, res) => {
    const { detecciones, id_viaje } = req.body || {};
    const id_usuario = req.user.id_usuario;

    if (!detecciones || !Array.isArray(detecciones) || detecciones.length === 0) {
        return res.status(400).json({ message: "Se requiere array 'detecciones'" });
    }

    const resultados = { nuevas: 0, validadas: 0, omitidas: 0, errores: 0 };
    const t_inicio = Date.now();
    let client;

    try {
        client = await db.connect();
        await client.query("BEGIN");

        for (let i = 0; i < detecciones.length; i++) {
            const det = detecciones[i];
            const coords = det ? parseAnomalyCoordinates(det.latitud, det.longitud, det.id_tipo) : null;
            if (!coords) {
                resultados.errores++;
                continue;
            }

            try {
                await client.query("SAVEPOINT det_item");
                const processed = await processDetectedAnomaly(client, {
                    ...coords,
                    severidad: det.severidad,
                    id_viaje,
                    id_usuario,
                });
                await client.query("RELEASE SAVEPOINT det_item");

                if (processed.outcome === "created") {
                    resultados.nuevas++;
                } else if (processed.outcome === "validated") {
                    resultados.validadas++;
                } else {
                    resultados.omitidas++;
                }
            } catch (err) {
                try {
                    await client.query("ROLLBACK TO SAVEPOINT det_item");
                } catch (_) {}
                resultados.errores++;
            }
        }

        if (resultados.nuevas > 0) {
            await client.query(
                `INSERT INTO estadisticas_usuario (id_usuario, total_baches)
                 VALUES ($1, $2)
                 ON CONFLICT (id_usuario) DO UPDATE
                 SET total_baches = estadisticas_usuario.total_baches + $2`,
                [id_usuario, resultados.nuevas]
            );
        }

        await client.query("COMMIT");

        const t_fin = Date.now();
        return res.status(201).json({
            message: "Bulk insert completado",
            ...resultados,
            total_procesadas: detecciones.length,
            tiempo_ms: t_fin - t_inicio,
        });
    } catch (error) {
        if (client) {
            try {
                await client.query("ROLLBACK");
            } catch (_) {}
        }
        console.error(error);
        return res.status(500).json({ message: "Error en bulk insert" });
    } finally {
        if (client) {
            client.release();
        }
    }
});

/* OBTENER ANOMALÍAS EN VIEWPORT (para el mapa) */
router.get("/viewport", async (req, res) => {
    const { lat_min, lat_max, lng_min, lng_max } = req.query;

    const latMin = parseFiniteNumber(lat_min);
    const latMax = parseFiniteNumber(lat_max);
    const lngMin = parseFiniteNumber(lng_min);
    const lngMax = parseFiniteNumber(lng_max);

    if (latMin === null || latMax === null || lngMin === null || lngMax === null) {
        return res.status(400).json({ message: "Se requieren lat_min, lat_max, lng_min, lng_max" });
    }

    try {
        const result = await db.query(
            `SELECT a.*, ta.nombre as tipo_nombre,
        (SELECT COUNT(DISTINCT h.id_usuario)
         FROM historial_anomalia h
         WHERE h.id_anomalia = a.id_anomalia
           AND h.accion = 'validacion'
           AND NOT EXISTS (
             SELECT 1 FROM historial_anomalia c
             WHERE c.id_anomalia = h.id_anomalia
               AND c.id_usuario = h.id_usuario
               AND c.accion = 'creacion'
           )) as validaciones
       FROM anomalias a
       JOIN tipos_anomalia ta ON a.id_tipo = ta.id_tipo
       WHERE a.latitud BETWEEN $1 AND $2
       AND a.longitud BETWEEN $3 AND $4
       AND a.estado != 'resuelto'
       ORDER BY a.confianza DESC
       LIMIT 200`,
            [latMin, latMax, lngMin, lngMax]
        );

        res.json({ anomalias: result.rows });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error al obtener anomalías" });
    }
});

/* OBTENER ANOMALÍAS CERCANAS (para alertas) */
router.get("/nearby", async (req, res) => {
    const { lat, lng, radio } = req.query;

    const parsedLat = parseFiniteNumber(lat);
    const parsedLng = parseFiniteNumber(lng);

    if (
        parsedLat === null ||
        parsedLng === null ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        parsedLng < -180 ||
        parsedLng > 180
    ) {
        return res.status(400).json({ message: "Se requieren lat y lng válidos" });
    }

    const parsedRadio = parseFiniteNumber(radio);
    const radioMetros = parsedRadio !== null && parsedRadio > 0 ? Math.min(parsedRadio, 50000) : 200;

    try {
        const result = await db.query(
            `SELECT a.*, ta.nombre as tipo_nombre,
        ST_Distance(
          ST_SetSRID(ST_MakePoint(a.longitud, a.latitud), 4326)::geography,
          ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
        ) as distancia_metros
       FROM anomalias a
       JOIN tipos_anomalia ta ON a.id_tipo = ta.id_tipo
       WHERE ST_DWithin(
         ST_SetSRID(ST_MakePoint(a.longitud, a.latitud), 4326)::geography,
         ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
         $3
       )
       AND a.estado IN ('reportado', 'confirmado')
       ORDER BY distancia_metros ASC`,
            [parsedLng, parsedLat, radioMetros]
        );

        res.json({ anomalias: result.rows });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error al obtener anomalías cercanas" });
    }
});

/* DETALLE DE UNA ANOMALÍA */
router.get("/:id", async (req, res) => {
    const { id } = req.params;

    try {
        const result = await db.query(
            `SELECT a.*, ta.nombre as tipo_nombre, c.nombre as calle_nombre
       FROM anomalias a
       JOIN tipos_anomalia ta ON a.id_tipo = ta.id_tipo
       LEFT JOIN calles c ON a.id_calle = c.id_calle
       WHERE a.id_anomalia = $1`,
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ message: "Anomalía no encontrada" });
        }

        const historial = await db.query(
            `SELECT h.*, u.nombre as usuario_nombre
       FROM historial_anomalia h
       LEFT JOIN usuarios u ON h.id_usuario = u.id_usuario
       WHERE h.id_anomalia = $1
       ORDER BY h.fecha DESC`,
            [id]
        );

        res.json({
            anomalia: result.rows[0],
            historial: historial.rows,
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error al obtener anomalía" });
    }
});

/* VALIDAR ANOMALÍA (confirmar que sigue ahí) */
router.post("/:id/validate", async (req, res) => {
    const { id } = req.params;
    const id_usuario = req.user.id_usuario;

    let client;
    try {
        client = await db.connect();
        await client.query("BEGIN");

        const anomalia = await client.query(
            "SELECT * FROM anomalias WHERE id_anomalia = $1 FOR UPDATE",
            [id]
        );

        if (anomalia.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ message: "Anomalía no encontrada" });
        }

        const existente = anomalia.rows[0];
        if (existente.estado === "resuelto") {
            await client.query("ROLLBACK");
            return res.status(400).json({ message: "No se puede validar una anomalía ya resuelta" });
        }

        const validationResult = await validateExistingAnomaly(client, existente, id_usuario);

        if (!validationResult.updated) {
            await client.query("ROLLBACK");
            const msg = validationResult.reason === "creator"
                ? "No puedes validar tu propio reporte"
                : "Ya validaste esta anomalía";
            return res.status(400).json({ message: msg });
        }

        await client.query("COMMIT");

        return res.json({
            message: "Anomalía validada",
            confianza: validationResult.confianza,
            validaciones: validationResult.validaciones,
            estado: validationResult.estado,
        });
    } catch (error) {
        if (client) {
            try {
                await client.query("ROLLBACK");
            } catch (_) {}
        }
        console.error(error);
        return res.status(500).json({ message: "Error al validar anomalía" });
    } finally {
        if (client) {
            client.release();
        }
    }
});

/* MARCAR COMO RESUELTO */
router.post("/:id/resolve", async (req, res) => {
    const { id } = req.params;
    const id_usuario = req.user.id_usuario;

    try {
        const anomalia = await db.query(
            "SELECT * FROM anomalias WHERE id_anomalia = $1",
            [id]
        );

        if (anomalia.rows.length === 0) {
            return res.status(404).json({ message: "Anomalía no encontrada" });
        }

        await db.query(
            "UPDATE anomalias SET estado = 'resuelto' WHERE id_anomalia = $1",
            [id]
        );

        await db.query(
            `INSERT INTO historial_anomalia (id_anomalia, accion, id_usuario)
       VALUES ($1, 'resolucion', $2)`,
            [id, id_usuario]
        );

        res.json({ message: "Anomalía marcada como resuelta" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error al resolver anomalía" });
    }
});

/* REPORTE MANUAL (con descripción) */
router.post("/report", async (req, res) => {
    const { latitud, longitud, id_tipo } = req.body || {};
    const id_usuario = req.user.id_usuario;

    const coords = parseAnomalyCoordinates(latitud, longitud, id_tipo);
    if (!coords) {
        return res.status(400).json({ message: "latitud, longitud e id_tipo válidos son obligatorios" });
    }

    try {
        let id_calle = 1;
        const calleResult = await db.query(
            `SELECT id_calle FROM calles
       WHERE geometria IS NOT NULL
       ORDER BY geometria <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)
       LIMIT 1`,
            [coords.longitud, coords.latitud]
        );

        if (calleResult.rows.length > 0) {
            id_calle = calleResult.rows[0].id_calle;
        }

        const result = await db.query(
            `INSERT INTO anomalias (id_tipo, id_calle, origen, confianza, estado, latitud, longitud)
       VALUES ($1, $2, 'manual', 40, 'reportado', $3, $4)
       RETURNING *`,
            [coords.id_tipo, id_calle, coords.latitud, coords.longitud]
        );

        const anomalia = result.rows[0];

        await db.query(
            `INSERT INTO historial_anomalia (id_anomalia, accion, id_usuario)
       VALUES ($1, 'creacion', $2)`,
            [anomalia.id_anomalia, id_usuario]
        );

        res.status(201).json({ anomalia });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error al crear reporte" });
    }
});

module.exports = router;

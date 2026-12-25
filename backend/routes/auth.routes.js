const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");

const crypto = require("crypto");
const nodemailer = require("nodemailer");
const { OAuth2Client } = require("google-auth-library");
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const {
  generateAccessToken,
  generateRefreshToken,
  generatePasswordResetToken,
  verifyPasswordResetToken,
} = require("../utils/jwt");
const {
  authRateLimiter,
  recoveryRateLimiter,
} = require("../middleware/rateLimitMiddleware");

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value) {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

function isValidEmail(value) {
  return typeof value === "string" && EMAIL_REGEX.test(value);
}

function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8) {
    return "La contraseña debe tener al menos 8 caracteres";
  }
  if (!/[A-Za-z]/.test(password)) {
    return "La contraseña debe incluir al menos una letra";
  }
  if (!/[0-9]/.test(password)) {
    return "La contraseña debe incluir al menos un número";
  }
  if (/\s/.test(password)) {
    return "La contraseña no debe contener espacios";
  }
  return null;
}

/* REGISTER */
router.post("/register", authRateLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
    return res.status(400).json({ message: "Correo electrónico inválido" });
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    return res.status(400).json({ message: passwordError });
  }

  try {
    const exists = await db.query(
      "SELECT id_usuario FROM usuarios WHERE LOWER(email) = $1",
      [normalizedEmail],
    );

    if (exists.rows.length > 0) {
      return res.status(400).json({ message: "El correo ya existe" });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    await db.query(
      "INSERT INTO usuarios (email, password_hash, nombre) VALUES ($1, $2, $3)",
      [normalizedEmail, passwordHash, "Usuario"],
    );

    res.json({ message: "Usuario registrado correctamente" });
  } catch (error) {
    res.status(500).json({ message: "Error al registrar usuario" });
  }
});

/* LOGIN */
router.post("/login", authRateLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail || typeof password !== "string" || password.length === 0) {
    return res.status(400).json({ message: "Correo y contraseña requeridos" });
  }

  try {
    const result = await db.query(
      "SELECT * FROM usuarios WHERE LOWER(email) = $1",
      [normalizedEmail],
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ message: "Credenciales inválidas" });
    }

    const user = result.rows[0];

    // Si no tiene password (usuario Google/Facebook)
    if (!user.password_hash) {
      return res.status(400).json({
        message: "Esta cuenta fue creada con Google o Facebook",
      });
    }

    const valid = await bcrypt.compare(password, user.password_hash);

    if (!valid) {
      return res.status(401).json({ message: "Credenciales inválidas" });
    }

    // 🔥 Generar JWT
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken();

    const refreshExpires = new Date();
    refreshExpires.setDate(refreshExpires.getDate() + 30); // 30 días

    await db.query(
      `INSERT INTO refresh_tokens (id_usuario, token, expires_at)
      VALUES ($1, $2, $3)`,
      [user.id_usuario, refreshToken, refreshExpires],
    );

    res.json({
      accessToken,
      refreshToken,
      user: {
        id_usuario: user.id_usuario,
        email: user.email,
        nombre: user.nombre,
        nivel: user.nivel,
        puntos: user.puntos,
        fecha_registro: user.fecha_registro,
        avatar_url: user.avatar_url,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error al iniciar sesión" });
  }
});

/* GOOGLE LOGIN */
router.post("/google", authRateLimiter, async (req, res) => {
  const { id_token } = req.body || {};

  if (typeof id_token !== "string" || id_token.trim().length === 0) {
    return res.status(400).json({ message: "Token de Google requerido" });
  }

  try {
    // Verificar token con Google
    const ticket = await client.verifyIdToken({
      idToken: id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    const normalizedEmail = normalizeEmail(payload?.email);
    if (!normalizedEmail) {
      return res.status(401).json({ message: "Token de Google inválido" });
    }

    const email = normalizedEmail;
    const { name, sub } = payload;

    // sub = ID único que Google da al usuario
    const googleId = sub;

    // Buscar usuario por email
    let result = await db.query(
      "SELECT * FROM usuarios WHERE LOWER(email) = $1",
      [email],
    );

    let user;

    if (result.rows.length === 0) {
      // Crear usuario nuevo
      const newUser = await db.query(
        `INSERT INTO usuarios (email, nombre)
         VALUES ($1, $2)
         RETURNING *`,
        [email, name || "Usuario Google"],
      );

      user = newUser.rows[0];
    } else {
      user = result.rows[0];
    }

    // Verificar si ya existe provider Google para este usuario
    const providerCheck = await db.query(
      `SELECT * FROM usuarios_auth_providers
       WHERE provider = 'google'
       AND provider_user_id = $1`,
      [googleId],
    );

    if (providerCheck.rows.length === 0) {
      // Insertar provider
      await db.query(
        `INSERT INTO usuarios_auth_providers
         (id_usuario, provider, provider_user_id)
         VALUES ($1, 'google', $2)`,
        [user.id_usuario, googleId],
      );
    }

    // Generar JWT
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken();

    const refreshExpires = new Date();
    refreshExpires.setDate(refreshExpires.getDate() + 30); // 30 días

    await db.query(
      `INSERT INTO refresh_tokens (id_usuario, token, expires_at)
      VALUES ($1, $2, $3)`,
      [user.id_usuario, refreshToken, refreshExpires],
    );

    res.json({
      accessToken,
      refreshToken,
      user: {
        id_usuario: user.id_usuario,
        email: user.email,
        nombre: user.nombre,
        nivel: user.nivel,
        puntos: user.puntos,
        fecha_registro: user.fecha_registro,
        avatar_url: user.avatar_url,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(401).json({ message: "Token de Google inválido" });
  }
});

router.post("/forgot-password", recoveryRateLimiter, async (req, res) => {
  const { email } = req.body || {};
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
    return res.status(400).json({ message: "Correo electrónico inválido" });
  }

  try {
    // Verificar si el correo existe
    const result = await db.query(
      "SELECT id_usuario FROM usuarios WHERE LOWER(email) = $1",
      [normalizedEmail],
    );

    if (result.rows.length === 0) {
      // Correo no registrado
      return res.status(404).json({ message: "Correo no registrado" });
    }

    const user = result.rows[0];

    // Generar código criptográficamente seguro de 6 dígitos
    const code = crypto.randomInt(100000, 1000000).toString();
    const expires = new Date(Date.now() + 15 * 60 * 1000); // 15 minutos

    // Invalidar solicitudes previas e insertar el nuevo código atómicamente
    const clientDb = await db.connect();
    try {
      await clientDb.query("BEGIN");
      await clientDb.query(
        "UPDATE password_resets SET used = TRUE WHERE id_usuario = $1 AND used = FALSE",
        [user.id_usuario],
      );
      await clientDb.query(
        `INSERT INTO password_resets (id_usuario, code, expires_at)
         VALUES ($1, $2, $3)`,
        [user.id_usuario, code, expires],
      );
      await clientDb.query("COMMIT");
    } catch (txError) {
      try {
        await clientDb.query("ROLLBACK");
      } catch (_) {}
      throw txError;
    } finally {
      clientDb.release();
    }

    // Enviar código por correo fuera de la transacción de base de datos
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });

    await transporter.sendMail({
      to: normalizedEmail,
      subject: "Código de verificación - Asphalt",
      html: `<p>Tu código de verificación es: <b>${code}</b></p>
             <p>Expira en 15 minutos.</p>`,
    });

    // Respuesta
    res.json({ message: "Código enviado correctamente" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error al procesar solicitud." });
  }
});

router.post("/verify-code", recoveryRateLimiter, async (req, res) => {
  const { email, code } = req.body || {};
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail || !isValidEmail(normalizedEmail) || typeof code !== "string" || code.trim().length === 0) {
    return res.status(400).json({ message: "Correo y código requeridos" });
  }

  let clientDb;
  try {
    const userResult = await db.query(
      "SELECT id_usuario FROM usuarios WHERE LOWER(email) = $1",
      [normalizedEmail],
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ message: "Usuario no encontrado" });
    }

    const user = userResult.rows[0];

    clientDb = await db.connect();
    await clientDb.query("BEGIN");

    const resetJti = crypto.randomUUID();

    const result = await clientDb.query(
      `WITH target AS (
         SELECT ctid, expires_at
         FROM password_resets
         WHERE id_usuario = $1
           AND code = $2
           AND used = FALSE
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE
       )
       UPDATE password_resets pr
       SET reset_jti = CASE
             WHEN target.expires_at > NOW() THEN $3
             ELSE pr.reset_jti
           END,
           reset_token_expires_at = CASE
             WHEN target.expires_at > NOW() THEN LEAST(target.expires_at, NOW() + ($4 * INTERVAL '1 second'))
             ELSE pr.reset_token_expires_at
           END
       FROM target
       WHERE pr.ctid = target.ctid
       RETURNING
         (target.expires_at > NOW()) AS valid_otp,
         EXTRACT(EPOCH FROM (target.expires_at - NOW())) AS remaining_seconds,
         target.expires_at AS otp_expires_at`,
      [user.id_usuario, code.trim(), resetJti, 600],
    );

    if (result.rows.length === 0) {
      await clientDb.query("ROLLBACK");
      return res.status(400).json({ message: "Código inválido" });
    }

    const bound = result.rows[0];
    const fallbackRemaining = Math.floor(
      (new Date(bound.otp_expires_at).getTime() - Date.now()) / 1000,
    );
    const rawRemaining =
      typeof bound.remaining_seconds === "number" || typeof bound.remaining_seconds === "string"
        ? Math.floor(Number(bound.remaining_seconds))
        : fallbackRemaining;
    const isValidOtp =
      bound.valid_otp !== false &&
      Number.isFinite(rawRemaining) &&
      rawRemaining > 0;

    if (!isValidOtp) {
      await clientDb.query("ROLLBACK");
      return res.status(400).json({ message: "Código expirado" });
    }

    const ttlSeconds = Math.min(600, rawRemaining);
    const resetToken = generatePasswordResetToken(user.id_usuario, {
      jti: resetJti,
      expiresInSeconds: ttlSeconds,
    });

    await clientDb.query("COMMIT");
    res.json({ message: "Código válido", resetToken });
  } catch (error) {
    if (clientDb) {
      try {
        await clientDb.query("ROLLBACK");
      } catch (_) {}
    }
    console.error(error);
    res.status(500).json({ message: "Error al verificar código" });
  } finally {
    if (clientDb) {
      clientDb.release();
    }
  }
});

router.post("/reset-password", recoveryRateLimiter, async (req, res) => {
  const { resetToken, password, email } = req.body || {};

  if (typeof resetToken !== "string" || resetToken.trim().length === 0) {
    return res.status(401).json({ message: "Autorización de recuperación requerida" });
  }

  let decoded;
  try {
    decoded = verifyPasswordResetToken(resetToken.trim());
  } catch (err) {
    return res.status(401).json({ message: "Autorización de recuperación inválida o expirada" });
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    return res.status(400).json({ message: passwordError });
  }

  const userId = /^\d+$/.test(String(decoded.sub))
    ? Number(decoded.sub)
    : decoded.sub;

  let clientDb;
  try {
    clientDb = await db.connect();
    await clientDb.query("BEGIN");

    const consumeResult = await clientDb.query(
      `UPDATE password_resets
       SET used = TRUE
       WHERE id_usuario = $1
         AND reset_jti = $2
         AND used = FALSE
         AND expires_at > NOW()
         AND reset_token_expires_at > NOW()
       RETURNING id_usuario`,
      [userId, decoded.jti],
    );

    if (consumeResult.rows.length === 0) {
      await clientDb.query("ROLLBACK");
      return res.status(401).json({
        message: "Autorización de recuperación expirada, utilizada o inválida",
      });
    }

    const userResult = await clientDb.query(
      "SELECT id_usuario, email FROM usuarios WHERE id_usuario = $1",
      [userId],
    );

    if (userResult.rows.length === 0) {
      await clientDb.query("ROLLBACK");
      return res.status(404).json({ message: "Usuario no encontrado" });
    }

    if (typeof email === "string" && email.trim().length > 0) {
      if (normalizeEmail(email) !== normalizeEmail(userResult.rows[0].email)) {
        await clientDb.query("ROLLBACK");
        return res.status(403).json({
          message: "La autorización no corresponde al usuario especificado",
        });
      }
    }

    // Hashear nueva contraseña
    const passwordHash = await bcrypt.hash(password, 10);

    // Actualizar contraseña
    await clientDb.query(
      "UPDATE usuarios SET password_hash = $1 WHERE id_usuario = $2",
      [passwordHash, userId],
    );

    // Revocar refresh tokens activos del usuario tras cambio de contraseña
    await clientDb.query(
      "UPDATE refresh_tokens SET revoked = TRUE WHERE id_usuario = $1 AND revoked = FALSE",
      [userId],
    );

    await clientDb.query("COMMIT");
    res.json({ message: "Contraseña actualizada correctamente" });
  } catch (error) {
    if (clientDb) {
      try {
        await clientDb.query("ROLLBACK");
      } catch (_) {}
    }
    console.error(error);
    res.status(500).json({ message: "Error al actualizar contraseña" });
  } finally {
    if (clientDb) {
      clientDb.release();
    }
  }
});

/* REFRESH TOKEN */
router.post("/refresh", authRateLimiter, async (req, res) => {
  const { refreshToken } = req.body || {};

  if (typeof refreshToken !== "string" || refreshToken.trim().length === 0) {
    return res.status(401).json({ message: "Refresh token requerido" });
  }

  let clientDb;
  try {
    clientDb = await db.connect();
    await clientDb.query("BEGIN");

    const rotated = await clientDb.query(
      `UPDATE refresh_tokens
       SET revoked = TRUE
       WHERE token = $1
         AND revoked = FALSE
         AND expires_at > NOW()
       RETURNING id_usuario`,
      [refreshToken],
    );

    if (rotated.rows.length === 0) {
      await clientDb.query("ROLLBACK");
      return res.status(403).json({ message: "Refresh token inválido o expirado" });
    }

    // Obtener usuario
    const userResult = await clientDb.query(
      "SELECT id_usuario, email, nombre, nivel, puntos, fecha_registro, avatar_url FROM usuarios WHERE id_usuario = $1",
      [rotated.rows[0].id_usuario],
    );

    if (userResult.rows.length === 0) {
      await clientDb.query("ROLLBACK");
      return res.status(403).json({ message: "Refresh token inválido" });
    }

    const user = userResult.rows[0];

    // Generar nuevos access y refresh tokens (rotación atómica)
    const accessToken = generateAccessToken(user);
    const newRefreshToken = generateRefreshToken();

    const refreshExpires = new Date();
    refreshExpires.setDate(refreshExpires.getDate() + 30);

    await clientDb.query(
      `INSERT INTO refresh_tokens (id_usuario, token, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id_usuario, newRefreshToken, refreshExpires],
    );

    await clientDb.query("COMMIT");
    res.json({ accessToken, refreshToken: newRefreshToken });
  } catch (error) {
    if (clientDb) {
      try {
        await clientDb.query("ROLLBACK");
      } catch (_) {}
    }
    console.error(error);
    res.status(500).json({ message: "Error al refrescar token" });
  } finally {
    if (clientDb) {
      clientDb.release();
    }
  }
});

/* LOGOUT */
router.post("/logout", async (req, res) => {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    return res.status(400).json({ message: "Refresh token requerido" });
  }

  try {
    await db.query(
      `UPDATE refresh_tokens
       SET revoked = TRUE
       WHERE token = $1`,
      [refreshToken],
    );

    res.json({ message: "Logout exitoso" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error al cerrar sesión" });
  }
});

/* ME - Obtener usuario autenticado */
const authMiddleware = require("../middleware/authMiddleware");

router.get("/me", authMiddleware, async (req, res) => {
  try {
    const result = await db.query(
      "SELECT id_usuario, email, nombre, nivel, puntos, fecha_registro, avatar_url FROM usuarios WHERE id_usuario = $1",
      [req.user.id_usuario]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Usuario no encontrado" });
    }

    res.json({ user: result.rows[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error al obtener usuario" });
  }
});

module.exports = router;

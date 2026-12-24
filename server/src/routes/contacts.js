import { Router } from 'express';
import { query } from '../db.js';
import { AppError } from '../lib/errors.js';
import { serializeContact } from '../lib/serialize.js';
import { parseEmail, parseName } from '../lib/validation.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT c.id, c.email, c.name, c.created_at, u.id AS user_id
       FROM contacts c
       LEFT JOIN users u ON u.email = c.email
       WHERE c.owner_id = ?
       ORDER BY COALESCE(NULLIF(c.name, ''), c.email) ASC, c.email ASC`,
      [req.user.id],
    );
    res.json({ contacts: rows.map(serializeContact) });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const email = parseEmail(req.body?.email);
    let name = parseName(req.body?.name);
    if (email === req.user.email) {
      throw new AppError("That's your own email address.", 'SELF_CONTACT', 400);
    }

    if (!name) {
      const [existingUser] = await query('SELECT name FROM users WHERE email = ? LIMIT 1', [email]);
      name = existingUser?.name || null;
    }

    await query(
      `INSERT INTO contacts (owner_id, email, name, created_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(3))
       ON DUPLICATE KEY UPDATE name = COALESCE(VALUES(name), name), id = LAST_INSERT_ID(id)`,
      [req.user.id, email, name],
    );

    const [row] = await query(
      `SELECT c.id, c.email, c.name, c.created_at, u.id AS user_id
       FROM contacts c
       LEFT JOIN users u ON u.email = c.email
       WHERE c.owner_id = ? AND c.email = ?
       LIMIT 1`,
      [req.user.id, email],
    );
    res.status(201).json({ contact: serializeContact(row) });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new AppError('That contact could not be found.', 'CONTACT_NOT_FOUND', 404);
    }
    const result = await query('DELETE FROM contacts WHERE id = ? AND owner_id = ?', [id, req.user.id]);
    if (result.affectedRows !== 1) {
      throw new AppError('That contact could not be found.', 'CONTACT_NOT_FOUND', 404);
    }
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export default router;

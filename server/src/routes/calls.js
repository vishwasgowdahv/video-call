import { Router } from 'express';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { parsePositiveInt } from '../lib/validation.js';
import { listCallsForUser } from '../services/calls.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const limit = parsePositiveInt(req.query.limit, config.calls.historyLimit, 100);
    const calls = await listCallsForUser(req.user.id, limit);
    res.json({ calls });
  } catch (error) {
    next(error);
  }
});

export default router;

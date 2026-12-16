import { Router, Response } from 'express';
import { purchaseService } from '../services/purchaseService.js';
import { requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';

export const purchaseRouter = Router();

// All purchase operations require authentication
purchaseRouter.use(requireAuth);

// POST /api/purchases
// NOTE: We NEVER read or trust price from the request body.
// Real content price is always fetched from the database atomically.
purchaseRouter.post('/', async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const { contentId } = req.body;
    if (!contentId) {
      res.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'contentId is required.' },
      });
      return;
    }

    const result = await purchaseService.purchaseContent(req.user!.id, contentId);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/purchases/check/:contentId
purchaseRouter.get('/check/:contentId', async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    const owned = await purchaseService.checkOwnership(req.user!.id, req.params.contentId as string);
    res.json({ contentId: req.params.contentId, isOwned: owned });
  } catch (err) {
    next(err);
  }
});

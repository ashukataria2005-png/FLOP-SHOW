import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { contentRequestsService } from '../services/contentRequestsService.js';

export const contentRequestsRouter = Router();

// User: Submit a new Movie or Web Series request
contentRequestsRouter.post('/', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const body = req.body || {};
    const requestRecord = await contentRequestsService.createRequest(req.user!.id, {
      title: body.title,
      type: body.type,
      language: body.language,
      yearOrNote: body.yearOrNote ?? body.year_or_note,
    });
    res.status(201).json({
      success: true,
      message: 'Request submitted! 1 hour ke andar movie/series add ho sakti hai.',
      request: requestRecord,
    });
  } catch (err) {
    next(err);
  }
});

// User: View my submitted requests
contentRequestsRouter.get('/mine', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const requests = await contentRequestsService.listUserRequests(req.user!.id);
    res.json({ success: true, requests });
  } catch (err) {
    next(err);
  }
});

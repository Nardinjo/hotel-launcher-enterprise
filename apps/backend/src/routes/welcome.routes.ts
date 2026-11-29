import { Router } from 'express';
import { welcomeController } from '../controllers/welcome.controller.js';
import { requirePermission } from '../middleware/auth.js';

// Helpers for editing a hotel's welcome screen; the settings themselves live under /hotels/:hotelId/welcome.
export const welcomeRouter = Router();
welcomeRouter.get('/weather', requirePermission('hotels.read'), welcomeController.weather);
welcomeRouter.get('/geocode', requirePermission('hotels.update'), welcomeController.geocode);

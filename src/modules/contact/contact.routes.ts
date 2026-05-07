import { Router } from 'express';
import * as contactController from './contact.controller';
import { authenticate } from '../../middleware/auth.middleware';

const router = Router();

router.use(authenticate);

// favorites must be before /:id
router.get('/favorites', contactController.getFavorites);

router.get('/', contactController.listContacts);
router.post('/', contactController.createContact);
router.get('/:id', contactController.getContact);
router.patch('/:id', contactController.updateContact);
router.delete('/:id', contactController.deleteContact);
router.patch('/:id/favorite', contactController.toggleFavorite);

export { router as contactRoutes };

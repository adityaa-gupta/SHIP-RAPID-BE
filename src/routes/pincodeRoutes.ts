import { Router } from 'express';
import { lookupPincode, listStates } from '../controllers/pincodeController';

const router = Router();
router.get('/states', listStates);
router.get('/:pincode', lookupPincode);
export default router;

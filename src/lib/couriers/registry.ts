import { IDeliveryPartner } from '../../models/deliveryPartnerModel';
import { CourierAdapter } from './CourierAdapter';
import { BoxdAdapter } from './boxd/BoxdAdapter';
import { XpressBeesAdapter } from './xpressbees/XpressBeesAdapter';
import { AppError } from '../AppError';

// Resolve a CourierAdapter instance from a DeliveryPartner record (by `code`).
// Add future partners here. Credentials/baseUrl are read from the record.
export function getAdapter(partner: IDeliveryPartner): CourierAdapter {
  switch (partner.code) {
    case 'boxd':
      return new BoxdAdapter(partner);
    case 'xpressbees':
      return new XpressBeesAdapter(partner);
    default:
      throw new AppError('PARTNER_API_FAILED', `No adapter registered for partner code '${partner.code}'`, 500);
  }
}

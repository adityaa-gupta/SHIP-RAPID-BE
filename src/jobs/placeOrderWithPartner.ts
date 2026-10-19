import dispatchService from '../services/dispatchService';

// BullMQ processor: dispatch one order to its assigned courier partner.
export async function processDispatchJob(data: { orderId: string }): Promise<void> {
  await dispatchService.processDispatch(data.orderId);
}

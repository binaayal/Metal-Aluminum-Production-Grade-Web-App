// Orders module — public barrel export
export {
  listCustomers,
  getCustomer,
  createCustomer,
  listOrders,
  getOrder,
  createOrder,
  updateOrderStatus,
  updateOrderPricing,
  recordDelivery,
  listQuotes,
  getQuote,
  createQuote,
  updateQuote,
  sendQuote,
  rejectQuote,
  acceptQuote,
  getOrderForJob,
} from './service.js';

export type { CustomerResponse, OrderResponse, OrderLineItemResponse } from './types.js';

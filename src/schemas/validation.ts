import { z } from 'zod';

// Messages are i18n keys (src/i18n/en/validation.ts); forms show them with tMaybe()

export const LoginSchema = z.object({
  email: z.string().email('validation.email'),
  password: z.string().min(1, 'validation.passwordRequired')
});

export type LoginInput = z.infer<typeof LoginSchema>;

export const CreateJobSchema = z.object({
  description: z.string().min(3, 'validation.descriptionMin'),
  targetQuantity: z.number({ error: 'validation.targetQuantityRequired' }).int().positive('validation.targetQuantityPositive'),
  orderId: z.string().nullable().optional(),
  finishedGoodId: z.string().nullable().optional(),
  targetCompletionDate: z.string().min(1, 'validation.targetDateRequired')
});

export type CreateJobInput = z.infer<typeof CreateJobSchema>;

export const UpdateJobSchema = z.object({
  status: z.enum(['Pending', 'In Progress', 'On Hold', 'Completed', 'Cancelled']).optional(),
  description: z.string().min(3).optional(),
  targetCompletionDate: z.string().optional(),
  version: z.number().int()
});

export type UpdateJobInput = z.infer<typeof UpdateJobSchema>;

export const MaterialConsumptionSchema = z.object({
  itemId: z.string().min(1, 'validation.selectMaterial'),
  quantity: z.number({ error: 'validation.quantityRequired' }).positive('validation.quantityPositive')
});

export const LogProductionRunSchema = z.object({
  quantityProduced: z.number({ error: 'validation.quantityProducedRequired' }).int().nonnegative('validation.quantityProducedNegative'),
  quantityRejected: z.number().int().nonnegative().optional(),
  materialsConsumed: z.array(MaterialConsumptionSchema)
});

export type LogProductionRunInput = z.infer<typeof LogProductionRunSchema>;

export const CreateInventoryItemSchema = z.object({
  name: z.string().min(2, 'validation.itemNameMin'),
  itemType: z.enum(['raw_material', 'finished_good']),
  unitOfMeasure: z.string().min(1, 'validation.unitRequired'),
  lowStockThreshold: z.number({ error: 'validation.thresholdRequired' }).nonnegative('validation.thresholdNegative')
});

export type CreateInventoryItemInput = z.infer<typeof CreateInventoryItemSchema>;

export const RecordMovementSchema = z.object({
  itemId: z.string().min(1, 'validation.selectItem'),
  movementType: z.enum(['receipt', 'consumption', 'adjustment', 'shipment']),
  quantity: z.number({ error: 'validation.quantityRequired' }).refine((val) => val !== 0, {
    message: 'validation.quantityNotZero'
  }),
  notes: z.string().optional()
}).superRefine((data, ctx) => {
  if (data.movementType === 'receipt' && data.quantity <= 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'validation.receiptPositive',
      path: ['quantity']
    });
  } else if ((data.movementType === 'consumption' || data.movementType === 'shipment') && data.quantity >= 0) {
    ctx.addIssue({
      code: 'custom',
      message: data.movementType === 'consumption' ? 'validation.consumptionNegative' : 'validation.shipmentNegative',
      path: ['quantity']
    });
  }
});

export type RecordMovementInput = z.infer<typeof RecordMovementSchema>;

export const OrderLineItemSchema = z.object({
  finishedGoodId: z.string().min(1, 'validation.selectFinishedGood'),
  quantity: z.number({ error: 'validation.quantityRequired' }).int().positive('validation.quantityPositive'),
  unitPrice: z.number().int().nonnegative().optional(), // santim, excluding VAT
  specNotes: z.string().optional()
});

export const CreateOrderSchema = z.object({
  customerId: z.string().min(1, 'validation.selectCustomer'),
  lineItems: z.array(OrderLineItemSchema).min(1, 'validation.lineItemRequired'),
  requestedDeliveryDate: z.string().min(1, 'validation.deliveryDateRequired'),
  price: z.number().int().positive().optional(), // Phase 1 single total (legacy)
  vatRateBp: z.number().int().min(0).max(10000).optional(),
  depositPercent: z.number().int().min(0).max(100).optional(),
  source: z.enum(['tiktok', 'telegram', 'facebook', 'instagram', 'phone', 'walk_in', 'referral', 'other']).optional()
});

export type CreateOrderInput = z.infer<typeof CreateOrderSchema>;

export const UpdateOrderSchema = z.object({
  status: z.enum(['Received', 'In Production', 'Ready for Delivery', 'Fulfilled', 'Cancelled']).optional(),
  price: z.number().int().positive().nullable().optional(),
  source: z.enum(['tiktok', 'telegram', 'facebook', 'instagram', 'phone', 'walk_in', 'referral', 'other']).nullable().optional(),
  version: z.number().int()
});

export type UpdateOrderInput = z.infer<typeof UpdateOrderSchema>;

export const CreateCustomerSchema = z.object({
  name: z.string().min(2, 'validation.customerNameRequired'),
  contactInfo: z.string().min(3, 'validation.contactRequired')
});

export type CreateCustomerInput = z.infer<typeof CreateCustomerSchema>;

export const CreateUserSchema = z.object({
  name: z.string().min(2, 'validation.nameRequired'),
  email: z.string().email('validation.email'),
  password: z.string().min(12, 'validation.passwordMin'),
  role: z.enum(['owner', 'finance', 'staff', 'viewer'])
});

export type CreateUserInput = z.infer<typeof CreateUserSchema>;

export const UpdateUserSchema = z.object({
  name: z.string().min(2).optional(),
  role: z.enum(['owner', 'finance', 'staff', 'viewer']).optional(),
  active: z.boolean().optional(),
  isPartner: z.boolean().optional()
});

export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;

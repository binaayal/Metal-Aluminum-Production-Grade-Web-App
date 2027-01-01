import { t, type MessageKey } from '../i18n/index.js';

/**
 * Application error classes matching the standard error envelope:
 * { error: { code: string, message: string, fields?: Record<string, string> } }
 */

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly fields?: Record<string, string>;

  constructor(code: string, message: string, statusCode: number, fields?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.fields = fields;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.fields && { fields: this.fields }),
      },
    };
  }
}

export class ValidationError extends AppError {
  constructor(message: string, fields?: Record<string, string>) {
    super('VALIDATION_ERROR', message, 400, fields);
    this.name = 'ValidationError';
  }
}

// What can be not found, and the name shown for it
const RESOURCES = {
  Record: 'resource.record',
  'Month in that year': 'resource.monthInYear',
  User: 'resource.user',
  InventoryItem: 'resource.inventoryItem',
  Item: 'resource.item',
  Reservation: 'resource.reservation',
  'Active reservation': 'resource.activeReservation',
  Account: 'resource.account',
  Entry: 'resource.entry',
  Claim: 'resource.claim',
  Receipt: 'resource.receipt',
  Category: 'resource.category',
  Subcategory: 'resource.subcategory',
  Supplier: 'resource.supplier',
  Bill: 'resource.bill',
  'Recurring bill': 'resource.recurringBill',
  Job: 'resource.job',
  Recipe: 'resource.recipe',
  'Purchase order': 'resource.purchaseOrder',
  Quote: 'resource.quote',
  Order: 'resource.order',
  Customer: 'resource.customer',
  Worker: 'resource.worker',
  'Payroll record': 'resource.payrollRecord',
} as const satisfies Record<string, MessageKey>;
export type Resource = keyof typeof RESOURCES;

export class NotFoundError extends AppError {
  constructor(resource: Resource, id?: string) {
    const name = t(RESOURCES[resource]);
    super('NOT_FOUND', id ? t('error.notFoundWithId', { resource: name, id }) : t('error.notFound', { resource: name }), 404);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends AppError {
  constructor(message = t('error.conflict')) {
    super('CONFLICT', message, 409);
    this.name = 'ConflictError';
  }
}

export class ForbiddenError extends AppError {
  constructor(message = t('error.forbidden')) {
    super('FORBIDDEN', message, 403);
    this.name = 'ForbiddenError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = t('error.unauthorized')) {
    super('UNAUTHORIZED', message, 401);
    this.name = 'UnauthorizedError';
  }
}

// Labels for values that come from the server (statuses, roles, types), in the current language
import { en } from './en';
import { labelMap, t, type MessageKey } from '.';
import type { ItemType, MovementType, Role } from '../types/domain';

/** A status value as shown to people: "In Progress", "partially_received" → translated; unknown values as is. */
export function statusLabel(status: string): string {
  const key = `status.${status.toLowerCase().replace(/\s+/g, '_')}`;
  return key in en ? t(key as MessageKey) : status;
}

/** A reason the server gives when it closes a reservation, in the current language; one a person typed, as typed. */
const RESERVATION_REASONS: Record<string, MessageKey> = {
  Used: 'inventory.reservations.reason.used',
  Delivered: 'inventory.reservations.reason.delivered',
  'Order cancelled': 'inventory.reservations.reason.orderCancelled',
  'Job completed': 'inventory.reservations.reason.jobCompleted',
  'Job cancelled': 'inventory.reservations.reason.jobCancelled',
};
export const reservationReason = (reason: string): string => (Object.prototype.hasOwnProperty.call(RESERVATION_REASONS, reason) ? t(RESERVATION_REASONS[reason]) : reason);

export const ORDER_SOURCE_NAMES = labelMap({
  tiktok: 'orderSource.tiktok',
  telegram: 'orderSource.telegram',
  facebook: 'orderSource.facebook',
  instagram: 'orderSource.instagram',
  phone: 'orderSource.phone',
  walk_in: 'orderSource.walk_in',
  referral: 'orderSource.referral',
  other: 'orderSource.other',
});

export const ROLE_NAMES = labelMap<Role>({ owner: 'role.owner', finance: 'role.finance', staff: 'role.staff', viewer: 'role.viewer' });
export const ROLE_BADGES = labelMap<Role>({ owner: 'role.badge.owner', finance: 'role.badge.finance', staff: 'role.badge.staff', viewer: 'role.badge.viewer' });
export const ITEM_TYPE_LABELS = labelMap<ItemType>({ raw_material: 'itemType.raw_material', finished_good: 'itemType.finished_good' });
export const MOVEMENT_LABELS = labelMap<MovementType>({ receipt: 'movement.receipt', consumption: 'movement.consumption', adjustment: 'movement.adjustment', shipment: 'movement.shipment' });

export const PAYMENT_METHOD_NAMES = labelMap({ cash: 'payMethod.cash', bank_transfer: 'payMethod.bank_transfer', mobile_money: 'payMethod.mobile_money', cheque: 'payMethod.cheque', other: 'payMethod.other' });
export const ACCOUNT_TYPE_NAMES = labelMap({ cash: 'accountType.cash', bank: 'accountType.bank', mobile_money: 'accountType.mobile_money' });
export const PURPOSE_NAMES = labelMap({ deposit: 'purpose.deposit', balance: 'purpose.balance', other: 'purpose.other' });

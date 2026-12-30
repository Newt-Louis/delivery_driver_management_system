import {
  ACTOR_TYPE_LABEL,
  AUDIT_ACTION_ENTITY_LABEL,
  AUDIT_ACTION_LABEL,
  AUDIT_ACTION_VERB_LABEL,
  AUDIT_TARGET_LABEL,
  EVENT_LABEL,
} from './constants';
import type { DeliveryHistoryEventItem } from './types';

export function formatDateTime(iso: string | null | undefined, timeStyle: 'short' | 'medium' = 'short') {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle });
}

export function formatEventText(event: DeliveryHistoryEventItem): string {
  const base = EVENT_LABEL[event.eventType]?.label ?? 'Sự kiện khác';
  const slot = event.slotName ? ` → ${event.slotName}` : '';
  const actor = event.actorLabel ? ` (${event.actorLabel})` : '';
  const reason = event.reason ? `: ${event.reason}` : '';
  return `${base}${slot}${actor}${reason}`;
}

/** Nhãn tiếng Việt cho mã hành động audit; không bao giờ trả lại mã thô. */
export function auditActionLabel(action: string | null | undefined): string {
  if (!action) return '—';
  const known = AUDIT_ACTION_LABEL[action];
  if (known) return known;
  const separator = action.lastIndexOf('.');
  const entity = AUDIT_ACTION_ENTITY_LABEL[action.slice(0, separator)];
  const verb = AUDIT_ACTION_VERB_LABEL[action.slice(separator + 1)];
  if (separator > 0 && entity && verb) return `${verb} ${entity}`;
  return 'Thao tác khác';
}

/** Nhãn tiếng Việt cho loại đối tượng audit; không bao giờ trả lại mã thô. */
export function auditTargetLabel(targetType: string | null | undefined): string {
  if (!targetType) return '—';
  return AUDIT_TARGET_LABEL[targetType] ?? 'Đối tượng khác';
}

export function actorTypeLabel(actorType: string | null | undefined): string {
  if (!actorType) return '—';
  return ACTOR_TYPE_LABEL[actorType] ?? 'Khác';
}

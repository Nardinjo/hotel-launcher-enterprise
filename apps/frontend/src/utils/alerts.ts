import { ALERT_RULE_META, ALERT_RULE_TYPES, type AlertRuleType } from '@hle/shared';

const isRuleType = (t: string): t is AlertRuleType => (ALERT_RULE_TYPES as readonly string[]).includes(t);

/** A readable name for an alert type: the rule's label, or the type spelled out. */
export function alertTypeLabel(type: string): string {
  if (isRuleType(type)) return ALERT_RULE_META[type].label;
  const words = type.replace(/^device_/, '').replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Minutes as "45 min", "3 h 10 min" or "2 d 4 h". */
export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return '—';
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  if (h < 48) return minutes % 60 ? `${h} h ${Math.round(minutes % 60)} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

import { ALERT_RULE_DEFAULTS, ALERT_RULE_TYPES, type AlertRule, type AlertRuleSet, type AlertRuleType, type AlertSeverity } from '@hle/shared';
import { MonitoringRepository, type AlertRuleRow } from '../repositories/monitoring.repository.js';
import { nowIso } from '../utils/time.js';

const CACHE_MS = 15_000;

const toRule = (r: AlertRuleRow): AlertRule => ({ enabled: Boolean(r.enabled), severity: r.severity as AlertSeverity, threshold: Number(r.threshold) });
const isRuleType = (t: string): t is AlertRuleType => (ALERT_RULE_TYPES as readonly string[]).includes(t);

export interface StoredRules {
  defaults: AlertRuleSet;
  overrides: Map<string, Partial<AlertRuleSet>>;
}

/**
 * Alert rules and maintenance windows as the evaluators need them: read often (every heartbeat),
 * changed rarely, so they are cached briefly and dropped on every change.
 */
class AlertRuleCache {
  private rules: { at: number; value: Promise<StoredRules> } | null = null;
  private maintenance: { at: number; value: Promise<Map<string, string>> } | null = null;

  constructor(private readonly repo = new MonitoringRepository()) {}

  invalidate(): void {
    this.rules = null;
    this.maintenance = null;
  }

  stored(): Promise<StoredRules> {
    if (!this.rules || Date.now() - this.rules.at > CACHE_MS) {
      const value = this.repo.rules().then((rows) => {
        const defaults: AlertRuleSet = { ...ALERT_RULE_DEFAULTS };
        const overrides = new Map<string, Partial<AlertRuleSet>>();
        for (const r of rows) {
          if (!isRuleType(r.type)) continue;
          if (r.scope === 'default') defaults[r.type] = toRule(r);
          else if (r.hotel_id) overrides.set(r.hotel_id, { ...overrides.get(r.hotel_id), [r.type]: toRule(r) });
        }
        return { defaults, overrides };
      });
      value.catch(() => { this.rules = null; });
      this.rules = { at: Date.now(), value };
    }
    return this.rules.value;
  }

  /** The rules in force for a hotel (or for TVs without one). */
  async forHotel(hotelId: string | null): Promise<AlertRuleSet> {
    const { defaults, overrides } = await this.stored();
    return { ...defaults, ...(hotelId ? overrides.get(hotelId) : undefined) };
  }

  /** Hotels in a maintenance window now, with when it ends. */
  inMaintenance(): Promise<Map<string, string>> {
    if (!this.maintenance || Date.now() - this.maintenance.at > CACHE_MS) {
      const value = this.repo.activeMaintenance(nowIso());
      value.catch(() => { this.maintenance = null; });
      this.maintenance = { at: Date.now(), value };
    }
    return this.maintenance.value;
  }
}

export const alertRules = new AlertRuleCache();

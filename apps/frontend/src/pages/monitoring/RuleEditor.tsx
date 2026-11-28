import { Checkbox, MenuItem, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { ALERT_RULE_META, ALERT_RULE_TYPES, ALERT_SEVERITIES, type AlertRule, type AlertRuleSet, type AlertRuleType, type AlertSeverity } from '@hle/shared';

const SEVERITY_LABEL: Record<AlertSeverity, string> = { info: 'Info', warning: 'Warning', critical: 'Critical' };

/** Thresholds are edited as text so a half-typed number can be shown; this is the editable form. */
export type RuleDraft = { enabled: boolean; severity: AlertSeverity; threshold: string };
export type RuleDrafts = Partial<Record<AlertRuleType, RuleDraft>>;

export const toDraft = (r: AlertRule): RuleDraft => ({ enabled: r.enabled, severity: r.severity, threshold: String(r.threshold) });

export function thresholdError(type: AlertRuleType, value: string): string | null {
  const { min, max } = ALERT_RULE_META[type];
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n)) return 'Enter a number';
  if (n < min || n > max) return `Use ${min} to ${max}`;
  return null;
}

/** The drafts as rules, or null while one is invalid. */
export function fromDrafts(drafts: RuleDrafts): Partial<AlertRuleSet> | null {
  const out: Partial<AlertRuleSet> = {};
  for (const type of ALERT_RULE_TYPES) {
    const d = drafts[type];
    if (!d) continue;
    if (thresholdError(type, d.threshold)) return null;
    out[type] = { enabled: d.enabled, severity: d.severity, threshold: Number(d.threshold) };
  }
  return out;
}

interface Props {
  drafts: RuleDrafts;
  onChange: (drafts: RuleDrafts) => void;
  /** For a hotel: each rule follows these unless marked as custom. */
  defaults?: AlertRuleSet;
  disabled?: boolean;
}

/** One row per rule: on or off, threshold and severity. For a hotel, a rule can follow the defaults. */
export function RuleEditor({ drafts, onChange, defaults, disabled }: Props) {
  const set = (type: AlertRuleType, patch: Partial<RuleDraft> | null) => {
    const next = { ...drafts };
    if (patch === null) delete next[type];
    else next[type] = { ...(next[type] ?? toDraft(defaults![type])), ...patch };
    onChange(next);
  };
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          {defaults && <TableCell padding="checkbox">Custom</TableCell>}
          <TableCell>Rule</TableCell>
          <TableCell>On</TableCell>
          <TableCell sx={{ width: 220 }}>Threshold</TableCell>
          <TableCell sx={{ width: 150 }}>Severity</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {ALERT_RULE_TYPES.map((type) => {
          const meta = ALERT_RULE_META[type];
          const own = drafts[type];
          const shown = own ?? (defaults ? toDraft(defaults[type]) : undefined);
          if (!shown) return null;
          const locked = disabled || (!!defaults && !own);
          const error = own ? thresholdError(type, own.threshold) : null;
          return (
            <TableRow key={type}>
              {defaults && (
                <TableCell padding="checkbox">
                  <Checkbox checked={!!own} disabled={disabled} onChange={(e) => set(type, e.target.checked ? {} : null)} slotProps={{ input: { 'aria-label': `Custom ${meta.label}` } }} />
                </TableCell>
              )}
              <TableCell>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{meta.label}</Typography>
                <Typography variant="caption" color="text.secondary">{defaults && !own ? 'Follows the default rule' : meta.description}</Typography>
              </TableCell>
              <TableCell>
                <Switch checked={shown.enabled} disabled={locked} onChange={(e) => set(type, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': `${meta.label} on` } }} />
              </TableCell>
              <TableCell>
                <TextField
                  size="small"
                  value={shown.threshold}
                  disabled={locked || !shown.enabled}
                  onChange={(e) => set(type, { threshold: e.target.value })}
                  error={!!error}
                  helperText={error ?? undefined}
                  slotProps={{
                    htmlInput: { inputMode: 'decimal', 'aria-label': `${meta.label} threshold` },
                    input: { endAdornment: <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap', ml: 1 }}>{meta.unit}</Typography> },
                  }}
                />
              </TableCell>
              <TableCell>
                <TextField select size="small" fullWidth value={shown.severity} disabled={locked || !shown.enabled} onChange={(e) => set(type, { severity: e.target.value as AlertSeverity })} slotProps={{ htmlInput: { 'aria-label': `${meta.label} severity` } }}>
                  {ALERT_SEVERITIES.map((s) => <MenuItem key={s} value={s}>{SEVERITY_LABEL[s]}</MenuItem>)}
                </TextField>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

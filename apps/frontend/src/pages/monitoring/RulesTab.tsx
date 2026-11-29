import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, CardHeader, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import TuneOutlined from '@mui/icons-material/TuneOutlined';
import { ALERT_RULE_META, ALERT_RULE_TYPES, type AlertRuleSet, type HotelAlertRules } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useAlertRules, useMonitoringMutations } from '../../hooks/monitoringQueries';
import { fromDrafts, RuleEditor, toDraft, type RuleDrafts } from './RuleEditor';

const allDrafts = (rules: AlertRuleSet): RuleDrafts => Object.fromEntries(ALERT_RULE_TYPES.map((t) => [t, toDraft(rules[t])]));
const partialDrafts = (rules: Partial<AlertRuleSet>): RuleDrafts => Object.fromEntries(ALERT_RULE_TYPES.flatMap((t) => (rules[t] ? [[t, toDraft(rules[t])]] : [])));

function HotelRulesDialog({ open, hotel, defaults, taken, onClose }: { open: boolean; hotel: HotelAlertRules | null; defaults: AlertRuleSet; taken: string[]; onClose: () => void }) {
  const hotels = useHotelOptions(open);
  const { setHotelRules } = useMonitoringMutations();
  const [hotelId, setHotelId] = useState('');
  const [drafts, setDrafts] = useState<RuleDrafts>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setHotelId(hotel?.hotelId ?? '');
    setDrafts(hotel ? partialDrafts(hotel.overrides) : {});
    setError(null);
  }, [open, hotel]);
  const rules = fromDrafts(drafts);
  const save = async (overrides: Partial<AlertRuleSet>) => {
    setError(null);
    try {
      await setHotelRules.mutateAsync({ hotelId, overrides });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={open} onClose={setHotelRules.isPending ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>{hotel ? `Rules for ${hotel.hotelName}` : 'Customise rules for a hotel'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {!hotel && (
            <TextField select label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)} required>
              {(hotels.data?.data ?? []).filter((h) => !taken.includes(h.id)).map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
            </TextField>
          )}
          <Typography variant="body2" color="text.secondary">Tick a rule to set it differently for this hotel. Other rules follow the defaults, also when they change later.</Typography>
          <RuleEditor drafts={drafts} onChange={setDrafts} defaults={defaults} />
        </Stack>
      </DialogContent>
      <DialogActions>
        {hotel && <Button color="error" onClick={() => void save({})} disabled={setHotelRules.isPending} sx={{ mr: 'auto' }}>Use the defaults</Button>}
        <Button onClick={onClose} disabled={setHotelRules.isPending}>Cancel</Button>
        <Button variant="contained" onClick={() => rules && void save(rules)} disabled={!hotelId || !rules} loading={setHotelRules.isPending}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

export function RulesTab() {
  const { can, user } = useAuth();
  const rules = useAlertRules();
  const { setDefaults } = useMonitoringMutations();
  const [drafts, setDrafts] = useState<RuleDrafts>({});
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<HotelAlertRules | null | 'new'>(null);
  const manage = can('monitoring.manage');
  const editDefaults = manage && !!user?.allHotels;
  useEffect(() => {
    if (rules.data) setDrafts(allDrafts(rules.data.defaults));
  }, [rules.data]);
  const parsed = fromDrafts(drafts);

  const saveDefaults = async () => {
    if (!parsed) return;
    setError(null);
    setSaved(false);
    try {
      await setDefaults.mutateAsync(parsed as AlertRuleSet);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <QueryState isLoading={rules.isLoading} error={rules.error} onRetry={() => void rules.refetch()}>
      {rules.data && (
        <Stack spacing={2}>
          <Card>
            <CardHeader title="Default rules" subheader="What raises an alert, for every hotel that does not set its own. Turning a rule off resolves its open alerts." />
            <CardContent sx={{ pt: 0 }}>
              {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
              {saved && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSaved(false)}>Saved. New heartbeats are checked against these rules within 15 seconds.</Alert>}
              {manage && !editDefaults && <Alert severity="info" sx={{ mb: 2 }}>Only staff with access to every hotel can change the defaults. You can set rules for your hotels below.</Alert>}
              <RuleEditor drafts={drafts} onChange={(d) => { setDrafts(d); setSaved(false); }} disabled={!editDefaults} />
              {editDefaults && (
                <Box sx={{ mt: 2, display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
                  <Button onClick={() => setDrafts(allDrafts(rules.data.defaults))} disabled={setDefaults.isPending}>Undo changes</Button>
                  <Button variant="contained" onClick={() => void saveDefaults()} disabled={!parsed} loading={setDefaults.isPending}>Save defaults</Button>
                </Box>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader
              title="Hotel rules"
              subheader="Hotels that set some rules differently, for example a lower offline time for a flagship property."
              action={manage && <Button startIcon={<TuneOutlined />} onClick={() => setEditing('new')}>Customise a hotel</Button>}
            />
            <CardContent sx={{ pt: 0 }}>
              {rules.data.hotels.length === 0 ? (
                <Typography variant="body2" color="text.secondary">Every hotel follows the default rules.</Typography>
              ) : (
                <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
                  {rules.data.hotels.map((h) => (
                    <Stack key={h.hotelId} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ py: 1.25, alignItems: { sm: 'center' } }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 200 }}>{h.hotelName}</Typography>
                      <Stack direction="row" spacing={1} sx={{ flex: 1, flexWrap: 'wrap', rowGap: 1 }}>
                        {ALERT_RULE_TYPES.flatMap((t) => {
                          const r = h.overrides[t];
                          if (!r) return [];
                          return [<Chip key={t} size="small" label={r.enabled ? `${ALERT_RULE_META[t].label}: ${r.threshold} ${ALERT_RULE_META[t].unit}` : `${ALERT_RULE_META[t].label}: off`} />];
                        })}
                      </Stack>
                      {manage && <Button size="small" onClick={() => setEditing(h)}>Edit</Button>}
                    </Stack>
                  ))}
                </Stack>
              )}
            </CardContent>
          </Card>
          <HotelRulesDialog
            open={editing !== null}
            hotel={editing === 'new' ? null : editing}
            defaults={rules.data.defaults}
            taken={rules.data.hotels.map((h) => h.hotelId)}
            onClose={() => setEditing(null)}
          />
        </Stack>
      )}
    </QueryState>
  );
}

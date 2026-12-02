import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, CardHeader, IconButton, InputAdornment, Link, Stack, TextField, Tooltip, Typography } from '@mui/material';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import { errorMessage } from '../../../api/client';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { useWebPageMutation } from '../../../hooks/welcomeQueries';

/**
 * The web welcome page for Samsung and LG hotel TVs, which cannot run the launcher: staff copy the
 * link into each TV's hotel menu as the page to open at power-on.
 */
export function WebPageCard({ hotelId, webPageKey, canEdit }: { hotelId: string; webPageKey: string | null; canEdit: boolean }) {
  const mutation = useWebPageMutation(hotelId);
  const [room, setRoom] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<'renew' | 'off' | null>(null);
  const roomPart = room.trim() ? `?room=${encodeURIComponent(room.trim())}` : '';
  const link = webPageKey ? `${window.location.origin}/tv/${webPageKey}${roomPart}` : '';

  const run = (on: boolean) => {
    setCopied(false);
    return mutation.mutateAsync(on);
  };

  return (
    <Card>
      <CardHeader
        title="Samsung and LG TVs"
        subheader="Hotel TVs that cannot run the launcher can open this welcome page when they are switched on. It shows the photo, guest name, clock, weather, Wi-Fi, hours and reception, and follows your changes here within 5 minutes. Guests only look at it: there are no menus."
        slotProps={{ title: { variant: 'subtitle1', component: 'h2' } }}
      />
      <CardContent sx={{ pt: 0 }}>
        {!webPageKey ? (
          <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
            <Typography variant="body2" color="text.secondary">No link yet.</Typography>
            {canEdit && <Button variant="outlined" onClick={() => void run(true).catch(() => undefined)} loading={mutation.isPending}>Create the link</Button>}
          </Stack>
        ) : (
          <Stack spacing={1.5}>
            <TextField
              size="small"
              label="Room number (optional)"
              helperText="Each TV gets its room's link, so it shows the checked-in guest's name and language."
              value={room}
              onChange={(e) => { setRoom(e.target.value); setCopied(false); }}
              sx={{ maxWidth: 260 }}
            />
            <TextField
              size="small"
              label="Link to type into the TV"
              value={link}
              slotProps={{
                input: {
                  readOnly: true,
                  endAdornment: (
                    <InputAdornment position="end">
                      <Tooltip title={copied ? 'Copied' : 'Copy'}>
                        <IconButton aria-label="Copy link" edge="end" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}><ContentCopyOutlined fontSize="small" /></IconButton>
                      </Tooltip>
                    </InputAdornment>
                  ),
                },
              }}
            />
            <Box>
              <Link href={link} target="_blank" rel="noreferrer">Open the page</Link>
            </Box>
            <Typography variant="body2" color="text.secondary">
              On the TV, open the hotel (hospitality) menu and set this as the page to open at power-on. LG: Pro:Centric models, in the hotel mode settings. Samsung: HG models whose hotel menu has a start page (H.Browser or URL Launcher). Anyone with the link can see the page, so keep it to the TVs.
            </Typography>
            {canEdit && (
              <Stack direction="row" spacing={1}>
                <Button size="small" onClick={() => setConfirm('renew')} disabled={mutation.isPending}>New link</Button>
                <Button size="small" color="error" onClick={() => setConfirm('off')} disabled={mutation.isPending}>Switch off</Button>
              </Stack>
            )}
          </Stack>
        )}
        {mutation.error && <Alert severity="error" sx={{ mt: 1.5 }}>{errorMessage(mutation.error)}</Alert>}
      </CardContent>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'renew' ? 'Make a new link?' : 'Switch the web welcome page off?'}
        message={confirm === 'renew' ? 'The current link stops working at once. Type the new link into every Samsung and LG TV.' : 'The link stops working at once, and those TVs show an error page until you create a new link.'}
        confirmLabel={confirm === 'renew' ? 'New link' : 'Switch off'}
        destructive
        onConfirm={() => run(confirm === 'renew')}
        onClose={() => setConfirm(null)}
      />
    </Card>
  );
}

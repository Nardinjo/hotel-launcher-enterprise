import { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import CameraAltOutlined from '@mui/icons-material/CameraAltOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import type { AssistScreenshot, Device } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useAssistMutations } from '../../hooks/assistQueries';
import { formatDateTime } from '../../utils/format';

const fileName = (device: Device, shot: AssistScreenshot) =>
  `tv-screen-${device.name.replace(/[^\w.-]+/g, '_')}-${shot.takenAt.slice(0, 19).replace(/[:T]/g, '-')}.jpg`;

/** Shows a picture of what the TV has on screen right now. */
export function ScreenshotButton({ device }: { device: Device }) {
  const { screenshot } = useAssistMutations();
  const [shot, setShot] = useState<AssistScreenshot | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = device.status !== 'offline';

  const take = async () => {
    setError(null);
    try {
      setShot(await screenshot.mutateAsync(device.id));
      setOpen(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Box>
      <Button variant="outlined" startIcon={<CameraAltOutlined />} onClick={() => void take()} loading={screenshot.isPending && !open} disabled={!online}>
        See the screen now
      </Button>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
        {online ? 'A picture of what the TV is showing. Not while a guest is checked in, unless they allowed remote assistance during their stay.' : 'Available when the TV is online.'}
      </Typography>
      {error && !open && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
      <Dialog open={open && !!shot} onClose={() => setOpen(false)} maxWidth="lg" fullWidth>
        <DialogTitle>{device.name}{device.roomNumber ? `, room ${device.roomNumber}` : ''}</DialogTitle>
        {shot && (
          <DialogContent>
            <Box
              component="img"
              src={shot.image}
              alt={`What ${device.name} is showing`}
              sx={{ display: 'block', width: '100%', height: 'auto', aspectRatio: `${shot.width} / ${shot.height}`, bgcolor: 'common.black', borderRadius: 1 }}
            />
            <Stack spacing={1} sx={{ mt: 1.5 }}>
              <Typography variant="body2" color="text.secondary">Taken {formatDateTime(shot.takenAt)}</Typography>
              {shot.reach === 'launcher' && (
                <Alert severity="info">
                  This TV only lets Hotel Launcher take pictures of its own screens. To see other apps too, press Allow self-updates in the Commands tab.
                </Alert>
              )}
              {error && <Alert severity="error">{error}</Alert>}
            </Stack>
          </DialogContent>
        )}
        <DialogActions>
          {shot && (
            <Button component="a" href={shot.image} download={fileName(device, shot)} startIcon={<DownloadOutlined />}>
              Download
            </Button>
          )}
          <Button onClick={() => void take()} loading={screenshot.isPending} startIcon={<CameraAltOutlined />}>
            Take again
          </Button>
          <Button variant="contained" onClick={() => setOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

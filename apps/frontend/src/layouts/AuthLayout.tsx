import type { ReactNode } from 'react';
import { Box, Card, CardContent, Stack, Typography } from '@mui/material';
import TvOutlined from '@mui/icons-material/TvOutlined';
import { usePublicSettings } from '../hooks/adminQueries';

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const settings = usePublicSettings();
  return (
    <Box
      sx={(t) => ({
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        p: 2,
        background:
          t.palette.mode === 'dark'
            ? 'radial-gradient(1200px 600px at 10% -10%, rgba(37,99,235,0.25), transparent), #0b1220'
            : 'radial-gradient(1200px 600px at 10% -10%, rgba(37,99,235,0.12), transparent), #f5f7fb',
      })}
    >
      <Card sx={{ width: '100%', maxWidth: 420 }}>
        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 3 }}>
            <Box sx={{ width: 40, height: 40, borderRadius: 2, bgcolor: 'primary.main', color: 'primary.contrastText', display: 'grid', placeItems: 'center' }}>
              <TvOutlined />
            </Box>
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>{settings.data?.platformName ?? 'Hotel Launcher'}</Typography>
              <Typography variant="caption" color="text.secondary">TV management platform</Typography>
            </Box>
          </Stack>
          <Typography variant="h5" component="h1">{title}</Typography>
          {subtitle && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>{subtitle}</Typography>}
          {children}
          {(settings.data?.supportEmail || settings.data?.supportPhone) && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 3 }}>
              Need help? Contact {[settings.data.supportEmail, settings.data.supportPhone].filter(Boolean).join(' · ')}
            </Typography>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}

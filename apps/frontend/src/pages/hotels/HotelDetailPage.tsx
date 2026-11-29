import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Box, Breadcrumbs, Button, Card, CardContent, Chip, Link, Stack, Tab, Tabs, Typography } from '@mui/material';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { StatTile } from '../../components/fleet/StatTile';
import { useAuth } from '../../context/AuthContext';
import { useHotel, useHotelMutations } from '../../hooks/fleetQueries';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { DeviceTable } from '../devices/DeviceTable';
import { EnrollmentTab } from './EnrollmentTab';
import { GuestExperienceTab } from './GuestExperienceTab';
import { HotelFormDialog } from './HotelFormDialog';
import { RoomsTab } from './RoomsTab';
import { WelcomeScreenTab } from './WelcomeScreenTab';

const TABS = ['rooms', 'tvs', 'guest', 'welcome', 'enrollment'] as const;
type TabKey = (typeof TABS)[number];

export function HotelDetailPage() {
  const { hotelId = '' } = useParams();
  const navigate = useNavigate();
  const { can, user } = useAuth();
  useFleetRealtime();
  const [params, setParams] = useSearchParams();
  const tab: TabKey = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as TabKey) : 'rooms';
  const hotel = useHotel(hotelId);
  const { remove } = useHotelMutations();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const h = hotel.data;

  return (
    <QueryState isLoading={hotel.isLoading} error={hotel.error} onRetry={() => void hotel.refetch()}>
      {h && (
        <>
          <Breadcrumbs sx={{ mb: 1 }}>
            <Link component={RouterLink} to="/fleet/hotels" underline="hover" color="inherit">Hotels</Link>
            <Typography color="text.primary">{h.name}</Typography>
          </Breadcrumbs>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3, justifyContent: 'space-between', alignItems: { sm: 'flex-end' } }}>
            <Box>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="h5" component="h1">{h.name}</Typography>
                <Chip size="small" variant="outlined" color={h.status === 'active' ? 'success' : 'default'} label={h.status === 'active' ? 'Active' : 'Inactive'} />
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {[h.code, [h.addressLine, h.city, h.country].filter(Boolean).join(', '), h.timezone].filter(Boolean).join(' · ')}
              </Typography>
            </Box>
            <Stack direction="row" spacing={1}>
              {can('hotels.update') && <Button variant="outlined" startIcon={<EditOutlined />} onClick={() => setEditing(true)}>Edit</Button>}
              {can('hotels.delete') && user?.allHotels && <Button color="error" variant="outlined" startIcon={<DeleteOutlined />} onClick={() => setDeleting(true)}>Delete</Button>}
            </Stack>
          </Stack>
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, mb: 3 }}>
            <StatTile label="Rooms" value={h.roomCount} />
            <StatTile label="TVs" value={h.deviceCount} />
            <StatTile label="TVs online" value={h.onlineCount} />
            <StatTile label="TVs offline or warning" value={h.deviceCount - h.onlineCount} />
          </Box>
          {(h.phone || h.email || h.notes) && (
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
                  {h.phone && <Box><Typography variant="caption" color="text.secondary">Phone</Typography><Typography variant="body2">{h.phone}</Typography></Box>}
                  {h.email && <Box><Typography variant="caption" color="text.secondary">Email</Typography><Typography variant="body2">{h.email}</Typography></Box>}
                  <Box><Typography variant="caption" color="text.secondary">Guest language</Typography><Typography variant="body2">{h.defaultLanguage}</Typography></Box>
                  {h.notes && <Box sx={{ flex: 1 }}><Typography variant="caption" color="text.secondary">Notes</Typography><Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{h.notes}</Typography></Box>}
                </Stack>
              </CardContent>
            </Card>
          )}
          <Tabs value={tab} onChange={(_e, v: TabKey) => setParams({ tab: v }, { replace: true })} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 2 }}>
            <Tab value="rooms" label="Rooms" />
            <Tab value="tvs" label="TVs" />
            <Tab value="guest" label="Guest experience" />
            <Tab value="welcome" label="Welcome screen" />
            {can('devices.update') && <Tab value="enrollment" label="Enrollment codes" />}
          </Tabs>
          {tab === 'rooms' && <RoomsTab hotel={h} />}
          {tab === 'guest' && <GuestExperienceTab hotel={h} canEdit={can('hotels.update')} />}
          {tab === 'welcome' && <WelcomeScreenTab hotel={h} canEdit={can('hotels.update')} />}
          {tab === 'tvs' && <DeviceTable hotelId={h.id} />}
          {tab === 'enrollment' && can('devices.update') && <EnrollmentTab hotelId={h.id} canManage />}
          <HotelFormDialog open={editing} hotel={h} onClose={() => setEditing(false)} />
          <ConfirmDialog
            open={deleting}
            title={`Delete ${h.name}?`}
            message={
              h.deviceCount === 0
                ? 'The hotel, its rooms and enrollment codes will be deleted.'
                : can('devices.delete')
                  ? `The hotel, its rooms and its ${h.deviceCount === 1 ? 'TV' : `${h.deviceCount} TVs`} will be deleted. TVs that are still switched on show up again under TV fleet → New TVs waiting to be added, ready for another hotel.`
                  : `This hotel still has ${h.deviceCount === 1 ? 'a TV' : `${h.deviceCount} TVs`}. Ask someone who can remove TVs to delete it.`
            }
            confirmLabel={h.deviceCount > 0 ? 'Delete hotel and its TVs' : 'Delete hotel'}
            destructive
            onConfirm={async () => { await remove.mutateAsync({ id: h.id, removeTvs: h.deviceCount > 0 }); navigate('/fleet/hotels', { replace: true }); }}
            onClose={() => setDeleting(false)}
          />
        </>
      )}
    </QueryState>
  );
}

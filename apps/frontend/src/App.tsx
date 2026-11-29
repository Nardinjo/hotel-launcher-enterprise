import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { RequirePermission } from './components/RequirePermission';
import { useAuth } from './context/AuthContext';
import { AppLayout } from './layouts/AppLayout';
import { ForcePasswordChangePage } from './pages/ForcePasswordChangePage';
import { ForceTwoFactorSetupPage } from './pages/ForceTwoFactorSetupPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { defaultPath, returnPath } from './utils/navigation';
import { lazyPage } from './utils/lazyPage';

// Each page is its own chunk, loaded when first opened: the sign-in page and the layout load first.
const AccountPage = lazyPage(() => import('./pages/account/AccountPage'), 'AccountPage');
const AlertsPage = lazyPage(() => import('./pages/alerts/AlertsPage'), 'AlertsPage');
const AuditLogPage = lazyPage(() => import('./pages/audit/AuditLogPage'), 'AuditLogPage');
const ApiKeysPage = lazyPage(() => import('./pages/admin/ApiKeysPage'), 'ApiKeysPage');
const BackupsPage = lazyPage(() => import('./pages/admin/BackupsPage'), 'BackupsPage');
const SecurityPage = lazyPage(() => import('./pages/admin/SecurityPage'), 'SecurityPage');
const SettingsPage = lazyPage(() => import('./pages/admin/SettingsPage'), 'SettingsPage');
const SystemPage = lazyPage(() => import('./pages/admin/SystemPage'), 'SystemPage');
const BrandingPage = lazyPage(() => import('./pages/branding/BrandingPage'), 'BrandingPage');
const ThemeEditorPage = lazyPage(() => import('./pages/branding/ThemeEditorPage'), 'ThemeEditorPage');
const AppPage = lazyPage(() => import('./pages/apps/AppPage'), 'AppPage');
const AppsPage = lazyPage(() => import('./pages/apps/AppsPage'), 'AppsPage');
const LineupPage = lazyPage(() => import('./pages/iptv/LineupPage'), 'LineupPage');
const CampaignPage = lazyPage(() => import('./pages/ota/CampaignPage'), 'CampaignPage');
const OtaPage = lazyPage(() => import('./pages/ota/OtaPage'), 'OtaPage');
const MonitoringPage = lazyPage(() => import('./pages/monitoring/MonitoringPage'), 'MonitoringPage');
const AssistPage = lazyPage(() => import('./pages/assist/AssistPage'), 'AssistPage');
const AssistSessionsPage = lazyPage(() => import('./pages/assist/AssistSessionsPage'), 'AssistSessionsPage');
const MediaPage = lazyPage(() => import('./pages/media/MediaPage'), 'MediaPage');
const MessagesPage = lazyPage(() => import('./pages/messages/MessagesPage'), 'MessagesPage');
const AnalyticsPage = lazyPage(() => import('./pages/analytics/AnalyticsPage'), 'AnalyticsPage');
const LineupsPage = lazyPage(() => import('./pages/iptv/LineupsPage'), 'LineupsPage');
const CommandsPage = lazyPage(() => import('./pages/commands/CommandsPage'), 'CommandsPage');
const DashboardPage = lazyPage(() => import('./pages/dashboard/DashboardPage'), 'DashboardPage');
const DevicesPage = lazyPage(() => import('./pages/devices/DevicesPage'), 'DevicesPage');
const HotelDetailPage = lazyPage(() => import('./pages/hotels/HotelDetailPage'), 'HotelDetailPage');
const HotelsPage = lazyPage(() => import('./pages/hotels/HotelsPage'), 'HotelsPage');
const RolesPage = lazyPage(() => import('./pages/roles/RolesPage'), 'RolesPage');
const UsersPage = lazyPage(() => import('./pages/users/UsersPage'), 'UsersPage');

function FullScreenLoader() {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
      <CircularProgress aria-label="Loading" />
    </Box>
  );
}

function RequireAuth() {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (user?.mustChangePassword && location.pathname !== '/change-password') return <Navigate to="/change-password" replace />;
  if (!user?.mustChangePassword && user?.mustSetUpTwoFactor && location.pathname !== '/set-up-two-step') return <Navigate to="/set-up-two-step" replace />;
  return <Outlet />;
}

function AnonymousOnly() {
  const { status, can } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoader />;
  // Signing in lands here too: back to the page the user was sent away from, or their home page.
  if (status === 'authenticated') return <Navigate to={returnPath(location.state) ?? defaultPath(can)} replace />;
  return <Outlet />;
}

function Home() {
  const { can } = useAuth();
  return <Navigate to={defaultPath(can)} replace />;
}

export function App() {
  return (
    <Routes>
      <Route element={<AnonymousOnly />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route path="/change-password" element={<ForcePasswordChangePage />} />
        <Route path="/set-up-two-step" element={<ForceTwoFactorSetupPage />} />
        <Route element={<AppLayout />}>
          <Route index element={<Home />} />
          <Route path="/dashboard" element={<RequirePermission permissions={['dashboard.read']}><DashboardPage /></RequirePermission>} />
          <Route path="/fleet/hotels" element={<RequirePermission permissions={['hotels.read']}><HotelsPage /></RequirePermission>} />
          <Route path="/fleet/hotels/:hotelId" element={<RequirePermission permissions={['hotels.read']}><HotelDetailPage /></RequirePermission>} />
          <Route path="/fleet/devices" element={<RequirePermission permissions={['devices.read']}><DevicesPage /></RequirePermission>} />
          <Route path="/fleet/commands" element={<RequirePermission permissions={['devices.read']}><CommandsPage /></RequirePermission>} />
          <Route path="/assist" element={<RequirePermission permissions={['remote.assist']}><AssistSessionsPage /></RequirePermission>} />
          <Route path="/assist/:id" element={<RequirePermission permissions={['remote.assist']}><AssistPage /></RequirePermission>} />
          <Route path="/monitoring" element={<RequirePermission permissions={['monitoring.read']}><MonitoringPage /></RequirePermission>} />
          <Route path="/fleet/alerts" element={<RequirePermission permissions={['monitoring.read']}><AlertsPage /></RequirePermission>} />
          <Route path="/branding" element={<RequirePermission permissions={['branding.read']}><BrandingPage /></RequirePermission>} />
          <Route path="/branding/:themeId" element={<RequirePermission permissions={['branding.read']}><ThemeEditorPage /></RequirePermission>} />
          <Route path="/iptv" element={<RequirePermission permissions={['iptv.read']}><LineupsPage /></RequirePermission>} />
          <Route path="/iptv/:lineupId" element={<RequirePermission permissions={['iptv.read']}><LineupPage /></RequirePermission>} />
          <Route path="/apps" element={<RequirePermission permissions={['apps.read']}><AppsPage /></RequirePermission>} />
          <Route path="/apps/:appId" element={<RequirePermission permissions={['apps.read']}><AppPage /></RequirePermission>} />
          <Route path="/messages" element={<RequirePermission permissions={['messages.read']}><MessagesPage /></RequirePermission>} />
          <Route path="/analytics" element={<RequirePermission permissions={['analytics.read']}><AnalyticsPage /></RequirePermission>} />
          <Route path="/signage" element={<RequirePermission permissions={['media.read']}><MediaPage /></RequirePermission>} />
          <Route path="/ota" element={<RequirePermission permissions={['ota.read']}><OtaPage /></RequirePermission>} />
          <Route path="/ota/campaigns/:campaignId" element={<RequirePermission permissions={['ota.read']}><CampaignPage /></RequirePermission>} />
          <Route path="/admin/users" element={<RequirePermission permissions={['users.read']}><UsersPage /></RequirePermission>} />
          <Route path="/admin/roles" element={<RequirePermission permissions={['roles.read']}><RolesPage /></RequirePermission>} />
          <Route path="/admin/audit" element={<RequirePermission permissions={['audit.read']}><AuditLogPage /></RequirePermission>} />
          <Route path="/admin/system" element={<RequirePermission permissions={['settings.read']}><SystemPage /></RequirePermission>} />
          <Route path="/admin/security" element={<RequirePermission permissions={['settings.read']}><SecurityPage /></RequirePermission>} />
          <Route path="/admin/settings" element={<RequirePermission permissions={['settings.read']}><SettingsPage /></RequirePermission>} />
          <Route path="/admin/api-keys" element={<RequirePermission permissions={['apikeys.manage']}><ApiKeysPage /></RequirePermission>} />
          <Route path="/admin/backups" element={<RequirePermission permissions={['backups.manage']}><BackupsPage /></RequirePermission>} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}

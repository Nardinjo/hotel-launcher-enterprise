import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { RequirePermission } from './components/RequirePermission';
import { useAuth } from './context/AuthContext';
import { AppLayout } from './layouts/AppLayout';
import { AccountPage } from './pages/account/AccountPage';
import { AlertsPage } from './pages/alerts/AlertsPage';
import { AuditLogPage } from './pages/audit/AuditLogPage';
import { ApiKeysPage } from './pages/admin/ApiKeysPage';
import { BackupsPage } from './pages/admin/BackupsPage';
import { SecurityPage } from './pages/admin/SecurityPage';
import { SettingsPage } from './pages/admin/SettingsPage';
import { SystemPage } from './pages/admin/SystemPage';
import { BrandingPage } from './pages/branding/BrandingPage';
import { ThemeEditorPage } from './pages/branding/ThemeEditorPage';
import { AppPage } from './pages/apps/AppPage';
import { AppsPage } from './pages/apps/AppsPage';
import { LineupPage } from './pages/iptv/LineupPage';
import { CampaignPage } from './pages/ota/CampaignPage';
import { OtaPage } from './pages/ota/OtaPage';
import { MonitoringPage } from './pages/monitoring/MonitoringPage';
import { AssistPage } from './pages/assist/AssistPage';
import { AssistSessionsPage } from './pages/assist/AssistSessionsPage';
import { MediaPage } from './pages/media/MediaPage';
import { MessagesPage } from './pages/messages/MessagesPage';
import { AnalyticsPage } from './pages/analytics/AnalyticsPage';
import { LineupsPage } from './pages/iptv/LineupsPage';
import { CommandsPage } from './pages/commands/CommandsPage';
import { DashboardPage } from './pages/dashboard/DashboardPage';
import { DevicesPage } from './pages/devices/DevicesPage';
import { HotelDetailPage } from './pages/hotels/HotelDetailPage';
import { HotelsPage } from './pages/hotels/HotelsPage';
import { ForcePasswordChangePage } from './pages/ForcePasswordChangePage';
import { ForceTwoFactorSetupPage } from './pages/ForceTwoFactorSetupPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { RolesPage } from './pages/roles/RolesPage';
import { UsersPage } from './pages/users/UsersPage';
import { defaultPath } from './utils/navigation';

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
  const { status } = useAuth();
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'authenticated') return <Navigate to="/" replace />;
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

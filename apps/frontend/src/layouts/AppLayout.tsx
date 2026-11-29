import { Suspense, useState } from 'react';
import { Link as RouterLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Avatar,
  Box,
  Divider,
  Drawer,
  IconButton,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import LogoutOutlined from '@mui/icons-material/LogoutOutlined';
import LightModeOutlined from '@mui/icons-material/LightModeOutlined';
import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined';
import SettingsBrightnessOutlined from '@mui/icons-material/SettingsBrightnessOutlined';
import TvOutlined from '@mui/icons-material/TvOutlined';
import FiberManualRecord from '@mui/icons-material/FiberManualRecord';
import { useAuth } from '../context/AuthContext';
import { useThemeMode, type ThemePreference } from '../context/ThemeModeContext';
import { useAdminSocket } from '../hooks/useAdminSocket';
import { usePlatformName } from '../hooks/adminQueries';
import { NAVIGATION } from '../utils/navigation';

const DRAWER_WIDTH = 260;

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

export function AppLayout() {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const { user, can, logout } = useAuth();
  const { preference, setPreference } = useThemeMode();
  const { connected } = useAdminSocket();
  const platformName = usePlatformName();
  const location = useLocation();
  const navigate = useNavigate();

  const drawer = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar sx={{ gap: 1.5 }}>
        <Box sx={{ width: 34, height: 34, borderRadius: 2, bgcolor: 'primary.main', color: 'primary.contrastText', display: 'grid', placeItems: 'center' }}>
          <TvOutlined fontSize="small" />
        </Box>
        <Box>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>{platformName}</Typography>
          <Typography variant="caption" color="text.secondary">Enterprise</Typography>
        </Box>
      </Toolbar>
      <Divider />
      <Box component="nav" aria-label="Main" sx={{ flex: 1, overflowY: 'auto', px: 1.5, py: 1 }}>
        {NAVIGATION.map((section) => {
          const items = section.items.filter((i) => can(...i.permissions));
          if (!items.length) return null;
          return (
            <List key={section.title} dense subheader={<ListSubheader disableSticky sx={{ bgcolor: 'transparent', lineHeight: '32px' }}>{section.title}</ListSubheader>}>
              {items.map((item) => (
                <ListItemButton
                  key={item.path}
                  component={RouterLink}
                  to={item.path}
                  selected={location.pathname.startsWith(item.path)}
                  onClick={() => setMobileOpen(false)}
                  sx={{ mb: 0.25 }}
                >
                  <ListItemIcon sx={{ minWidth: 36 }}>{item.icon}</ListItemIcon>
                  <ListItemText primary={item.label} />
                </ListItemButton>
              ))}
            </List>
          );
        })}
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <AppBar position="fixed" color="inherit" sx={{ borderBottom: 1, borderColor: 'divider', ml: { md: `${DRAWER_WIDTH}px` }, width: { md: `calc(100% - ${DRAWER_WIDTH}px)` } }}>
        <Toolbar>
          {!desktop && (
            <IconButton edge="start" aria-label="Open navigation" onClick={() => setMobileOpen(true)} sx={{ mr: 1 }}>
              <MenuIcon />
            </IconButton>
          )}
          <Box sx={{ flex: 1 }} />
          <Tooltip title={connected ? 'Live updates connected' : 'Live updates disconnected'}>
            <FiberManualRecord sx={{ fontSize: 12, mr: 2, color: connected ? 'success.main' : 'text.disabled' }} aria-label={connected ? 'Realtime connected' : 'Realtime disconnected'} />
          </Tooltip>
          <IconButton onClick={(e) => setMenuAnchor(e.currentTarget)} aria-label="Account menu">
            <Avatar sx={{ width: 34, height: 34, fontSize: 14, bgcolor: 'primary.main' }}>{initials(user?.fullName ?? '?')}</Avatar>
          </IconButton>
          <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
            <Box sx={{ px: 2, py: 1, minWidth: 240 }}>
              <Typography variant="subtitle2">{user?.fullName}</Typography>
              <Typography variant="body2" color="text.secondary">{user?.email}</Typography>
            </Box>
            <Divider />
            <Box sx={{ px: 2, py: 1.5 }}>
              <Typography variant="caption" color="text.secondary">Theme</Typography>
              <ToggleButtonGroup
                size="small"
                exclusive
                fullWidth
                value={preference}
                onChange={(_e, v: ThemePreference | null) => v && setPreference(v)}
                sx={{ mt: 0.5 }}
              >
                <ToggleButton value="light" aria-label="Light theme"><LightModeOutlined fontSize="small" /></ToggleButton>
                <ToggleButton value="system" aria-label="System theme"><SettingsBrightnessOutlined fontSize="small" /></ToggleButton>
                <ToggleButton value="dark" aria-label="Dark theme"><DarkModeOutlined fontSize="small" /></ToggleButton>
              </ToggleButtonGroup>
            </Box>
            <Divider />
            <MenuItem onClick={() => { setMenuAnchor(null); navigate('/account'); }}>My account</MenuItem>
            <MenuItem
              onClick={async () => {
                setMenuAnchor(null);
                await logout();
                navigate('/login', { replace: true });
              }}
            >
              <ListItemIcon><LogoutOutlined fontSize="small" /></ListItemIcon>
              Sign out
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Box component="aside" sx={{ width: { md: DRAWER_WIDTH }, flexShrink: { md: 0 } }}>
        <Drawer
          variant={desktop ? 'permanent' : 'temporary'}
          open={desktop || mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{ '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box', borderRight: 1, borderColor: 'divider' } }}
        >
          {drawer}
        </Drawer>
      </Box>

      <Box component="main" sx={{ flex: 1, minWidth: 0, p: { xs: 2, sm: 3 }, pt: { xs: 10, sm: 11 } }}>
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </Box>
    </Box>
  );
}

/** While a page's code loads: a thin bar where the page will be, no layout jump. */
function PageLoading() {
  return <LinearProgress aria-label="Loading page" sx={{ borderRadius: 1 }} />;
}

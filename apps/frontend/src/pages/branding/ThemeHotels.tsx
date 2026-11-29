import type { Theme } from '@hle/shared';
import { HotelAssignmentCard } from '../../components/HotelAssignmentCard';
import { useAuth } from '../../context/AuthContext';
import { useThemeMutations } from '../../hooks/themeQueries';

/** Which hotels use the theme; changing it switches their TVs straight away. */
export function ThemeHotels({ theme }: { theme: Theme }) {
  const { can } = useAuth();
  const { setHotels } = useThemeMutations();
  return (
    <HotelAssignmentCard
      assigned={theme.hotels.map((h) => h.id)}
      intro="A hotel uses one theme. Choosing this theme for a hotel moves it off its current one; clearing a hotel returns its TVs to the built-in look."
      canAssign={can('branding.publish')}
      blockedReason={theme.publishedVersion === null ? 'Publish the theme before giving it to hotels.' : null}
      describe={(h) => (h.themeId && h.themeId !== theme.id ? `now uses ${h.themeName}` : !h.themeId ? 'built-in look' : '')}
      onSave={(hotelIds) => setHotels.mutateAsync({ id: theme.id, hotelIds })}
      saving={setHotels.isPending}
    />
  );
}

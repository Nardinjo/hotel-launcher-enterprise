import { Box, Button, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

export function ForbiddenPage() {
  return (
    <Box sx={{ textAlign: 'center', py: 10 }}>
      <Typography variant="h4" gutterBottom>Access denied</Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>Your role does not include permission to view this page.</Typography>
      <Button component={RouterLink} to="/" variant="outlined">Go to start page</Button>
    </Box>
  );
}

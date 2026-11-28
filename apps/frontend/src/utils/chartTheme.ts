import { useTheme } from '@mui/material/styles';

/**
 * Chart colours from the validated data-viz reference palette. Status colours are reserved for
 * device state and always appear with a text label; single-series bars use categorical slot 1.
 */
export function useChartColors() {
  const dark = useTheme().palette.mode === 'dark';
  return {
    online: '#0aac23',
    warning: '#fbb315',
    offline: dark ? '#7b8494' : '#9aa3b2',
    critical: '#dc3c3d',
    series1: dark ? '#338ced' : '#257de0',
    grid: dark ? '#26324a' : '#e7e7e7',
    axis: dark ? '#9c9c9c' : '#666666',
    tooltipBg: dark ? '#111a2e' : '#ffffff',
    tooltipBorder: dark ? '#26324a' : '#e2e8f0',
  };
}

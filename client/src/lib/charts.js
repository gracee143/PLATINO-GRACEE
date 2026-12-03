import { Chart as ChartJS, ArcElement, BarElement, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler } from 'chart.js';

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);
ChartJS.defaults.font.family = "'Public Sans Variable', 'Public Sans', 'Segoe UI', system-ui, sans-serif";
ChartJS.defaults.font.size = 12;
ChartJS.defaults.color = '#5d6b64';
ChartJS.defaults.borderColor = '#edf1ee';
// Tooltips match the app's dark-green surfaces
Object.assign(ChartJS.defaults.plugins.tooltip, {
  backgroundColor: '#0f3426',
  titleColor: '#ffffff',
  bodyColor: 'rgba(255,255,255,0.86)',
  padding: 10,
  cornerRadius: 8,
  boxPadding: 4,
  titleFont: { weight: '600' },
});

// Status colours, the same tones as the status labels in the interface
export const STATUS_COLORS = {
  COMPLETE: '#1a4d38',
  INCOMPLETE: '#96600a',
  FOR_VERIFICATION: '#1f5f99',
  FLAGGED: '#b3352f',
};
export const CATEGORY_COLORS = ['#1a4d38', '#b3352f', '#96600a', '#1f5f99'];
export const GREEN = '#1a4d38';
export const GOLD = '#f2b705';

export const baseOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: 'circle', padding: 16 } } },
};

// Copy to src/lib/amplitude.ts in your app.
import * as amplitude from '@amplitude/unified';

let started = false;
let warned = false;

export function initAmplitude() {
  if (started || typeof window === 'undefined') return;

  const apiKey = import.meta.env.VITE_AMPLITUDE_API_KEY;
  if (!apiKey) {
    if (!warned) {
      console.warn('Amplitude is off: set VITE_AMPLITUDE_API_KEY in .env.local and restart the dev server. Find the key under Settings > Projects > your project > General.');
      warned = true;
    }
    return;
  }

  amplitude.initAll(apiKey, {
    // Top level, not inside analytics.
    serverZone: import.meta.env.VITE_AMPLITUDE_REGION?.toLowerCase() === 'eu' ? 'EU' : 'US',
    analytics: {
      autocapture: {
        attribution: true,
        pageViews: { trackHistoryChanges: 'pathOnly' },
        sessions: true,
        pageUrlEnrichment: true,
        formInteractions: true,
        fileDownloads: true,
      },
    },
    // Guides and Surveys loads unless skipped.
    engagement: { skip: true },
  });

  started = true;
}

initAmplitude();

export { amplitude };

// Copy to lib/amplitude.ts in your app.
import * as amplitude from '@amplitude/unified';

let started = false;
let ready: Promise<void> = Promise.resolve();

export function initAmplitude() {
  if (started || typeof window === 'undefined') return;

  const apiKey = process.env.NEXT_PUBLIC_AMPLITUDE_API_KEY;
  if (!apiKey) {
    console.warn(
      'Amplitude is off: set NEXT_PUBLIC_AMPLITUDE_API_KEY in .env.local and restart the dev server. Find the key in Amplitude under Settings > Projects > your project > General.',
    );
    return;
  }

  // Experiment uses this project API key too, so flags need no separate deployment key.
  ready = amplitude.initAll(apiKey, {
    // Top level, not inside analytics.
    serverZone: process.env.NEXT_PUBLIC_AMPLITUDE_REGION?.toLowerCase() === 'eu' ? 'EU' : 'US',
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

// Resolves once initAll has finished, so amplitude.experiment() is available.
export function amplitudeReady() {
  return ready;
}

initAmplitude();

export { amplitude };

// Copy to lib/use-variant.ts in your app.
'use client';

import { useEffect, useState } from 'react';
import { amplitude, amplitudeReady } from '@/lib/amplitude';

let fetched: Promise<void> | undefined;

// One variant fetch per page load. A failed fetch resolves too, and variant() then falls back.
function fetchVariants() {
  fetched ??= amplitudeReady()
    .then(() => amplitude.experiment()?.fetch())
    .then(
      () => undefined,
      () => undefined,
    );
  return fetched;
}

export type Assignment<Payload> = { ready: boolean; variant?: string; payload?: Payload };

// ready is false until the fetch settles. Call this only where the variant is shown: reading it sends the exposure.
export function useVariant<Payload = unknown>(experimentKey: string): Assignment<Payload> {
  const [assignment, setAssignment] = useState<Assignment<Payload>>({ ready: false });

  useEffect(() => {
    let active = true;
    fetchVariants().then(() => {
      if (!active) return;
      const { key, payload } = amplitude.experiment()?.variant(experimentKey) ?? {};
      setAssignment({ ready: true, variant: key, payload: payload as Payload | undefined });
    });
    return () => {
      active = false;
    };
  }, [experimentKey]);

  return assignment;
}

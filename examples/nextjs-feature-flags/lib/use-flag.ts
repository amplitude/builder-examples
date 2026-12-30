// Copy to lib/use-flag.ts in your app.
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

export type Flag = { ready: boolean; variant?: string };

// ready is false until the fetch settles, so the page never shows one variant and then swaps it.
export function useFlag(flagKey: string): Flag {
  const [flag, setFlag] = useState<Flag>({ ready: false });

  useEffect(() => {
    let active = true;
    fetchVariants().then(() => {
      if (!active) return;
      // Reading the variant is what sends the exposure event.
      setFlag({ ready: true, variant: amplitude.experiment()?.variant(flagKey).value });
    });
    return () => {
      active = false;
    };
  }, [flagKey]);

  return flag;
}

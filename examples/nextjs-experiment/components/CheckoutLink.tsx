'use client';

import Link from 'next/link';
import { useVariant } from '@/lib/use-variant';

export function CheckoutLink() {
  const { ready, payload } = useVariant<{ label?: unknown }>('checkout-cta-copy');
  // Control's label until the variant settles, and whenever there is none: no key, a failed fetch, or not in the experiment.
  const label = typeof payload?.label === 'string' ? payload.label : 'Checkout';

  return (
    <p aria-busy={!ready}>
      <Link href="/checkout">{label}</Link>
    </p>
  );
}

'use client';

import { useState } from 'react';
import { amplitude } from '@/lib/amplitude';
import { useFlag } from '@/lib/use-flag';

export function CheckoutButtons() {
  const { ready, variant } = useFlag('new-checkout-flow');
  const [status, setStatus] = useState('');

  return (
    <div aria-busy={!ready} style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 24 }}>
      <button type="button" onClick={() => setStatus('Checkout started')}>
        Checkout
      </button>
      {ready && variant === 'on' && (
        <button
          type="button"
          onClick={() => {
            amplitude.track('Express Checkout Clicked');
            setStatus('Express checkout started');
          }}
        >
          Express checkout
        </button>
      )}
      {status && <p role="status">{status}</p>}
    </div>
  );
}

'use client';

import { useState } from 'react';
import { amplitude } from '@/lib/amplitude';

export function PlaceOrder() {
  const [placed, setPlaced] = useState(false);

  return (
    <>
      <button
        type="button"
        disabled={placed}
        onClick={() => {
          amplitude.track('Order Completed', { order_total: 12 });
          setPlaced(true);
        }}
      >
        Place order
      </button>
      {placed && <p role="status">Order placed</p>}
    </>
  );
}

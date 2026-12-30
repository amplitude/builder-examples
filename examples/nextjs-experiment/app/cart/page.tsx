import Link from 'next/link';
import { CheckoutLink } from '@/components/CheckoutLink';

export default function Cart() {
  return (
    <main>
      <h1>Your cart</h1>
      <p>1 x Rope toy, $12.00</p>
      <CheckoutLink />
      <Link href="/">Back home</Link>
    </main>
  );
}

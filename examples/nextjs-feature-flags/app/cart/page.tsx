import Link from 'next/link';
import { CheckoutButtons } from '@/components/CheckoutButtons';

export default function Cart() {
  return (
    <main>
      <h1>Your cart</h1>
      <p>1 x Rope toy, $12.00</p>
      <CheckoutButtons />
      <Link href="/">Back home</Link>
    </main>
  );
}

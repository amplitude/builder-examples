import Link from 'next/link';

export default function Home() {
  return (
    <main>
      <h1>Next.js feature flags</h1>
      <p>The cart shows an Express checkout button only to users the new-checkout-flow flag is on for.</p>
      <Link href="/cart">Go to your cart</Link>
    </main>
  );
}

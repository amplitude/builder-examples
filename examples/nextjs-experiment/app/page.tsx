import Link from 'next/link';

export default function Home() {
  return (
    <main>
      <h1>Next.js experiment</h1>
      <p>The cart&apos;s checkout link takes its label from the variant the checkout-cta-copy experiment assigns.</p>
      <Link href="/cart">Go to your cart</Link>
    </main>
  );
}

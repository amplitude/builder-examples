import Link from 'next/link';

export default function Landing() {
  return (
    <main>
      <h1>Landing page</h1>
      <p>The address bar should still show the utm_ parameters.</p>
      <Link href="/">Back home</Link>
    </main>
  );
}

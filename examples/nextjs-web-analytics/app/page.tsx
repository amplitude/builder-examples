import Link from 'next/link';

export default function Home() {
  return (
    <main>
      <h1>Next.js web analytics</h1>
      <p>Loading this page sends a page view. The link goes through a redirect that keeps its UTMs.</p>
      <Link href="/go?utm_source=newsletter&utm_medium=email&utm_campaign=launch">
        Open the campaign link
      </Link>
    </main>
  );
}

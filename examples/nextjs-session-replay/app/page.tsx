import Link from 'next/link';

export default function Home() {
  return (
    <main>
      <h1>Next.js session replay</h1>
      <p>This visit is being recorded. Open the profile page, fill in the form, then find the replay in Amplitude.</p>
      <Link href="/profile">Edit your profile</Link>
    </main>
  );
}

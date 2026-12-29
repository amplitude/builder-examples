import Link from 'next/link';
import { ProfileForm } from '@/components/ProfileForm';

export default function Profile() {
  return (
    <main>
      <h1>Your profile</h1>
      <p>What you type here is masked in the replay: it shows as asterisks.</p>
      <ProfileForm />
      <Link href="/">Back home</Link>
    </main>
  );
}

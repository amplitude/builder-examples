'use client';

import { useState, type FormEvent } from 'react';

export function ProfileForm() {
  const [saved, setSaved] = useState(false);

  function save(event: FormEvent<HTMLFormElement>) {
    // Stay on the page, so the typed values never reach the URL.
    event.preventDefault();
    setSaved(true);
  }

  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 12, maxWidth: 320, marginBottom: 24 }}>
      <label>
        Name <input name="name" type="text" autoComplete="off" />
      </label>
      <label>
        Email <input name="email" type="email" autoComplete="off" />
      </label>
      <button type="submit">Save profile</button>
      {saved && <p role="status">Saved</p>}
    </form>
  );
}

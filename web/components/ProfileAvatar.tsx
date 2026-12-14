'use client';
// The Discord picture on the signed-in home (2026-11-10, the guild lead: "looks like the discord picture is missing").
// The address comes from the sign-in profile, which Discord only refreshes at the next sign-in, and the CDN or a browser
// can refuse it. A picture that fails to load falls back to the name's first letter, never a broken-image icon.
// A picture that failed BEFORE the page's scripts loaded never reaches onError (the server-rendered <img> errors first),
// so on mount the component also checks whether the picture already failed: complete with no width (2026-12-13).
import { useEffect, useRef, useState } from 'react';

export default function ProfileAvatar({ src, name }: { src: string | null; name: string | null }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, [src]);
  const initial = (name ?? '').trim().charAt(0).toUpperCase() || '?';
  if (src && !failed) {
    return (
      <img ref={ref} src={src} alt="" width={48} height={48} onError={() => setFailed(true)}
        className="h-12 w-12 rounded-full border border-border object-cover" />
    );
  }
  return (
    <span aria-hidden data-avatar-fallback
      className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-panel text-lg text-gold">
      {initial}
    </span>
  );
}

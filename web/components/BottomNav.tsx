"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT, type Key } from "@/lib/i18n";

const items: { href: string; label: Key; icon: (p: { active: boolean }) => React.ReactElement }[] = [
  { href: "/", label: "trains", icon: TrainIcon },
  { href: "/board", label: "live", icon: BoardIcon },
  { href: "/map", label: "map", icon: MapIcon },
  { href: "/heatmap", label: "line", icon: GridIcon },
  { href: "/me", label: "you", icon: UserIcon },
];

export default function BottomNav() {
  const path = usePathname();
  const { t } = useT();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-xl">
        {items.map(({ href, label, icon: Icon }) => {
          const active = path === href;
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 text-xs ${active ? "text-ink font-semibold" : "text-muted"}`}
            >
              <Icon active={active} />
              {t(label)}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function TrainIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.7} strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="3" width="14" height="14" rx="3" />
      <path d="M5 11h14M9 21l-2-4M15 21l2-4" />
      <circle cx="9" cy="14" r="0.6" fill="currentColor" />
      <circle cx="15" cy="14" r="0.6" fill="currentColor" />
    </svg>
  );
}

function MapIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.7} strokeLinecap="round">
      <path d="M12 3v18" />
      <circle cx="12" cy="6" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="12" cy="18" r="1.6" />
      <rect x="4" y="8" width="4" height="3" rx="1" />
      <rect x="16" y="14" width="4" height="3" rx="1" />
    </svg>
  );
}

function GridIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.7} strokeLinecap="round">
      <path d="M4 5h16M4 10h16M4 15h16M4 20h16" />
      <path d="M9 3v19M15 3v19" opacity="0.5" />
    </svg>
  );
}

function UserIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.7} strokeLinecap="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </svg>
  );
}

function BoardIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.7} strokeLinecap="round">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M7 9h4M7 13h7M15 9h2M12 17v3M8 20h8" />
    </svg>
  );
}

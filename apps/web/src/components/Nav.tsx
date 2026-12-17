"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type NavLink = { href: string; label: string; group: string };

export function Nav({ links }: { links: NavLink[] }) {
  const path = usePathname();
  return (
    <nav>
      {links.map((l, i) => (
        <span key={l.href} className="nav-item">
          {l.group !== links[i - 1]?.group && <span className="nav-group">{l.group}</span>}
          <Link href={l.href} aria-current={path === l.href ? "page" : undefined}>
            {l.label}
          </Link>
        </span>
      ))}
    </nav>
  );
}

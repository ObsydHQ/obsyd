"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconHome, IconSend, IconReceive, IconSwap, IconUsers, IconSettings, IconShield } from "./Icons";
import { ObsydLogo } from "./ObsydLogo";
import { loadIdentity } from "@/lib/passkey";

const items = [
  { href: "/dashboard", label: "Home", Icon: IconHome },
  { href: "/goals", label: "Goals", Icon: IconShield },
  { href: "/send", label: "Send", Icon: IconSend },
  { href: "/swap", label: "Swap", Icon: IconSwap },
  { href: "/contacts", label: "Contacts", Icon: IconUsers },
  { href: "/settings", label: "Settings", Icon: IconSettings },
];

const sidebarItems = [
  { href: "/dashboard", label: "Dashboard", Icon: IconHome },
  { href: "/goals", label: "Goals", Icon: IconShield },
  { href: "/send", label: "Send", Icon: IconSend },
  { href: "/receive", label: "Receive", Icon: IconReceive },
  { href: "/swap", label: "Swap", Icon: IconSwap },
  { href: "/cash", label: "Cash", Icon: IconReceive },
  { href: "/contacts", label: "Contacts", Icon: IconUsers },
  { href: "/settings", label: "Settings", Icon: IconSettings },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

/** Mobile / tablet bottom navigation (hidden on desktop, where the sidebar shows). */
export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="o-nav o-fixednav" aria-label="Wallet">
      {items.map(({ href, label, Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            className={active ? "active" : ""}
            aria-current={active ? "page" : undefined}
            style={{ padding: "9px 8px" }}
          >
            <Icon width={20} height={20} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Desktop sidebar navigation (hidden below 1024px, where the bottom nav shows). */
export function Sidebar() {
  const pathname = usePathname();
  const [identity, setIdentity] = useState<string | null>(null);

  useEffect(() => {
    setIdentity(loadIdentity()?.identity ?? null);
  }, [pathname]);

  return (
    <aside className="o-sidebar">
      <Link href="/dashboard" className="o-sidebar-logo" aria-label="Obsyd dashboard">
        <ObsydLogo size={20} />
      </Link>
      <span className="o-pill o-sidebar-pill">Stellar Testnet</span>

      <nav className="o-sidebar-nav" aria-label="Wallet">
        {sidebarItems.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              className={active ? "active" : ""}
              aria-current={active ? "page" : undefined}
            >
              <Icon width={20} height={20} />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="o-sidebar-foot">
        {identity ? (
          <>
            <div className="o-label">Your wallet</div>
            <div className="o-mono o-sidebar-identity" title={identity}>
              {identity}
            </div>
          </>
        ) : (
          <p className="o-muted" style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.55 }}>
            Your fingerprint is your wallet. No seed phrase.
          </p>
        )}
      </div>
    </aside>
  );
}

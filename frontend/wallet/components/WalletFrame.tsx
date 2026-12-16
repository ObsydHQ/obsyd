import Link from "next/link";
import { Nav, Sidebar } from "./Nav";
import { ObsydLogo } from "./ObsydLogo";

export function WalletFrame({
  children,
  title,
  className,
}: {
  children: React.ReactNode;
  title?: string;
  /** Extra class on the content wrapper, used for per-page desktop layouts. */
  className?: string;
}) {
  return (
    <div className="o-app">
      <Sidebar />
      <main className="o-shell">
        <div className="o-topbar">
          <Link href="/dashboard">
            <ObsydLogo size={18} />
          </Link>
          <span className="o-pill">Testnet</span>
        </div>
        {title ? <h2 className="o-h1 o-page-title">{title}</h2> : null}
        <div className={className ? `o-content ${className}` : "o-content"}>{children}</div>
        <Nav />
      </main>
    </div>
  );
}

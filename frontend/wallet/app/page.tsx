import Link from "next/link";
import { ObsydLogo } from "@/components/ObsydLogo";
import { CreateWalletButton } from "@/components/CreateWalletButton";
import {
  IconFingerprint,
  IconShield,
  IconKey,
  IconSwap,
  IconUsers,
  IconSend,
  IconHome,
  IconReceive,
  IconSettings,
} from "@/components/Icons";
import { config } from "@/lib/config";

const explorerContract = `https://stellar.expert/explorer/testnet/contract/${config.goalVaultContract}`;

const steps = [
  {
    title: "Create your wallet",
    text: "Use your fingerprint or face. No seed phrase to write down. No password to forget.",
  },
  {
    title: "Save small-small",
    text: "Open a GoalVault box for rent, school, or business. Put money in when you can.",
  },
  {
    title: "Family can support you",
    text: "Share your support link. Family can add money to your box. They cannot remove money.",
  },
  {
    title: "Open with fingerprint",
    text: "When your lock date comes, only your fingerprint opens the box. You get a goal certificate.",
  },
];

const showcaseGroups = [
  {
    label: "Everyday money",
    features: [
      {
        Icon: IconHome,
        title: "Dashboard",
        text: "See your balance, your assets, and your recent activity in one place.",
        href: "/dashboard",
        cta: "Open dashboard",
      },
      {
        Icon: IconSend,
        title: "Send money",
        text: "Send XLM to any Stellar address, or pick a saved contact. You see the network fee before you confirm, and a link to the payment proof after.",
        href: "/send",
        cta: "Send money",
      },
      {
        Icon: IconReceive,
        title: "Receive with QR code",
        text: "Show your QR code or copy your address. Anybody can pay you fast, no typing long addresses.",
        href: "/receive",
        cta: "Receive money",
      },
      {
        Icon: IconUsers,
        title: "Contacts",
        text: "Save the people you pay often — name and address. Next time, just pick the name and send. No mistake with long addresses.",
        href: "/contacts",
        cta: "See contacts",
      },
    ],
  },
  {
    label: "Trade",
    features: [
      {
        Icon: IconSwap,
        title: "Swap tokens",
        text: "Swap on Soroswap inside Obsyd. Live price from the pool, price impact and minimum you will receive — all shown before you confirm.",
        href: "/swap",
        cta: "Swap tokens",
      },
      {
        Icon: IconShield,
        title: "GoalVault savings",
        text: "Locked savings boxes for rent, school, and business, inside the same wallet. Family can add money, only your fingerprint opens.",
        href: "/goals",
        cta: "See GoalVault",
      },
    ],
  },
  {
    label: "Safety and control",
    features: [
      {
        Icon: IconFingerprint,
        title: "Fingerprint is the key",
        text: "Face ID, fingerprint, or Windows Hello signs for you. The contract checks it on-chain — proven on testnet.",
        href: "/settings/passkeys",
        cta: "Passkeys and signers",
      },
      {
        Icon: IconShield,
        title: "Guardian recovery",
        text: "Lose your phone? Trusted guardians can help you recover your wallet, with a waiting time so nobody can rush it.",
        href: "/recover",
        cta: "Recovery",
      },
      {
        Icon: IconKey,
        title: "Session keys with limits",
        text: "Give an app a temporary key with a spending limit for each token. It cannot spend more than you allow, and it expires.",
        href: "/settings/security",
        cta: "Security",
      },
      {
        Icon: IconSettings,
        title: "Settings you understand",
        text: "Passkeys, recovery, security, and network — each page says plainly what is enforced and what is not.",
        href: "/settings",
        cta: "Open settings",
      },
    ],
  },
];

const appTiles = [
  { Icon: IconHome, label: "Home", href: "/dashboard" },
  { Icon: IconShield, label: "Goals", href: "/goals" },
  { Icon: IconSend, label: "Send", href: "/send" },
  { Icon: IconSwap, label: "Swap", href: "/swap" },
  { Icon: IconUsers, label: "Contacts", href: "/contacts" },
  { Icon: IconSettings, label: "Settings", href: "/settings" },
];

const goalFeatures = [
  {
    Icon: IconShield,
    title: "Locked goal boxes",
    text: "Rent box, school box, business box — each one separate, each with its own lock date.",
  },
  {
    Icon: IconUsers,
    title: "Family support link",
    text: "Anybody with the link can add money. Only you, the owner, can take money out.",
  },
  {
    Icon: IconKey,
    title: "Emergency unlock",
    text: "Big problem? Ask to open early, wait 24 hours, then open. You can cancel during the wait.",
  },
  {
    Icon: IconSend,
    title: "Save helper and streak",
    text: "Obsyd tells you how much to save each week. Miss a week and the plan adjusts for you.",
  },
];

const exampleGoals = [
  { name: "Rent", saved: "420", target: "600", pct: 70 },
  { name: "School fees", saved: "180", target: "300", pct: 60 },
  { name: "Business", saved: "95", target: "500", pct: 19 },
];

export default function LandingPage() {
  return (
    <main className="o-landing">
      <div className="o-topbar o-fade">
        <ObsydLogo size={22} />
        <span className="o-pill">Testnet</span>
      </div>

      {/* Hero */}
      <div className="o-landing-hero">
        <div className="o-fade o-fade-2">
          <h1 className="o-display">
            Obsyd — your fingerprint
            <br />
            is your wallet.
          </h1>
          <p className="o-muted o-landing-lead">
            No seed phrase. No password. Just your fingerprint, securing a smart
            contract wallet on <strong style={{ color: "var(--text)" }}>Stellar</strong>.
            Inside Obsyd, <strong style={{ color: "var(--text)" }}>GoalVault</strong> helps
            you save for rent, school, and business in a locked box only you can open.
          </p>
          <div className="o-landing-cta">
            <CreateWalletButton />
            <Link href="/goals" className="o-btn" style={{ alignSelf: "flex-start" }}>
              See GoalVault savings
            </Link>
          </div>
          <p className="o-muted" style={{ fontSize: "0.9rem", marginTop: 16 }}>
            Already have a wallet? <Link href="/recover" style={{ color: "var(--accent-hi)", fontWeight: 700 }}>Restore it here</Link>
            {" · "}or open your <Link href="/dashboard" style={{ color: "var(--accent-hi)", fontWeight: 700 }}>dashboard</Link>.
          </p>
        </div>

        <div className="o-card o-fade o-fade-3" aria-label="Example GoalVault savings boxes">
          <div className="o-between">
            <div className="o-h2">GoalVault boxes</div>
            <span className="o-pill">Example</span>
          </div>
          <div className="o-stack" style={{ gap: 20, marginTop: 20 }}>
            {exampleGoals.map((g) => (
              <div key={g.name}>
                <div className="o-between">
                  <span style={{ fontWeight: 700 }}>{g.name}</span>
                  <span className="o-muted" style={{ fontSize: "0.9rem" }}>
                    {g.saved} / {g.target} XLM
                  </span>
                </div>
                <div className="o-goal-bar" role="img" aria-label={`${g.name}: ${g.pct}% saved`}>
                  <span style={{ width: `${g.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
          <p className="o-muted" style={{ fontSize: "0.88rem", lineHeight: 1.55, marginTop: 20 }}>
            Locked safe. Family can add money. Only your fingerprint can open the box.
          </p>
        </div>
      </div>

      {/* How it works */}
      <section aria-labelledby="how">
        <div className="o-label">How it works</div>
        <h2 id="how" className="o-h1" style={{ marginTop: 8 }}>Simple, step by step</h2>
        <div className="o-landing-steps">
          {steps.map((s, i) => (
            <article key={s.title} className="o-card">
              <div className="o-step-num" aria-hidden="true">{i + 1}</div>
              <h3 className="o-h2">{s.title}</h3>
              <p className="o-muted" style={{ lineHeight: 1.6, fontSize: "0.95rem" }}>{s.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Everything inside Obsyd */}
      <section aria-labelledby="obsyd">
        <div className="o-label">The wallet</div>
        <h2 id="obsyd" className="o-h1" style={{ marginTop: 8 }}>Everything inside Obsyd</h2>
        <p className="o-muted o-landing-lead">
          One wallet for your everyday money: send, receive, swap, save, and
          keep your people close — all opened by your fingerprint.
        </p>

        <div className="o-card o-app-preview" aria-label="Obsyd app menu">
          <div className="o-between">
            <div className="o-h2">Inside the app</div>
            <span className="o-pill">Tap to open</span>
          </div>
          <div className="o-app-tiles">
            {appTiles.map(({ Icon, label, href }) => (
              <Link key={label} href={href} className="o-app-tile">
                <span className="o-tile-ico">
                  <Icon width={22} height={22} />
                </span>
                <span>{label}</span>
              </Link>
            ))}
          </div>
        </div>

        {showcaseGroups.map((group) => (
          <div key={group.label} style={{ marginTop: 36 }}>
            <h3 className="o-h2">{group.label}</h3>
            <div className="o-landing-grid">
              {group.features.map(({ Icon, title, text, href, cta }) => (
                <Link key={title} href={href} className="o-card o-card-hover o-feature-link">
                  <span className="o-tile-ico" style={{ width: 46, height: 46, borderRadius: "50%", display: "grid", placeItems: "center", background: "var(--bg-2)", boxShadow: "var(--shadow-inset-sm)", color: "var(--accent-hi)" }}>
                    <Icon width={22} height={22} />
                  </span>
                  <span className="o-h2" style={{ marginTop: 16, display: "block" }}>{title}</span>
                  <span className="o-muted" style={{ lineHeight: 1.6, fontSize: "0.95rem", display: "block", marginTop: 6 }}>{text}</span>
                  <span className="o-feature-cta">{cta} →</span>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </section>

      {/* GoalVault integrated */}
      <section aria-labelledby="goalvault">
        <div className="o-label">New inside Obsyd</div>
        <h2 id="goalvault" className="o-h1" style={{ marginTop: 8 }}>
          GoalVault — save with discipline
        </h2>
        <p className="o-muted o-landing-lead">
          Your money, your locked box, only you open it. No group rotation, nobody
          can collect early and run away. When you finish a goal, you get a
          certificate as proof.
        </p>
        <div className="o-landing-grid">
          {goalFeatures.map(({ Icon, title, text }) => (
            <article key={title} className="o-card o-card-hover">
              <span className="o-tile-ico" style={{ width: 46, height: 46, borderRadius: "50%", display: "grid", placeItems: "center", background: "var(--bg-2)", boxShadow: "var(--shadow-inset-sm)", color: "var(--accent-hi)" }}>
                <Icon width={22} height={22} />
              </span>
              <h3 className="o-h2" style={{ marginTop: 16 }}>{title}</h3>
              <p className="o-muted" style={{ lineHeight: 1.6, fontSize: "0.95rem" }}>{text}</p>
            </article>
          ))}
        </div>
        <div style={{ marginTop: 24, display: "flex", flexWrap: "wrap", gap: 14 }}>
          <Link href="/goals/new" className="o-btn o-btn-primary">Create a savings goal</Link>
          <Link href="/goals" className="o-btn">See my goals</Link>
        </div>
      </section>

      {/* Proof + honest notes */}
      <section aria-labelledby="proof">
        <div className="o-label">Proof, not promises</div>
        <h2 id="proof" className="o-h1" style={{ marginTop: 8 }}>Live on Stellar testnet</h2>
        <div className="o-landing-grid">
          <article className="o-card">
            <h3 className="o-h2">GoalVault contract</h3>
            <p className="o-muted" style={{ lineHeight: 1.6, fontSize: "0.95rem" }}>
              The savings box contract is deployed and tested on testnet: early open
              is blocked, family support works, emergency wait works.
            </p>
            <p className="o-mono" style={{ fontSize: "0.78rem", wordBreak: "break-all" }}>
              {config.goalVaultContract}
            </p>
            <a href={explorerContract} target="_blank" rel="noreferrer" className="o-btn" style={{ marginTop: 8 }}>
              See contract on explorer
            </a>
          </article>
          <article className="o-card">
            <h3 className="o-h2">Honest notes</h3>
            <ul className="o-muted" style={{ lineHeight: 1.7, fontSize: "0.95rem", paddingLeft: 18, margin: "10px 0 0" }}>
              <li>Testnet only for now. Not audited yet.</li>
              <li>Private goal hides your balance in the app. On-chain money is public.</li>
              <li>Round-up saving is a demo.</li>
              <li>Cash out to naira is a future plan. It needs a licensed partner first.</li>
            </ul>
          </article>
        </div>
      </section>

      {/* Final CTA */}
      <section aria-labelledby="start" style={{ textAlign: "center" }}>
        <h2 id="start" className="o-display" style={{ fontSize: "clamp(2rem, 6vw, 3rem)" }}>
          Start saving today.
        </h2>
        <p className="o-muted o-landing-lead" style={{ margin: "14px auto 24px" }}>
          Create your Obsyd wallet with your fingerprint, then open your first GoalVault box.
        </p>
        <div className="o-landing-cta" style={{ margin: "0 auto" }}>
          <CreateWalletButton />
          <Link href="/goals/new" className="o-btn" style={{ alignSelf: "flex-start" }}>
            Create a savings goal
          </Link>
        </div>
      </section>

      <footer className="o-muted" style={{ marginTop: 72, textAlign: "center", fontSize: "0.82rem", lineHeight: 1.7 }}>
        Obsyd · open-source · MIT · Stellar Soroban
        <br />
        GoalVault built inside Obsyd for Stellar Hacks: Full Orbit.
      </footer>
    </main>
  );
}

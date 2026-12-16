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

const exampleGoals = [
  { name: "Rent", saved: "420", target: "600", pct: 70, when: "Opens 1 Mar" },
  { name: "School fees", saved: "180", target: "300", pct: 60, when: "Opens 15 Jan" },
  { name: "Business", saved: "95", target: "500", pct: 19, when: "Opens 1 Jun" },
];

const trustFacts = [
  { value: "Live", label: "GoalVault contract on Stellar testnet" },
  { value: "166", label: "Automated tests passing (59 contract + 107 app)" },
  { value: "MIT", label: "Open-source. Anybody can read the code" },
  { value: "0", label: "Seed phrases to write down or lose" },
];

const journey = [
  {
    title: "Create your wallet with your fingerprint",
    text: "Tap create, confirm with Face ID, fingerprint, or Windows Hello, and your Obsyd wallet exists. There is no 12-word seed phrase to copy onto paper, hide in a drawer, and pray nobody finds. Your device holds the passkey, and the wallet contract knows how to check it.",
  },
  {
    title: "Put money in and see it clearly",
    text: "Receive with a QR payment link, watch your balance and recent activity on the dashboard, keep your people in contacts, and try practice cash in/out through Stellar's test anchor. Everything you need for everyday money is in one place, in plain words.",
  },
  {
    title: "Save small-small in GoalVault",
    text: "Open a locked box for rent, school fees, or your business — in XLM or practice USDC dollars, with ready templates, a weekly reminder, and auto-save: approve a capped temporary key with your fingerprint and the weekly save runs when you open Obsyd on save day. Share a support link or QR code and family can add money too — with their Varial (formerly Freighter) wallet or a free test wallet — but only you can ever take money out.",
  },
  {
    title: "Open the box with your fingerprint",
    text: "When your lock date arrives, confirm with your fingerprint and the money is yours again, with a shareable goal certificate as proof you finished. Need it early for a real emergency? Ask, wait 24 hours, then open — and you can cancel any time during the wait.",
  },
];

const faqs = [
  {
    q: "Do I really not need a seed phrase?",
    a: "Correct. Most wallets give you 12 or 24 words and say: lose these words, lose your money forever. Obsyd works differently. Your fingerprint or face, through a passkey on your device, is how you approve things. The wallet contract on Stellar checks that fingerprint approval itself — it is not just an app login screen that a thief can walk around.",
  },
  {
    q: "What happens if I lose my phone?",
    a: "This is what guardian recovery is for. You choose trusted people as guardians ahead of time. If your phone is gone, guardians help start recovery to a new device. Recovery has a waiting time built in, so it cannot be rushed through in secret — if somebody tries to abuse it, there is time to notice and cancel.",
  },
  {
    q: "Can my family steal from my GoalVault box?",
    a: "No. The support link only lets people put money IN. Taking money OUT always needs the owner's fingerprint, and the contract enforces that rule, not just the app screen. Family can help you reach your goal faster, but the box still belongs to you alone.",
  },
  {
    q: "Can I open my savings box early?",
    a: "Not by accident, and not on impulse — that is the point of the lock. Before your lock date, the contract refuses to release the money. For a real emergency there is an emergency unlock: you ask, then you wait 24 hours, then your fingerprint can open it. During the wait you can cancel and keep saving. The wait stops panic decisions and gives you protection if somebody pressures you.",
  },
  {
    q: "Is this real money?",
    a: "Not yet. Obsyd and GoalVault are running on Stellar testnet, which uses test money with no real value. That is deliberate: everything can be tested in the open — the contract, the fingerprint checks, the savings lock — before real money is ever involved. The code is also not audited yet, and we say so plainly.",
  },
  {
    q: "Can I cash out to naira?",
    a: "Not today. Turning crypto into naira in a bank account needs a licensed partner who handles identity checks and banking rules. We will not pretend that partner exists before it does. Today you can try practice cash in/out with Stellar's test anchor — no real cash moves — while GoalVault proves the saving part works safely on testnet.",
  },
  {
    q: "What is a session key, in simple words?",
    a: "Sometimes an app needs to do small things for you without asking for your fingerprint every time. A session key is a temporary key you give that app, with a spending limit for each token and an expiry time. GoalVault auto-save uses one: your fingerprint approves a weekly cap, the temporary key saves on save day when you open Obsyd, and it expires in 7 days unless you renew. It is like giving a trusted person a small amount of cash for one errand — not your whole wallet. It cannot change your wallet's security settings, and you can revoke it any time.",
  },
];

function CheckList({ items }: { items: string[] }) {
  return (
    <ul className="o-checks">
      {items.map((item) => (
        <li key={item}>
          <span aria-hidden="true" className="o-check-mark">✓</span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function FeatureCopy({
  label,
  title,
  paragraphs,
  checks,
  href,
  cta,
}: {
  label: string;
  title: string;
  paragraphs: string[];
  checks: string[];
  href: string;
  cta: string;
}) {
  return (
    <div>
      <div className="o-label o-label-accent">{label}</div>
      <h3 className="o-feature-title">{title}</h3>
      {paragraphs.map((p) => (
        <p key={p.slice(0, 32)} className="o-feature-text">{p}</p>
      ))}
      <CheckList items={checks} />
      <Link href={href} className="o-btn o-feature-btn">{cta} →</Link>
    </div>
  );
}

export default function LandingPage() {
  return (
    <main className="o-landing">
      {/* ── Top navigation ─────────────────────────────────────────────── */}
      <header className="o-landing-nav o-fade">
        <ObsydLogo size={20} />
        <nav className="o-landing-links" aria-label="Landing page sections">
          <a href="#wallet">Wallet</a>
          <a href="#everyday">Everyday money</a>
          <a href="#safety">Safety</a>
          <a href="#goalvault">GoalVault</a>
          <a href="#faq">Questions</a>
        </nav>
        <span className="o-pill">Stellar testnet</span>
      </header>

      {/* ── Hero ───────────────────────────────────────────────────────── */}
      <div className="o-hero-glow" aria-hidden="true" />
      <section className="o-landing-hero" aria-labelledby="hero-title">
        <div className="o-fade o-fade-2">
          <div className="o-trust-pills" aria-label="Obsyd facts">
            <span>Stellar Soroban</span>
            <span>Passkey wallet</span>
            <span>Open-source · MIT</span>
            <span>Testnet</span>
          </div>
          <h1 id="hero-title" className="o-display o-hero-title">
            Your fingerprint
            <br />
            <span className="o-hero-accent">is your wallet.</span>
          </h1>
          <p className="o-landing-lead o-hero-lead">
            Obsyd is a smart-contract wallet on <strong>Stellar</strong> that you open
            with your fingerprint or face. No seed phrase to lose. No password to
            forget. Send, receive, swap, and save — and inside Obsyd,{" "}
            <strong>GoalVault</strong> locks your savings for rent, school, and
            business in a box only you can open.
          </p>
          <div className="o-landing-cta">
            <CreateWalletButton />
            <Link href="/goals" className="o-btn o-btn-hero-secondary">
              See GoalVault savings
            </Link>
          </div>
          <p className="o-hero-note">
            Already have a wallet?{" "}
            <Link href="/recover">Restore it here</Link>
            {" · "}or open your <Link href="/dashboard">dashboard</Link>.
          </p>
        </div>

        {/* Hero app mock */}
        <div className="o-phone o-fade o-fade-3" aria-label="Example Obsyd app screen">
          <div className="o-phone-notch" aria-hidden="true" />
          <div className="o-between">
            <ObsydLogo size={15} />
            <span className="o-pill">Example</span>
          </div>
          <div className="o-phone-balance">
            <span className="o-label">Balance · testnet</span>
            <div className="o-balance">1,240<small>XLM</small></div>
            <span className="o-phone-sub">≈ your money, one clear number</span>
          </div>
          <div className="o-phone-actions" aria-hidden="true">
            <span><IconSend width={18} height={18} />Send</span>
            <span><IconReceive width={18} height={18} />Receive</span>
            <span><IconSwap width={18} height={18} />Swap</span>
            <span><IconUsers width={18} height={18} />Contacts</span>
          </div>
          <div className="o-phone-goals">
            <div className="o-between">
              <strong>GoalVault boxes</strong>
              <span className="o-pill">Locked safe</span>
            </div>
            {exampleGoals.map((g) => (
              <div key={g.name} className="o-phone-goal">
                <div className="o-between">
                  <span className="o-phone-goal-name">{g.name}</span>
                  <span className="o-muted">{g.saved} / {g.target} XLM</span>
                </div>
                <div className="o-goal-bar" role="img" aria-label={`${g.name}: ${g.pct}% saved`}>
                  <span style={{ width: `${g.pct}%` }} />
                </div>
                <span className="o-phone-goal-when">{g.pct}% saved · {g.when}</span>
              </div>
            ))}
          </div>
          <div className="o-phone-unlock">
            <span className="o-phone-finger" aria-hidden="true">
              <IconFingerprint width={22} height={22} />
            </span>
            <div>
              <strong>Confirm with fingerprint</strong>
              <span>Only you can open your box</span>
            </div>
            <span className="o-phone-check" aria-hidden="true">✓</span>
          </div>
        </div>
      </section>

      {/* ── True-facts strip ───────────────────────────────────────────── */}
      <section className="o-facts" aria-label="Obsyd and GoalVault facts">
        {trustFacts.map((f) => (
          <div key={f.label} className="o-fact">
            <span className="o-fact-value">{f.value}</span>
            <span className="o-fact-label">{f.label}</span>
          </div>
        ))}
      </section>

      {/* ── Fingerprint wallet ─────────────────────────────────────────── */}
      <section id="wallet" aria-labelledby="wallet-title">
        <div className="o-section-head">
          <div className="o-label o-label-accent">The wallet</div>
          <h2 id="wallet-title" className="o-section-title">
            A wallet you cannot lose the keys to
          </h2>
          <p className="o-section-lead">
            Crypto wallets have scared people for years with one rule: write down
            these secret words, and if you lose them, your money is gone forever.
            Obsyd removes that fear. Your fingerprint or face is the key, and the
            wallet contract on Stellar checks it directly.
          </p>
        </div>
        <div className="o-split">
          <FeatureCopy
            label="Fingerprint is the key"
            title="No seed phrase. No password. Just you."
            paragraphs={[
              "When you approve something in Obsyd — sending money, swapping, opening a savings box — your device asks for your fingerprint, Face ID, or Windows Hello. That approval is sent to your wallet contract on Stellar, and the contract itself verifies it before anything moves. This check happens on-chain, in the open, not hidden inside one company's server.",
              "Why does that matter? Because there is no secret phrase for a scammer to trick out of you, no paper in a drawer for a thief to find, and no password to reuse on a fake website. Even if somebody steals your phone, they still do not have your fingerprint. And because the contract does the checking, the rules hold even if the app screen is bypassed.",
            ]}
            checks={[
              "Face ID, fingerprint, or Windows Hello approves every action",
              "The contract verifies your approval on-chain — proven on testnet",
              "Nothing secret to write down, screenshot, or leak",
              "Your wallet address is derived from your passkey, so it is yours before you even finish setting up",
            ]}
            href="/settings/passkeys"
            cta="See passkeys and signers"
          />
          <div className="o-compare" aria-label="Old wallet compared with Obsyd">
            <article className="o-card o-compare-old">
              <div className="o-label">The old way</div>
              <h3 className="o-h2" style={{ marginTop: 10 }}>12 secret words on paper</h3>
              <p className="o-feature-text">
                Lose the paper, lose the money. Photograph it, and anybody who sees
                the photo owns your wallet. Scammers ask for the words every day —
                and one mistake empties everything.
              </p>
              <div className="o-seed-words" aria-hidden="true">
                {["river", "banana", "orbit", "pencil", "harvest", "velvet", "candle", "mirror", "tiger", "window", "garlic", "planet"].map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>
            </article>
            <article className="o-card o-compare-new">
              <div className="o-label o-label-accent">The Obsyd way</div>
              <h3 className="o-h2" style={{ marginTop: 10 }}>Your fingerprint, checked on-chain</h3>
              <p className="o-feature-text">
                Nothing to write down. Nothing to type into a fake website. Your
                device holds the passkey, your fingerprint approves, and the
                contract confirms it is really you before money moves.
              </p>
              <div className="o-compare-finger">
                <span className="o-phone-finger" aria-hidden="true">
                  <IconFingerprint width={26} height={26} />
                </span>
                <div>
                  <strong>Approved by you</strong>
                  <span>Verified by the contract on Stellar</span>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* ── Everyday money ─────────────────────────────────────────────── */}
      <section id="everyday" aria-labelledby="everyday-title">
        <div className="o-section-head">
          <div className="o-label o-label-accent">Everyday money</div>
          <h2 id="everyday-title" className="o-section-title">
            Everything inside Obsyd
          </h2>
          <p className="o-section-lead">
            One wallet for your daily money: see your balance, send to your people,
            receive with a QR code, swap tokens, and save with discipline. Each
            screen explains itself in plain words, and each action ends with proof
            you can check.
          </p>
        </div>

        {/* Dashboard */}
        <div className="o-split">
          <div className="o-mock" aria-label="Example dashboard">
            <div className="o-mock-head">
              <span><IconHome width={18} height={18} /> Dashboard</span>
              <span className="o-pill">Example</span>
            </div>
            <span className="o-label">Balance · testnet</span>
            <div className="o-balance o-mock-balance">1,240<small>XLM</small></div>
            <div className="o-mock-rows">
              <div><span>XLM</span><strong>1,240.00</strong></div>
              <div><span>GoalVault locked</span><strong>695.00</strong></div>
              <div><span>Recent: family support</span><strong className="o-good">+25 XLM</strong></div>
              <div><span>Recent: swap</span><strong>−40 XLM</strong></div>
            </div>
          </div>
          <FeatureCopy
            label="Dashboard"
            title="Your money, one clear home"
            paragraphs={[
              "Open Obsyd and you immediately see the things that matter: your balance, the assets you hold, and your recent activity. No digging through menus, no confusing numbers. If money came in or went out, it is there in your activity, so you always know where you stand.",
              "This sounds simple, but it is where trust starts. A wallet you cannot understand is a wallet you cannot trust with rent money. Obsyd's home screen is built to answer three questions in seconds: how much do I have, what changed, and what can I do next?",
            ]}
            checks={[
              "Balance and assets at a glance",
              "Recent activity so nothing moves in secret",
              "Quick paths to send, receive, swap, and goals",
            ]}
            href="/dashboard"
            cta="Open dashboard"
          />
        </div>

        {/* Send + Contacts */}
        <div className="o-split o-split-flip">
          <FeatureCopy
            label="Send money · Contacts"
            title="Send to people, not long addresses"
            paragraphs={[
              "A Stellar address is a long string of letters and numbers. One wrong character and your money can go to the wrong place. Obsyd fixes this the human way: save the people you pay often as contacts, with their name and address. Next time you send, you pick a name you recognise — “Mama”, “Landlord”, “Tunde” — instead of pasting a scary address and hoping.",
              "Before you confirm, Obsyd shows the network fee clearly, so there are no surprise costs. You approve with your fingerprint, and after the payment you get a link to the proof on the Stellar explorer, so both you and the receiver can verify it arrived.",
            ]}
            checks={[
              "Pick a saved contact by name — no address mistakes",
              "Network fee shown before you confirm, never after",
              "Fingerprint approval, then a public proof link",
              "Contacts are easy to add and delete",
            ]}
            href="/send"
            cta="Send money"
          />
          <div className="o-mock" aria-label="Example send screen">
            <div className="o-mock-head">
              <span><IconSend width={18} height={18} /> Send money</span>
              <span className="o-pill">Example</span>
            </div>
            <div className="o-mock-rows">
              <div><span>To</span><strong>Mama (saved contact)</strong></div>
              <div><span>Amount</span><strong>50 XLM</strong></div>
              <div><span>Network fee</span><strong>0.00001 XLM</strong></div>
              <div><span>Approval</span><strong>Fingerprint</strong></div>
            </div>
            <div className="o-mock-success">
              <span aria-hidden="true">✓</span>
              <div>
                <strong>Payment confirmed</strong>
                <span>View proof on StellarExpert</span>
              </div>
            </div>
            <div className="o-mock-contacts" aria-hidden="true">
              <span>☺ Mama</span><span>☺ Landlord</span><span>☺ Tunde</span><span>☺ Aisha</span>
            </div>
          </div>
        </div>

        {/* Receive */}
        <div className="o-split">
          <div className="o-mock o-mock-center" aria-label="Example receive screen">
            <div className="o-mock-head">
              <span><IconReceive width={18} height={18} /> Receive</span>
              <span className="o-pill">Example</span>
            </div>
            <div className="o-qr" aria-hidden="true">
              {Array.from({ length: 81 }, (_, i) => (
                <span key={i} className={(i * 37 + 11) % 5 < 2 || i < 9 || i % 9 === 0 ? "on" : ""} />
              ))}
            </div>
            <strong>My Stellar address</strong>
            <span className="o-mono o-mock-address">G…your-address…XLM</span>
            <span className="o-btn o-mock-btn">Copy address</span>
          </div>
          <FeatureCopy
            label="Receive money"
            title="Get paid with a QR code"
            paragraphs={[
              "When somebody wants to pay you, you should not have to read out a long address over the phone or copy it into a chat and hope it survives. Obsyd shows your receiving address as a QR code. The other person scans it, the address fills in correctly by itself, and the money comes straight to your wallet.",
              "Prefer to share it as text? One tap copies your address. Either way, receiving is the easy direction: anybody can send money to you, and only your fingerprint can ever move it out again.",
            ]}
            checks={[
              "QR code anybody can scan to pay you",
              "One-tap copy for sharing your address",
              "Your smart-wallet identity comes from your passkey",
            ]}
            href="/receive"
            cta="Receive money"
          />
        </div>

        {/* Swap */}
        <div className="o-split o-split-flip">
          <FeatureCopy
            label="Swap tokens"
            title="Swap inside the wallet, with the price in the open"
            paragraphs={[
              "Sometimes you hold one token and need another. Obsyd connects to Soroswap, a Stellar exchange, right inside the wallet — no sending your money to a separate website and hoping it comes back. You choose what to swap, and Obsyd asks the pool for a live price before you commit to anything.",
              "The important part is honesty before you confirm. Obsyd shows the price impact — how much your trade itself moves the price — and the minimum amount you will receive. If the numbers look bad, you simply do not confirm. No hidden spread, no surprise after the fact.",
            ]}
            checks={[
              "Live quote from the Soroswap pool",
              "Price impact and minimum received shown first",
              "Swap stays inside your fingerprint wallet",
              "Test tokens available to practise safely on testnet",
            ]}
            href="/swap"
            cta="Swap tokens"
          />
          <div className="o-mock" aria-label="Example swap screen">
            <div className="o-mock-head">
              <span><IconSwap width={18} height={18} /> Swap</span>
              <span className="o-pill">Example</span>
            </div>
            <div className="o-swap-box">
              <span className="o-label">You swap</span>
              <div className="o-between"><strong>100 XLM</strong><span className="o-muted">Balance 1,240</span></div>
            </div>
            <div className="o-swap-arrow" aria-hidden="true">↓</div>
            <div className="o-swap-box">
              <span className="o-label">You receive</span>
              <div className="o-between"><strong>≈ 98.4 tokens</strong><span className="o-muted">Live pool price</span></div>
            </div>
            <div className="o-mock-rows">
              <div><span>Price impact</span><strong>0.12%</strong></div>
              <div><span>Minimum received</span><strong>97.9 tokens</strong></div>
              <div><span>Pool liquidity</span><strong>Shown before confirm</strong></div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Safety ─────────────────────────────────────────────────────── */}
      <section id="safety" aria-labelledby="safety-title">
        <div className="o-section-head">
          <div className="o-label o-label-accent">Safety and control</div>
          <h2 id="safety-title" className="o-section-title">
            Easy to use, hard to abuse
          </h2>
          <p className="o-section-lead">
            A wallet for real life must survive real life: a lost phone, an app
            that needs limited access, a setting you do not understand. Obsyd is
            built for those days, with rules enforced by the contract — not by
            promises.
          </p>
        </div>

        <div className="o-split">
          <div className="o-mock" aria-label="Example guardian recovery">
            <div className="o-mock-head">
              <span><IconShield width={18} height={18} /> Guardian recovery</span>
              <span className="o-pill">Example</span>
            </div>
            <ol className="o-timeline">
              <li><strong>Phone is lost</strong><span>Your money is still in your wallet contract. It did not live inside the phone.</span></li>
              <li><strong>Guardians help</strong><span>Trusted people you chose earlier confirm it is really you.</span></li>
              <li><strong>Waiting time runs</strong><span>Recovery cannot be rushed. There is time to spot and cancel abuse.</span></li>
              <li><strong>New device, same wallet</strong><span>You are back in, with your balance and goals intact.</span></li>
            </ol>
          </div>
          <FeatureCopy
            label="Guardian recovery"
            title="Lose your phone, not your money"
            paragraphs={[
              "Phones get lost, stolen, and dropped in water. In an old-style wallet, losing the phone and the seed phrase together means the money is gone forever. Obsyd separates your money from your device: the wallet lives in a contract on Stellar, and your phone is just one way to approve things.",
              "You choose trusted guardians — family or close friends — while everything is calm. If the bad day comes, they help you recover onto a new device. The recovery includes a waiting period, so even guardians cannot move fast in secret. Safety and recoverability, together, instead of choosing one.",
            ]}
            checks={[
              "Your money lives in the contract, not inside the phone",
              "Guardians you choose, before you ever need them",
              "Waiting time stops rushed, secret recovery",
              "Recovery can be cancelled if it looks wrong",
            ]}
            href="/recover"
            cta="See recovery"
          />
        </div>

        <div className="o-split o-split-flip">
          <FeatureCopy
            label="Session keys with limits"
            title="Give an app a small key, never your whole wallet"
            paragraphs={[
              "Some apps need to act for you repeatedly — small payments, game moves, subscriptions. Asking for your fingerprint every single time would be painful, but handing over full control would be dangerous. Session keys are the middle path: a temporary key, created after your fingerprint approval, that can only spend up to a limit you set for each token, and only until it expires.",
              "Think of it like this: instead of giving somebody your house key, you give them a small amount of cash for one errand. A session key cannot change your wallet's security, cannot raise its own limit, and stops working when it expires. You can also revoke it. Convenience, with a hard ceiling.",
            ]}
            checks={[
              "Spending limit for each token, set by you",
              "Expiry time — the key stops working on its own",
              "Cannot change wallet security settings",
              "Revoke it any time",
            ]}
            href="/settings/security"
            cta="See security"
          />
          <div className="o-mock" aria-label="Example session key limit">
            <div className="o-mock-head">
              <span><IconKey width={18} height={18} /> Session key</span>
              <span className="o-pill">Example</span>
            </div>
            <div className="o-mock-rows">
              <div><span>Given to</span><strong>GoalVault auto-save</strong></div>
              <div><span>Spend limit</span><strong>5 XLM / week</strong></div>
              <div><span>Expires</span><strong>In 7 days</strong></div>
              <div><span>Can change security?</span><strong className="o-good">Never</strong></div>
            </div>
            <span className="o-label" style={{ marginTop: 18, display: "block" }}>Used this week · 5 of 5 XLM</span>
            <div className="o-goal-bar" role="img" aria-label="Session key used 100% of its weekly limit">
              <span style={{ width: "100%" }} />
            </div>
            <p className="o-mock-note">
              When the limit is reached, the contract says no — even if the app asks nicely.
            </p>
          </div>
        </div>

        <div className="o-split">
          <div className="o-mock" aria-label="Example settings">
            <div className="o-mock-head">
              <span><IconSettings width={18} height={18} /> Settings</span>
              <span className="o-pill">Example</span>
            </div>
            <div className="o-mock-rows">
              <div><span>Passkeys and signers</span><strong>Register and deploy</strong></div>
              <div><span>Guardians and restore</span><strong>Your trusted people</strong></div>
              <div><span>Security</span><strong>What is enforced</strong></div>
              <div><span>Network</span><strong>Testnet (current)</strong></div>
            </div>
            <p className="o-mock-note">
              Every settings page says plainly what is enforced on-chain and what is not.
            </p>
          </div>
          <FeatureCopy
            label="Settings you understand"
            title="Control without the confusion"
            paragraphs={[
              "Wallet settings are usually where confidence goes to die: strange words, hidden switches, and no idea what any of it does. Obsyd's settings are organised around questions a real person asks. Who can sign for this wallet? Who are my guardians? What is actually enforced by the contract, and what is only the app being careful?",
              "That honesty is a feature. If something is protected on-chain, the page says so. If something depends on your device, it says that too. You should never have to guess how safe your money is.",
            ]}
            checks={[
              "Passkeys and signers in one clear place",
              "Guardians and restore, explained before you need them",
              "“What is enforced, what is not” — stated plainly",
              "Network shown openly: testnet today",
            ]}
            href="/settings"
            cta="Open settings"
          />
        </div>
      </section>

      {/* ── GoalVault ──────────────────────────────────────────────────── */}
      <section id="goalvault" aria-labelledby="goalvault-title">
        <div className="o-goalvault-panel">
          <div className="o-section-head o-section-head-left">
            <div className="o-label o-label-accent">New inside Obsyd</div>
            <h2 id="goalvault-title" className="o-section-title">
              GoalVault — save with discipline
            </h2>
            <p className="o-section-lead">
              Saving is hard when the money sits where you can spend it. GoalVault
              gives each goal its own locked box inside your Obsyd wallet: rent in
              one box, school fees in another, business money in a third. You save
              small-small, family can support you, and the box only opens on your
              lock date — with your fingerprint.
            </p>
          </div>

          <div className="o-split o-goalvault-split">
            <div>
              <h3 className="o-feature-title">Your money, your box, only you open it</h3>
              <p className="o-feature-text">
                GoalVault is personal saving, not group rotation. In ajo-style
                saving, one person collects early and everybody else must trust
                them to keep paying — if they run away, the rest lose. GoalVault
                removes that risk completely: there is no rotation, no collector,
                and nobody else can touch your box.
              </p>
              <p className="o-feature-text">
                The lock is enforced by the GoalVault contract on Stellar, not by
                willpower. Before your date, even you cannot open the box on
                impulse. For a true emergency, you can request an early unlock —
                then wait 24 hours, with the freedom to cancel during the wait.
                And when you reach your goal, you receive a certificate: on-chain
                proof of what you saved and finished.
              </p>
              <CheckList
                items={[
                  "Separate locked boxes in XLM or practice USDC dollars, each with its own lock date",
                  "Rent, school, business and emergency templates with weekly reminders",
                  "Family support link + QR code: they can add money with Varial or a free test wallet, never remove it",
                  "Save helper tells you the weekly amount; miss a week and it adjusts",
                  "Auto-save every week with a capped temporary key — fingerprint approves, cap and expiry enforced on-chain",
                  "Dollar estimate from the Reflector oracle — estimate only, clearly labelled",
                  "Emergency unlock with a 24-hour wait you can cancel",
                  "Shareable goal certificate when you finish — proof, not just a badge",
                ]}
              />
              <div className="o-landing-cta" style={{ marginTop: 22 }}>
                <Link href="/goals/new" className="o-btn o-btn-primary">Create a savings goal</Link>
                <Link href="/goals" className="o-btn">See my goals</Link>
              </div>
            </div>

            <div className="o-mock o-goalvault-mock" aria-label="Example GoalVault boxes">
              <div className="o-mock-head">
                <span><IconShield width={18} height={18} /> My GoalVault boxes</span>
                <span className="o-pill">Example</span>
              </div>
              {exampleGoals.map((g) => (
                <div key={g.name} className="o-phone-goal">
                  <div className="o-between">
                    <span className="o-phone-goal-name">{g.name}</span>
                    <span className="o-muted">{g.saved} / {g.target} XLM</span>
                  </div>
                  <div className="o-goal-bar" role="img" aria-label={`${g.name}: ${g.pct}% saved`}>
                    <span style={{ width: `${g.pct}%` }} />
                  </div>
                  <span className="o-phone-goal-when">{g.pct}% saved · {g.when} · locked</span>
                </div>
              ))}
              <div className="o-mock-rows" style={{ marginTop: 18 }}>
                <div><span>Save helper</span><strong>Save 45 XLM / week for Rent</strong></div>
                <div><span>Streak</span><strong>6 weeks strong</strong></div>
                <div><span>Family support</span><strong>+25 XLM this week</strong></div>
              </div>
              <div className="o-phone-unlock" style={{ marginTop: 18 }}>
                <span className="o-phone-finger" aria-hidden="true">
                  <IconFingerprint width={22} height={22} />
                </span>
                <div>
                  <strong>Locked until your date</strong>
                  <span>Early open is refused by the contract</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Journey ────────────────────────────────────────────────────── */}
      <section aria-labelledby="how">
        <div className="o-section-head">
          <div className="o-label o-label-accent">How it works</div>
          <h2 id="how" className="o-section-title">From first tap to finished goal</h2>
          <p className="o-section-lead">
            Four steps, no secret words, and help from family that can never turn
            into control over your money.
          </p>
        </div>
        <div className="o-landing-steps">
          {journey.map((s, i) => (
            <article key={s.title} className="o-card o-step-card">
              <div className="o-step-num" aria-hidden="true">{i + 1}</div>
              <h3 className="o-h2">{s.title}</h3>
              <p className="o-feature-text">{s.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ── Proof + honest notes ───────────────────────────────────────── */}
      <section aria-labelledby="proof">
        <div className="o-section-head">
          <div className="o-label o-label-accent">Proof, not promises</div>
          <h2 id="proof" className="o-section-title">Live on Stellar testnet</h2>
          <p className="o-section-lead">
            GoalVault is not a slide deck. The savings contract is deployed on
            Stellar testnet and has been exercised end to end: create a goal,
            save, receive family support, get refused an early open, wait out an
            emergency unlock, withdraw, and read back the certificate — all
            verifiable on the explorer.
          </p>
        </div>
        <div className="o-landing-grid o-proof-grid">
          <article className="o-card">
            <h3 className="o-h2">GoalVault contract</h3>
            <p className="o-feature-text">
              Deployed and tested on testnet. Early open is blocked, family
              support works, the emergency wait works, and the certificate is
              written on-chain when a goal finishes.
            </p>
            <p className="o-mono o-contract-id">{config.goalVaultContract}</p>
            <a href={explorerContract} target="_blank" rel="noreferrer" className="o-btn" style={{ marginTop: 8 }}>
              See contract on explorer
            </a>
          </article>
          <article className="o-card">
            <h3 className="o-h2">Honest notes</h3>
            <p className="o-feature-text">
              We would rather tell you the limits now than surprise you later:
            </p>
            <ul className="o-honest-list">
              <li>Testnet only for now, with test money. Not audited yet.</li>
              <li>A private goal hides your balance in the app and on the support link — but money on Stellar is public on the explorer.</li>
              <li>Round-up saving is a demo until it connects to real spending.</li>
              <li>Cash out to naira is a future plan. It needs a licensed partner first, and we will not invent one.</li>
            </ul>
          </article>
        </div>
      </section>

      {/* ── FAQ ────────────────────────────────────────────────────────── */}
      <section id="faq" aria-labelledby="faq-title">
        <div className="o-section-head">
          <div className="o-label o-label-accent">Questions</div>
          <h2 id="faq-title" className="o-section-title">Answered plainly</h2>
          <p className="o-section-lead">
            The questions everybody asks before trusting a wallet with their
            savings — answered the way we would want them answered.
          </p>
        </div>
        <div className="o-faq">
          {faqs.map((f) => (
            <details key={f.q} className="o-faq-item">
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ── Final CTA ──────────────────────────────────────────────────── */}
      <section aria-labelledby="start" className="o-final-cta">
        <div className="o-final-glow" aria-hidden="true" />
        <h2 id="start" className="o-display o-final-title">
          Start saving today.
        </h2>
        <p className="o-landing-lead" style={{ margin: "16px auto 26px" }}>
          Create your Obsyd wallet with your fingerprint, then open your first
          GoalVault box. Rent, school, business — pick one goal and watch it grow,
          locked safe until your day comes.
        </p>
        <div className="o-landing-cta" style={{ margin: "0 auto" }}>
          <CreateWalletButton />
          <Link href="/goals/new" className="o-btn o-btn-hero-secondary">
            Create a savings goal
          </Link>
        </div>
      </section>

      <footer className="o-landing-footer">
        <ObsydLogo size={16} />
        <p>
          Obsyd · open-source · MIT · Stellar Soroban
          <br />
          GoalVault built inside Obsyd for Stellar Hacks: Full Orbit.
        </p>
        <nav aria-label="Footer">
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/goals">GoalVault</Link>
          <Link href="/swap">Swap</Link>
          <Link href="/contacts">Contacts</Link>
          <a href={explorerContract} target="_blank" rel="noreferrer">Testnet contract</a>
        </nav>
      </footer>
    </main>
  );
}

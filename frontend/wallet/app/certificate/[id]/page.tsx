"use client";

// Public saving certificate: proof read straight from the GoalVault
// contract. Anybody with the link can open it — no wallet needed.
// It is a proof record, not a legal document. A private share link
// (?private=1) shows no name, amount, or owner on this page; on-chain
// data itself stays public, and the page says so.
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { WalletFrame } from "@/components/WalletFrame";
import { IconShield } from "@/components/Icons";
import { QrCode } from "@/components/QrCode";
import { PriceEstimate } from "@/components/PriceEstimate";
import { config } from "@/lib/config";
import {
  fromUnits,
  getCertificate,
  goalVaultContractId,
  isGoalVaultConfigured,
  parseGoalAsset,
  type Certificate,
} from "@/lib/goalvault";
import {
  certificateLink,
  certificateShareText,
  xShareUrl,
} from "@/lib/share";
import { MsgCard, copyText, fmtDate, shortAddr } from "../../goals/ui";

function downloadCertificatePng(cert: Certificate, link: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const grad = ctx.createLinearGradient(0, 0, 1200, 630);
  grad.addColorStop(0, "#0b1424");
  grad.addColorStop(0.55, "#0d1b36");
  grad.addColorStop(1, "#123a8f");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 630);
  ctx.strokeStyle = "rgba(94,140,255,0.65)";
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, 1128, 558);
  ctx.fillStyle = "#5e8cff";
  ctx.font = "700 30px system-ui, sans-serif";
  ctx.fillText("OBSYD · GOALVAULT CERTIFICATE", 80, 120);
  ctx.fillStyle = "#eaf1fb";
  ctx.font = "800 72px system-ui, sans-serif";
  ctx.fillText(cert.name.slice(0, 28), 80, 225);
  ctx.font = "800 92px system-ui, sans-serif";
  ctx.fillText(`${fromUnits(cert.amount)} ${cert.asset} saved`, 80, 345);
  ctx.fillStyle = "#b9c8e2";
  ctx.font = "400 34px system-ui, sans-serif";
  ctx.fillText(
    cert.targetMet
      ? `Target of ${fromUnits(cert.target)} ${cert.asset} reached · finished ${fmtDate(cert.completedAt)}`
      : `Opened ${fmtDate(cert.completedAt)} · target ${fromUnits(cert.target)} ${cert.asset}`,
    80,
    425,
  );
  ctx.fillText("Locked box. Only the owner fingerprint opened it.", 80, 480);
  ctx.fillStyle = "#8fb0ff";
  ctx.font = "400 26px system-ui, sans-serif";
  ctx.fillText("Proof record on Stellar testnet — not a legal document.", 80, 545);
  ctx.fillText(link.replace(/^https?:\/\//, "").slice(0, 72), 80, 585);
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `obsyd-certificate-${cert.asset.toLowerCase()}-${cert.goalId}.png`;
  a.click();
}

function CertificateInner({ goalId }: { goalId: string }) {
  const search = useSearchParams();
  const asset = parseGoalAsset(search.get("asset"));
  const isPrivate = search.get("private") === "1";
  const configured = isGoalVaultConfigured(asset);
  const [cert, setCert] = useState<Certificate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState("");

  const load = useCallback(async () => {
    setLink(certificateLink(window.location.origin, goalId, asset, isPrivate));
    if (!configured) {
      setLoading(false);
      return;
    }
    try {
      setCert(await getCertificate(goalId, asset));
      setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "This certificate could not be loaded. Check the link and your connection.",
      );
    } finally {
      setLoading(false);
    }
  }, [configured, goalId, asset, isPrivate]);

  useEffect(() => {
    void load();
  }, [load]);

  const shareText = certificateShareText(
    cert && !isPrivate
      ? {
          goalName: cert.name,
          amountLabel: `${fromUnits(cert.amount)} ${asset}`,
          targetMet: cert.targetMet,
        }
      : { privateGoal: true },
  );
  const contractUrl = `https://stellar.expert/explorer/${config.network === "public" ? "public" : "testnet"}/contract/${goalVaultContractId(asset)}`;

  return (
    <WalletFrame title="Saving certificate">
      <div className="o-stack o-support-stack">
        {loading ? (
          <div className="o-card o-muted">Reading the certificate from the chain…</div>
        ) : error ? (
          <MsgCard kind="bad" title="Certificate not loaded">{error}</MsgCard>
        ) : !cert ? (
          <MsgCard kind="info" title="No certificate yet">
            This goal has not been opened yet, so there is no certificate.
            When the owner opens the box, the contract writes the proof record
            and it will show on this page.
          </MsgCard>
        ) : (
          <>
            <div
              className="o-card o-stack"
              style={{
                gap: 14,
                textAlign: "center",
                padding: "30px 24px",
                border: "1px solid var(--accent-line)",
                background:
                  "linear-gradient(160deg, rgba(43,107,255,0.16), rgba(7,11,18,0.4) 60%)",
              }}
            >
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  background: "var(--accent-soft)",
                  color: "var(--accent-hi)",
                  margin: "0 auto",
                }}
              >
                <IconShield width={26} height={26} />
              </div>
              <div className="o-label" style={{ letterSpacing: "0.14em" }}>
                Obsyd · GoalVault certificate
              </div>
              {isPrivate ? (
                <>
                  <div style={{ fontWeight: 800, fontSize: "1.5rem" }}>
                    A savings goal was finished 🎉
                  </div>
                  <p className="o-muted" style={{ margin: 0, lineHeight: 1.6, fontSize: "0.92rem" }}>
                    The owner shared this privately, so the goal name and
                    amount are not shown here. The box was locked, family
                    could add, and only the owner fingerprint opened it.
                  </p>
                </>
              ) : (
                <>
                  <div style={{ fontWeight: 800, fontSize: "1.6rem" }}>{cert.name}</div>
                  <div style={{ fontWeight: 800, fontSize: "2.1rem", lineHeight: 1.15 }}>
                    {fromUnits(cert.amount)} {asset} saved
                  </div>
                  <PriceEstimate stroops={cert.amount} asset={asset} />
                  <p className="o-muted" style={{ margin: 0, lineHeight: 1.65, fontSize: "0.92rem" }}>
                    {cert.targetMet
                      ? `Target of ${fromUnits(cert.target)} ${asset} reached. Well done.`
                      : `Opened before the ${fromUnits(cert.target)} ${asset} target was reached.`}
                    <br />
                    {cert.wasEmergency
                      ? "Opened through the emergency wait."
                      : "Opened on or after unlock day."}{" "}
                    Finished {fmtDate(cert.completedAt)}.
                    <br />
                    Owner: <span className="o-mono">{shortAddr(cert.owner)}</span>
                  </p>
                </>
              )}
              <p className="o-muted" style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.55 }}>
                Proof record read from the GoalVault contract on Stellar
                testnet — not a legal document, and test money has no real
                value.{" "}
                <a href={contractUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent-hi)" }}>
                  View contract on explorer
                </a>
              </p>
            </div>

            <div className="o-card o-stack" style={{ gap: 14, textAlign: "center" }}>
              <div className="o-label">Share this proof</div>
              {link ? <QrCode value={link} size={170} label="QR code for this certificate page" /> : null}
              <div className="o-row" style={{ flexWrap: "wrap" }}>
                <button
                  className="o-btn"
                  style={{ flex: 1 }}
                  onClick={async () => {
                    setCopied(await copyText(link));
                  }}
                >
                  {copied ? "Link copied" : "Copy link"}
                </button>
                {!isPrivate ? (
                  <button
                    className="o-btn"
                    style={{ flex: 1 }}
                    onClick={() => downloadCertificatePng(cert, link)}
                  >
                    Download image
                  </button>
                ) : null}
                <a
                  className="o-btn o-btn-primary"
                  style={{ flex: 1, textAlign: "center" }}
                  href={link ? xShareUrl(shareText, link) : "#"}
                  target="_blank"
                  rel="noreferrer"
                >
                  Share on X
                </a>
              </div>
              <p className="o-muted" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.55 }}>
                Share on X opens X with the words ready — you check them and
                tap post yourself. Nothing posts automatically.
                {isPrivate
                  ? " This private link hides the name and amount on this page only; on-chain data is public."
                  : ""}
              </p>
            </div>

            <div className="o-card o-stack" style={{ gap: 10, textAlign: "center" }}>
              <div style={{ fontWeight: 700 }}>Save like this, inside Obsyd</div>
              <p className="o-muted" style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.6 }}>
                Obsyd is a fingerprint wallet for everyday money — send,
                receive, contacts, practice cash in/out. Inside it, GoalVault
                locks your savings for rent, school, or business. Only your
                fingerprint opens the box.
              </p>
              <Link href="/goals/new" className="o-btn o-btn-primary o-btn-block" style={{ textAlign: "center" }}>
                Create a savings goal
              </Link>
            </div>
          </>
        )}
      </div>
    </WalletFrame>
  );
}

export default function CertificatePage({ params }: { params: { id: string } }) {
  return (
    <Suspense
      fallback={
        <WalletFrame title="Saving certificate">
          <div className="o-card o-muted">Loading certificate…</div>
        </WalletFrame>
      }
    >
      <CertificateInner goalId={params.id} />
    </Suspense>
  );
}

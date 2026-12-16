"use client";

import { useEffect, useState } from "react";
import { WalletFrame } from "@/components/WalletFrame";
import { StrKey } from "@stellar/stellar-sdk";

export type Contact = {
  id: string;
  name: string;
  address: string;
  memo?: string;
};

const CONTACTS_KEY = "obsyd.contacts";

function isValidContact(value: unknown): value is Contact {
  if (!value || typeof value !== "object") return false;
  const contact = value as Partial<Contact>;
  return typeof contact.id === "string"
    && typeof contact.name === "string"
    && typeof contact.address === "string"
    && StrKey.isValidEd25519PublicKey(contact.address);
}

export default function Contacts() {
  const [list, setList] = useState<Contact[]>([]);
  const [name, setName] = useState("");
  const [addr, setAddr] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(CONTACTS_KEY) || "[]");
      if (Array.isArray(stored)) setList(stored.filter(isValidContact));
    } catch {
      setList([]);
    }
  }, []);

  const persist = (next: Contact[]) => {
    setList(next);
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(next));
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!name.trim() || !StrKey.isValidEd25519PublicKey(addr.trim())) {
      setError("Enter a name and a valid Stellar G… address.");
      return;
    }
    const contact = { id: editing || String(Date.now()), name: name.trim(), address: addr.trim() };
    persist(editing ? list.map((item) => item.id === editing ? contact : item) : [contact, ...list]);
    setName("");
    setAddr("");
    setEditing(null);
    setAdding(false);
  };

  const remove = (id: string) => persist(list.filter((item) => item.id !== id));

  const edit = (contact: Contact) => {
    setName(contact.name);
    setAddr(contact.address);
    setEditing(contact.id);
    setAdding(true);
  };

  return (
    <WalletFrame title="Contacts" className="o-page-contacts">
      <div className="o-row o-between o-contacts-head" style={{ marginBottom: 16 }}>
        <span className="o-muted" style={{ fontSize: "0.85rem" }}>{list.length} saved</span>
        <button className="o-btn" style={{ padding: "12px 18px" }} onClick={() => setAdding((v) => !v)}>
          {adding ? "Cancel" : "+ Add"}
        </button>
      </div>

      {adding ? (
        <form className="o-card o-stack" onSubmit={add} style={{ marginBottom: 18 }}>
          <input className="o-input" aria-label="Contact name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="o-input o-mono" aria-label="Stellar address" placeholder="G… address" value={addr} onChange={(e) => setAddr(e.target.value)} />
          {error ? <div style={{ color: "var(--bad)", fontSize: "0.82rem" }}>{error}</div> : null}
          <button className="o-btn o-btn-primary o-btn-block" type="submit">Save contact</button>
        </form>
      ) : null}

      <div className="o-stack o-contacts-list" style={{ gap: 12 }}>
        {list.map((c) => (
          <div key={c.id} className="o-card o-card-hover o-contact-card" style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 18px" }}>
            <span style={{ width: 40, height: 40, borderRadius: "50%", background: "var(--accent-soft)", color: "var(--accent-hi)", display: "grid", placeItems: "center", fontWeight: 800 }}>
              {c.name.slice(0, 1)}
            </span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700 }}>{c.name}</div>
              <div className="o-muted o-mono o-contact-address" style={{ fontSize: "0.76rem" }}>{c.address}{c.memo ? ` · ${c.memo}` : ""}</div>
            </div>
            <button className="o-btn" type="button" aria-label={`Edit ${c.name}`} onClick={() => edit(c)}>Edit</button>
            <button className="o-btn" type="button" aria-label={`Delete ${c.name}`} onClick={() => remove(c.id)}>Delete</button>
          </div>
        ))}
      </div>
    </WalletFrame>
  );
}

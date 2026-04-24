"use client";

import { useEffect, useState } from "react";
import { api, type StorageBackendInfo } from "@/lib/api";
import { HardDrives, CaretDown, CheckCircle, Warning } from "@phosphor-icons/react";

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = {
  backgroundColor: "var(--t-panel-bg)",
  border: "1px solid var(--t-panel-border)",
};

export default function StoragePanel() {
  const [info, setInfo] = useState<StorageBackendInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [endpoint, setEndpoint] = useState("");
  const [region, setRegion] = useState("us-east-1");
  const [bucket, setBucket] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");

  function reload() {
    api
      .adminGetStorage()
      .then((r) => {
        setInfo(r);
        setEndpoint(r.minio.endpoint ?? "");
        setRegion(r.minio.region ?? "us-east-1");
        setBucket(r.minio.bucket ?? "");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"));
  }

  useEffect(() => reload(), []);

  async function setActive(backend: string) {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const fresh = await api.adminUpdateStorage({ active_backend: backend });
      setInfo(fresh);
      setSuccess(`Writing to ${backend.toUpperCase()}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Switch failed");
    } finally {
      setSaving(false);
    }
  }

  async function saveMinio() {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const patch: Record<string, string> = {};
      if (endpoint) patch.minio_endpoint = endpoint;
      if (region) patch.minio_region = region;
      if (bucket) patch.minio_bucket = bucket;
      if (accessKey) patch.minio_access_key = accessKey;
      if (secretKey) patch.minio_secret_key = secretKey;

      const fresh = await api.adminUpdateStorage(patch);
      setInfo(fresh);
      setAccessKey("");
      setSecretKey("");
      setSuccess("MinIO saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (!info) return null;

  return (
    <div className="rounded-xl" style={panel}>
      {/* Collapsed header — one-liner */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-4 py-2.5 cursor-pointer"
      >
        <div className="flex items-center gap-2 text-[12px]" style={{ color: "var(--t-text)" }}>
          <HardDrives weight="duotone" size={14} style={{ color: "#ef4444" }} />
          <span style={mono}>Storage</span>
          <span style={{ color: "var(--t-text-faint)" }}>·</span>
          <span className="uppercase tracking-wide" style={{ color: "var(--t-glow)" }}>
            {info.active}
          </span>
          {info.configured.length > 1 && (
            <span style={{ color: "var(--t-text-faint)" }}>
              · {info.configured.filter((b) => b !== info.active).join(", ")} ready
            </span>
          )}
        </div>
        <CaretDown
          size={12}
          style={{
            color: "var(--t-text-faint)",
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform .15s",
          }}
        />
      </button>

      {open && (
        <div className="px-4 pb-4 pt-1" style={{ borderTop: "1px solid var(--t-separator)" }}>
          {/* Backend picker */}
          <div className="flex gap-1.5 mt-3">
            {(["r2", "minio", "local"] as const).map((b) => {
              const available = info.configured.includes(b);
              const isActive = info.active === b;
              return (
                <button
                  key={b}
                  disabled={!available || saving || isActive}
                  onClick={() => setActive(b)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: isActive ? "var(--t-glow)" : "transparent",
                    color: isActive ? "#fff" : available ? "var(--t-text)" : "var(--t-text-faint)",
                    border: `1px solid ${isActive ? "var(--t-glow)" : "var(--t-separator)"}`,
                    opacity: !available && !isActive ? 0.4 : 1,
                  }}
                  title={available ? (isActive ? "active" : "switch to this") : "not configured"}
                >
                  {isActive && <CheckCircle weight="fill" size={10} className="inline mr-1" />}
                  {b.toUpperCase()}
                </button>
              );
            })}
          </div>

          {/* Session counts per backend */}
          {info.sessions_per_backend.length > 0 && (
            <div className="mt-2 text-[10px] flex gap-3" style={{ color: "var(--t-text-faint)" }}>
              {info.sessions_per_backend.map((r) => (
                <span key={r.storage_backend}>
                  <span className="uppercase">{r.storage_backend}</span>: {r.count.toLocaleString()}
                </span>
              ))}
            </div>
          )}

          {/* MinIO form — only shown when expanded */}
          <div className="mt-4">
            <div className="text-[10px] uppercase tracking-[.12em] mb-2" style={{ color: "var(--t-text-faint)" }}>
              MinIO Credentials
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <Field placeholder="endpoint" value={endpoint} onChange={setEndpoint} />
              <Field placeholder="bucket" value={bucket} onChange={setBucket} />
              <Field placeholder="region" value={region} onChange={setRegion} />
              <Field
                placeholder={info.minio.access_key_set ? "access key (set)" : "access key"}
                value={accessKey}
                onChange={setAccessKey}
              />
              <Field
                placeholder={info.minio.secret_key_set ? "secret key (set)" : "secret key"}
                value={secretKey}
                onChange={setSecretKey}
                type="password"
              />
              <button
                disabled={saving}
                onClick={saveMinio}
                className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50"
                style={{
                  backgroundColor: "var(--t-glow)",
                  color: "#fff",
                }}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>

          {error && (
            <div
              className="mt-3 px-2.5 py-1.5 rounded text-[10px] flex items-center gap-1.5"
              style={{ backgroundColor: "rgba(239,68,68,0.08)", color: "#ef4444" }}
            >
              <Warning weight="fill" size={10} />
              {error}
            </div>
          )}
          {success && (
            <div
              className="mt-3 px-2.5 py-1.5 rounded text-[10px] flex items-center gap-1.5"
              style={{ backgroundColor: "rgba(34,197,94,0.08)", color: "#22c55e" }}
            >
              <CheckCircle weight="fill" size={10} />
              {success}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Field({
  placeholder,
  value,
  onChange,
  type = "text",
}: {
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "password";
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="px-2.5 py-1.5 rounded-lg text-[11px] outline-none"
      style={{
        backgroundColor: "var(--t-panel-bg)",
        color: "var(--t-text)",
        border: "1px solid var(--t-separator)",
      }}
    />
  );
}

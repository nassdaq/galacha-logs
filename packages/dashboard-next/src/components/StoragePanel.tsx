"use client";

import { useEffect, useState } from "react";
import { api, type StorageBackendInfo } from "@/lib/api";
import { HardDrives, CheckCircle, Warning, ArrowClockwise, Database } from "@phosphor-icons/react";

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = {
  backgroundColor: "var(--t-panel-bg)",
  border: "1px solid var(--t-panel-border)",
};

function BackendPill({ name, active }: { name: string; active: boolean }) {
  const color = name === "r2" ? "#f38020" : name === "minio" ? "#c72e49" : "#6b7280";
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium"
      style={{
        backgroundColor: `${color}22`,
        color,
        border: `1px solid ${color}44`,
      }}
    >
      {active && <CheckCircle weight="fill" size={10} />}
      {name.toUpperCase()}
    </span>
  );
}

export default function StoragePanel() {
  const [info, setInfo] = useState<StorageBackendInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Editable MinIO fields
  const [endpoint, setEndpoint] = useState("");
  const [region, setRegion] = useState("");
  const [bucket, setBucket] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");

  function reload() {
    setLoading(true);
    api
      .adminGetStorage()
      .then((r) => {
        setInfo(r);
        setEndpoint(r.minio.endpoint ?? "");
        setRegion(r.minio.region ?? "us-east-1");
        setBucket(r.minio.bucket ?? "");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    reload();
  }, []);

  async function setActive(backend: string) {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const fresh = await api.adminUpdateStorage({ active_backend: backend });
      setInfo(fresh);
      setSuccess(`Active backend: ${backend.toUpperCase()} — new sessions will write here.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to switch backend");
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
      setSuccess("MinIO credentials saved and client reloaded.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save MinIO config");
    } finally {
      setSaving(false);
    }
  }

  if (loading && !info) {
    return (
      <div className="rounded-2xl p-5 animate-pulse" style={panel}>
        <div className="h-4 w-40 rounded mb-3" style={{ backgroundColor: "var(--t-skeleton)" }} />
        <div className="h-20 rounded" style={{ backgroundColor: "var(--t-skeleton)" }} />
      </div>
    );
  }

  if (!info) return null;

  return (
    <div className="rounded-2xl p-5" style={panel}>
      <div className="flex items-start justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ backgroundColor: "rgba(239,68,68,0.1)" }}
          >
            <HardDrives weight="duotone" size={18} style={{ color: "#ef4444" }} />
          </div>
          <div>
            <div className="text-[14px] font-semibold" style={{ ...mono, color: "var(--t-text)" }}>
              Storage Routing
            </div>
            <div className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
              Pick where new session chunks are written. Old sessions stay readable on their original backend.
            </div>
          </div>
        </div>
        <button
          onClick={reload}
          disabled={loading || saving}
          className="p-1.5 rounded-lg transition-colors disabled:opacity-50"
          style={{ color: "var(--t-text-faint)" }}
          title="Reload"
        >
          <ArrowClockwise size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {/* Active backend picker */}
      <div className="mb-5">
        <div className="text-[11px] uppercase tracking-[.12em] mb-2" style={{ color: "var(--t-text-faint)" }}>
          Active Backend (new writes)
        </div>
        <div className="flex gap-2">
          {(["r2", "minio", "local"] as const).map((b) => {
            const available = info.configured.includes(b);
            const isActive = info.active === b;
            return (
              <button
                key={b}
                disabled={!available || saving || isActive}
                onClick={() => setActive(b)}
                className="flex-1 px-3 py-2.5 rounded-xl text-[12px] font-medium transition-all disabled:cursor-not-allowed"
                style={{
                  backgroundColor: isActive ? "var(--t-glow)" : "var(--t-panel-bg)",
                  color: isActive ? "#fff" : available ? "var(--t-text)" : "var(--t-text-faint)",
                  border: `1px solid ${isActive ? "var(--t-glow)" : "var(--t-separator)"}`,
                  opacity: !available && !isActive ? 0.4 : 1,
                }}
              >
                <div className="flex items-center justify-center gap-2">
                  {isActive && <CheckCircle weight="fill" size={14} />}
                  <span className="uppercase tracking-wide">{b}</span>
                </div>
                <div className="text-[9px] mt-0.5" style={{ opacity: 0.7 }}>
                  {available ? (isActive ? "in use" : "ready") : "not configured"}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sessions per backend */}
      {info.sessions_per_backend.length > 0 && (
        <div className="mb-5 flex items-center gap-2 text-[11px]" style={{ color: "var(--t-text-faint)" }}>
          <Database weight="duotone" size={12} />
          <span>Sessions on each backend:</span>
          {info.sessions_per_backend.map((r) => (
            <span key={r.storage_backend} className="flex items-center gap-1">
              <BackendPill name={r.storage_backend} active={r.storage_backend === info.active} />
              <span style={{ color: "var(--t-text)" }}>{r.count.toLocaleString()}</span>
            </span>
          ))}
        </div>
      )}

      {/* MinIO config */}
      <div className="mt-4 pt-4" style={{ borderTop: "1px solid var(--t-separator)" }}>
        <div className="text-[11px] uppercase tracking-[.12em] mb-3" style={{ color: "var(--t-text-faint)" }}>
          MinIO Credentials
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Endpoint" placeholder="https://s3.galacha.me" value={endpoint} onChange={setEndpoint} />
          <Field label="Region" placeholder="us-east-1" value={region} onChange={setRegion} />
          <Field label="Bucket" placeholder="galacha-logs" value={bucket} onChange={setBucket} />
          <Field
            label={`Access Key ${info.minio.access_key_set ? "(saved — leave blank to keep)" : ""}`}
            placeholder={info.minio.access_key_set ? "•••••••• (set)" : "access key"}
            value={accessKey}
            onChange={setAccessKey}
          />
          <Field
            label={`Secret Key ${info.minio.secret_key_set ? "(saved — leave blank to keep)" : ""}`}
            placeholder={info.minio.secret_key_set ? "•••••••• (set)" : "secret key"}
            value={secretKey}
            onChange={setSecretKey}
            type="password"
          />
        </div>

        <div className="flex items-center justify-between mt-4">
          <div className="text-[10px] flex items-center gap-2" style={{ color: "var(--t-text-faint)" }}>
            {info.configured.includes("minio") ? (
              <>
                <CheckCircle weight="fill" size={11} style={{ color: "#22c55e" }} />
                <span>MinIO client active</span>
              </>
            ) : (
              <>
                <Warning weight="fill" size={11} style={{ color: "#f59e0b" }} />
                <span>Save endpoint + credentials to enable MinIO</span>
              </>
            )}
          </div>
          <button
            disabled={saving}
            onClick={saveMinio}
            className="px-4 py-2 rounded-lg text-[12px] font-medium transition-all disabled:opacity-50"
            style={{
              backgroundColor: "var(--t-glow)",
              color: "#fff",
            }}
          >
            {saving ? "Saving…" : "Save MinIO Config"}
          </button>
        </div>
      </div>

      {error && (
        <div
          className="mt-3 px-3 py-2 rounded-lg text-[11px]"
          style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444", border: "1px solid rgba(239,68,68,0.2)" }}
        >
          {error}
        </div>
      )}
      {success && (
        <div
          className="mt-3 px-3 py-2 rounded-lg text-[11px]"
          style={{ backgroundColor: "rgba(34,197,94,0.1)", color: "#22c55e", border: "1px solid rgba(34,197,94,0.2)" }}
        >
          {success}
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  placeholder,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "password";
}) {
  return (
    <div>
      <label className="block text-[10px] mb-1" style={{ color: "var(--t-text-faint)" }}>
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-3 py-2 rounded-lg text-[12px] outline-none transition-colors"
        style={{
          backgroundColor: "var(--t-panel-bg)",
          color: "var(--t-text)",
          border: "1px solid var(--t-separator)",
        }}
      />
    </div>
  );
}

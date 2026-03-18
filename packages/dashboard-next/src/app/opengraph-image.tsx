import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Galacha Logs — Session Replay";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #0a0a0f 0%, #111118 50%, #0a0a0f 100%)",
          position: "relative",
        }}
      >
        {/* Glow orb */}
        <div
          style={{
            position: "absolute",
            top: "20%",
            left: "50%",
            width: 500,
            height: 500,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(167,139,250,0.12) 0%, rgba(124,58,237,0.04) 50%, transparent 70%)",
            transform: "translateX(-50%)",
          }}
        />

        {/* Watermark kanji */}
        <div
          style={{
            position: "absolute",
            fontSize: 420,
            fontWeight: 900,
            color: "rgba(167,139,250,0.04)",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            lineHeight: 1,
          }}
        >
          ガ
        </div>

        {/* Logo icon */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 72,
            height: 72,
            borderRadius: 18,
            background: "linear-gradient(135deg, #7c3aed, #a78bfa)",
            marginBottom: 28,
          }}
        >
          <span style={{ fontSize: 42, fontWeight: 900, color: "#fff" }}>ガ</span>
        </div>

        {/* Brand */}
        <div
          style={{
            fontSize: 82,
            fontWeight: 900,
            color: "#e5e7eb",
            letterSpacing: "-0.02em",
            lineHeight: 1,
          }}
        >
          Galacha
        </div>

        {/* Tagline */}
        <div
          style={{
            fontSize: 24,
            fontWeight: 700,
            color: "#4b5563",
            letterSpacing: "0.3em",
            marginTop: 12,
          }}
        >
          SESSION REPLAY
        </div>

        {/* Divider */}
        <div
          style={{
            width: 200,
            height: 1,
            background: "rgba(167,139,250,0.25)",
            marginTop: 28,
            marginBottom: 20,
          }}
        />

        {/* Description */}
        <div
          style={{
            fontSize: 20,
            color: "#6b7280",
            letterSpacing: "0.02em",
          }}
        >
          See what your users see — galacha.me
        </div>
      </div>
    ),
    { ...size },
  );
}

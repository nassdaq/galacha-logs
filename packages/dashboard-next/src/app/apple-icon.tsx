import { ImageResponse } from "next/og";

export const runtime = "edge";
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 36,
          background: "linear-gradient(135deg, #7c3aed, #a78bfa)",
        }}
      >
        <span style={{ fontSize: 110, fontWeight: 900, color: "#fff", lineHeight: 1 }}>ガ</span>
      </div>
    ),
    { ...size },
  );
}

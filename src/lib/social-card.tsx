import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };

/** One layout for every link preview, legible at the 500px people see. */
export function socialCard(title: string) {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 80,
        background: "#0d1210",
        color: "#f1f5f2",
      }}
    >
      <div style={{ fontSize: 88, lineHeight: 1.1, letterSpacing: -3 }}>
        {title}
      </div>
      <div style={{ fontSize: 40, color: "#6fd3a5" }}>fullstackrecipes.com</div>
    </div>,
    size,
  );
}

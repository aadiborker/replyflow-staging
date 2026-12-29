import { ImageResponse } from "next/og";

import { SITE_NAME } from "@/lib/site";

/**
 * Generated Open Graph card for the landing page (1200×630). Light
 * brand card: white field, signal-green accents, navy type — the same
 * two colors the app is built from.
 *
 * Only edge-safe CSS is used (no web fonts loaded here — system-ui
 * keeps the image fast and deterministic).
 */
export const alt =
  "ReplyFlow — WhatsApp CRM for conversations, pipelines, and automations";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const GREEN = "#09ba61";
const NAVY = "#142c41";

export default function OpengraphImage() {
  const signals = Array.from({ length: 26 }, (_, i) => {
    const x = (i * 137) % 1200;
    const y = (i * 211) % 630;
    const r = 4 + ((i * 7) % 5);
    const o = 0.05 + ((i * 13) % 10) / 90;
    return { x, y, r, o, key: i };
  });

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
          background: "linear-gradient(160deg, #ffffff 0%, #f6f8f9 100%)",
          position: "relative",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        {/* green signal glow */}
        <div
          style={{
            position: "absolute",
            top: -200,
            left: 300,
            width: 600,
            height: 600,
            borderRadius: 300,
            background:
              "radial-gradient(circle, rgba(9,186,97,0.16) 0%, rgba(9,186,97,0) 70%)",
          }}
        />
        {/* scattered message signals */}
        {signals.map((s) => (
          <div
            key={s.key}
            style={{
              position: "absolute",
              left: s.x,
              top: s.y,
              width: s.r * 2,
              height: s.r * 1.4,
              borderRadius: s.r,
              border: `1.5px solid rgba(20,44,65,${s.o.toFixed(2)})`,
            }}
          />
        ))}
        {/* the single reply line */}
        <div
          style={{
            position: "absolute",
            bottom: 132,
            left: 250,
            width: 700,
            height: 2,
            background:
              "linear-gradient(90deg, rgba(9,186,97,0) 0%, rgba(9,186,97,0.85) 50%, rgba(9,186,97,0) 100%)",
          }}
        />

        {/* brand row — mark + wordmark */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 18,
            marginBottom: 34,
          }}
        >
          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: 18,
              background: GREEN,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {/* white chat bubble glyph */}
            <div
              style={{
                width: 26,
                height: 19,
                background: "#ffffff",
                borderRadius: 6,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 3,
              }}
            >
              <div
                style={{
                  width: 3,
                  height: 3,
                  borderRadius: 3,
                  background: GREEN,
                }}
              />
              <div
                style={{
                  width: 3,
                  height: 3,
                  borderRadius: 3,
                  background: GREEN,
                }}
              />
              <div
                style={{
                  width: 3,
                  height: 3,
                  borderRadius: 3,
                  background: GREEN,
                }}
              />
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 600 }}>
            <span style={{ color: NAVY }}>{SITE_NAME.replace("Flow", "")}</span>
            <span style={{ color: GREEN }}>Flow</span>
          </div>
        </div>

        {/* headline */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            lineHeight: 1.05,
          }}
        >
          <div style={{ fontSize: 78, color: NAVY, fontWeight: 600 }}>
            From noise
          </div>
          <div style={{ fontSize: 78, color: NAVY, fontWeight: 600 }}>
            to reply.
          </div>
        </div>

        {/* subline */}
        <div
          style={{
            marginTop: 30,
            fontSize: 30,
            color: "rgba(20,44,65,0.68)",
          }}
        >
          Chats, deals, and broadcasts — one calm home for WhatsApp work.
        </div>
      </div>
    ),
    size,
  );
}

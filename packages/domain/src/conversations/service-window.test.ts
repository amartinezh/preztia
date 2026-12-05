import { describe, expect, it } from "vitest";
import { isFreeFormWindowOpen, WHATSAPP_SERVICE_WINDOW_MS } from "./service-window";

const WHATSAPP = "1521221661076430";
const TELEGRAM = "tg:7012345678";
const NOW = new Date("2026-12-05T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const ONE_MINUTE = 60_000;

describe("isFreeFormWindowOpen", () => {
  it("WhatsApp: abierta si el cliente escribió hace menos de 24 h", () => {
    expect(isFreeFormWindowOpen({ channelId: WHATSAPP, lastInboundAt: ago(ONE_MINUTE), now: NOW })).toBe(true);
    expect(
      isFreeFormWindowOpen({ channelId: WHATSAPP, lastInboundAt: ago(WHATSAPP_SERVICE_WINDOW_MS - 1), now: NOW }),
    ).toBe(true);
  });

  it("WhatsApp: a las 24 h exactas ya cerró, y después también", () => {
    expect(isFreeFormWindowOpen({ channelId: WHATSAPP, lastInboundAt: ago(WHATSAPP_SERVICE_WINDOW_MS), now: NOW })).toBe(
      false,
    );
    expect(
      isFreeFormWindowOpen({ channelId: WHATSAPP, lastInboundAt: ago(WHATSAPP_SERVICE_WINDOW_MS * 3), now: NOW }),
    ).toBe(false);
  });

  it("WhatsApp: cerrada si el cliente nunca escribió a ese número", () => {
    expect(isFreeFormWindowOpen({ channelId: WHATSAPP, lastInboundAt: null, now: NOW })).toBe(false);
  });

  it("WhatsApp: un mensaje con hora posterior a 'ahora' (relojes desfasados) cuenta como reciente", () => {
    expect(isFreeFormWindowOpen({ channelId: WHATSAPP, lastInboundAt: ago(-ONE_MINUTE), now: NOW })).toBe(true);
  });

  it("Telegram no tiene ventana: siempre abierta, aunque nunca haya escrito", () => {
    expect(isFreeFormWindowOpen({ channelId: TELEGRAM, lastInboundAt: null, now: NOW })).toBe(true);
    expect(
      isFreeFormWindowOpen({ channelId: TELEGRAM, lastInboundAt: ago(WHATSAPP_SERVICE_WINDOW_MS * 10), now: NOW }),
    ).toBe(true);
  });

  it("falla rápido ante un canal vacío (no decide en silencio)", () => {
    expect(() => isFreeFormWindowOpen({ channelId: " ", lastInboundAt: null, now: NOW })).toThrow();
  });
});

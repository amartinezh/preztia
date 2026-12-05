import { describe, expect, it } from "vitest";
import { whatsappChatUrl } from "./whatsapp-chat-link";

describe("whatsappChatUrl", () => {
  it("apunta al chat del número solo con dígitos", () => {
    expect(whatsappChatUrl("+55 (31) 99999-0000", "Olá")).toBe("https://wa.me/5531999990000?text=Ol%C3%A1");
  });

  it("conserva el mensaje completo al decodificarlo (saltos de línea, emojis, negrita)", () => {
    const message = "Olá, Amanda! 👋\n\nPor favor, faça seu pagamento por *PIX* para a chave:\npix@empresa.com.br";

    const url = new URL(whatsappChatUrl("5531999990000", message));

    expect(url.searchParams.get("text")).toBe(message);
    expect(url.search).not.toContain("\n");
  });

  it("un '&' o '#' del mensaje no corta el texto", () => {
    const url = new URL(whatsappChatUrl("5531999990000", "Pague & envie #1"));

    expect(url.searchParams.get("text")).toBe("Pague & envie #1");
  });

  it("falla rápido si el teléfono no tiene dígitos", () => {
    expect(() => whatsappChatUrl("  - ", "Olá")).toThrow();
  });
});

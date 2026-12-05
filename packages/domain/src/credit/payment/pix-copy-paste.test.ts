import { describe, expect, it } from "vitest";
import { DomainError } from "../../shared/money";
import { buildPixCopyPaste, crc16Ccitt } from "./pix-copy-paste";

/**
 * Especificación (Gherkin):
 *   Dado que la empresa recibe en una cuenta de persona con su llave PIX, titular y ciudad
 *   Cuando se arma el recordatorio con la cuota del día
 *   Entonces se genera un Pix copia e cola estático (BR Code del Banco Central) con ese monto
 *   Y cualquier banco puede leerlo: campos TLV válidos y CRC16 correcto.
 */

/** Lee un payload EMV (ID de 2 dígitos + largo de 2 dígitos + valor) a un mapa ID → valor. */
function parseTlv(payload: string): Map<string, string> {
  const fields = new Map<string, string>();
  let i = 0;
  while (i < payload.length) {
    const id = payload.slice(i, i + 2);
    const length = Number(payload.slice(i + 2, i + 4));
    fields.set(id, payload.slice(i + 4, i + 4 + length));
    i += 4 + length;
  }
  return fields;
}

const INPUT = {
  pixKey: "123e4567-e12b-12d1-a456-426655440000",
  receiverName: "Fulano de Tal",
  receiverCity: "BRASILIA",
  amountMinor: 4500,
};

describe("crc16Ccitt (CRC16-CCITT-FALSE del BR Code)", () => {
  it("coincide con el vector de referencia del algoritmo", () => {
    expect(crc16Ccitt("123456789")).toBe("29B1");
  });

  it("coincide con el ejemplo del manual BR Code del Banco Central", () => {
    const payload =
      "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-426655440000" +
      "5204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304";
    expect(crc16Ccitt(payload)).toBe("1D3D");
  });
});

describe("buildPixCopyPaste", () => {
  it("arma los campos del BR Code estático con el monto del día", () => {
    const fields = parseTlv(buildPixCopyPaste(INPUT));

    expect(fields.get("00")).toBe("01");
    const account = parseTlv(fields.get("26")!);
    expect(account.get("00")).toBe("br.gov.bcb.pix");
    expect(account.get("01")).toBe(INPUT.pixKey);
    expect(fields.get("52")).toBe("0000");
    expect(fields.get("53")).toBe("986");
    expect(fields.get("54")).toBe("45.00");
    expect(fields.get("58")).toBe("BR");
    expect(fields.get("59")).toBe("Fulano de Tal");
    expect(fields.get("60")).toBe("BRASILIA");
    expect(parseTlv(fields.get("62")!).get("05")).toBe("***");
  });

  it("el CRC final valida todo lo anterior (invariante de integridad)", () => {
    const code = buildPixCopyPaste(INPUT);
    expect(code.slice(-8, -4)).toBe("6304");
    expect(code.slice(-4)).toBe(crc16Ccitt(code.slice(0, -4)));
  });

  it("formatea el monto desde unidades menores, sin coma flotante", () => {
    const amountOf = (amountMinor: number) =>
      parseTlv(buildPixCopyPaste({ ...INPUT, amountMinor })).get("54");
    expect(amountOf(5)).toBe("0.05");
    expect(amountOf(100)).toBe("1.00");
    expect(amountOf(123456)).toBe("1234.56");
  });

  it("quita tildes y espacios sobrantes del titular y la ciudad (solo ASCII)", () => {
    const fields = parseTlv(
      buildPixCopyPaste({ ...INPUT, receiverName: "  João  Conceição ", receiverCity: "Divinópolis" }),
    );
    expect(fields.get("59")).toBe("Joao Conceicao");
    expect(fields.get("60")).toBe("Divinopolis");
  });

  it("acepta llaves de hasta 77 caracteres (el máximo de una llave PIX)", () => {
    const pixKey = `${"a".repeat(65)}@exemplo.com`;
    expect(pixKey).toHaveLength(77);
    expect(parseTlv(parseTlv(buildPixCopyPaste({ ...INPUT, pixKey })).get("26")!).get("01")).toBe(pixKey);
  });

  it.each([
    ["monto cero", { amountMinor: 0 }],
    ["monto negativo", { amountMinor: -100 }],
    ["monto no entero", { amountMinor: 10.5 }],
    ["llave vacía", { pixKey: "   " }],
    ["llave de más de 77 caracteres", { pixKey: "a".repeat(78) }],
    ["titular vacío", { receiverName: " " }],
    ["titular de más de 25 caracteres", { receiverName: "A".repeat(26) }],
    ["ciudad vacía", { receiverCity: "" }],
    ["ciudad de más de 15 caracteres", { receiverCity: "C".repeat(16) }],
  ])("falla rápido con %s", (_label, override) => {
    expect(() => buildPixCopyPaste({ ...INPUT, ...override })).toThrow(DomainError);
  });
});

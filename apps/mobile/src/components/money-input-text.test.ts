import { describe, expect, it, vi } from "vitest";
import { parseMoneyInput } from "@preztiaos/ui/src/format/money";
import { moneyInputText } from "./money-input-text";

// El índice de @preztiaos/ui arrastra react-native (no corre en node): solo hace falta su formato
// de dinero, que es TS puro. vitest eleva `vi.mock` antes de los imports.
vi.mock("@preztiaos/ui", () => import("@preztiaos/ui/src/format/money"));

describe("moneyInputText", () => {
  it("escribe enteros sin decimales y centavos con coma", () => {
    expect(moneyInputText(3_600)).toBe("36");
    expect(moneyInputText(150_050)).toBe("1500,50");
  });

  // Invariante: lo que pone un chip ("Cuota de hoy", "Saldo total") se vuelve a leer como el MISMO
  // monto; si no, el botón de registrar pago quedaría inactivo o enviaría otro valor.
  it.each([1, 36_00, 3_000, 43_200, 150_050, 70_000_000])("ida y vuelta exacta para %i", (minor) => {
    expect(parseMoneyInput(moneyInputText(minor))).toBe(minor);
  });
});

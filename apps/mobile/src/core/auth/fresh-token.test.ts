import { describe, expect, it } from "vitest";

import { assertUsableFreshToken } from "./fresh-token";

const SERVER_NOW_MS = 1_700_000_000_000;
const ACCESS_TTL_MS = 15 * 60_000;
const MINUTE_MS = 60_000;

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const freshToken = [
  b64({ alg: "HS256" }),
  b64({ sub: "u", tenantId: "t", role: "ADMIN", zonePaths: [], exp: (SERVER_NOW_MS + ACCESS_TTL_MS) / 1000 }),
  "firma",
].join(".");

describe("assertUsableFreshToken", () => {
  it("acepta el token con el reloj en hora, atrasado o levemente adelantado", () => {
    for (const skewMs of [0, -60 * MINUTE_MS, 5 * MINUTE_MS]) {
      expect(() => assertUsableFreshToken(freshToken, SERVER_NOW_MS + skewMs)).not.toThrow();
    }
  });

  it("explica que el reloj va adelantado cuando el token recién emitido ya venció o está por vencer", () => {
    for (const skewMs of [13 * MINUTE_MS, 15 * MINUTE_MS, 24 * 60 * MINUTE_MS]) {
      expect(() => assertUsableFreshToken(freshToken, SERVER_NOW_MS + skewMs)).toThrow(
        expect.objectContaining({ messageKey: "errors.auth.deviceClock" }),
      );
    }
  });

  it("un token ilegible falla con un error visible", () => {
    expect(() => assertUsableFreshToken("no-es-un-jwt")).toThrow(
      expect.objectContaining({ messageKey: "errors.unknown" }),
    );
  });
});

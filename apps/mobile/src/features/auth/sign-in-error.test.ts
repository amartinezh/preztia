import { describe, expect, it } from "vitest";

import { networkError, normalizeHttpError } from "../../core/errors";
import { signInErrorKey } from "./sign-in-error";

describe("signInErrorKey", () => {
  it("un 401 del login son credenciales rechazadas, no una sesión vencida", () => {
    const err = normalizeHttpError(401, { message: "Credenciales inválidas" });
    expect(signInErrorKey(err)).toBe("auth.invalidCredentials");
  });

  it("la empresa suspendida conserva su motivo", () => {
    const err = normalizeHttpError(403, { code: "TENANT_SUSPENDED" });
    expect(signInErrorKey(err)).toBe("errors.auth.tenantSuspended");
  });

  it("los fallos de red y del servidor no se confunden con credenciales", () => {
    expect(signInErrorKey(networkError(false))).toBe("errors.network");
    expect(signInErrorKey(networkError(true))).toBe("errors.timeout");
    expect(signInErrorKey(normalizeHttpError(500, null))).toBe("errors.server");
  });

  it("un error ajeno a la API es desconocido", () => {
    expect(signInErrorKey(new Error("x"))).toBe("errors.unknown");
  });
});

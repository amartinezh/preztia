import { describe, expect, it } from "vitest";
import { placeMenu } from "./menu-placement";

const VIEWPORT = { width: 1280, height: 800 };
const MENU = { menuWidth: 240, menuHeight: 100 };
const MARGIN = 8;
const GAP = 4;

/** Comprueba los invariantes del menú dentro de la ventana. */
function expectInsideViewport(
  placement: { top: number; left: number; width: number },
  viewport: { width: number; height: number },
) {
  expect(placement.left).toBeGreaterThanOrEqual(MARGIN);
  expect(placement.left + placement.width).toBeLessThanOrEqual(viewport.width - MARGIN);
  expect(placement.top).toBeGreaterThanOrEqual(MARGIN);
}

describe("placeMenu", () => {
  it("abre debajo del disparador, alineado a su borde derecho", () => {
    const anchor = { x: 900, y: 100, width: 80, height: 44 };
    const placement = placeMenu({ anchor, ...MENU, viewport: VIEWPORT });
    expect(placement).toEqual({ top: 100 + 44 + GAP, left: 900 + 80 - 240, width: 240 });
    expectInsideViewport(placement, VIEWPORT);
  });

  it("un disparador pegado a la izquierda no saca el menú de la ventana", () => {
    const anchor = { x: 10, y: 100, width: 80, height: 44 };
    const placement = placeMenu({ anchor, ...MENU, viewport: VIEWPORT });
    expect(placement.left).toBe(MARGIN);
    expectInsideViewport(placement, VIEWPORT);
  });

  it("un disparador más allá del borde derecho tampoco lo saca de la ventana", () => {
    const anchor = { x: 1270, y: 100, width: 80, height: 44 };
    const placement = placeMenu({ anchor, ...MENU, viewport: VIEWPORT });
    expect(placement.left).toBe(VIEWPORT.width - MARGIN - 240);
    expectInsideViewport(placement, VIEWPORT);
  });

  it("sin espacio debajo abre hacia arriba", () => {
    const anchor = { x: 900, y: 740, width: 80, height: 44 };
    const placement = placeMenu({ anchor, ...MENU, viewport: VIEWPORT });
    expect(placement.top).toBe(740 - GAP - 100);
    expectInsideViewport(placement, VIEWPORT);
  });

  it("si tampoco cabe arriba, se queda donde hay más espacio (debajo)", () => {
    const viewport = { width: 375, height: 300 };
    const anchor = { x: 200, y: 60, width: 80, height: 44 };
    const placement = placeMenu({ anchor, menuWidth: 240, menuHeight: 260, viewport });
    expect(placement.top).toBe(60 + 44 + GAP);
  });

  it("en una ventana más angosta que el menú, lo encoge para respetar los márgenes", () => {
    const viewport = { width: 200, height: 600 };
    const anchor = { x: 120, y: 100, width: 60, height: 44 };
    const placement = placeMenu({ anchor, ...MENU, viewport });
    expect(placement.width).toBe(200 - 2 * MARGIN);
    expectInsideViewport(placement, viewport);
  });
});

// Pix "copia e cola" ESTÁTICO (BR Code del Banco Central, formato EMV MPM): el cliente lo pega en
// la app de cualquier banco y el pago sale ya con la llave, el titular y el monto. Se arma aquí, sin
// API del proveedor: sirve para una cuenta de persona, que no tiene cobranças por API. Reglas puras:
// no conoce I/O, NestJS, Drizzle ni HTTP.

import { DomainError } from "../../shared/money";

/** Datos de quien recibe y monto a cobrar (unidades menores, entero > 0). */
export interface PixCopyPasteInput {
  readonly pixKey: string;
  readonly receiverName: string;
  readonly receiverCity: string;
  readonly amountMinor: number;
}

// Límites del BR Code: una llave PIX tiene a lo sumo 77 caracteres (email, el tipo más largo); el
// titular, 25; la ciudad, 15.
export const PIX_KEY_MAX_LENGTH = 77;
export const PIX_RECEIVER_NAME_MAX_LENGTH = 25;
export const PIX_RECEIVER_CITY_MAX_LENGTH = 15;

const PAYLOAD_FORMAT_INDICATOR = "01";
const PIX_GUI = "br.gov.bcb.pix";
const MERCHANT_CATEGORY_CODE = "0000"; // "no informado", lo que usa el Pix de persona
const BRL_NUMERIC_CODE = "986"; // ISO 4217
const COUNTRY_CODE = "BR";
// Código estático sin identificador de transacción: el manual define "***" para ese caso.
const STATIC_TXID = "***";
const CRC_FIELD_PREFIX = "6304"; // ID 63 + largo 04: el CRC se calcula incluyéndolos
const MAX_TLV_VALUE_LENGTH = 99; // el largo de cada campo va en dos dígitos

const CENTS_PER_UNIT = 100;
const CRC16_POLYNOMIAL = 0x1021;
const CRC16_INITIAL = 0xffff;
const CRC16_MASK = 0xffff;
const CRC16_HIGH_BIT = 0x8000;
const BITS_PER_BYTE = 8;
const HEX_DIGITS = 4;

/**
 * Arma el Pix copia e cola estático con el monto. Falla rápido (`DomainError`) si el monto no es un
 * entero positivo o si la llave, el titular o la ciudad están vacíos o exceden su límite: un código
 * inválido el banco del cliente lo rechazaría sin explicar por qué.
 *
 * Invariante: los últimos 4 caracteres son el CRC16 de todo lo anterior (incluido "6304").
 */
export function buildPixCopyPaste(input: PixCopyPasteInput): string {
  const pixKey = requireText(input.pixKey.trim(), "La llave PIX", PIX_KEY_MAX_LENGTH);
  const receiverName = requireText(toBrCodeText(input.receiverName), "El titular", PIX_RECEIVER_NAME_MAX_LENGTH);
  const receiverCity = requireText(toBrCodeText(input.receiverCity), "La ciudad", PIX_RECEIVER_CITY_MAX_LENGTH);

  const payload = [
    tlv("00", PAYLOAD_FORMAT_INDICATOR),
    tlv("26", tlv("00", PIX_GUI) + tlv("01", pixKey)),
    tlv("52", MERCHANT_CATEGORY_CODE),
    tlv("53", BRL_NUMERIC_CODE),
    tlv("54", formatPixAmount(input.amountMinor)),
    tlv("58", COUNTRY_CODE),
    tlv("59", receiverName),
    tlv("60", receiverCity),
    tlv("62", tlv("05", STATIC_TXID)),
    CRC_FIELD_PREFIX,
  ].join("");
  return payload + crc16Ccitt(payload);
}

/**
 * CRC16-CCITT-FALSE (polinomio 0x1021, inicial 0xFFFF), el que exige el BR Code, en 4 dígitos
 * hexadecimales en mayúscula. El payload es ASCII (lo garantiza `toBrCodeText`).
 */
export function crc16Ccitt(payload: string): string {
  let crc = CRC16_INITIAL;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << BITS_PER_BYTE;
    for (let bit = 0; bit < BITS_PER_BYTE; bit++) {
      crc = crc & CRC16_HIGH_BIT ? ((crc << 1) ^ CRC16_POLYNOMIAL) & CRC16_MASK : (crc << 1) & CRC16_MASK;
    }
  }
  return crc.toString(16).toUpperCase().padStart(HEX_DIGITS, "0");
}

/** Campo EMV: ID (2 dígitos) + largo del valor (2 dígitos) + valor. */
function tlv(id: string, value: string): string {
  if (value.length > MAX_TLV_VALUE_LENGTH) {
    throw new DomainError(`El campo ${id} del Pix copia e cola excede ${MAX_TLV_VALUE_LENGTH} caracteres`);
  }
  return id + value.length.toString().padStart(2, "0") + value;
}

/** Unidades menores → "1234.56" (punto decimal, sin miles), con aritmética entera. */
function formatPixAmount(amountMinor: number): string {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new DomainError("El monto del Pix copia e cola debe ser un entero positivo (unidades menores)");
  }
  const units = Math.floor(amountMinor / CENTS_PER_UNIT);
  const cents = (amountMinor % CENTS_PER_UNIT).toString().padStart(2, "0");
  return `${units}.${cents}`;
}

/** Titular/ciudad en ASCII imprimible: sin tildes (los bancos no las aceptan) ni espacios dobles. */
function toBrCodeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function requireText(value: string, label: string, maxLength: number): string {
  if (value.length === 0) throw new DomainError(`${label} del Pix copia e cola es obligatorio`);
  if (value.length > maxLength) {
    throw new DomainError(`${label} del Pix copia e cola admite a lo sumo ${maxLength} caracteres`);
  }
  return value;
}

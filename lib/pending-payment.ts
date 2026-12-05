import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { request } from "./request";
import { mercadoPagoUrl } from "./payment-handoff";
import { getStoredUser } from "./auth";
import { settlePurchasedItems, type PurchasedCartItem } from "./cart-store";

export type PendingPayment = { checkoutSessionId: string; url: string; createdAt: string; items: PurchasedCartItem[] };
export type UncertainCheckout = { phase: "uncertain"; createdAt: string; items: PurchasedCartItem[] };
export type PaymentStatus = { ok: true; status: string; paymentStatus: string; completed: boolean; orderId?: string; orderNumber?: string };
const normalized = (email: string) => email.trim().toLowerCase();
const keyFor = async (email: string) => "SHOPX_PENDING_PAYMENT_V1_" + await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, normalized(email));
let mutation: Promise<unknown> = Promise.resolve();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = mutation.then(operation, operation); mutation = next.catch(() => undefined); return next;
}
export function savePendingPayment(email: string, value: PendingPayment) {
  return serialized(async () => {
    if (!normalized(email) || !/^[a-f0-9]{24}$/i.test(value.checkoutSessionId) || !value.items.length) throw new Error("No pudimos guardar el intento de pago. No se abrió Mercado Pago.");
    mercadoPagoUrl({ ok: true, init_point: value.url });
    const key = await keyFor(email);
    const existing = await AsyncStorage.getItem(key);
    if (existing && JSON.parse(existing).phase !== "uncertain" && JSON.parse(existing).checkoutSessionId !== value.checkoutSessionId) throw new Error("Revisá tu pago pendiente antes de iniciar otro.");
    await AsyncStorage.setItem(key, JSON.stringify(value));
  });
}
export async function getPendingPayment(email: string): Promise<PendingPayment | null> {
  const raw = await AsyncStorage.getItem(await keyFor(email));
  if (!raw) return null;
  try {
    if (JSON.parse(raw)?.phase === "uncertain") return null;
    const value = JSON.parse(raw) as PendingPayment;
    if (!/^[a-f0-9]{24}$/i.test(value.checkoutSessionId) || !Array.isArray(value.items) || !value.items.length || value.items.some(item => !Number.isInteger(item.quantity) || item.quantity < 1)) throw new Error();
    mercadoPagoUrl({ ok: true, init_point: value.url });
    return value;
  } catch { throw new Error("No pudimos recuperar el pago pendiente. Revisá tus pedidos antes de iniciar otra compra."); }
}
export function recoverPendingPayment(email: string) {
  return serialized(async () => {
    const pending = await getPendingPayment(email);
    if (!pending) return null;
    const status = await request<PaymentStatus>(`/api/app/checkout/status?checkoutSessionId=${encodeURIComponent(pending.checkoutSessionId)}`, { authenticated: true, timeoutMs: 15000 });
    if (normalized((await getStoredUser())?.email || "") !== normalized(email)) throw new Error("La cuenta cambió. Volvé a abrir el carrito.");
    if (status.completed && status.status === "approved" && status.paymentStatus === "approved" && status.orderId && status.orderNumber) {
      await settlePurchasedItems(pending.items, pending.checkoutSessionId);
      await AsyncStorage.removeItem(await keyFor(email));
      return { pending: null, status };
    }
    // Terminal server states preserve the cart; a new payment still requires a fresh explicit confirmation.
    if (["rejected", "cancelled", "expired"].includes(status.status) && !["approved", "in_process", "pending"].includes(status.paymentStatus)) {
      await AsyncStorage.removeItem(await keyFor(email));
      return { pending: null, status };
    }
    return { pending, status };
  });
}

/** Written BEFORE the POST: a lost response cannot silently start a second attempt. */
export function saveUncertainCheckout(email: string, value: UncertainCheckout) {
  return serialized(async () => {
    const key = await keyFor(email);
    if (await AsyncStorage.getItem(key)) throw new Error("Revisá el intento anterior antes de iniciar otro pago.");
    await AsyncStorage.setItem(key, JSON.stringify(value));
  });
}
export async function getUncertainCheckout(email: string): Promise<UncertainCheckout | null> {
  const raw = await AsyncStorage.getItem(await keyFor(email));
  if (!raw) return null;
  const value = JSON.parse(raw);
  if (value?.phase !== "uncertain") return null;
  if (!Array.isArray(value.items) || !value.items.length) throw new Error("Revisá tus pedidos antes de iniciar otra compra.");
  return value;
}
/** Explicit local dismissal is NOT cancellation of any provider preference or payment. */
export function clearUncertainCheckout(email: string) {
  return serialized(async () => {
    const key = await keyFor(email), raw = await AsyncStorage.getItem(key);
    if (raw && JSON.parse(raw)?.phase === "uncertain") await AsyncStorage.removeItem(key);
  });
}

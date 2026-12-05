import type { ShopXProduct } from "./api";

/** Explicit purchase identity only: never infer model/pack/size system from title. */
export function purchaseIdentity(product: Partial<ShopXProduct>) {
  const variant = product.selectedVariant;
  return {
    source: product.source,
    sourceId: product.sourceId,
    offerId: product.offerId,
    model: product.model,
    condition: product.condition,
    pack: product.pack,
    sizeSystem: product.sizeSystem,
    sourceVariantId: product.sourceVariantId || variant?.sourceVariantId,
    variantId: product.sourceVariantId || variant?.sourceVariantId || product.selectedVariantId || variant?.id,
    sku: variant?.sku || product.sku,
  };
}

export function selectionIdentity(product: Partial<ShopXProduct>) {
  const fields = Object.fromEntries(Object.entries(purchaseIdentity(product)).filter(([, value]) => value !== undefined && value !== ""));
  const selections = Object.entries(product.selectedOptions || {}).map(([name, value]) => [name.trim(), String(value).trim()])
    .filter(([name, value]) => name && value).sort(([a], [b]) => a.localeCompare(b));
  return Object.keys(fields).length || selections.length ? JSON.stringify({ ...fields, selections }) : "";
}

export function identitySummary(product: ShopXProduct) {
  return [product.model && `Modelo: ${product.model}`, product.condition && `Condición: ${{ new: "Nuevo", used: "Usado", open_box: "Open box", refurbished: "Reacondicionado", unknown: "A confirmar" }[product.condition] || product.condition}`,
    product.pack !== undefined && `Pack: ${product.pack}`, product.sizeSystem && `Sistema de talle: ${product.sizeSystem}`].filter(Boolean) as string[];
}

/** A missing explicit claim is not proof of a match (including on an older API). */
export function offeredIdentityIssue(expected: Record<string, unknown>, actual: Partial<ShopXProduct> | null) {
  if (!actual) return "";
  const labels = { condition: "la condición", model: "el modelo", pack: "el pack", sizeSystem: "el sistema de talle" };
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    const requested = typeof expected[key] === "string" || typeof expected[key] === "number" ? String(expected[key]).trim() : "";
    if (key === "condition" && requested === "unknown") continue;
    if (requested && String(actual[key] ?? "").trim() !== requested) return `Necesitamos revisar ${labels[key]} de la oferta elegida. La ficha cambió o no permite confirmarlo.`;
  }
  return "";
}

export function resolvedSelectionIssue(requested: ShopXProduct, resolved: ShopXProduct) {
  const actual = resolved.selectedOptions || resolved.selectedVariant?.selectedOptions || {};
  for (const [name, value] of Object.entries(requested.selectedOptions || {})) {
    const found = Object.entries(actual).find(([key]) => key.trim().toLowerCase() === name.trim().toLowerCase());
    if (!found || String(found[1]).trim() !== String(value).trim()) return "La respuesta no confirmó las opciones elegidas. Revisá la variante antes de agregarla.";
  }
  return "";
}

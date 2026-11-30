import { ApiError, request } from "./request";

/** The public projection returned by the authenticated order description API. */
export type OrderProductDescription = {
  description: string;
  features: string[];
  specifications: { label: string; value: string }[];
};

function publicDescription(value: unknown): OrderProductDescription {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("No pudimos cargar la descripción del producto.", 502);
  }
  const product = value as Partial<OrderProductDescription>;
  if (
    typeof product.description !== "string" ||
    !Array.isArray(product.features) ||
    !product.features.every(feature => typeof feature === "string") ||
    !Array.isArray(product.specifications) ||
    !product.specifications.every(row => row && typeof row.label === "string" && typeof row.value === "string")
  ) {
    throw new ApiError("No pudimos cargar la descripción del producto.", 502);
  }
  // Do not retain raw catalogue, pricing, supplier or order fields even if an
  // older server accidentally adds them alongside the public description.
  return {
    description: product.description,
    features: [...product.features],
    specifications: product.specifications.map(({ label, value }) => ({ label, value })),
  };
}

export async function getAppOrderProductDescription(
  orderId: string,
  itemIndex: number,
  signal?: AbortSignal,
): Promise<OrderProductDescription> {
  const reference = orderId.trim();
  if (!reference || reference.length > 100 || !Number.isSafeInteger(itemIndex) || itemIndex < 0) {
    throw new ApiError("Producto de la orden inválido.", 400);
  }
  // The server resolves this position in the authenticated customer's order.
  // Never fetch descriptions by a caller-provided product ID or retailer URL.
  const payload = await request<{ ok?: boolean; product?: unknown }>(
    `/api/app/orders/${encodeURIComponent(reference)}/items/${itemIndex}/description`,
    { authenticated: true, timeoutMs: 15000, signal },
  );
  if (payload.ok !== true) {
    throw new ApiError("No pudimos cargar la descripción del producto.", 502);
  }
  return publicDescription(payload.product);
}

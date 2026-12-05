/** Preserve stated sizing systems; never convert an unqualified size into US. */
export function catalogSizeKey(label: string): string | undefined {
  const words = label.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (/\b(?:system|sistema)\b/.test(words)) return undefined;
  if (!/\b(?:size|talle|talla)\b/.test(words)) return undefined;
  const system = words.match(/\b(us|uk|eu|ar)\b/)?.[1];
  return system ? `size_${system}` : "size";
}
type SizeEvidence = { options?: unknown; selectors?: unknown; variations?: unknown; variationMatrix?: unknown; specs?: unknown; sizeSystem?: unknown };
/** Detect source labels before legacy normalization collapses them into Size. */
export function declaredSizeSystems(product: SizeEvidence): string[] {
  const systems = new Set<string>();
  const addLabel = (value: unknown) => {
    if (typeof value !== "string") return;
    const key = catalogSizeKey(value);
    const system = key?.match(/^size_(us|uk|eu|ar)$/)?.[1];
    if (system) systems.add(system.toUpperCase());
  };
  const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  for (const group of [product.options, product.selectors, product.variations]) {
    if (Array.isArray(group)) for (const raw of group) {
      const row = record(raw);
      for (const label of [row.name, row.key, row.label, row.attribute]) addLabel(label);
    }
  }
  if (Array.isArray(product.variationMatrix)) for (const raw of product.variationMatrix) {
    Object.keys(record(record(raw).selections)).forEach(addLabel);
  }
  Object.keys(record(product.specs)).forEach(addLabel);
  if (typeof product.sizeSystem === "string") {
    for (const value of product.sizeSystem.match(/\b(?:us|uk|eu|ar)\b/gi) || []) systems.add(value.toUpperCase());
  }
  return [...systems].sort();
}
export function catalogSizeLabel(key: string): string | undefined {
  if (key === "size") return "Talle";
  const system = key.match(/^size_(us|uk|eu|ar)$/)?.[1];
  return system ? `Talle (${system.toUpperCase()})` : undefined;
}

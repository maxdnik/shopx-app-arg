import { Feather } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { ApiError } from "../lib/request";
import { getAppOrderProductDescription, type OrderProductDescription as ProductDescription } from "../lib/order-product-description";

type Props = { orderId: string; itemIndex: number; title: string };
type Resource =
  | { state: "idle" | "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; product: ProductDescription };

function DescriptionContent({ orderId, itemIndex, title }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [requested, setRequested] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [resource, setResource] = useState<Resource>({ state: "idle" });

  useEffect(() => {
    if (!requested) return;
    const controller = new AbortController();
    let disposed = false;
    void getAppOrderProductDescription(orderId, itemIndex, controller.signal)
      .then(product => { if (!disposed) setResource({ state: "ready", product }); })
      .catch((error: unknown) => {
        if (disposed) return;
        setResource({
          state: "error",
          message: error instanceof ApiError && error.status === 401
            ? "Tu sesión venció. Volvé a iniciar sesión."
            : "No pudimos cargar la descripción.",
        });
      });
    return () => { disposed = true; controller.abort(); };
  }, [requested, attempt, orderId, itemIndex]);

  const product = resource.state === "ready" ? resource.product : null;
  const hasContent = Boolean(product && (product.description.trim() || product.features.length || product.specifications.length));

  return (
    <View style={styles.root}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${expanded ? "Ocultar" : "Ver"} descripción de ${title}`}
        accessibilityState={{ expanded }}
        style={styles.trigger}
        activeOpacity={0.8}
        onPress={() => { setExpanded(value => !value); setRequested(true); }}
      >
        <Feather name="file-text" size={16} color="#062B4F" />
        <Text style={styles.triggerLabel}>{expanded ? "Ocultar descripción" : "Ver descripción"}</Text>
        <Feather name={expanded ? "chevron-up" : "chevron-down"} size={17} color="#062B4F" />
      </TouchableOpacity>

      {expanded && <View style={styles.panel}>
        {(resource.state === "idle" || resource.state === "loading") && <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color="#062B4F" />
          <Text style={styles.feedback}>Cargando descripción…</Text>
        </View>}
        {resource.state === "error" && <View>
          <Text accessibilityRole="alert" style={styles.error}>{resource.message}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Volver a cargar la descripción de ${title}`}
            style={styles.retry}
            onPress={() => { setResource({ state: "loading" }); setAttempt(value => value + 1); }}
          >
            <Text style={styles.triggerLabel}>Volver a intentar</Text>
          </TouchableOpacity>
        </View>}
        {product && !hasContent && <Text style={styles.feedback}>La descripción de este producto todavía no está disponible.</Text>}
        {product && hasContent && <View style={styles.content}>
          {Boolean(product.description.trim()) && <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.heading}>Descripción</Text>
            <Text selectable style={styles.description}>{product.description}</Text>
          </View>}
          {product.features.length > 0 && <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.heading}>Características</Text>
            {product.features.map((feature, index) => <View key={index} style={styles.feature}>
              <Text style={styles.bullet}>•</Text>
              <Text selectable style={[styles.description, styles.featureText]}>{feature}</Text>
            </View>)}
          </View>}
          {product.specifications.length > 0 && <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.heading}>Detalles del producto</Text>
            {product.specifications.map((row, index) => <View key={`${row.label}-${index}`} style={styles.specification}>
              <Text style={styles.specificationLabel}>{row.label}</Text>
              <Text selectable style={styles.specificationValue}>{row.value}</Text>
            </View>)}
          </View>}
        </View>}
      </View>}
    </View>
  );
}

export function OrderProductDescription(props: Props) {
  // Navigation must discard loaded text and pending responses from another item.
  return <DescriptionContent key={`${props.orderId}:${props.itemIndex}:${props.title}`} {...props} />;
}

const styles = StyleSheet.create({
  root: { borderTopWidth: 1, borderTopColor: "#E2E8F0", marginTop: 12 },
  trigger: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingVertical: 10 },
  triggerLabel: { color: "#062B4F", fontSize: 13, fontWeight: "700", flexShrink: 1 },
  panel: { paddingTop: 4, paddingBottom: 4 },
  loading: { flexDirection: "row", alignItems: "center", gap: 8 },
  feedback: { color: "#5B6C80", fontSize: 13, lineHeight: 20, flexShrink: 1 },
  error: { color: "#B91C1C", fontSize: 13, lineHeight: 20 },
  retry: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  content: { gap: 16 },
  section: { gap: 7 },
  heading: { color: "#071E35", fontSize: 13, fontWeight: "800" },
  description: { color: "#334155", fontSize: 14, lineHeight: 22 },
  feature: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  bullet: { color: "#062B4F", lineHeight: 22 },
  featureText: { flex: 1 },
  specification: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: "#E2E8F0" },
  specificationLabel: { flex: 1, color: "#5B6C80", fontSize: 13, lineHeight: 20 },
  specificationValue: { flex: 1.4, color: "#071E35", fontSize: 13, lineHeight: 20 },
});

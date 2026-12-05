# ShopX 1.6.0

Versión preparada el 5 de diciembre de 2026 sobre `main` 27ca55c17d2a56ddae250890aa6e40686d45002a, incorporando las correcciones locales auditadas de identidad y continuidad de compra.

## Novedades para las tiendas

Mejoramos la selección de modelos, talles y variantes para que tu carrito conserve exactamente la opción elegida. También mejoramos la vuelta desde el pago y la recuperación de compras interrumpidas, con una verificación más clara del estado del pedido. Incluye correcciones en búsquedas, disponibilidad y presentación de precios.

## Comportamiento

- Se conservan oferta, modelo, condición, pack, sistema de talle, variante, SKU y opciones explícitas entre búsqueda, ficha, carrito y checkout. Un talle US no se interpreta como UK; dos variantes distintas ya no se fusionan por compartir opciones.
- Cambiar una opción no reutiliza un ID de variante anterior. Si la API no confirma la combinación, o faltan atributos expresos de la oferta, se solicita revisión antes de agregar.
- Los productos sin precio final confirmado se presentan como «Consultar»; la búsqueda conserva su disponibilidad sin habilitar compra sobre una estimación. La condición desconocida se muestra «Condición a confirmar».
- Iniciar sesión o completar datos desde el carrito permite volver al mismo recorrido. El destino de retorno está limitado al carrito.
- Se guarda un intento por cuenta antes de abrir Mercado Pago. Al volver se consulta al servidor: una URL de retorno nunca aprueba un pago ni crea un pedido.
- Sólo un pedido propio real, aprobado por el servidor, permite descontar del carrito las unidades compradas. Se conservan nuevas líneas y unidades agregadas después del inicio del pago.
- Si se pierde la respuesta antes de recibir un identificador, se conserva el carrito y se indica revisar Pedidos; no se crea automáticamente otro intento. Descartar el aviso local no cancela pagos del proveedor.

## Dependencias del backend

Publicar después de comprobar en producción los contratos de identidad y revalidación de la fase 8, `GET /api/app/checkout/status` autenticado, resolver de variantes coherente y retorno app de Mercado Pago hacia `shopxapp://cart`. La nueva app contra un backend anterior conserva el intento y pide revisión ante un 404; no lo convierte en otra solicitud de pago.

El coordinador de publicación registra el SHA del backend y la verificación real en `auditoria/2026-12-05/publicacion/`, fuera del repositorio de la app.

## Validación y distribución

Se conservan Expo SDK 54, los identificadores `com.maximodimnik.shopx`, las integraciones Google/Apple y los perfiles de firma existentes. La versión comercial pasa a 1.6.0; `appVersionSource: remote` y `autoIncrement: true` asignan los números de build en EAS, sin reutilizar los de 1.5.0.

Comando de validación: `npm run verify:release` (TypeScript, pruebas originales y bundles Expo iOS/Android/web). La validación local utiliza OAuth sintético y red externa bloqueada; los builds EAS usan el ambiente `production` ya configurado. Un bundle exportado no es un binario nativo firmado.

El workflow `.eas/workflows/release-1.6.0.yml` se ejecuta manualmente sobre un SHA revisado. Verifica, construye iOS/Android y carga iOS a App Store Connect. No se dispara por un push ni pretende que la carga sea aprobación/publicación de Apple. La revisión final de Apple y la distribución de Google Play se verifican por separado. La ausencia de un service account para Play no se resuelve creando credenciales o inventando declaraciones de la tienda.

La QA nativa de login, retorno de pago, cierre/reapertura y cambio de cuenta sigue diferenciada de las pruebas automatizadas; no se realizaron pedidos ni pagos reales para preparar esta publicación.

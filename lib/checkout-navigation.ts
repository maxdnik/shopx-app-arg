/** Only the in-app cart is a supported post-auth continuation, never an arbitrary URL. */
export function checkoutReturnPath(value: unknown, profileComplete: boolean): "/cart" | null {
  return value === "cart" && profileComplete ? "/cart" : null;
}

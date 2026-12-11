import { useMemo, useState } from 'react';
import {
  addToCart, cartItemCount, cartLines, cartSavings, cartTotal, readStorefrontCart, reconcileCart, removeFromCart,
  setCartQuantity, writeStorefrontCart, type CartItem, type CartProduct,
} from '../../../utils/storefrontCart';

/**
 * Sacola por loja, compartilhada pelas páginas da vitrine. O conteúdo
 * guardado é conferido com o catálogo atual antes de calcular os totais.
 */
export function useStorefrontCart(storeId: string | undefined, products: CartProduct[]) {
  // Lida já no primeiro render: a sacola e o checkout não podem achar, nem por
  // um instante, que ela está vazia. A loja só é conhecida quando a vitrine
  // carrega; aí a guardada é lida de novo.
  const [stored, setStored] = useState(() => ({ storeId, cart: readStorefrontCart(storeId) }));
  const cart = stored.storeId === storeId ? stored.cart : readStorefrontCart(storeId);
  if (stored.storeId !== storeId) {
    setStored({ storeId, cart });
  }

  const items = useMemo(() => reconcileCart(cart, products), [cart, products]);
  const lines = useMemo(() => cartLines(items, products), [items, products]);

  // Grava na hora, não num efeito: depois do pagamento a sacola é limpa e a
  // página troca no mesmo clique, antes de qualquer efeito rodar.
  const update = (next: CartItem[]) => {
    if (!storeId) return;
    writeStorefrontCart(storeId, next);
    setStored({ storeId, cart: next });
  };

  return {
    lines,
    count: cartItemCount(items),
    total: cartTotal(lines),
    savings: cartSavings(lines),
    add: (productId: string, quantity = 1) => update(addToCart(reconcileCart(cart, products), productId, quantity)),
    setQuantity: (productId: string, quantity: number) => update(setCartQuantity(reconcileCart(cart, products), productId, quantity)),
    remove: (productId: string) => update(removeFromCart(cart, productId)),
    clear: () => update([]),
  };
}

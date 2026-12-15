export function formatPrice(price: number | null, label?: string | null): string {
  if (label) return label
  if (price === null) return 'Цена не указана'
  if (price === 0) return 'Бесплатно'
  return new Intl.NumberFormat('ru-RU').format(price) + ' ₽'
}

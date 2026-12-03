import { SymbolView } from 'expo-symbols';
import type { SFSymbol, SymbolViewProps } from 'expo-symbols';
import type { StyleProp, ViewStyle } from 'react-native';

import { color } from './theme';

/** SF Symbol on iOS (checked by the compiler, a wrong name draws nothing), Material Symbol on Android and Web. */
export const icons = {
  home: { ios: 'square.grid.2x2.fill', android: 'dashboard' },
  list: { ios: 'list.bullet', android: 'receipt_long' },
  chart: { ios: 'chart.pie.fill', android: 'donut_large' },
  wallet: { ios: 'wallet.bifold.fill', android: 'account_balance_wallet' },
  grid: { ios: 'square.grid.2x2.fill', android: 'grid_view' },
  commitments: { ios: 'calendar.badge.clock', android: 'handshake' },
  settings: { ios: 'gearshape.fill', android: 'settings' },
  plus: { ios: 'plus', android: 'add' },
  close: { ios: 'xmark', android: 'close' },
  back: { ios: 'chevron.left', android: 'chevron_left' },
  forward: { ios: 'chevron.right', android: 'chevron_right' },
  help: { ios: 'questionmark.circle', android: 'help' },
  chevronDown: { ios: 'chevron.down', android: 'expand_more' },
  moveUp: { ios: 'arrow.up', android: 'arrow_upward' },
  moveDown: { ios: 'arrow.down', android: 'arrow_downward' },
  more: { ios: 'ellipsis', android: 'more_horiz' },
  search: { ios: 'magnifyingglass', android: 'search' },
  filter: { ios: 'line.3.horizontal.decrease', android: 'filter_list' },
  calendar: { ios: 'calendar', android: 'calendar_month' },
  note: { ios: 'text.alignleft', android: 'notes' },
  tag: { ios: 'tag.fill', android: 'sell' },
  backspace: { ios: 'delete.left', android: 'backspace' },
  check: { ios: 'checkmark', android: 'check' },
  arrowUp: { ios: 'arrow.up.right', android: 'north_east' },
  arrowDown: { ios: 'arrow.down.right', android: 'south_east' },
  transfer: { ios: 'arrow.left.arrow.right', android: 'swap_horiz' },
  balance: { ios: 'creditcard.fill', android: 'credit_card' },
  flow: { ios: 'chart.bar.fill', android: 'bar_chart' },
  target: { ios: 'target', android: 'track_changes' },
  repeat: { ios: 'arrow.triangle.2.circlepath', android: 'autorenew' },
  people: { ios: 'person.2.fill', android: 'group' },
  download: { ios: 'square.and.arrow.down', android: 'download' },
  upload: { ios: 'square.and.arrow.up', android: 'upload' },
  sync: { ios: 'icloud.fill', android: 'cloud_sync' },
  inbox: { ios: 'tray.full.fill', android: 'inbox' },
  language: { ios: 'globe', android: 'language' },
  edit: { ios: 'pencil', android: 'edit' },
  star: { ios: 'star.fill', android: 'star' },
  trash: { ios: 'trash', android: 'delete' },
  copy: { ios: 'doc.on.doc', android: 'content_copy' },
  camera: { ios: 'camera.fill', android: 'photo_camera' },
  receipt: { ios: 'doc.text.viewfinder', android: 'document_scanner' },
  contactless: { ios: 'wave.3.right', android: 'contactless' },
  income: { ios: 'arrow.down.left', android: 'south_west' },
  expense: { ios: 'arrow.up.right', android: 'north_east' },
  appearance: { ios: 'circle.lefthalf.filled', android: 'contrast' },
  // Categories
  cart: { ios: 'cart.fill', android: 'shopping_cart' },
  food: { ios: 'fork.knife', android: 'restaurant' },
  coffee: { ios: 'cup.and.saucer.fill', android: 'local_cafe' },
  car: { ios: 'car.fill', android: 'directions_car' },
  fuel: { ios: 'fuelpump.fill', android: 'local_gas_station' },
  bus: { ios: 'bus.fill', android: 'directions_bus' },
  plane: { ios: 'airplane', android: 'flight' },
  house: { ios: 'house.fill', android: 'home' },
  bolt: { ios: 'bolt.fill', android: 'bolt' },
  phone: { ios: 'iphone', android: 'smartphone' },
  wifi: { ios: 'wifi', android: 'wifi' },
  health: { ios: 'cross.case.fill', android: 'medical_services' },
  sport: { ios: 'figure.run', android: 'directions_run' },
  shirt: { ios: 'tshirt.fill', android: 'checkroom' },
  bag: { ios: 'bag.fill', android: 'shopping_bag' },
  gift: { ios: 'gift.fill', android: 'redeem' },
  game: { ios: 'gamecontroller.fill', android: 'sports_esports' },
  ticket: { ios: 'ticket.fill', android: 'confirmation_number' },
  music: { ios: 'music.note', android: 'music_note' },
  book: { ios: 'book.fill', android: 'menu_book' },
  school: { ios: 'graduationcap.fill', android: 'school' },
  pet: { ios: 'pawprint.fill', android: 'pets' },
  child: { ios: 'figure.and.child.holdinghands', android: 'child_care' },
  beauty: { ios: 'sparkles', android: 'spa' },
  tools: { ios: 'wrench.and.screwdriver.fill', android: 'build' },
  bank: { ios: 'building.columns.fill', android: 'account_balance' },
  tax: { ios: 'doc.text.fill', android: 'receipt' },
  insurance: { ios: 'shield.fill', android: 'shield' },
  salary: { ios: 'briefcase.fill', android: 'work' },
  money: { ios: 'banknote.fill', android: 'payments' },
  savings: { ios: 'banknote', android: 'savings' },
  chartUp: { ios: 'chart.line.uptrend.xyaxis', android: 'trending_up' },
  gift_in: { ios: 'giftcard.fill', android: 'card_giftcard' },
  subscription: { ios: 'play.rectangle.fill', android: 'subscriptions' },
  other: { ios: 'circle.grid.2x2.fill', android: 'category' },
} as const satisfies Record<string, { ios: SFSymbol; android: string }>;

export type IconName = keyof typeof icons;

export function Icon({ name, size = 20, tint = color.text, style }: {
  name: IconName;
  size?: number;
  tint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  // Icon names can come from the database (accounts, categories): draw a neutral symbol instead of crashing.
  const symbol = Object.hasOwn(icons, name) ? icons[name] : icons.other;
  const source = { ios: symbol.ios, android: symbol.android, web: symbol.android } as SymbolViewProps['name'];
  return <SymbolView name={source} size={size} tintColor={tint} style={style} aria-hidden />;
}

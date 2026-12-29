import { LinearGradient } from 'expo-linear-gradient';
import { Link, useFocusEffect, usePathname } from 'expo-router';
import type { Href } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { StyleProp, TextInputProps, TextStyle, ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import type { ExactMoney, Money } from '@/domain/ledger/money';
import { useProfile } from '@/features/demo/profile';
import { usePendingDraftCount } from '@/features/local-ledger/use-pending-drafts';
import type { SyncView } from '@/features/sync/status-view';
import { useSyncView } from '@/features/sync/use-sync-view';
import { useLanguage } from '@/i18n/use-language';

import { selectedProps } from './a11y';
import { amountParts } from './format';
import { Overlay, prefersReducedMotion } from './overlay';
import { ScrollLockContext } from './sortable';
import { Icon } from './icon';
import type { IconName } from './icon';
import { color, desktopBreakpoint, elevation, font, radius, scheme, size, space, type, withAlpha } from './theme';

const isWeb = Platform.OS === 'web';

const subscribeToHydration = () => () => {};
const clientLayout = () => true;
const serverLayout = () => !isWeb;

/**
 * Responsive layout flags. On the static Web build the first client render must match the
 * server HTML (rendered without a window), so desktop layout switches on after hydration.
 */
export function useLayout() {
  const { width } = useWindowDimensions();
  const ready = useSyncExternalStore(subscribeToHydration, clientLayout, serverLayout);
  const desktop = ready && width >= desktopBreakpoint;
  return { width, ready, desktop, wide: ready && width >= 1320 };
}


type TapProps = Omit<ComponentProps<typeof Pressable>, 'children' | 'style'> & { children: ReactNode; style?: StyleProp<ViewStyle>; scale?: number };

/** Pressable that gives a short spring on touch (native driver, no re-render) and passes everything else to Pressable. */
export function Tap({ children, style, scale = 0.96, onPressIn, onPressOut, ...props }: TapProps) {
  const [value] = useState(() => new Animated.Value(1));
  const to = (toValue: number) => {
    if (prefersReducedMotion()) return;
    Animated.spring(value, { toValue, useNativeDriver: Platform.OS !== 'web', speed: 60, bounciness: 0 }).start();
  };
  return (
    <Pressable {...props} onPressIn={event => { to(scale); onPressIn?.(event); }} onPressOut={event => { to(1); onPressOut?.(event); }} style={style}>
      <Animated.View style={{ transform: [{ scale: value }] }}>{children}</Animated.View>
    </Pressable>
  );
}

/** The one accent glow at the top right of a page: softer on the light background. */
const glowOpacity = scheme === 'light' ? 0.1 : 0.2;

/** Room above the safe area for the tab bar and the + floating over it (the system bar on iPhone and Android). */
const tabBarClearance = Platform.OS === 'ios' ? 140 : 148;

/**
 * Android: the Material touch ripple of a row or button, drawn over its content so an opaque child does not hide it.
 * Rounded targets also need `rippleClip`. Nothing on iPhone and Web.
 */
const ripple = (tint: string, alpha = 0.08) => (Platform.OS === 'android' ? { color: withAlpha(tint, alpha), foreground: true } : undefined);
const rippleClip = (borderRadius: number): ViewStyle | undefined => (Platform.OS === 'android' ? { borderRadius, overflow: 'hidden' } : undefined);

const pageWidth = 1240;

/** Scrollable page with the warm header glow, safe areas and room for the floating tab bar. */
export function Screen({ children, scroll = true, maxWidth = pageWidth, tabBar = true }: {
  children: ReactNode;
  scroll?: boolean;
  maxWidth?: number;
  tabBar?: boolean;
}) {
  const { desktop } = useLayout();
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const profile = useProfile();
  const path = usePathname();
  const [locked, setLocked] = useState(false);
  // Web: each time the page comes into view it fades in over 140 ms, so switching pages is a soft cut instead of a
  // hard swap. Native keeps the platform transitions of the stack.
  const [enter] = useState(() => new Animated.Value(1));
  useFocusEffect(useCallback(() => {
    if (!isWeb || prefersReducedMotion()) return;
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [enter]));
  // Desktop: every page starts at the same distance from the sidebar (AUDIT T-08). A page that asks for a narrower
  // column keeps it on the left of the same 1240 frame instead of floating in the middle of the window.
  const narrow = desktop && maxWidth < pageWidth;
  const gap = desktop ? space.xl : space.lg;
  const bottomRoom = desktop ? 48 : tabBar ? insets.bottom + tabBarClearance : Math.max(insets.bottom, 24) + 24;
  const content = (
    <Animated.View style={[styles.content, { opacity: enter.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
      transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }, { maxWidth: desktop ? pageWidth : maxWidth, flex: scroll ? undefined : 1, paddingHorizontal: desktop ? 40 : 16, paddingTop: desktop ? space.xxl : space.md, gap, paddingBottom: scroll ? bottomRoom : 0 }]}>
      {narrow ? <View style={{ width: '100%', maxWidth: maxWidth - 80, gap, flex: scroll ? undefined : 1 }}>{children}</View> : children}
    </Animated.View>
  );
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View pointerEvents="none" style={styles.glowWrap}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id="glow" cx="88%" cy="0%" rx="70%" ry="80%" fx="88%" fy="0%">
              <Stop offset="0" stopColor={color.accent} stopOpacity={glowOpacity} />
              <Stop offset="0.5" stopColor={color.accent} stopOpacity={glowOpacity / 3} />
              <Stop offset="1" stopColor={color.bg} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#glow)" />
        </Svg>
      </View>
      {profile === 'demo' && path !== '/settings' && (
        <Button label={t('Profilo demo')} href="/settings" variant="secondary" compact
          style={{ alignSelf: 'flex-end', marginHorizontal: desktop ? space.xxl : space.md }} />
      )}
      <ScrollLockContext.Provider value={setLocked}>
        {scroll ? <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets scrollEnabled={!locked}
          contentContainerStyle={styles.scroll}>{content}</ScrollView> : content}
      </ScrollLockContext.Provider>
    </SafeAreaView>
  );
}

/**
 * Round header icons of the phone pages: the review queue (only while something waits) and the settings.
 * On desktop the sidebar already holds both, so nothing is repeated in the page.
 */
export function HeaderIcons() {
  const { t } = useLanguage();
  const path = usePathname();
  const pending = usePendingDraftCount(path);
  const sync = useSyncView();
  const attention = sync && (sync.tone === 'warning' || sync.tone === 'negative') ? sync : undefined;
  const { desktop } = useLayout();
  if (desktop) return null;
  return (
    <>
      {path !== '/drafts' && pending > 0 && <IconButton icon="inbox" label={t('Da rivedere')} href="/drafts" badge={pending} />}
      {/* A sync that needs attention (offline, changes to send, paused) puts a coloured dot on Impostazioni, where the
          sync row says what is going on (P4). A separate button squeezed the month picker at 390 px. */}
      {path !== '/settings' && <IconButton icon="settings" href="/settings" dot={attention ? syncTint(attention) : undefined}
        label={attention ? `${t('Impostazioni')} (${t('Sincronizzazione')}: ${t(attention.short)})` : t('Impostazioni')} />}
    </>
  );
}

export function PageHeader({ title, subtitle, actions, back }: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  back?: () => void;
}) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  // On a phone a sub-page with its own action has no room for the shortcuts too: the title would be cut (AUDIT T-01).
  const shortcuts = desktop || !(back && actions);
  if (back && !desktop) {
    // Phone sub-page: ‹ and the actions in a bar, the title on its own full-width line below (iOS large title), so
    // long titles such as "Calendario e previsione" are not cut (AUDIT PRV-05, IMPO-01, BAK-01).
    return (
      <View style={styles.pageHeaderStack}>
        <View style={styles.pageHeaderBar}>
          <IconButton icon="back" label={t('Indietro')} onPress={back} />
          <View style={[styles.row, { flexShrink: 0 }]}>
            {actions}
            {shortcuts && <HeaderIcons />}
          </View>
        </View>
        <View>
          <Text accessibilityRole="header" style={type.title} numberOfLines={1}>{title}</Text>
          {!!subtitle && <Text numberOfLines={2} style={[type.caption, styles.subtitle]}>{subtitle}</Text>}
        </View>
      </View>
    );
  }
  return (
    <View style={styles.pageHeader}>
      <View style={styles.pageHeaderCopy}>
        {back && <IconButton icon="back" label={t('Indietro')} onPress={back} />}
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={type.title} numberOfLines={1}>{title}</Text>
          {!!subtitle && <Text numberOfLines={1} style={[type.caption, styles.subtitle]}>{subtitle}</Text>}
        </View>
      </View>
      <View style={[styles.row, { flexShrink: 0 }]}>
        {actions}
        {shortcuts && <HeaderIcons />}
      </View>
    </View>
  );
}

export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  return <View style={[styles.card, padded && styles.cardPadded, style]}>{children}</View>;
}

export function CardHeader({ icon, title, action, href, onAction, right }: {
  icon?: IconName;
  title: string;
  action?: string;
  href?: Href;
  onAction?: () => void;
  right?: ReactNode;
}) {
  return (
    <View style={styles.cardHeader}>
      <View style={styles.cardHeaderTitle}>
        {icon && <View style={styles.cardIcon}><Icon name={icon} size={17} tint={color.text} /></View>}
        <Text accessibilityRole="header" style={type.cardTitle} numberOfLines={1}>{title}</Text>
      </View>
      {right}
      {!!action && href && <Link href={href} style={styles.cardAction}>{action}</Link>}
      {!!action && onAction && !href && (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}><Text style={styles.cardAction}>{action}</Text></Pressable>
      )}
    </View>
  );
}

export function Inset({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.inset, style]}>{children}</View>;
}

export function Amount({ value, size = 15, signed = false, tone, style, dim = true, dimDecimals }: {
  value: Money | ExactMoney;
  size?: number;
  signed?: boolean;
  tone?: 'positive' | 'negative' | 'auto';
  style?: StyleProp<TextStyle>;
  dim?: boolean;
  /** Forces the dimmed decimals below the usual 20 px threshold. */
  dimDecimals?: boolean;
}) {
  const { language } = useLanguage();
  const { sign, main, fraction } = amountParts(value, language, signed);
  const zero = BigInt(value.minorUnits) === 0n;
  // A figure with a meaning (green income, red spending) keeps its colour at zero too, like the dot next to it.
  // Only neutral zeros (an empty category, a balance at nothing) are quiet.
  const toneColor = tone === 'positive' || (tone === 'auto' && value.minorUnits > 0) ? color.positive
    : tone === 'negative' || (tone === 'auto' && value.minorUnits < 0) ? color.negative : zero ? color.textMuted : color.text;
  // Large figures are thin (Inter Light), small ones stay semibold to remain readable in lists.
  const large = size >= 26;
  // The decimals are quieter but keep the figure's colour (red, green, the colour passed in style): a red amount never
  // ends in grey digits.
  const shown = (StyleSheet.flatten(style)?.color as string | undefined) ?? toneColor;
  // Accessibility (P6-03, WCAG AA): coloured decimals stay full below 24 px, where text needs 4.5:1; from 24 px up
  // (large text, 3:1) they are only slightly quieter. Neutral figures use the secondary grey (over 7:1).
  const quiet = shown === color.text ? color.textSecondary
    : shown.startsWith('#') && shown.length === 7 && size >= 24 ? withAlpha(shown, 0.78) : shown;
  return (
    <Text accessibilityLabel={`${sign}${main}${fraction}`} numberOfLines={1}
      style={[{ fontFamily: large ? font.light : font.semibold, fontSize: size, color: toneColor, letterSpacing: large ? -0.03 * size : -0.2,
        // An explicit line height keeps the comma's tail inside the clipped single line on the Web.
        lineHeight: Math.ceil(size * 1.3), fontVariant: ['tabular-nums'] }, style]}>
      {sign}{main}{(dimDecimals ?? (dim && size >= 20)) && shown !== color.textMuted ? <Text style={{ color: quiet }}>{fraction}</Text> : fraction}
    </Text>
  );
}

/** A key of the keyboard, drawn as a small keycap ("N", "Invio", "Esc"). Desktop Web only: phones have no keyboard shortcuts. */
export function Kbd({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'accent' }) {
  const { desktop } = useLayout();
  if (!desktop || !isWeb) return null;
  return (
    <View aria-hidden style={[styles.kbd, tone === 'accent' && styles.kbdAccent]}>
      <Text style={[styles.kbdText, tone === 'accent' && { color: color.onAccent }]}>{label}</Text>
    </View>
  );
}

export function Button({ label, onPress, variant = 'primary', icon, disabled, href, style, compact, fit, shortcut, spoken }: {
  label: string;
  /** What a screen reader says when the visible label is a symbol ("," on a keypad). */
  spoken?: string;
  onPress?: () => void;
  variant?: 'primary' | 'light' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  href?: Href;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
  /** Natural width on desktop instead of the whole column (AUDIT IMPO-03, BAK-04); full width on the phone. */
  fit?: boolean;
  /** Keyboard key that does the same, shown as a keycap on desktop ("Invio"). */
  shortcut?: string;
}) {
  const { desktop } = useLayout();
  const outer = fit && desktop ? StyleSheet.flatten([styles.buttonFit, style]) : style;
  const textColor = disabled ? color.disabledText : variant === 'primary' ? color.onAccent : variant === 'light' ? color.onSelected
    : variant === 'danger' ? color.negative : variant === 'ghost' ? color.textSecondary : color.text;
  const touch = variant === 'primary' ? ripple(color.onAccent, 0.2) : variant === 'light' ? ripple(color.onSelected, 0.12) : ripple(color.text);
  const target = Platform.OS === 'android' ? StyleSheet.flatten([rippleClip(compact ? radius.pill : radius.button), outer]) : outer;
  const inner = (pressed: boolean) => (
    <View style={[styles.button, compact && styles.buttonCompact, variant === 'light' && styles.buttonLight,
      variant === 'secondary' && styles.buttonSecondary, variant === 'danger' && styles.buttonSecondary,
      pressed && { opacity: 0.8 }, disabled && variant !== 'ghost' && styles.buttonDisabled]}>
      {variant === 'primary' && !disabled && (
        <LinearGradient colors={[color.accentFrom, color.accentTo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      )}
      {icon && <Icon name={icon} size={compact ? 15 : 18} tint={textColor} />}
      <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.buttonText, compact && { fontSize: 13 }, { color: textColor }]}>{label}</Text>
      {!!shortcut && !disabled && <Kbd label={shortcut} tone={variant === 'primary' ? 'accent' : 'neutral'} />}
    </View>
  );
  if (href) {
    return (
      <Link href={href} asChild>
        <Tap accessibilityRole="link" accessibilityLabel={spoken ?? label} disabled={disabled} android_ripple={touch} style={target} scale={0.97}>{inner(false)}</Tap>
      </Link>
    );
  }
  return (
    <Tap accessibilityRole="button" accessibilityLabel={spoken ?? label} accessibilityState={{ disabled }} onPress={onPress} disabled={disabled}
      android_ripple={touch} style={target} scale={0.97}>
      {inner(false)}
    </Tap>
  );
}

/** The colour of a sync state, shared by the sidebar, the header, the settings row and the sync page. */
export function syncTint(view: Pick<SyncView, 'tone'>) {
  return { accent: color.accent, positive: color.positive, warning: color.warning, negative: color.negative }[view.tone];
}

export function IconButton({ icon, label, onPress, href, filled, disabled, badge, dot }: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  href?: Href;
  filled?: boolean;
  disabled?: boolean;
  badge?: number;
  /** A small coloured dot in the corner (a state rather than a count). */
  dot?: string;
}) {
  const body = (
    <View style={[styles.iconButton, filled && { backgroundColor: color.selected }, disabled && { backgroundColor: color.disabledBg }]}>
      <Icon name={icon} size={18} tint={disabled ? color.disabledText : filled ? color.onSelected : color.text} />
      {!!badge && (
        <View style={styles.iconBadge}><Text style={styles.iconBadgeText}>{badge > 99 ? '99+' : badge}</Text></View>
      )}
      {!badge && !!dot && <View style={[styles.iconDot, { backgroundColor: dot }]} />}
    </View>
  );
  const name = badge ? `${label} (${badge})` : label;
  // Borderless: clipping the button to its circle would cut the badge in the corner.
  const touch = Platform.OS === 'android'
    ? { color: withAlpha(color.text, 0.12), borderless: true, radius: size.iconButton / 2, foreground: true } : undefined;
  if (href) {
    return <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={name} hitSlop={8} android_ripple={touch}
      accessibilityState={{ disabled }} disabled={disabled}>{body}</Pressable></Link>;
  }
  return <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={onPress} hitSlop={8} android_ripple={touch}
    accessibilityState={{ disabled }} disabled={disabled}>{body}</Pressable>;
}

/** Round action with a one-word label under it (account and person actions). One of them may be `active`. */
export function ActionButton({ icon, label, onPress, href, active, disabled }: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  href?: Href;
  active?: boolean;
  disabled?: boolean;
}) {
  const body = (
    <View style={[styles.action, disabled && { opacity: 0.4 }]}>
      <View style={[styles.actionCircle, active && { backgroundColor: color.selected }]}>
        <Icon name={icon} size={22} tint={active ? color.onSelected : color.text} />
      </View>
      <Text numberOfLines={1} style={styles.actionLabel}>{label}</Text>
    </View>
  );
  if (href) {
    return <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={label} disabled={disabled}>{body}</Pressable></Link>;
  }
  return <Pressable accessibilityRole="button" accessibilityLabel={label} aria-pressed={active} onPress={onPress} disabled={disabled}>{body}</Pressable>;
}

/** Number tile: icon and label on top, amount below. Fixed height so tiles line up across pages. */
export function KpiTile({ icon, tint = color.text, label, children, href, onPress }: {
  icon: IconName;
  tint?: string;
  label: string;
  children: ReactNode;
  href?: Href;
  onPress?: () => void;
}) {
  const body = (
    <View style={styles.kpi}>
      <View style={styles.kpiTop}>
        <IconBadge icon={icon} tint={tint} size={28} />
        <Text numberOfLines={1} style={[type.label, { flexShrink: 1 }]}>{label}</Text>
      </View>
      {children}
    </View>
  );
  if (href) return <Link href={href} asChild><Pressable accessibilityRole="link" style={styles.kpiWrap}>{body}</Pressable></Link>;
  if (onPress) return <Pressable accessibilityRole="button" onPress={onPress} style={styles.kpiWrap}>{body}</Pressable>;
  return <View style={styles.kpiWrap}>{body}</View>;
}

/** Round avatar with the person's initial on one of the category palette colours. */
export function PersonAvatar({ name, tint = color.warning, size: diameter = 40 }: { name: string; tint?: string; size?: number }) {
  const initial = name.trim().charAt(0).toLocaleUpperCase() || '?';
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: diameter, height: diameter, borderRadius: diameter / 2, backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: font.bold, fontSize: diameter * 0.4, color: color.onSelected }}>{initial}</Text>
    </View>
  );
}

/**
 * Card over the page: slides up from the bottom on phones and is a centred window on desktop.
 * Closing it (scrim, Esc, close button) leaves the user where they were.
 */
export function Sheet({ visible, onClose, title, children, width = 448, tall }: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  width?: number;
  /** Fixed height on phones: the card does not grow or shrink while its content changes (AUDIT T-12). */
  tall?: boolean;
}) {
  const { desktop } = useLayout();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  return (
    <Overlay visible={visible} onClose={onClose} variant={desktop ? 'center' : 'sheet'} closeLabel={t('Chiudi')}>
      <View accessibilityViewIsModal role="dialog" aria-label={title} style={[desktop ? styles.dialog : styles.sheet, desktop && { width }, !desktop && { paddingBottom: Math.max(insets.bottom, 16) + 12 }, !desktop && tall && styles.sheetTall]}>
        {!desktop && <View style={styles.grab} />}
        <View style={styles.sheetHeader}>
          <Text accessibilityRole="header" numberOfLines={1} style={[type.heading, { flex: 1 }]}>{title}</Text>
          {desktop ? <IconButton icon="close" label={t('Chiudi')} onPress={onClose} /> : (
            <Pressable accessibilityRole="button" accessibilityLabel={t('Chiudi')} onPress={onClose} hitSlop={8} style={styles.sheetClose}>
              <Icon name="close" size={15} tint={color.text} />
            </Pressable>
          )}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}
          contentContainerStyle={{ gap: space.md }} style={{ flexGrow: 0 }}>
          {children}
        </ScrollView>
      </View>
    </Overlay>
  );
}

export function Chip({ label, selected, onPress, icon, tint }: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  tint?: string;
}) {
  return (
    <Tap accessibilityRole="button" {...selectedProps(!!selected)} onPress={onPress} hitSlop={4}
      android_ripple={ripple(selected ? color.onSelected : color.text, selected ? 0.12 : 0.08)} style={rippleClip(radius.pill)}>
      <View style={[styles.chip, selected && styles.chipSelected]}>
        {icon && <Icon name={icon} size={16} tint={selected ? color.onSelected : tint ?? color.textSecondary} />}
        <Text numberOfLines={1} style={[styles.chipText, selected && { color: color.onSelected }]}>{label}</Text>
      </View>
    </Tap>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View accessibilityRole="tablist" style={styles.segmented}>
      {options.map(option => {
        const selected = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onChange(option.value)}
            style={[styles.segment, selected && styles.segmentSelected]}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.segmentText, selected && { color: color.text }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function IconBadge({ icon, tint = color.text, size = 38, background }: {
  icon: IconName;
  tint?: string;
  size?: number;
  background?: string;
}) {
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.32, backgroundColor: background ?? withAlpha(tint, 0.16) }]}>
      <Icon name={icon} size={size * 0.47} tint={tint} />
    </View>
  );
}

/**
 * Category icons side by side (P7-02, a movement split across categories): small badges overlapping a little, at most
 * three, on an opaque base so the tints do not mix.
 */
export function IconStack({ items, size = 24, step = size - 8, base = color.surfaceRaised }: {
  items: readonly { icon: IconName; tint: string }[];
  size?: number;
  /** Horizontal distance between two badges. */
  step?: number;
  /** Background the stack sits on: each badge gets a ring of it so the overlap reads clearly. */
  base?: string;
}) {
  const shown = items.slice(0, 3);
  return (
    <View aria-hidden style={{ width: size + step * (shown.length - 1), height: size, flexDirection: 'row' }}>
      {shown.map((item, index) => (
        <View key={index} style={{ position: 'absolute', left: index * step, width: size, height: size, borderRadius: size * 0.36,
          backgroundColor: base, borderWidth: 1.5, borderColor: base, alignItems: 'center', justifyContent: 'center' }}>
          <View style={[styles.badge, { width: size - 3, height: size - 3, borderRadius: size * 0.32, backgroundColor: withAlpha(item.tint, 0.22) }]}>
            <Icon name={item.icon} size={size * 0.5} tint={item.tint} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function ListRow({ icon, icons, tint, title, subtitle, subtitleExtra, right, rightSub, href, onPress, onLongPress, selected, flat }: {
  icon?: IconName;
  /** Two or more icons shown side by side instead of `icon` (a movement split across categories). */
  icons?: readonly { icon: IconName; tint: string }[];
  tint?: string;
  title: string;
  subtitle?: string;
  /** Small element shown after the subtitle, e.g. a status pill. */
  subtitleExtra?: ReactNode;
  right?: ReactNode;
  rightSub?: string;
  href?: Href;
  onPress?: () => void;
  /** Long press (touch and hold): e.g. the quick actions of a movement. */
  onLongPress?: () => void;
  selected?: boolean;
  /** No own background: the row sits directly on its card and is separated from the next by a line. */
  flat?: boolean;
}) {
  const body = (pressed: boolean) => (
    <View style={[styles.listRow, flat && { backgroundColor: 'transparent' }, pressed && { backgroundColor: color.surfacePressed },
      selected && (flat ? { backgroundColor: color.surfaceRaised } : styles.listRowSelected)]}>
      {icons && icons.length > 1 ? <View style={{ minWidth: 38, height: 38, justifyContent: 'center' }}>
        <IconStack items={icons} size={30} step={14} base={selected && flat ? color.surfaceRaised : flat ? color.surface : color.surfaceRaised} /></View>
        : icon && <IconBadge icon={icon} tint={tint ?? color.text} background={tint ? undefined : color.surfacePressed} />}
      <View style={styles.listRowCopy}>
        <Text numberOfLines={2} style={type.bodyStrong}>{title}</Text>
        {(!!subtitle || !!subtitleExtra) && (
          <View style={{ alignItems: 'flex-start', gap: space.xs }}>
            {!!subtitle && <Text numberOfLines={3} style={type.caption}>{subtitle}</Text>}
            {subtitleExtra}
          </View>
        )}
      </View>
      <View style={styles.listRowRight}>
        {right}
        {!!rightSub && <Text numberOfLines={1} style={type.caption}>{rightSub}</Text>}
      </View>
    </View>
  );
  if (href) {
    return <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={title} onLongPress={onLongPress} delayLongPress={420}
      android_ripple={ripple(color.text)} style={rippleClip(radius.row)}>{({ pressed }) => body(pressed)}</Pressable></Link>;
  }
  if (onPress) {
    return <Pressable accessibilityRole="button" accessibilityLabel={title} aria-pressed={selected} onPress={onPress} onLongPress={onLongPress} delayLongPress={420}
      android_ripple={ripple(color.text)} style={rippleClip(radius.row)}>{({ pressed }) => body(pressed)}</Pressable>;
  }
  return body(false);
}

/** Rows of a group that fills a given height share it evenly (two cards side by side end at the same line). */
const FillContext = createContext(false);

/** Rounded group of settings rows separated by thin lines. */
export function SettingsGroup({ title, children, fill }: { title?: string; children: ReactNode; fill?: boolean }) {
  return (
    <View style={[{ gap: 8 }, fill && { flex: 1 }]}>
      {!!title && <Text accessibilityRole="header" style={styles.groupTitle}>{title}</Text>}
      <View style={[styles.group, fill && { flex: 1 }]}><FillContext.Provider value={!!fill}>{children}</FillContext.Provider></View>
    </View>
  );
}

/** One row of a settings group: icon, title, current value and a chevron. Opens a page (href) or a card (onPress). */
export function SettingRow({ icon, title, value, valueTint, href, onPress, disabled, last }: {
  icon: IconName;
  title: string;
  value?: string;
  valueTint?: string;
  href?: Href;
  onPress?: () => void;
  disabled?: boolean;
  last?: boolean;
}) {
  const grow = useContext(FillContext);
  const body = (pressed: boolean) => (
    <View style={[styles.settingRow, grow && { flexGrow: 1 }, !last && styles.settingRowDivider, pressed && { backgroundColor: color.surfacePressed }, disabled && { opacity: 0.5 }]}>
      <View style={styles.settingIcon}><Icon name={icon} size={17} tint={color.text} /></View>
      {/* The title never gives way to the value: "Conto predefinito" was cut to "Conto predefini…" at 390 px. */}
      <Text numberOfLines={1} style={[type.body, { flexShrink: 0, maxWidth: '70%' }]}>{title}</Text>
      {value ? <Text numberOfLines={1} style={[type.body, { color: valueTint ?? color.textSecondary, flex: 1, minWidth: 0, textAlign: 'right' }]}>{value}</Text>
        : <View style={{ flex: 1 }} />}
      {!disabled && <Icon name="forward" size={14} tint={color.textMuted} />}
    </View>
  );
  const outer = grow ? { flexGrow: 1 } : undefined;
  if (disabled) return <View style={outer}>{body(false)}</View>;
  if (href) return <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={title} android_ripple={ripple(color.text)}
    style={outer}>{({ pressed }) => body(pressed)}</Pressable></Link>;
  return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} android_ripple={ripple(color.text)}
    style={outer}>{({ pressed }) => body(pressed)}</Pressable>;
}

/** Row of a list inside a card where exactly one option is chosen. */
export function ChoiceRow({ title, subtitle, icon, tint, leading, selected, onPress }: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  tint?: string;
  leading?: ReactNode;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={title} onPress={onPress} android_ripple={ripple(color.text)}
      style={({ pressed }) => [styles.choiceRow, rippleClip(radius.row), pressed && { backgroundColor: color.surfacePressed }, selected && styles.choiceRowSelected]}>
      {leading ?? (icon && <IconBadge icon={icon} tint={tint ?? color.textSecondary} size={36} background={tint ? undefined : color.surfaceRaised} />)}
      <View style={styles.listRowCopy}>
        <Text numberOfLines={1} style={type.bodyStrong}>{title}</Text>
        {!!subtitle && <Text numberOfLines={1} style={type.caption}>{subtitle}</Text>}
      </View>
      <View style={{ width: 20, alignItems: 'center' }}>{selected && <Icon name="check" size={17} tint={color.accent} />}</View>
    </Pressable>
  );
}

export function ProgressBar({ value, tint, label }: { value: number; tint?: string; label?: string }) {
  const { t } = useLanguage();
  const ratio = Math.max(0, Math.min(1, value));
  const barColor = tint ?? (value >= 1 ? color.negative : value >= 0.85 ? color.orange : color.positive);
  return (
    <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={label ?? t('Avanzamento')}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100), text: `${Math.round(value * 100)} %` }}>
      <View style={[styles.progressFill, { width: `${ratio * 100}%`, backgroundColor: barColor }]} />
    </View>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label?: string; style?: StyleProp<TextStyle> }) {
  return (
    <View style={{ gap: 6 }}>
      {!!label && <Text style={type.label}>{label}</Text>}
      <TextInput placeholderTextColor={color.textMuted} accessibilityLabel={label} {...props} style={[styles.field, style]} />
    </View>
  );
}

export function SearchField(props: TextInputProps) {
  return (
    <View style={styles.search}>
      <Icon name="search" size={17} tint={color.textSecondary} />
      <TextInput placeholderTextColor={color.textMuted} {...props} style={styles.searchInput} />
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <IconBadge icon={icon} tint={color.accent} size={56} background={withAlpha(color.accent, 0.14)} />
      <Text style={[type.heading, { textAlign: 'center', fontSize: 18 }]}>{title}</Text>
      {!!body && <Text style={styles.emptyBody}>{body}</Text>}
      {!!action && <View style={styles.emptyAction}>{action}</View>}
    </View>
  );
}

/**
 * Placeholder with the exact shape of what is loading (a row, a card, a figure): the page keeps its height, no spinner.
 * Pulses gently unless the system asks for reduced motion.
 */
export function Skeleton({ width = '100%', height = 16, round = 8, style }: {
  width?: number | `${number}%`;
  height?: number;
  round?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | undefined;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduce => {
      if (reduce || cancelled) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
      ]));
      loop.start();
    }).catch(() => undefined);
    return () => { cancelled = true; loop?.stop(); };
  }, [pulse]);
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.skeleton, { width, height, borderRadius: round, opacity: pulse }, style]} />;
}

/** A card of list rows still loading: icon, two lines and an amount, like the rows that will replace it. */
export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Card>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.skeletonRow}>
          <Skeleton width={38} height={38} round={radius.icon} style={styles.skeletonOnCard} />
          <View style={styles.skeletonCopy}>
            <Skeleton width="62%" height={12} round={6} style={styles.skeletonOnCard} />
            <Skeleton width="38%" height={10} round={6} style={styles.skeletonOnCard} />
          </View>
          <Skeleton width={64} height={12} round={6} style={styles.skeletonOnCard} />
        </View>
      ))}
    </Card>
  );
}

/**
 * The page while the archive opens: an optional summary card and a list of rows, with the same height as the page that
 * follows. Read aloud as "Apertura archivio…".
 */
export function LoadingState({ summary = true, rows = 4 }: { summary?: boolean; rows?: number }) {
  const { t } = useLanguage();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('Apertura archivio…')} style={styles.loading}>
      {summary && <Skeleton height={120} round={radius.card} />}
      <ListSkeleton rows={rows} />
    </View>
  );
}

/** Something failed and can be tried again: red-tinted card, what happened, and "Riprova" on the right. */
export function ErrorState({ title, body, onRetry }: { title: string; body?: string; onRetry?: () => void }) {
  const { t } = useLanguage();
  return (
    <View accessibilityRole="alert" style={[styles.card, styles.cardPadded, styles.errorCard]}>
      <IconBadge icon="close" tint={color.negative} size={36} />
      <View style={styles.errorCopy}>
        <Text style={type.bodyStrong}>{title}</Text>
        {!!body && <Text style={type.caption}>{body}</Text>}
      </View>
      {onRetry && <Button label={t('Riprova')} variant="secondary" compact onPress={onRetry} />}
    </View>
  );
}

/** Loading or failure of the local archive, the same on every page. */
export function ArchiveStatus({ status, onRetry, summary, rows }: {
  status: 'loading' | 'error';
  onRetry: () => void;
  summary?: boolean;
  rows?: number;
}) {
  const { t } = useLanguage();
  if (status === 'loading') return <LoadingState summary={summary} rows={rows} />;
  return <ErrorState title={t('Impossibile aprire l’archivio locale.')} body={t('I dati restano su questo dispositivo. Riprova tra un attimo.')} onRetry={onRetry} />;
}

/**
 * Asks before something that cannot be undone. The title names the object, the body says the effect,
 * the buttons are short words (no truncated labels, AUDIT MOV-02). `destructive` paints the action red.
 */
/** Asks before a destructive action: wrap the button, call `ask` from it, and `onConfirm` runs only after "yes". */
export function Confirmed({ title, body, confirmLabel, onConfirm, children }: {
  title: string;
  body?: string;
  confirmLabel: string;
  onConfirm: () => void;
  children: (ask: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {children(() => setOpen(true))}
      <ConfirmDialog visible={open} onClose={() => setOpen(false)} onConfirm={() => { setOpen(false); onConfirm(); }}
        title={title} body={body} confirmLabel={confirmLabel} />
    </>
  );
}

export function ConfirmDialog({ visible, onClose, onConfirm, title, body, confirmLabel, icon = 'trash', destructive = true, busy }: {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  body?: string;
  confirmLabel: string;
  icon?: IconName;
  destructive?: boolean;
  busy?: boolean;
}) {
  const { t } = useLanguage();
  const tint = destructive ? color.negative : color.accent;
  return (
    <Overlay visible={visible} onClose={onClose} variant="center" closeLabel={t('Annulla')}>
      <View accessibilityViewIsModal role="alertdialog" aria-label={title} style={[styles.dialog, { width: 400 }]}>
        <View style={styles.confirmIcon}><IconBadge icon={icon} tint={tint} size={44} /></View>
        <Text accessibilityRole="header" style={type.heading}>{title}</Text>
        {!!body && <Text style={[type.body, { color: color.textSecondary }]}>{body}</Text>}
        <View style={styles.confirmActions}>
          <Button label={t('Annulla')} variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button label={confirmLabel} variant={destructive ? 'danger' : 'primary'} icon={destructive ? icon : undefined}
            onPress={onConfirm} disabled={busy} style={{ flex: 1 }} />
        </View>
      </View>
    </Overlay>
  );
}

/** Responsive columns: stacked on phones, side by side on desktop. */
export function Columns({ children, gap = space.lg, ratios }: { children: ReactNode[]; gap?: number; ratios?: number[] }) {
  const { desktop } = useLayout();
  if (!desktop) return <View style={{ gap }}>{children}</View>;
  return (
    <View style={{ flexDirection: 'row', gap, alignItems: 'flex-start' }}>
      {children.map((child, index) => <View key={index} style={{ flex: ratios?.[index] ?? 1, gap, minWidth: 0 }}>{child}</View>)}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  scroll: { flexGrow: 1 },
  content: { width: '100%', alignSelf: 'center', paddingTop: space.md, gap: space.lg },
  glowWrap: { position: 'absolute', top: 0, right: 0, width: '100%', height: 420 },
  pageHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, paddingTop: space.sm, minHeight: 52 },
  pageHeaderStack: { gap: space.sm, paddingTop: space.xs },
  pageHeaderBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  pageHeaderCopy: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexShrink: 1, flexGrow: 1, minWidth: 0 },
  subtitle: { marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  card: { backgroundColor: color.surface, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, gap: space.md, boxShadow: elevation.card },
  cardPadded: { padding: 16 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, minHeight: 32 },
  cardHeaderTitle: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  cardIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  cardAction: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary, paddingVertical: 12, paddingHorizontal: 4 },
  inset: { backgroundColor: color.surfaceInset, borderRadius: radius.inset, padding: 14 },
  button: { minHeight: 52, borderRadius: radius.button, paddingHorizontal: 18, paddingVertical: 8, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 8, overflow: 'hidden' },
  buttonFit: { alignSelf: 'flex-start' },
  // Compact buttons sit next to chips and period pills in toolbars: same pill shape, so one row has one radius.
  buttonCompact: { minHeight: 40, borderRadius: radius.pill, paddingHorizontal: 14 },
  kbd: { minWidth: 22, height: 20, paddingHorizontal: 6, borderRadius: 6, borderWidth: 1, borderColor: color.borderStrong, backgroundColor: color.surfaceInset,
    alignItems: 'center', justifyContent: 'center' },
  kbdAccent: { backgroundColor: color.shadeStrong, borderColor: color.shade },
  kbdText: { fontFamily: font.semibold, fontSize: 11, color: color.textSecondary },
  buttonLight: { backgroundColor: color.selected },
  buttonSecondary: { backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  buttonDisabled: { backgroundColor: color.disabledBg, borderColor: color.disabledBg },
  buttonText: { fontFamily: font.semibold, fontSize: 15, flexShrink: 1, textAlign: 'center' },
  // White with a 1 px border in the light theme: surfaceRaised is almost the page background there and the button disappeared.
  iconButton: { width: size.iconButton, height: size.iconButton, borderRadius: radius.round,
    backgroundColor: scheme === 'light' ? color.surface : color.surfaceRaised, borderWidth: 1, borderColor: color.border,
    alignItems: 'center', justifyContent: 'center' },
  iconBadge: { position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: color.accent,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: color.bg },
  iconDot: { position: 'absolute', top: 1, right: 1, width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: color.bg },
  iconBadgeText: { fontFamily: font.bold, fontSize: 10, color: color.onAccent },
  action: { alignItems: 'center', gap: 6, minWidth: 56 },
  actionCircle: { width: size.actionButton, height: size.actionButton, borderRadius: radius.round, backgroundColor: color.surfaceRaised,
    alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontFamily: font.medium, fontSize: 11, color: color.text },
  kpiWrap: { flexGrow: 1, flexBasis: 150, minWidth: 0 },
  kpi: { height: size.kpiHeight, borderRadius: 20, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, padding: 12, boxShadow: elevation.card,
    justifyContent: 'space-between' },
  kpiTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sheet: { backgroundColor: color.sheet, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderTopWidth: 1, borderColor: color.border,
    paddingHorizontal: space.lg, paddingTop: 8, gap: space.md, maxHeight: '94%' },
  dialog: { maxWidth: '92%', maxHeight: '92%', backgroundColor: color.sheet, borderRadius: radius.dialog, borderWidth: 1, borderColor: color.border,
    padding: 18, gap: space.md, boxShadow: elevation.float },
  sheetTall: { height: '86%' },
  sheetClose: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  grab: { width: 38, height: 5, borderRadius: 3, backgroundColor: color.surfacePressed, alignSelf: 'center', marginBottom: 4 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chip: { minHeight: 40, borderRadius: radius.pill, paddingHorizontal: 14, backgroundColor: color.surfaceRaised, flexDirection: 'row',
    alignItems: 'center', gap: 6, borderWidth: 1, borderColor: color.border },
  chipSelected: { backgroundColor: color.selected, borderColor: color.selected },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: color.text },
  segmented: { flexDirection: 'row', backgroundColor: color.surfaceRaised, borderRadius: radius.pill, padding: 2, gap: 2,
    borderWidth: 1, borderColor: color.border },
  segment: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minHeight: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  segmentSelected: { backgroundColor: scheme === 'light' ? color.surface : color.surfacePressed, boxShadow: elevation.card },
  segmentText: { fontFamily: font.semibold, fontSize: 14, color: color.textSecondary, textAlign: 'center' },
  badge: { alignItems: 'center', justifyContent: 'center' },
  listRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 7,
    borderRadius: radius.row, backgroundColor: color.surfaceRaised },
  listRowSelected: { borderWidth: 1, borderColor: color.textSecondary },
  listRowCopy: { flex: 1, gap: 2, minWidth: 0 },
  listRowRight: { alignItems: 'flex-end', gap: 2, maxWidth: '50%' },
  groupTitle: { fontFamily: font.semibold, fontSize: 12, color: color.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5, marginLeft: 4 },
  group: { backgroundColor: color.surface, borderRadius: 18, borderWidth: 1, borderColor: color.border, overflow: 'hidden', boxShadow: elevation.card },
  settingIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  settingRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14 },
  settingRowDivider: { borderBottomWidth: 1, borderBottomColor: color.border },
  /** Same look as a picker row: one style for "choose one" everywhere. */
  choiceRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 6, borderRadius: radius.row },
  choiceRowSelected: { backgroundColor: withAlpha(color.accent, 0.12) },
  progress: { height: 8, borderRadius: 4, backgroundColor: color.surfacePressed, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4 },
  field: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset,
    paddingHorizontal: 14, color: color.text, fontFamily: font.regular, fontSize: 15 },
  search: { minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface,
    paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchInput: { flex: 1, color: color.text, fontFamily: font.regular, fontSize: 15, minHeight: 44 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 36, paddingHorizontal: 16 },
  // Readable at a glance: body size, a comfortable line and a width that keeps lines short.
  emptyBody: { fontFamily: font.regular, fontSize: 15, lineHeight: 22, color: color.textSecondary, textAlign: 'center', maxWidth: 380 },
  emptyAction: { marginTop: 8, alignItems: 'center' },
  skeleton: { backgroundColor: color.surfaceRaised },
  skeletonRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10 },
  skeletonCopy: { flex: 1, gap: 7 },
  skeletonOnCard: { backgroundColor: color.surfacePressed },
  loading: { gap: space.lg },
  errorCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: color.dangerSurface, borderColor: withAlpha(color.negative, 0.22) },
  errorCopy: { flex: 1, gap: 3, minWidth: 0 },
  confirmIcon: { alignSelf: 'flex-start' },
  confirmActions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
});

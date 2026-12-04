import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, PanResponder, Platform, View } from 'react-native';
import type { GestureResponderEvent, PanResponderGestureState, PanResponderInstance } from 'react-native';

import { haptic } from './haptics';
import { elevation } from './theme';

/** Lets a sortable grid stop the page from scrolling while an item is dragged (provided by Screen). */
export const ScrollLockContext = createContext<(locked: boolean) => void>(() => undefined);

const nativeDriver = Platform.OS !== 'web';
/** A mouse or trackpad drags at once; a finger holds for a moment first, so a swipe still scrolls the page. */
const finePointer = Platform.OS === 'web' && typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches;
const holdDelay = 260;
const spring = { useNativeDriver: nativeDriver, speed: 22, bounciness: 4 } as const;

type Point = { x: number; y: number };

/**
 * Drag-and-drop ordering for a grid of same-size cells (a list is a grid of one column). Items move out of the way
 * while one is dragged and `onReorder` gets the new order of keys when it is dropped. Taps still reach the items.
 * Built on PanResponder and Animated, so it behaves the same on iPhone, Android and the Web.
 * Accessibility: drag-and-drop has no screen-reader equivalent, so screens keep a move up/down action elsewhere.
 */
export function SortableGrid<T>({ items, keyOf, columns, itemHeight, renderItem, onReorder, enabled = true, gap = 0 }: {
  items: readonly T[];
  keyOf: (item: T) => string;
  columns: number;
  itemHeight: number;
  renderItem: (item: T, state: { dragging: boolean }) => ReactNode;
  onReorder: (keys: string[]) => void;
  enabled?: boolean;
  /** Space between rows. */
  gap?: number;
}) {
  const lockScroll = useContext(ScrollLockContext);
  const [width, setWidth] = useState(0);
  const keys = items.map(keyOf);
  const signature = keys.join('|');
  const [order, setOrder] = useState(keys);
  const [dragging, setDragging] = useState<string>();
  const orderRef = useRef(order);
  const [positions] = useState(() => new Map<string, Animated.ValueXY>());
  const [lifts] = useState(() => new Map<string, Animated.Value>());
  const byKey = new Map(items.map(item => [keyOf(item), item]));
  const cell = width / columns;
  const rowStep = itemHeight + gap;

  // New items from outside (saved, added, removed) replace the local order unless a drag is in progress.
  const [seen, setSeen] = useState(signature);
  if (seen !== signature && !dragging) {
    setSeen(signature);
    setOrder(keys);
  }
  // The handlers read the order through a ref (they run between renders); it follows the state except mid-drag.
  useLayoutEffect(() => {
    if (!dragging) orderRef.current = order;
  }, [order, dragging]);

  const slot = (index: number): Point => ({ x: (index % columns) * cell, y: Math.floor(index / columns) * rowStep });
  const position = (key: string, index: number) => {
    let value = positions.get(key);
    if (!value) { value = new Animated.ValueXY(slot(index)); positions.set(key, value); }
    return value;
  };
  const lift = (key: string) => {
    let value = lifts.get(key);
    if (!value) { value = new Animated.Value(0); lifts.set(key, value); }
    return value;
  };

  // Every item that is not under the finger glides to its slot whenever the order or the width changes.
  useEffect(() => {
    if (!width) return;
    order.forEach((key, index) => {
      if (key === dragging) return;
      const value = positions.get(key);
      if (value) Animated.spring(value, { ...spring, toValue: slot(index) }).start();
      else positions.set(key, new Animated.ValueXY(slot(index)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, width, dragging, columns, rowStep]);

  const rows = Math.ceil(order.length / columns);
  return (
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ height: rows ? rows * itemHeight + (rows - 1) * gap : 0 }}>
      {width > 0 && order.map((key, index) => {
        const item = byKey.get(key);
        if (item === undefined) return null;
        return (
          <SortableCell key={key} id={key} enabled={enabled} position={position(key, index)} lift={lift(key)} width={cell} height={itemHeight}
            dragging={dragging === key} origin={() => slot(orderRef.current.indexOf(key))}
            onStart={() => { setDragging(key); lockScroll(true); haptic.select(); }}
            onMove={(origin, gesture) => {
              const x = origin.x + gesture.dx + cell / 2;
              const y = origin.y + gesture.dy + itemHeight / 2;
              const column = Math.max(0, Math.min(columns - 1, Math.floor(x / cell)));
              const row = Math.max(0, Math.floor(y / rowStep));
              const target = Math.min(orderRef.current.length - 1, row * columns + column);
              const from = orderRef.current.indexOf(key);
              if (target === from || from < 0) return;
              const next = [...orderRef.current];
              next.splice(from, 1);
              next.splice(target, 0, key);
              orderRef.current = next;
              setOrder(next);
              haptic.select();
            }}
            onEnd={() => {
              const index = orderRef.current.indexOf(key);
              Animated.spring(position(key, index), { ...spring, toValue: slot(index) }).start();
              setDragging(undefined);
              lockScroll(false);
              const next = orderRef.current;
              if (next.join('|') !== signature) onReorder(next);
            }}>
            {renderItem(item, { dragging: dragging === key })}
          </SortableCell>
        );
      })}
    </View>
  );
}

type Callbacks = {
  enabled: boolean;
  onStart: () => void;
  onMove: (origin: Point, gesture: PanResponderGestureState) => void;
  onEnd: () => void;
  position: Animated.ValueXY;
  lift: Animated.Value;
  origin: () => Point;
};

type GestureState = {
  latest: Callbacks;
  armed: boolean;
  timer?: ReturnType<typeof setTimeout>;
  touchStart: Point;
  start: Point;
  dragging: boolean;
  responder: PanResponderInstance;
  touch: {
    onTouchStart: (event: GestureResponderEvent) => void;
    onTouchMove: (event: GestureResponderEvent) => void;
    onTouchEnd: () => void;
  };
  update: (latest: Callbacks, dragging: boolean) => void;
};

function createGesture(latest: Callbacks): GestureState {
  const state = { latest, armed: false, dragging: false, touchStart: { x: 0, y: 0 }, start: { x: 0, y: 0 } } as GestureState;
    const wants = (_event: GestureResponderEvent, gesture: PanResponderGestureState) =>
      state.latest.enabled && (state.armed || finePointer) && (Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4);
    const release = () => {
      clearTimeout(state.timer);
      state.armed = false;
      Animated.spring(state.latest.lift, { ...spring, toValue: 0 }).start();
      state.latest.onEnd();
    };
    state.responder = PanResponder.create({
      onMoveShouldSetPanResponder: wants,
      onMoveShouldSetPanResponderCapture: wants,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { position: value, lift: raised } = state.latest;
        value.stopAnimation();
        // The item rests on its slot (or is gliding to it): start from there, in the parent's coordinates.
        state.start = state.latest.origin();
        value.setValue(state.start);
        Animated.spring(raised, { ...spring, toValue: 1 }).start();
        state.latest.onStart();
      },
      onPanResponderMove: (_event, gesture) => {
        state.latest.position.setValue({ x: state.start.x + gesture.dx, y: state.start.y + gesture.dy });
        state.latest.onMove(state.start, gesture);
      },
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  // A finger arms the drag by holding still for a moment (and the page stops scrolling); moving earlier is a scroll.
  state.touch = {
    onTouchStart: event => {
      if (!state.latest.enabled) return;
      state.touchStart = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
      clearTimeout(state.timer);
      state.timer = setTimeout(() => {
        state.armed = true;
        haptic.tap();
        Animated.spring(state.latest.lift, { ...spring, toValue: 1 }).start();
      }, holdDelay);
    },
    onTouchMove: event => {
      if (state.armed) return;
      const dx = event.nativeEvent.pageX - state.touchStart.x;
      const dy = event.nativeEvent.pageY - state.touchStart.y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearTimeout(state.timer);
    },
    onTouchEnd: () => {
      clearTimeout(state.timer);
      if (state.armed && !state.dragging) {
        state.armed = false;
        Animated.spring(state.latest.lift, { ...spring, toValue: 0 }).start();
      }
    },
  };
  state.update = (next, dragging) => { state.latest = next; state.dragging = dragging; };
  return state;
}

function SortableCell({ id, enabled, position, lift, width, height, dragging, origin, onStart, onMove, onEnd, children }: {
  id: string;
  /** Where the item rests now, in the grid's coordinates. */
  origin: () => Point;
  enabled: boolean;
  position: Animated.ValueXY;
  lift: Animated.Value;
  width: number;
  height: number;
  dragging: boolean;
  onStart: () => void;
  onMove: (origin: Point, gesture: PanResponderGestureState) => void;
  onEnd: () => void;
  children: ReactNode;
}) {
  // Mutable gesture state shared by the handlers, which run between renders. The responder is created once.
  const [gesture] = useState(() => createGesture({ enabled, onStart, onMove, onEnd, position, lift, origin }));
  useLayoutEffect(() => {
    gesture.update({ enabled, onStart, onMove, onEnd, position, lift, origin }, dragging);
  });
  const { responder } = gesture;

  const touchHandlers = Platform.OS === 'web' && finePointer ? {} : gesture.touch;

  return (
    <Animated.View {...responder.panHandlers} {...touchHandlers} testID={`sortable-${id}`}
      style={{
        position: 'absolute', left: 0, top: 0, width, height, zIndex: dragging ? 10 : 1,
        cursor: enabled ? (dragging ? 'grabbing' : 'grab') : undefined,
        boxShadow: dragging ? elevation.float : undefined,
        transform: [...position.getTranslateTransform(), { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) }],
      } as object}>
      {children}
    </Animated.View>
  );
}

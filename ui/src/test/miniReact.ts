/**
 * A small stand-in for React's hooks, for the node test harness (jest.config.js: no React Native
 * renderer). A test swaps it in for `react` and `react/jsx-runtime`:
 *
 *   jest.mock('react', () => require('../../test/miniReact'));
 *   jest.mock('react/jsx-runtime', () => require('../../test/miniReact'));
 *
 * `renderHook(fn)` runs `fn` like a component: useState, useRef, useCallback, useMemo and
 * useEffect behave as in React (effects after the render, cleaned up when their deps change, a
 * state change renders again at once). A component called through it returns its element tree
 * (`{ type, props }`), which `findAll` and `textOf` read. Tests only.
 */

type Cell = Record<string, unknown>;

interface Instance {
  hooks: Cell[];
  index: number;
  pending: { cell: Cell; run: () => unknown }[];
  dirty: boolean;
  busy: boolean;
  render: () => void;
}

let current: Instance | null = null;

function cellFor(init: () => Cell): Cell {
  if (!current) throw new Error('a hook was called outside renderHook');
  const i = current.index++;
  if (!current.hooks[i]) current.hooks[i] = init();
  return current.hooks[i];
}

const sameDeps = (a: unknown[] | undefined, b: unknown[] | undefined): boolean =>
  !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

export function useState<T>(init: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
  const inst = current as Instance;
  const cell = cellFor(() => {
    const c: Cell = {
      value: typeof init === 'function' ? (init as () => T)() : init,
    };
    c.set = (next: T | ((prev: T) => T)) => {
      const value =
        typeof next === 'function' ? (next as (prev: T) => T)(c.value as T) : next;
      if (Object.is(value, c.value)) return;
      c.value = value;
      inst.dirty = true;
      if (!inst.busy) inst.render();
    };
    return c;
  });
  return [cell.value as T, cell.set as (next: T | ((prev: T) => T)) => void];
}

export function useRef<T>(init: T): { current: T } {
  return cellFor(() => ({ ref: { current: init } })).ref as { current: T };
}

function memo<T>(make: () => T, deps: unknown[]): T {
  const cell = cellFor(() => ({}));
  if (!('value' in cell) || !sameDeps(cell.deps as unknown[], deps)) {
    cell.value = make();
    cell.deps = deps;
  }
  return cell.value as T;
}

export const useMemo = memo;

export function useCallback<T>(fn: T, deps: unknown[]): T {
  return memo(() => fn, deps);
}

export function useEffect(run: () => void | (() => void), deps?: unknown[]): void {
  const inst = current as Instance;
  const cell = cellFor(() => ({ fresh: true }));
  if (cell.fresh || !deps || !sameDeps(cell.deps as unknown[], deps)) {
    cell.fresh = false;
    cell.deps = deps;
    inst.pending.push({ cell, run });
  }
}
export const useLayoutEffect = useEffect;

export function renderHook<T>(fn: () => T): {
  result: { current: T };
  rerender: () => void;
  unmount: () => void;
} {
  const result = { current: undefined as T };
  const inst: Instance = {
    hooks: [],
    index: 0,
    pending: [],
    dirty: false,
    busy: false,
    render: () => {
      inst.busy = true;
      try {
        let rounds = 0;
        do {
          if (++rounds > 50) throw new Error('renders never settled');
          inst.dirty = false;
          inst.index = 0;
          current = inst;
          try {
            result.current = fn();
          } finally {
            current = null;
          }
          const effects = inst.pending.splice(0);
          for (const { cell, run } of effects) {
            (cell.cleanup as (() => void) | undefined)?.();
            const cleanup = run();
            cell.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
          }
        } while (inst.dirty);
      } finally {
        inst.busy = false;
      }
    },
  };
  inst.render();
  return {
    result,
    rerender: () => inst.render(),
    unmount: () => {
      for (const cell of inst.hooks) (cell?.cleanup as (() => void) | undefined)?.();
    },
  };
}

/** Run `fn`, then let waiting promises settle (a restart, a failed call). */
export async function act(fn: () => unknown): Promise<void> {
  await fn();
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

// ─── Elements ────────────────────────────────────────────────────────────────

export interface Element {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}

export const Fragment = 'Fragment';

export function jsx(type: unknown, props: Record<string, unknown>): Element {
  return { type, props: props ?? {} };
}
export const jsxs = jsx;
export const jsxDEV = jsx;

export function createElement(
  type: unknown,
  props: Record<string, unknown> | null,
  ...children: unknown[]
): Element {
  return { type, props: { ...props, children: children.length > 1 ? children : children[0] } };
}

export class Component<P = unknown, S = unknown> {
  props: P;
  state!: S;
  constructor(props: P) {
    this.props = props;
  }
}

function childrenOf(node: unknown): unknown[] {
  if (Array.isArray(node)) return node.flat(Infinity);
  if (node && typeof node === 'object' && 'props' in node)
    return [(node as Element).props.children].flat(Infinity);
  return [];
}

/** Every element in the tree (plain functions inside are not called) that `match` picks. */
export function findAll(node: unknown, match: (el: Element) => boolean): Element[] {
  const found: Element[] = [];
  const walk = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== 'object' || !('props' in n)) return;
    if (match(n as Element)) found.push(n as Element);
    childrenOf(n).forEach(walk);
  };
  walk(node);
  return found;
}

/** The words inside an element, joined. */
export function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return childrenOf(node).map(textOf).join('');
}

const React = {
  useState,
  useRef,
  useMemo,
  useCallback,
  useEffect,
  useLayoutEffect,
  createElement,
  Component,
  Fragment,
};
export default React;

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { KeyboardEvent } from 'react';
import { linkRowProps, rowActionProps } from './listActions';

function press<E extends HTMLElement>(row: E, key: string, options: Partial<KeyboardEvent<E>> = {}) {
  const event = {
    key,
    target: row,
    currentTarget: row,
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
    ...options,
  };
  return event as KeyboardEvent<E>;
}

test('a linha abre uma vez por Enter ou espaço e respeita ações de controles internos', () => {
  const row = {} as HTMLTableRowElement;
  const opened: HTMLTableRowElement[] = [];
  const action = rowActionProps<HTMLTableRowElement>('Abrir', (node) => opened.push(node));
  assert.equal(action.tabIndex, 0);
  for (const key of ['Enter', ' ']) {
    const event = press(row, key);
    action.onKeyDown(event);
    assert.ok(event.defaultPrevented);
    action.onKeyDown(press(row, key, { repeat: true }));
    action.onKeyDown(press(row, key, { target: {} as HTMLButtonElement }));
    action.onKeyDown(press(row, key, { defaultPrevented: true }));
  }
  action.onKeyDown(press(row, 'Tab'));
  assert.deepEqual(opened, [row, row]);
});

test('linha com link mantém Enter nativo e converte apenas espaço em clique', () => {
  let clicks = 0;
  const link = { click: () => clicks++ } as unknown as HTMLAnchorElement;
  const enter = press(link, 'Enter');
  linkRowProps.onKeyDown(enter);
  assert.equal(enter.defaultPrevented, false);
  const space = press(link, ' ');
  linkRowProps.onKeyDown(space);
  linkRowProps.onKeyDown(press(link, ' ', { repeat: true }));
  assert.ok(space.defaultPrevented);
  assert.equal(clicks, 1);
});

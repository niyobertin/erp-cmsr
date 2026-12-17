import { fireEvent } from '@testing-library/react';

/** Picks the option with this value in a SearchSelect, the way a person does: open the list, click the row. */
export function choose(trigger: HTMLElement, value: string): void {
  fireEvent.click(trigger);
  const option = document.querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`);
  if (!option) throw new Error(`No option with value "${value}" in the open list`);
  fireEvent.click(option);
}

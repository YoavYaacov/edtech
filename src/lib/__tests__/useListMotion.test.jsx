import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { useListMotion } from '../useListMotion';

function List({ fail = false }) {
  const [ids, setIds] = useState(['a', 'b']);
  const m = useListMotion(ids, 5);
  return (
    <>
      <ul>{ids.map((i) => <li key={i} data-testid={i} className={m.cls(i)}>
        <button onClick={() => m.leave(i, async () => { if (!fail) setIds((x) => x.filter((y) => y !== i)); })}>x{i}</button></li>)}</ul>
      <button onClick={() => setIds((x) => [...x, 'c'])}>add</button>
    </>
  );
}

describe('useListMotion', () => {
  it('the first paint never animates; an added item enters', async () => {
    render(<List />);
    expect(screen.getByTestId('a').className).toBe('');
    fireEvent.click(screen.getByText('add'));
    await waitFor(() => expect(screen.getByTestId('c').className).toBe('motion-item-in'));
    expect(screen.getByTestId('a').className).toBe('');
  });
  it('a removed item plays its exit first, then the action runs and the row is gone', async () => {
    render(<List />);
    fireEvent.click(screen.getByText('xa'));
    expect(screen.getByTestId('a').className).toBe('motion-item-out');
    await waitFor(() => expect(screen.queryByTestId('a')).toBeNull());
  });
  it('when the action does not remove the row it comes back to normal', async () => {
    render(<List fail />);
    fireEvent.click(screen.getByText('xa'));
    await waitFor(() => expect(screen.getByTestId('a').className).toBe(''));
  });
});

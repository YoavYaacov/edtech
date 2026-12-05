import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Link, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { useUnsavedGuard } from '../useUnsavedGuard';

HTMLDialogElement.prototype.showModal ||= function () { this.open = true; };
HTMLDialogElement.prototype.close ||= function () { this.open = false; };

function Page({ dirty }) {
  const guard = useUnsavedGuard(dirty);
  return (<div><Link to="/other">לעמוד אחר</Link><a href="https://example.com/x">חיצוני</a>{guard}</div>);
}
const app = (dirty) => (
  <MemoryRouter initialEntries={['/edit']}>
    <Routes><Route path="/edit" element={<Page dirty={dirty} />} /><Route path="/other" element={<p>עמוד אחר נטען</p>} /></Routes>
  </MemoryRouter>
);

describe('useUnsavedGuard', () => {
  it('clean page: links navigate normally', () => {
    render(app(false));
    fireEvent.click(screen.getByText('לעמוד אחר'));
    expect(screen.getByText('עמוד אחר נטען')).toBeTruthy();
  });
  it('dirty page: an in-app link asks first; staying keeps the page', () => {
    render(app(true));
    fireEvent.click(screen.getByText('לעמוד אחר'));
    expect(screen.queryByText('עמוד אחר נטען')).toBeNull();
    expect(screen.getByText('יש שינויים שלא נשמרו')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'המשך עריכה', hidden: true }));
    expect(screen.queryByText('עמוד אחר נטען')).toBeNull();
  });
  it('dirty page: leaving anyway navigates', () => {
    render(app(true));
    fireEvent.click(screen.getByText('לעמוד אחר'));
    fireEvent.click(screen.getByRole('button', { name: 'עזיבה בלי לשמור', hidden: true }));
    expect(screen.getByText('עמוד אחר נטען')).toBeTruthy();
  });
  it('registers the browser beforeunload prompt only while dirty', () => {
    const e1 = new Event('beforeunload', { cancelable: true });
    const { unmount } = render(app(true));
    window.dispatchEvent(e1);
    expect(e1.defaultPrevented).toBe(true);
    unmount();
    const e2 = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e2);
    expect(e2.defaultPrevented).toBe(false);
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { denyWindowStorage, restoreWindowStorage } from '@/lib/storage-denied';
import { ThemeProvider, useTheme } from './ThemeContext';

const originalLocalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');

function ThemeProbe() {
  const { theme, setTheme, toggleTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <button onClick={() => setTheme('light')}>set light</button>
      <button onClick={toggleTheme}>toggle</button>
    </div>
  );
}

describe('ThemeProvider when localStorage is blocked', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('light', 'dark');
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('dark'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    }));
  });

  afterEach(() => {
    cleanup();
    restoreWindowStorage('localStorage', originalLocalStorage);
  });

  it('reads a stored theme when storage works', () => {
    localStorage.setItem('theme', 'light');
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('light');
  });

  it('falls back to the system theme and does not throw on mount', () => {
    denyWindowStorage('localStorage');
    expect(() =>
      render(
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>,
      ),
    ).not.toThrow();
    expect(screen.getByTestId('theme').textContent).toBe('system');
  });

  it('still lets the visitor change theme when writes are denied', () => {
    denyWindowStorage('localStorage');
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );
    expect(() => fireEvent.click(screen.getByText('set light'))).not.toThrow();
    expect(screen.getByTestId('theme').textContent).toBe('light');
    expect(() => fireEvent.click(screen.getByText('toggle'))).not.toThrow();
  });
});

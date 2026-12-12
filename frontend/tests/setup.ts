import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import Swal from 'sweetalert2';
import { afterEach, beforeAll } from 'vitest';

beforeAll(() => {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }

  window.scrollTo = () => {};
});

afterEach(async () => {
  Swal.close();
  cleanup();
  window.localStorage.clear();
  // Drain SweetAlert2's internal 10ms SHOW_CLASS_TIMEOUT before Vitest tears down jsdom.
  await new Promise((resolve) => setTimeout(resolve, 25));
});

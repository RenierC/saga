import '@testing-library/jest-dom/vitest'

// jsdom has no matchMedia: report "no match" (desktop) unless a test says otherwise.
if (typeof window !== 'undefined' && !window.matchMedia)
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList

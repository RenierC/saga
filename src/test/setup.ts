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

// What Radix's menus and popovers measure and capture the pointer with, which jsdom lacks.
if (typeof window !== 'undefined') {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(HTMLElement.prototype, {
    scrollIntoView() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
  })
}

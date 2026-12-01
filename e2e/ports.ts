// The throwaway stack the smoke runs against (see playwright.config.ts): its own ports, never the library `bun dev` serves.
export const ports = { web: 34392, cloud: 3230, site: 3231 }

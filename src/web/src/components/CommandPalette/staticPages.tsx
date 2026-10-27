/**
 * Static page destinations for `>` jump mode.
 *
 * In a future iteration this becomes a server endpoint. For now the
 * known internal pages are hard-coded so jump-mode never needs the network.
 */

import type { PageHit } from './primitives'

export const PAGES: PageHit[] = [
  { id: 'analytics', title: 'Analytics',  sub: 'Heatmap · Top items · Streak',  navigateTo: '/analytics' },
  { id: 'settings', title: 'Settings', sub: 'Appearance · Data · Library', navigateTo: '/settings' },
  { id: 'watchlist', title: 'Watchlist',  sub: 'Movies / Books / Series / Anime / Games', navigateTo: '/watchlist' },
  // Add more as the app grows. These are stable internal routes.
]

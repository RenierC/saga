// Reduced deterministic fixture from the saved Steam Store responses in the provider recheck packet.
// Search ranking/types and Hades selected-ID fields are retained; unrelated catalog metadata is omitted.
export const savedHadesSearchFixture = {
  total: 10,
  items: [
    { type: 'app', name: 'Hades II', id: 1145350 },
    { type: 'app', name: 'Hades', id: 1145360 },
    { type: 'app', name: 'Hades II Original Soundtrack', id: 2950840 },
    { type: 'app', name: "Hades' Star", id: 755800 },
    { type: 'app', name: 'Hades Original Soundtrack', id: 1206340 },
  ],
}

export const savedHadesDetailsFixture = {
  '1145360': {
    success: true,
    data: {
      type: 'game', name: 'Hades', steam_appid: 1145360,
      header_image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg?t=1758127023',
      short_description: 'Defy the god of the dead as you hack and slash out of the Underworld.',
      release_date: { coming_soon: false, date: 'Sep 17, 2020' },
      genres: [{ id: '1', description: 'Action' }, { id: '23', description: 'Indie' }, { id: '3', description: 'RPG' }],
      platforms: { windows: true, mac: true, linux: false },
    },
  },
}

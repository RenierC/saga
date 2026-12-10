# Providers behind one seam; manual entry always works

Every outside catalogue implements one interface, search and lookup, as pure fetch-and-parse code that never touches the database or another provider. Category-specific mixes (games ask Wikidata and Steam together) live behind the same seam. The **source** you pick is the one kept: Saga never swaps in the first search hit. Enrichment fills only empty **details**, so your edits always win, and provider text never enters the **personal** layer. Every flow works for a **manual item** with no source, so a provider being down, wrong or gone costs metadata, never the ability to track.

## Considered Options

- **Storing provider records** (an earlier design): a table of provider payloads per item. It duplicated details, drifted from edits and made provider changes a migration.

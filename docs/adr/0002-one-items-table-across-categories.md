# One items table across categories

All five categories share one `items` table and one code path. A category differs only in its **details** fields (a validated union per category), its **provider** and its kind of **progress**; everything else (status, rating, notes, History, Activity) is written once. The earlier design had per-category tables for runs, tracking and actions, and every feature was built several times. Series and anime get one more table, `viewings`, only because a time through an episodic title carries episode marks.

## Consequences

A difference between categories goes into data (a category's details variant, its labels and wording on the web side), never into a copied component or module. Adding a category is one variant in the schema, one provider and one entry in the category table, not a new slice of the app.

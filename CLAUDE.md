# What's the Play?

## Code conventions

- Comments explain architecture and implications: why the code has this shape, what depends on it, what breaks if it changes. Never restate what the code does.
- Keep code short and efficient. Reach for the standard library and existing helpers first; add no speculative options, abstractions, or layers. Delete dead code rather than commenting it out.
- Tests are written with the code, test-first, never after. A change isn't done until a test pins it. Tests use small synthetic fixtures (fake set code `TST`) and never read files under `data/`.
- The pipeline is set-agnostic: no set code (`HOB`, `FRA`, ...) appears in source code.
- Anything random takes an explicit seed, so the same inputs always give the same puzzle.

## Hard rules: third-party terms

These come from the terms of the services and projects this site depends on. Never break them, and never write code, config, or copy that would. If a request conflicts with one, stop and say so instead of working around it. Details, quotes, and sources: [docs/compliance.md](docs/compliance.md).

**Wizards of the Coast, Fan Content Policy**
- The site is free. Never require payment, a subscription, a download, a survey, or email registration to use any puzzle. Accounts may only add optional extras such as saved progress. Ads or donations are allowed only if they never gate access. No paid tiers.
- Never sell or license the site's content or data to anyone.
- Every public page shows: "What's the Play? is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC." (Update the name if the site is renamed.)
- Never use Wizards logos or trademarks as the site's own branding. Leave any logos that appear inside card images intact.
- Never produce printable or proxy cards, or use Wizards IP in a game other than Magic.

**Scryfall**
- Never crop, cover, or clip the artist name or copyright line on card images. If an art-only crop is ever shown, the artist must be identifiable nearby.
- Never paywall Scryfall data, and never republish it as-is (no raw dumps, no proxy API).
- Fetch card data from Scryfall's bulk data files. Any direct API call sends an accurate `User-Agent` and an `Accept` header, and respects their published rate limits.
- Credit Scryfall. Never imply Scryfall or Wizards endorses the site.

**17Lands**
- Public datasets are CC BY 4.0. Credit 17Lands with a link to the license, and state that the data was transformed.

**Forge**
- Forge is GPL-3.0. Code that links against Forge (the Java helper) is GPL-3.0 and keeps its license notice wherever it is shared.
- Forge runs only offline, on the developer's machine, to generate puzzle data. Never bundle, host, or run Forge on the public site.

**MTG Arena**
- Never automate, modify, or inject into the Arena client. Reading a user's own Arena log files is the only Arena integration allowed.
- Never install, run, depend on, or copy code from Arena botting projects. Reading them for ideas is the limit.

Before adding monetization, user accounts, a new data source, or a new way of showing card images: check [docs/compliance.md](docs/compliance.md) and re-read that source's current terms, since they can change.

Obsidian Prism adds four color themes adapted from the Obsidian Prism palette system (https://github.com/RMvdesi/obsidian-prism), a single-line streaming thinking row, and optional desktop and web visual polish.

It registers five palettes under Settings > Appearance: Obsidian Prism (cool obsidian dark with cobalt accent), Obsidian Midnight (deep indigo-slate midnight dark with royal sapphire accent), Obsidian Warm (warm charcoal with terracotta accent), Obsidian Crystal (cool daylight with cobalt accent), and Obsidian Alabaster (warm paper daylight with terracotta accent). Reasoning blocks render as a dimmed single-line streaming row aligned with native tool rows that expands into a unified thinking card on click. On desktop and web clients, an optional CSS layer adds an opt-in top spectral ribbon, rotating prism border around the focused composer, feathered dividers across sidebars and the top bar, glowing sidebar selection pills with a vertical prism bar, tactile glass selector capsules, a restrained translucent stop button, frosted glass overlays, and optical UI/code typography while an Obsidian Prism theme is active. Multi-host reference counting keeps shared window styles intact when installed on both local and remote hosts.

Supported platforms: macOS, Windows, Linux, web, iOS, and Android. Requires Paseo 0.19.1 or later.

Capabilities and settings:
- Registers four appearance themes via the Paseo theme API.
- Transforms agent reasoning timeline items into a cross-platform single-line streaming row with click-to-expand dimmed thinking cards.
- Adds a Prism Effects settings screen under Settings > Plugins and a Command Center shortcut to open it.
- Persists visual effect, thinking display, and typography preferences in host plugin settings.
- Reads only the active CSS theme tokens in the local web renderer to detect whether an Obsidian Prism theme is selected. It does not read workspace files, send data over the network, or modify built-in themes.

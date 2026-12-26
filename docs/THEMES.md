# Themes

## What is bundled

`public/themes/themes.json` holds 53 VS Code themes, reduced to the colours this app uses, and `public/themes/LICENSES.txt` the licence notice of each. Both are written by `npm run themes:build` from pinned versions of these sources:

- the themes built into VS Code (Microsoft, MIT; some come from Colorsublime, also MIT),
- [tm-themes](https://www.npmjs.com/package/tm-themes), a collection of popular themes with the licence of each author, and
- single repositories: [Windows NT](https://github.com/manekinekko/windows-nt-vscode-theme).

The script stops if the licence text of a theme is not the MIT licence. The default look is not in the file: it is `src/styles/tokens.css`.

## Adding a theme

Add its file and name to the list for its source in `scripts/build-themes.mjs` and run `npm run themes:build`. A theme from its own repository goes in `FROM_REPOSITORIES`, at a fixed commit. `tests/theme.test.tsx` checks every bundled theme for contrast.

`src/theme/palette.ts` turns a theme into the app's colours. A theme's colours are wishes: text that would be hard to read is made lighter or darker, and missing colours are worked out from the others.

## Which marketplace themes could be added

Checked in December 2026 for the most installed themes, by reading the licence file in each repository automatically. This is not a legal review; look at the licence again when adding one.

**Take themes from their repositories, not from the marketplace.** The [marketplace's terms](https://aka.ms/vsmarketplace-ToU) allow its packages to be used only with Microsoft's own products, and forbid automated collection. The authors' own licences in the repositories have no such limit.

### MIT licence, can be added

| Theme                                                                                | Installs     |
| ------------------------------------------------------------------------------------ | ------------ |
| [Atom One Dark Theme](https://github.com/akamud/vscode-theme-onedark)                | 7.46 million |
| [Winter is Coming Theme](https://github.com/johnpapa/vscode-winteriscoming)          | 3.79 million |
| [One Monokai Theme](https://github.com/azemoh/vscode-one-monokai)                    | 2.98 million |
| [Palenight Theme](https://github.com/whizkydee/vscode-palenight-theme)               | 2.68 million |
| [Shades of Purple](https://github.com/ahmadawais/shades-of-purple-vscode)            | 2.37 million |
| [Cobalt2 Theme Official](https://github.com/wesbos/cobalt2-vscode)                   | 1.92 million |
| [Noctis](https://github.com/liviuschera/noctis)                                      | 1.41 million |
| [Sublime Material Theme](https://github.com/JarvisPrestidge/vscode-material-theme)   | 1.05 million |
| [Omni Theme](https://github.com/getomni/visual-studio-code)                          | 1.03 million |
| [Darcula Theme](https://github.com/rokoroku/vscode-theme-darcula)                    | 0.94 million |
| [Vue Theme](https://github.com/mariorodeghiero/vue-theme-vscode)                     | 0.72 million |
| [Doki Theme](https://github.com/doki-theme/doki-theme-vscode)                        | 0.69 million |
| [Monokai Night Theme](https://github.com/fabiospampinato/vscode-monokai-night)       | 0.65 million |
| [Aura Theme](https://github.com/daltonmenezes/aura-theme)                            | 0.63 million |
| [Dracula At Night](https://github.com/bceskavich/dracula-at-night)                   | 0.60 million |
| [Atom Material Theme](https://github.com/tobiasalthoff/vscode-atom-material-theme)   | 0.57 million |
| [Rainglow](https://github.com/rainglow/vscode)                                       | 0.55 million |
| [Electron Color Theme](https://github.com/kcmr/electron-theme-vscode)                | 0.48 million |
| [MacOS Modern Theme](https://github.com/davidbwaters/macos-modern-vscode-theme)      | 0.48 million |
| [Mayukai Theme](https://github.com/GulajavaMinistudio/Mayukai-Theme)                 | 0.38 million |
| [DuoTone Dark Themes](https://github.com/sallar/vscode-duotone-dark)                 | 0.36 million |
| [Monokai Dark Soda](https://github.com/AdamCaviness/vs-code-theme-monokai-dark-soda) | 0.34 million |
| [Gruvbox Material](https://github.com/sainnhe/gruvbox-material-vscode)               | 0.34 million |
| [Deepdark Material Theme](https://github.com/onur-ozkan/vscode-deepdark-material)    | 0.32 million |
| [Moonlight](https://github.com/atomiks/moonlight-vscode-theme)                       | 0.32 million |

The Doki themes are named after and drawn from characters of other works. Only their colours should be taken, and preferably not the names.

### Other free licences, needing a decision

- GPL family: Bearded Theme, Cyberpunk, Linux Themes, Aurora X. Bluloco Dark and Light: LGPL. These ask for more than a notice.
- Apache 2.0: JellyFish, and the original Material Theme variants in tm-themes. Usable with their licence and notices, but not MIT.

### Cannot be added as things stand

- No public repository: Monokai Pro, Eva, Oceanic Next, Viow.
- No licence found: Material Theme (deprecated), Community Material Theme (repository gone), Panda, City Lights, 2077.
- The package says MIT, but the repository has no licence text to pass on: Copilot Theme, One Dark (azemoh), Darcula PyCharm. Asking the author would settle it.

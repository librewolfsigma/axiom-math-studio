# Axiom Math Studio

**A fast, intuitive, open-source math studio — a modern alternative to GeoGebra.**
Built with **Tauri 2 + Rust** for a small, native binary and a web-tech UI that feels instant.

![Axiom](docs/screenshot.png)

## Why Axiom?

Every line below fixes a real GeoGebra pain point:

| GeoGebra pain | Axiom answer |
| --- | --- |
| Clunky function creation | Type an expression, it plots instantly. Desmos-style row list, no dialogs, no wizards. |
| Missing basic functions (`min`, `max`, ...) | 65+ documented functions: `min`, `max`, `clamp`, `gcd`, `lcm`, `nCr`, `fib`, `gamma`, vectors (`dot`, `cross`, `unit`, `proj`, `angle`, `dist`), calculus (`sum`, `product`, `derivative`, `integral`, `limit`), and more — all searchable in the built-in reference. |
| Less intuitive than Desmos | Auto sliders: type `a*x^2` and Axiom offers one click to add a slider for `a`. Implicit multiplication (`2x`, `x(x+1)`) just works. Trace, pinch-zoom, and instant error messages under each row. |
| Frustrating mobile experience | Touch-first: pan/pinch/orbit with pointer events, on-screen math keypad, responsive layout, collapsible sidebar. |
| Steep learning curve | One input grammar, live feedback, a searchable function reference with runnable examples, and a Quick Start in the Classroom tab. |
| Missing quality-of-life | Function definitions (`f(x) = x^2` then reuse `f`), autosave, PNG export of graphs, dark/light theme, rad/deg, keyboard autocomplete, Enter-to-new-row. |
| Advanced mathematics | Symbolic differentiation with rule-by-rule working, numeric integrals (Simpson), limits, sums/products, implicit curves, inequalities, polar and parametric plots. |
| No step-by-step solutions | The Solve tab shows numbered steps: linear isolation, quadratic formula with discriminant, Cramer's rule for 2x2 systems, bisection trace for transcendental equations, and full chain/product/quotient rules for derivatives. |
| Missing 3D vector operations | `[1, 2, 3]` vectors with `dot`, `cross`, `len`, `unit`, `angle`, `proj`, `dist` — plotted as arrows in the 3D tab. |
| 3D rendering bugs, basic 3D settings missing | Depth-sorted painter renderer with lighting, orbit camera, and a full settings panel: perspective/orthographic, grid density, domain, shading, grid planes, auto-rotate. |
| Unreliable exam mode | Exam mode freezes saving and export, locks the UI with a timer banner, records an activity log, and requires holding the exit button — then shows an audit report. |
| Lack of teacher/training infrastructure | Classroom tab: build a worksheet JSON (tasks + starter expressions), load it on student machines, track completion ticks offline, export/import to share. |
| Offline saving problems | Continuous autosave to localStorage, plus one-click `.axm` workspace files stored in `Documents/Axiom/` by the Rust shell — no network, no cloud, no data loss. |
| Cross-platform release via CI | GitHub Actions builds Windows (MSI + NSIS), macOS (Apple Silicon + Intel DMG) and Linux (AppImage + deb) on every `v*` tag, publishing a GitHub Release automatically. |

## Download

Grab the latest installer from [Releases](../../releases):

- **Windows**: `Axiom_x64-setup.exe` or `Axiom_x64_en-US.msi`
- **macOS (Apple Silicon)**: `Axiom_aarch64.dmg` — unsigned, right-click → *Open* on first launch
- **macOS (Intel)**: `Axiom_x64.dmg`
- **Linux**: `Axiom_amd64.AppImage` (chmod +x) or `Axiom_amd64.deb`

## Build from source

```bash
# prerequisites: Node.js 18+, Rust 1.77+
npm install
npm run tauri dev      # run the desktop app in dev mode
npm run tauri build    # produce platform installers
npm test               # math engine test suite (Node, no GUI needed)
```

The UI is plain HTML/CSS/JS under `ui/` — you can also open `ui/index.html`
directly in a browser to use Axiom as a web app (persistence falls back to
browser storage).

## Project layout

```
ui/                    frontend (engine + graphs + app shell)
  js/engine.js         lexer, Pratt parser, compiler/evaluator
  js/functions.js      65+ function library with docs
  js/symbolic.js       simplification, symbolic differentiation w/ steps
  js/solver.js         step-by-step equation & system solver
  js/graph2d.js        2D canvas grapher (explicit/implicit/polar/...)
  js/graph3d.js        3D canvas renderer (surfaces/curves/vectors)
  js/app.js            UI controller: rows, sliders, exam mode, tabs
src-tauri/             Rust shell: window + offline file persistence
scripts/               test suite + icon generator
.github/workflows/     CI (tests, cargo check) + cross-platform release
```

## Roadmap

- v0.2 — exact arithmetic (rationals & surds), CAS-backed integration steps
- v0.3 — geometry tools (points, lines, circles, constructions)
- v0.4 — iOS/Android builds via Tauri mobile
- v0.5 — live classroom sync (teacher dashboard, optional self-hosted server)

## License

MIT — see [LICENSE](LICENSE).

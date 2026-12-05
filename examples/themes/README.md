# Custom CSS Themes for Argus

Argus supports live Custom CSS themes across Desktop and Web views.

## How to Use

1. Open **Settings → Appearance → Custom CSS**.
2. Paste the contents of [`midnight-oled.css`](midnight-oled.css) (or load your own `.css` file).
3. Changes apply immediately with zero restart required.

## Contributing a Theme

1. Keep selectors scoped cleanly to `[data-argus-shell]`, `[data-media-card]`, or CSS custom properties so layout shells (`Sidebar`, `TopDock`, `Big Picture`) stay intact.
2. Test in both standard Desktop mode and 10-foot TV / Big Picture mode.
3. Submit a PR adding your `.css` file under `examples/themes/`.

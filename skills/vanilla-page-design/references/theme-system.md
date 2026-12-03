# Theme system

## Give each scheme its own palette

Use CSS custom properties for roles such as page, surface, raised surface, text, muted text, border, interactive border, accent, text on accent, focus and code surface. Set the entire palette together. Components consume the roles. Reserve saturated colors for useful emphasis and keep default copy, secondary copy and functional boundaries independently readable.

A light scheme can use a warm tinted ground and paper surfaces. A dark scheme can use a deep colored ground and lighter surfaces with restrained borders. Treat shadow as secondary in dark mode. A fine hairline can separate decorative surfaces. If a border alone identifies a control or state, give it sufficient contrast against the adjacent surface. Check normal text at 4.5:1 and large text at 3:1. Check required non-text control and state cues at 3:1. Combine color with an underline, marker, label, shape or other visible cue where the meaning would otherwise depend on color.

Keep one reading measure around 60–72 characters as a starting point. Choose text pairings across both modes and inspect small annotations and monospace text. For illustrations, inspect the actual image edge, logo, labels and meaning against the surrounding surface. For a mark that needs a light background, use a deliberate light plate or a verified dark variant. An image media query follows the OS and can diverge from an explicit page choice.

## Resolve the preference once

Use Light, Dark and System when the page offers persistent choice. A compact labeled native select gives all three states and works with touch and keyboard. Preserve the existing storage contract on an existing site. For a new site give the setting a scoped key, accept only supported values, and use no stored override for System. A saved Light or Dark wins. System follows the live media query.

Define CSS as light by default, system-dark via `prefers-color-scheme: dark` when there is no override, and explicit dark via a root selector such as `html[data-theme="dark"]`. An explicit light root attribute suppresses the automatic dark rule. Set the corresponding `color-scheme` so controls and scrollbars can agree with the page. A `color-scheme` meta element before CSS tells the browser early that both schemes are supported.

Read the saved choice in a tiny permitted script in the head before theme CSS. Use an external blocking script where inline code is disallowed, or the host's approved hash or nonce. Set the root attribute before rendering. The later UI reads the same state and writes through the same preference function. Keep storage failures recoverable in memory. CSS handles a system preference change while the root is automatic. Keep essential content usable if scripts or storage fail, and hide a script-dependent theme control until it works. Avoid page-wide color transitions on startup.

When the site exposes an address-bar color, check it on the target browser as well as page controls. If it should follow manual selection, synchronize it with the resolved mode instead of relying solely on scheme-qualified meta tags.

## Review color in actual use

Check resting, hovered, focused, open, selected, visited, validation and disabled states where used. Check text over gradients and photos at the weakest point and keep focus rings clear of clipping. Allow text resize, preserve forced-color defaults where possible, and turn off ornamental animation for reduced motion. Test cold navigation under an opposite OS preference with a stored override as well as the settled view.

## When the brief favors white

Choose one dominant white and use it for the canvas, chapter body and closed reading rows. Use warmer or cooler whites for one alternate surface when the change helps the reader orient. Establish sequence with ink, type, rules and space. Assign sky or mint to small meaningful cues or to a selected editorial module. A set of comparable ideas can use visibly different white, cool and mint surfaces under one featured blue card. Give the cards a shared soft shadow and let the featured card lift slightly more. Keep the surrounding reading canvas white so the surfaces have room to work. Avoid alternating chapter grounds and filled badges that compete with the typography. Review actual area coverage as well as contrast.

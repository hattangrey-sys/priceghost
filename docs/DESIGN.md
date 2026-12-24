# Design system

## Idea

A ghost is a trace of something that was there. PriceGhost's signature element is the **afterimage**: a higher price stays behind the better one as a faint echo. The echo is always a figure we can stand behind: what other stores typically ask, what the shopper saved or was quoted, or an earlier price we recorded. The words beside it say which. A store's claimed "was" price never gets one.

## Colour

| Token | Value | Use |
|---|---|---|
| `ink` | `#080A09` | Page |
| `raised` | `#101310` | Inputs, bars |
| `card` | `#151A16` | Cards |
| `line` | `#252C26` | Dividers |
| `edge` | `#5D695F` | Control outlines, added for 3:1 contrast |
| `text`, `soft`, `muted` | `#F5F7F4`, `#C9D0C8`, `#969E96` | Text |
| `accent` | `#B7FF4A` | The main action, the best price, the ghost |
| `warn` | `#F4BF5A` | Inflated claims, waiting, similar products |
| `bad` | `#FF8A7A` | Errors |

The accent is rationed. If two things on a screen are green, one of them is probably wrong.

## Type

Funnel Display for headings and prices, Geist for everything else. Prices use tabular figures so they line up.

## Motion

| Moment | What happens | Rule |
|---|---|---|
| Searching | The ghost looks around | Starts only when a request has been sent |
| Scanning | A line crosses the camera view | Runs only while frames are being read |
| Price drop | The old price separates into its afterimage | Once, on first view |
| Buttons, lists | Short state changes | Under 250 ms |

With reduced motion set, everything appears in its final state.

## Rules

- A similar product is always labelled, in words and colour.
- An unknown is stated: "Shipping not published", never a blank or a zero.
- Every score has "How we got this" beside it.
- Product photos sit on a light tile, because store photos have white backgrounds.
- Every control has a visible focus ring and a 44px target on phones.
- The history chart has a table version.

## Checked

Automated accessibility checks (axe, WCAG 2.2 AA rules) pass on public and signed-in pages at desktop and phone size. The faint echoes are excluded because the same figure is always written beside them. No one has tested it with a screen reader yet.

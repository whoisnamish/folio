# Folio: rules for anyone working on it

These are the owner's standing rules. They are strict: read them before touching the UI, and check the
result against every one of them before saying something is done.

## Look and feel
1. **SF Pro only.** `--font` / `--font-display` in `src/ds.css`. No other typeface, anywhere, including inside
   installed components and pop-ups. (Numbers on the printed receipt use SF Mono.)
2. **One icon pack: Hugeicons**, always through `src/ui/Icon.tsx`. Never draw an icon by hand, never mix packs,
   never use an emoji as an icon. Need a new one? Add a name to the map in `Icon.tsx`.
3. **Liquid Glass UI is the component library** (https://liquidglass.onemorethink.dev, `src/components/liquid-glass/`).
   Use the `liquid-glass` skill. Every control that has a component there uses it: tab bar, tabs, buttons, button
   groups, selects, menus, pop-ups, dialogs, search, inputs, switches, sliders, toasts, date picker. Install, never
   re-implement; never edit the files in that folder; customise only by props and classes. Panels stay plain.
4. **Everything runs at 60 fps on a phone.** Animate only `transform` and `opacity`. No animated blur, width, height,
   shadow or `backdrop-filter`, no SVG filters on scrolling content.
   Press and hold darkens the page behind; it never blurs it.
   (Asked for: a screen or sheet arrives with a fifth of a second of motion blur, `src/ui/smear.ts`, which turns itself off on
   a device that can't keep up. Nothing else animates `filter`, and never while scrolling or in the + window.) Heavy work (changing screen, loading) must never
   run in the same frames as an animation. Measure it, don't assume it.
5. **Gestures behave as they do in Apple's Messages and WhatsApp**: swipe actions, press and hold, pull to close.
6. **Pop-ups are small.** They grow out of what was tapped and cover only what they need. Never most of the screen
   for a few items.

## Content
7. **One place for each thing.** No setting, button or link that repeats something reachable another way.
8. **Transactions read like a person wrote them**: "Bus", "Train", "GU", not "for Bus", "for Transit" or
   "G U Co Ltd, City, Prefecture". They are categorised on arrival, with a logo or a fitting icon. Never a question mark.
9. **Delete is red**, with Undo in white.
10. **The bell shows only what's new since it was last opened**; once seen, it goes grey.

11. **Every update worth telling goes in `shared/releases.ts`**: what's new (with its film) and what was fixed, in plain words. It feeds
    "What's new" and the notification (two new things or more), both automatic. The 🎉 there is the owner's choice, not an icon.

## Working
- Plain words in the app and in replies. Look at every changed screen, dark and light, on a phone size, before finishing.
- `npm test`, `npm run test:ui`, `npm run build`. Never put real card numbers, names, places or bank messages in the repo.
- Pushing to `main` puts it live. Ask first.

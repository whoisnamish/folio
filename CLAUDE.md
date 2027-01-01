# Folio: rules for anyone working on it

These are the owner's standing rules. They are strict: read them before touching the UI, and check the
result against every one of them before saying something is done.

## Look and feel
1. **SF Pro only.** `--font` / `--font-display` in `src/ds.css`. No other typeface, anywhere, including inside
   installed components and pop-ups. (Numbers on the printed receipt use SF Mono.)
2. **One icon pack: Hugeicons**, always through `src/ui/Icon.tsx`. Never draw an icon by hand, never mix packs,
   never use an emoji as an icon. Need a new one? Add a name to the map in `Icon.tsx`.
3. **Liquid Glass UI is the component library** (https://liquidglass.onemorethink.dev, `src/components/liquid-glass/`).
   Use the `liquid-glass` skill. Every control that has a component there uses it: tab bar, tabs, dialogs, search, inputs,
   switches, sliders, toasts, date picker. Install, never re-implement; never edit the files in that folder; customise
   only by props and classes. Panels stay plain.
   **Two exceptions, on phones and computers alike**, because the library's own stuttered and left a piece of the background behind:
   - **Menus, selects and small windows** come from `src/ui/Pop.tsx` (the library's own headless parts under a plain pane). They
     grow out of what was tapped, the page goes dark and can't scroll, and nothing is left behind.
   - **Buttons** come from `src/ui/controls.tsx` and have one look:
     - standing in a page or beside a heading ("New plan", "Edit budget", "Set a goal", "New holding"): `<Btn className="btn small">`,
       a fitting icon first, then two or three words. Never bold, never coloured;
     - the one main action of a sheet or an empty page: `btn primary`; round ones: `IconBtn`; danger: `btn danger`.
     Never style a button on its own. If one looks different from "New plan", it's wrong.
   - **A window that takes a few details** (New plan, New holding, a card, Market watch, Monthly budget, a goal, a category, income) is built from
     `src/ui/Form.tsx`: close and a tick at the top, one big number and a name in the middle, then pills and chips.
     Digits roll as
     they change, chips and buttons give under the finger, and what appears rises in softly; all of it comes with `Form.tsx`.
     Never a stack of labelled boxes with a Save button. "New plan" is the model. When the owner says a button "looks off",
     look at the window it opens too.
   - **A page of settings** (`src/screens/SettingsPages.tsx`) starts with a picture that shows what it's for (a card's engraving behind it, moving a little): the folder
     with payments falling in, the devices, a card with its number covered, a lock screen, three small phones, two films to play. Then a `list rows2`: icon, words, and a
     value, switch or arrow at the end. A drawn phone always has a real iPhone's proportions (about 100 to 216), never shorter.
   - **Cards** are drawn by `src/ui/WalletCard.tsx`: engraved foil lines on a matte card, black with a gold rosette for everyone.
     Looks live in `shared/cardThemes.ts`. People change theirs in the Card studio, in Settings and nowhere else (`src/screens/CardDesign.tsx`):
     the card on top, then one row at a time: Presets, Pattern, Texture, Colour (with its foils). A new idea is a new item in a row, never a new control.
     Only the card in front moves (`live`).
   - **Pages about money**: the month or name as the title (its menu, `MonthTitle.tsx`, holds what is needed less often), one big number that
     answers the question, then the rest. Budget, Income and Activity have a card's picture, moving a little and soft behind the words, behind the number (`PageArt` in `CardArt.tsx`), one plain bar
     under it, and spending as round icons with a ring for each kind. Lists have no box (`.plane`, a quiet pane over the light sky).
     Activity has the month as shop logos (`MonthLogos.tsx`); a tapped day turns the top into that day. Further down, every other month starts with its
     name in a small pill on a thin line, which stays at the top while that month goes by (`MonthMark`), chosen over a red line, a big heading and an engraved strip.
     Days ahead (`src/screens/Ahead.tsx`, opened by Safe to spend and nowhere else on Home) answers with a day, then the coming weeks as a calendar:
     covered, tight or not covered, bills as logos on their days. The sums are in `server/services/safe.ts`, for Home's line and the page alike.
     The owner turned down: receipts, wavy lines, a clock dial, a line for each day, a pocket, stacks of cards, shop bubbles.
   - **Split with friends** is one engraved coin (`src/coin/`, three.js, loaded only when it's opened): the owner chose it and called it perfect, so change
     nothing about how it looks. The window (`src/screens/Split.tsx`) has no page: the app steps aside and the coin lies on Home's sky. Paid is gold and nothing
     else is; friends have the cards' matte colours (`colours.ts`). Amounts are decided in `shares.ts` and always add up. A friend's link opens
     `src/screens/Shared.tsx`: no account, only their own part. Without 3D there is a plain list (`flat.ts`), which the UI tests use.
     The ways in: Home's line (always there), "Split a payment" on Friends, the Split pill in the + window, and "Split it" on a payment.
   - **The month's card** (`src/ui/MonthCard.tsx`): the first time Folio is opened in a new month, last month arrives as an engraved card and turns over to say
     how it went. Once on every device, for every account (`monthSeen.ts`), and What's new waits for the next visit. Each month has its own engraving (`LOOKS`).
     A line is there only when Folio knows it (`server/services/monthEnd.ts`). It opens again from the month's name in Activity, and nowhere else.
   - **A card tapped on a phone** (`src/screens/CardFlip.tsx`) slides out of the folder, turns over and shows its back: the stripe, the code as ###, the name and the
     expiry; the balance and latest payments come up below. The name is one for all cards (`profile.cardName`), the expiry is each card's own. The code is never asked for.
     Computers keep `CardSheet.tsx`.
   - **A payment** shows the card it was paid with (`CardArt.tsx`), the shop, the amount, then plain lines.
4. **Everything runs at 60 fps on a phone.** Animate only `transform` and `opacity`. No animated blur, width, height,
   shadow or `backdrop-filter`, no SVG filters on scrolling content.
   Press and hold darkens the page behind; it never blurs it.
   (Asked for: a screen or sheet arrives with a fifth of a second of motion blur, `src/ui/smear.ts`, which turns itself off on
   a device that can't keep up. Fast scrolling shows a soft blur too, `src/ui/scrollBlur.ts`: one ready-blurred pane whose
   opacity follows the speed, gone at rest and on a device that can't keep up. Nothing else animates `filter`.) Heavy work (changing screen, loading) must never
   run in the same frames as an animation. Measure it, don't assume it.
5. **Gestures behave as they do in Apple's Messages and WhatsApp**: swipe actions, press and hold, pull to close.
6. **Pop-ups are small.** They grow out of what was tapped and cover only what they need. Never most of the screen
   for a few items.

   - **Starting with Folio** (`src/screens/Onboarding.tsx`, scenes in `src/screens/onboarding/`): black, a very faint light and a card's pressed texture, never lines
     or a plain gradient. The folder from Home with the real engraved cards is the picture; every page moves, like What's new. One question
     ("What matters most?") decides the pages, Home and the guide. Sign-in and connecting payments happen inside it, with the steps acted out on a small phone;
     it ends with the folder gliding to its place on Home. A new step has to look different for each answer, or it doesn't belong there.

## Content
7. **One place for each thing.** No setting, button or link that repeats something reachable another way.
8. **Transactions read like a person wrote them**: "Bus", "Train", "GU", not "for Bus", "for Transit" or
   "G U Co Ltd, City, Prefecture". They are categorised on arrival, with a logo or a fitting icon. Never a question mark.
9. **Delete is red**, with Undo in white.
10. **The bell shows only what's new since it was last opened**; once seen, it goes grey.

11. **Every change people would notice ships with a What's new, in the same push, without being asked.** Small work behind the scenes
    doesn't. Add it to `shared/releases.ts`: a big new thing gets a film, everything else is a short line (`lines`, `fixes`), in plain
    words. It goes to everyone, and whoever missed earlier ones sees all of them together, never only the latest. It also feeds the
    notification (two new things or more). **A change in how a screen looks always gets a film too**: people must see the new look there,
    not only read about it. The 🎉 there is the owner's choice, not an icon.
    The owner likes a film to be a recording of the real app being used (`Recorded` in `WhatsNew.tsx`, `public/films/`): example data only.

## AI
- **The rules read first** (`shared/sms.ts`); AI (`server/services/smart.ts`) only reads what they can't, and only for people who turned it on.
  It never sees passcodes or full card numbers, it never does a sum, and nothing it says counts unless the message holds it. What it reads is marked to check.
- What it learns is kept as a wording (`shared/shapes.ts`), so the same kind of message isn't sent twice; a correction corrects the wording.

- **Receipt photos need no AI** (`src/receipt/`, `shared/receipt.ts`): two small models find and read the lines on the device, in a worker,
  and rules pick out the shop, the date and the total. The picture is never sent or kept. A total nothing on the paper confirms is marked to check.

## Working
- **A new look is shown to the owner first**, as drawings in dark and light with a choice of ideas, and only the chosen one is built.
  A picture must explain itself: no clock dials, no bare lines, no page that is only text. The payment page with its card is the model.
- **Never name a class like an advert** (`ad-…`, `ads`, `banner-…`, `sponsor`): ad blockers hide it. `tests/extras.test.ts` checks.
- Plain words in the app and in replies. Look at every changed screen, dark and light, on a phone size, before finishing.
- `npm test`, `npm run test:ui`, `npm run build`. Never put real card numbers, names, places or bank messages in the repo.
- Pushing to `main` puts it live. Ask first.

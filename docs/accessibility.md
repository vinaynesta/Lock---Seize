# Accessibility statement

_Status: partial conformance, self-assessed 2026-11-29 (roadmap 6.4). An external audit against
EN 301 549 v3.2.1 (WCAG 2.1 Level AA, with the native-software clauses) is still to be done._

Lock aims to be usable by everyone, including people who use a screen reader, larger text, or reduced
motion. This statement covers the iOS, Android and web apps.

## What we've done

- **Contrast:**
  - Every text colour meets WCAG 2.1 AA (at least 4.5:1) on every surface it's drawn on, in light and
    dark mode.
  - An automated test (`client/src/theme/__tests__/theme.test.ts`) fails the build if a colour change
    breaks this.
- **Screen readers (VoiceOver, TalkBack):**
  - Buttons, links, rows and memory cards have spoken labels; a memory card reads as one item: title,
    date, state, feeling.
  - State badges are spoken as "State: Locked".
  - Section titles are headings.
  - Errors are announced when they appear.
  - Decorative marks (initials, chevrons, the logo) are hidden.
  - Loading spinners say "Loading".
- **Text size:** all text follows the system text size; nothing is fixed to a pixel height that would
  clip large text.
- **Targets:** interactive controls are at least 44 points high, and small text links have extended
  touch areas.
- **Motion:** the press animation is skipped when the system "Reduce Motion" setting is on.
- **Alternatives:**
  - Every map screen also lists the same memories as text, grouped by place.
  - Exported archives include an offline web page readable by any screen reader.
  - Sealed photos open in the system share sheet, which has its own accessibility support.

## Known limitations

- Map markers on iOS 17 can't be opened by tapping (a platform limit). Use the list under the map.
- Video playback uses the system player. Captions show only if the video file itself contains them.
- Voice memories have no transcript yet (planned: roadmap 7.1).
- The recovery-phrase check asks for specific word positions, which can be harder with a
  screen reader. Copying the phrase into a password manager is the accessible alternative.

## Feedback

Tell us about any barrier at **accessibility@lock.app**. Please include your device, system version and
the screen you were on. We aim to reply within 5 working days.

## Enforcement

In the EU, if you're not satisfied with our answer, you can contact the market-surveillance authority
for accessibility in your country under the European Accessibility Act.

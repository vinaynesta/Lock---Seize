import { Linking } from 'react-native';

import { Body, Button, Screen, Section, Title } from '@/components/ui';

/** Accessibility statement (roadmap 6.4); the full text is docs/accessibility.md. */
export default function Accessibility() {
  return (
    <Screen>
      <Title subtitle="Partial conformance with WCAG 2.1 AA (EN 301 549), self-assessed in November 2026. An external audit is still to come.">
        Accessibility
      </Title>
      <Section title="What we’ve done">
        <Body>
          All text meets AA contrast in light and dark mode. Every control has a spoken label for VoiceOver and
          TalkBack, and errors are announced when they appear. Text follows your system size, touch targets are at
          least 44 points, and animation stops when Reduce Motion is on.
        </Body>
        <Body>Every map is also a list, and exported archives include an offline page that screen readers can read.</Body>
      </Section>
      <Section title="Known limitations">
        <Body>
          On iOS 17 you can’t open map markers by tapping, so use the list under the map. Videos have captions
          only if the file includes them. Voice memories don’t have transcripts yet.
        </Body>
      </Section>
      <Section title="Tell us about a barrier">
        <Body>We aim to reply within 5 working days. Please include your device and the screen you were on.</Body>
        <Button title="Email accessibility@lock.app" variant="secondary" onPress={() => void Linking.openURL('mailto:accessibility@lock.app')} />
      </Section>
    </Screen>
  );
}

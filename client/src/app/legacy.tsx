import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api/lock';
import type { LegacyPlan } from '@/api/types';
import { Body, Button, Card, Chip, Empty, ErrorText, Field, Group, Loading, Monogram, Row, Screen, Section } from '@/components/ui';
import { confirm } from '@/lib/confirm';
import { formatDate } from '@/lib/format';
import { space, useTheme } from '@/theme';

/** "PT720H" or "P30D" → days, for plain-language copy. */
function days(iso: string): number {
  const d = /P(\d+)D/.exec(iso);
  if (d) return Number(d[1]);
  const h = /PT(\d+)H/.exec(iso);
  return h ? Math.round(Number(h[1]) / 24) : 0;
}

/**
 * Legacy contacts (roadmap 7.3, decisions §34). Up to 5 people who get read-only access to vaults you
 * choose if you stop using Lock. Using the app counts as checking in; if you're away for 3 check-in
 * periods you're told, and you have a waiting period to cancel before anything is shared.
 */
export default function Legacy() {
  const t = useTheme();
  const queryClient = useQueryClient();
  const plan = useQuery({ queryKey: ['legacy'], queryFn: api.legacyPlan });
  const vaults = useQuery({ queryKey: ['vaults'], queryFn: api.vaults });
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const [email, setEmail] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);

  const set = (p: LegacyPlan) => queryClient.setQueryData(['legacy'], p);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['legacy'] });
  const checkIn = useMutation({ mutationFn: api.legacyCheckIn, onSuccess: set });
  const add = useMutation({
    mutationFn: () => api.addLegacyContact(email.trim(), chosen),
    onSuccess: () => {
      setEmail('');
      setChosen([]);
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api.removeLegacyContact(id), onSuccess: refresh });

  if (plan.isPending) return <Loading />;
  if (plan.error || !plan.data) {
    return (
      <Screen>
        <ErrorText error={plan.error} />
      </Screen>
    );
  }
  const p = plan.data;
  // Only vaults you own that the server can pass on: sealed vaults' keys never reach Lock.
  const eligible = (vaults.data ?? []).filter((v) => v.ownerId === me.data?.id && v.encryption === 'SERVER');
  const vaultName = (id: string) => vaults.data?.find((v) => v.id === id)?.name ?? 'A vault';
  const away = days(p.checkInInterval) * p.missedCheckIns;

  return (
    <Screen>
      <Body muted>
        Choose up to {p.maxContacts} people who can read some of your vaults if you stop using Lock. Nothing is shared
        while you&apos;re here: using the app counts as checking in.
      </Body>

      {p.state === 'WAITING' ? (
        <Card style={{ gap: space.md, borderColor: t.sealing }}>
          <Body style={{ fontWeight: '700', fontSize: 18 }}>Are you still there?</Body>
          <Body>
            Your legacy contacts get access on {formatDate(p.waitingUntil)} unless you check in before then.
          </Body>
          <ErrorText error={checkIn.error} />
          <Button title="I'm still here" onPress={() => checkIn.mutate()} loading={checkIn.isPending} />
        </Card>
      ) : null}

      {p.state === 'RELEASED' ? (
        <Card style={{ gap: space.md }}>
          <Body style={{ fontWeight: '700' }}>Your vaults were passed on</Body>
          <Body muted>
            On {formatDate(p.releasedAt)} your legacy contacts became viewers of the vaults you chose. If that was a
            mistake, check in, then remove them from each vault&apos;s Members screen.
          </Body>
          <Button title="I'm still here" onPress={() => checkIn.mutate()} loading={checkIn.isPending} />
        </Card>
      ) : null}

      <Section title="How it works">
        <Group>
          <Row title={`Away ${away} days`} subtitle="No sign-in or app use for that long starts a waiting period. We tell you." />
          <Row title={`${days(p.waitingPeriod)}-day waiting period`} subtitle="Open Lock, or tap “I’m still here”, to cancel it." />
          <Row title="Then read-only access" subtitle="Your contacts can view the vaults you chose, and add reflections. Never sealed vaults." />
        </Group>
        {p.waitingStartsAt && p.state === 'ACTIVE' ? (
          <Body muted style={{ fontSize: 13 }}>
            Last seen {formatDate(p.lastActivityAt)}. Nothing happens before {formatDate(p.waitingStartsAt)}.
          </Body>
        ) : null}
      </Section>

      <Section title="Your legacy contacts">
        {p.contacts.length === 0 ? (
          <Empty title="No one yet" hint="Add someone you trust below. They're told they've been named, nothing more." />
        ) : (
          <Group>
            {p.contacts.map((c) => (
              <Row
                key={c.id}
                title={c.displayName ?? 'Contact'}
                subtitle={c.vaultIds.map(vaultName).join(', ')}
                leading={<Monogram text={c.displayName ?? '?'} tint />}
                trailing={
                  <Button
                    title="Remove"
                    variant="ghost"
                    onPress={() =>
                      confirm('Remove this contact?', 'They will no longer get access to your vaults.', 'Remove', () =>
                        remove.mutate(c.id),
                      )
                    }
                  />
                }
              />
            ))}
          </Group>
        )}
        <ErrorText error={remove.error} />
      </Section>

      {p.contacts.length < p.maxContacts ? (
        <Section title="Add someone">
          <Field
            label="Their Lock account email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <Body muted style={{ fontSize: 13 }}>Vaults they may read</Body>
          {eligible.length === 0 ? (
            <Body muted style={{ fontSize: 13 }}>You don&apos;t own a vault that can be passed on yet.</Body>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {eligible.map((v) => (
                <Chip
                  key={v.id}
                  label={v.name}
                  active={chosen.includes(v.id)}
                  onPress={() => setChosen((c) => (c.includes(v.id) ? c.filter((x) => x !== v.id) : [...c, v.id]))}
                />
              ))}
            </View>
          )}
          <ErrorText error={add.error} />
          <Button title="Add contact" onPress={() => add.mutate()} loading={add.isPending} disabled={!email.trim() || chosen.length === 0} />
        </Section>
      ) : null}

      {p.namedBy.length > 0 ? (
        <Section title="People who named you">
          <Group>
            {p.namedBy.map((n) => (
              <Row
                key={n.ownerId}
                title={n.displayName ?? 'Someone'}
                subtitle={n.state === 'RELEASED' ? `Passed on to you ${formatDate(n.releasedAt)}` : 'Nothing is shared with you now'}
                leading={<Monogram text={n.displayName ?? '?'} />}
              />
            ))}
          </Group>
        </Section>
      ) : null}
    </Screen>
  );
}

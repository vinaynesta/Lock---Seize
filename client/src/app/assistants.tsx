import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { api } from '@/api/lock';
import type { AssistantScope, CreatedAssistantToken } from '@/api/types';
import { MfaCodeField } from '@/components/MfaCodeField';
import { Body, Button, Card, Chip, Empty, ErrorText, Field, Group, Label, Loading, Row, Screen, Section } from '@/components/ui';
import { confirm } from '@/lib/confirm';
import { formatDate } from '@/lib/format';
import { mono, space, useTheme } from '@/theme';

/** The choices, in plain words. Reading memories is the baseline; everything else is opt-in. */
const OPTIONS: { scope: AssistantScope; title: string; hint: string }[] = [
  { scope: 'lock.location.read', title: 'Map pins', hint: 'Where memories happened (exact positions).' },
  { scope: 'lock.media.read', title: 'Photos', hint: 'Small previews of photos, never the originals.' },
  { scope: 'lock.drafts.write', title: 'Write drafts', hint: 'Save private drafts you review and lock yourself.' },
  { scope: 'lock.reflections.write', title: 'Add reflections', hint: 'Permanent, so you confirm each one.' },
];

const BASE: AssistantScope[] = ['lock.vaults.read', 'lock.memories.read'];
const LABEL: Record<AssistantScope, string> = {
  'lock.vaults.read': 'vaults',
  'lock.memories.read': 'memories',
  'lock.location.read': 'map pins',
  'lock.media.read': 'photos',
  'lock.drafts.write': 'drafts',
  'lock.reflections.write': 'reflections',
};

/**
 * Settings → Assistants (roadmap 12.1–12.2, docs/mcp-integration.md). A token lets an AI assistant
 * read the vaults you choose through the Lock MCP server. Sealed vaults can never be chosen.
 */
export default function Assistants() {
  const t = useTheme();
  const queryClient = useQueryClient();
  const tokens = useQuery({ queryKey: ['assistant-tokens'], queryFn: api.assistantTokens });
  const vaults = useQuery({ queryKey: ['vaults'], queryFn: api.vaults });
  const [name, setName] = useState('Claude');
  const [chosenVaults, setChosenVaults] = useState<string[]>([]);
  const [extra, setExtra] = useState<AssistantScope[]>([]);
  const [days, setDays] = useState(90);
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [created, setCreated] = useState<CreatedAssistantToken | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api.createAssistantToken(password, { name: name.trim(), scopes: [...BASE, ...extra], vaultIds: chosenVaults, expiresInDays: days }, mfaCode),
    onSuccess: (c) => {
      setCreated(c);
      setPassword('');
      setMfaCode('');
      queryClient.invalidateQueries({ queryKey: ['assistant-tokens'] });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeAssistantToken(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['assistant-tokens'] }),
  });

  const eligible = (vaults.data ?? []).filter((v) => v.encryption === 'SERVER' && v.state === 'ACTIVE');
  const vaultName = (id: string) => vaults.data?.find((v) => v.id === id)?.name ?? 'A vault';
  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';
  const config = created
    ? JSON.stringify(
        {
          mcpServers: {
            lock: {
              command: 'node',
              args: ['/path/to/Lock---Seize/mcp/dist/index.js'],
              env: { LOCK_API_URL: apiUrl, LOCK_ASSISTANT_TOKEN: created.token },
            },
          },
        },
        null,
        2,
      )
    : '';

  return (
    <Screen>
      <Body muted>
        Let an AI assistant, such as Claude, read the vaults you choose and help you write. It works through the Lock
        MCP server on your computer. What you share is sent to the assistant&apos;s provider. Sealed vaults are never
        shared.
      </Body>

      {created ? (
        <Card style={{ gap: space.md, borderColor: t.accent }}>
          <Label>Your new token</Label>
          <Body>Copy it now. Lock keeps only a fingerprint of it, so it can&apos;t be shown again.</Body>
          <Body selectable style={{ fontFamily: mono, fontSize: 13 }}>
            {created.token}
          </Body>
          <Button title="Copy token" variant="secondary" onPress={() => Clipboard.setStringAsync(created.token)} />
          <Body muted style={{ fontSize: 13 }}>Add this to your MCP client&apos;s configuration (for example Claude Desktop or Claude Code):</Body>
          <Body selectable style={{ fontFamily: mono, fontSize: 12 }}>
            {config}
          </Body>
          <Button title="Copy configuration" variant="secondary" onPress={() => Clipboard.setStringAsync(config)} />
          <Button title="Done" variant="ghost" onPress={() => setCreated(null)} />
        </Card>
      ) : null}

      <Section title="Your tokens">
        {tokens.isPending ? <Loading /> : null}
        <ErrorText error={tokens.error ?? revoke.error} />
        {tokens.data && tokens.data.length === 0 ? <Empty title="No assistants yet" hint="Create a token below to connect one." /> : null}
        {tokens.data && tokens.data.length > 0 ? (
          <Group>
            {tokens.data.map((tk) => {
              const ended = tk.revokedAt ? `Revoked ${formatDate(tk.revokedAt)}` : new Date(tk.expiresAt) < new Date() ? 'Expired' : null;
              return (
                <Row
                  key={tk.id}
                  title={tk.name}
                  subtitle={[
                    tk.vaultIds.map(vaultName).join(', '),
                    tk.scopes.filter((s) => !BASE.includes(s)).map((s) => LABEL[s]).join(', ') || 'read only',
                    ended ?? (tk.lastUsedAt ? `Last used ${formatDate(tk.lastUsedAt)}` : 'Not used yet'),
                    ended ? null : `Expires ${formatDate(tk.expiresAt)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  trailing={
                    ended ? undefined : (
                      <Button
                        title="Revoke"
                        variant="ghost"
                        onPress={() =>
                          confirm('Revoke this token?', 'The assistant loses access straight away.', 'Revoke', () => revoke.mutate(tk.id))
                        }
                      />
                    )
                  }
                />
              );
            })}
          </Group>
        ) : null}
      </Section>

      <Section title="Connect an assistant">
        <Field label="Name" value={name} onChangeText={setName} maxLength={100} />
        <Body muted style={{ fontSize: 13 }}>Vaults it may read</Body>
        {eligible.length === 0 ? (
          <Body muted style={{ fontSize: 13 }}>You have no vaults that can be shared with an assistant.</Body>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {eligible.map((v) => (
              <Chip key={v.id} label={v.name} active={chosenVaults.includes(v.id)} onPress={() => setChosenVaults((c) => toggle(c, v.id))} />
            ))}
          </View>
        )}
        <Group>
          {OPTIONS.map((o) => (
            <Row
              key={o.scope}
              title={o.title}
              subtitle={o.hint}
              trailing={
                <Switch
                  value={extra.includes(o.scope)}
                  onValueChange={() => setExtra((e) => toggle(e, o.scope))}
                  trackColor={{ true: t.accent }}
                  accessibilityLabel={o.title}
                />
              }
            />
          ))}
        </Group>
        <Body muted style={{ fontSize: 13 }}>Expires after</Body>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {[30, 90, 365].map((d) => (
            <Chip key={d} label={d === 365 ? '1 year' : `${d} days`} active={days === d} onPress={() => setDays(d)} />
          ))}
        </View>
        <Field label="Your password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
        <MfaCodeField value={mfaCode} onChangeText={setMfaCode} />
        <ErrorText error={create.error} />
        <Button
          title="Create token"
          onPress={() => create.mutate()}
          loading={create.isPending}
          disabled={!name.trim() || chosenVaults.length === 0 || !password}
        />
      </Section>
    </Screen>
  );
}

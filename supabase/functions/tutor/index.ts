// WBAK Tutor: answers a signed-in member's question from the handbook.
// Holds the Claude API key, so the browser never sees it.
import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

const DAILY_LIMIT = 200;
const MAX_TURNS = 24;
const MAX_CHARS = 20_000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const fail = (status: number, error: string) => Response.json({ error }, { status, headers: cors });

function adminKey() {
  const named = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (named) {
    const key = JSON.parse(named).default;
    if (key) return key;
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}

function readMessages(input: unknown): Anthropic.Beta.BetaMessageParam[] | null {
  if (!Array.isArray(input)) return null;
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of input.slice(-MAX_TURNS)) {
    if ((m?.role !== 'user' && m?.role !== 'assistant') || typeof m.content !== 'string' || !m.content.trim()) return null;
    if (m.content.length > MAX_CHARS) return null;
    // The API needs the first turn to be the trainee's.
    if (messages.length || m.role === 'user') messages.push({ role: m.role, content: m.content });
  }
  return messages.at(-1)?.role === 'user' ? messages : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return fail(405, 'method');

  const db = createClient(Deno.env.get('SUPABASE_URL')!, adminKey(), { auth: { persistSession: false } });

  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return fail(401, 'signed_out');
  const { data: { user } } = await db.auth.getUser(token);
  if (!user?.email) return fail(401, 'signed_out');

  const member = await db.from('tutor_members').select('email').eq('email', user.email.toLowerCase()).maybeSingle();
  if (member.error) return fail(500, 'server');
  if (!member.data) return fail(403, 'not_member');

  const messages = readMessages((await req.json().catch(() => null))?.messages);
  if (!messages) return fail(400, 'bad_request');

  const content = await db.from('tutor_content').select('key, body').in('key', ['instructions', 'handbook']);
  const text = Object.fromEntries((content.data ?? []).map((r) => [r.key, r.body]));
  if (!text.instructions || !text.handbook || !Deno.env.get('ANTHROPIC_API_KEY')) return fail(503, 'not_set_up');

  const count = await db.rpc('tutor_count_question', { p_user: user.id });
  if (count.error) return fail(500, 'server');
  if (count.data > DAILY_LIMIT) return fail(429, 'daily_limit');

  const claude = new Anthropic();
  const stream = claude.beta.messages.stream({
    model: 'claude-opus-5-6',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium' },
    system: [{
      type: 'text',
      text: `${text.instructions}\n\n=== WBAK HANDBOOK START ===\n${text.handbook}\n=== WBAK HANDBOOK END ===`,
      cache_control: { type: 'ephemeral', ttl: '1h' }
    }],
    messages
  });

  // One JSON object per line: {t: text}, then {done: true} or {error: code}.
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const line = (value: unknown) => controller.enqueue(encoder.encode(JSON.stringify(value) + '\n'));
      try {
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') line({ t: event.delta.text });
        }
        const { stop_reason } = await stream.finalMessage();
        line(stop_reason === 'refusal' ? { error: 'refused' } : { done: true });
      } catch (e) {
        console.error('tutor', e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
        try {
          line({ error: e instanceof Anthropic.RateLimitError ? 'busy' : 'server' });
        } catch { /* the reader has gone */ }
      }
      try { controller.close(); } catch { /* already closed */ }
    },
    cancel() {
      stream.abort();
    }
  });
  return new Response(body, { headers: { ...cors, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
});

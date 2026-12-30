import { createClient } from '@supabase/supabase-js';
import ICON from './assets/icon.png';

// The project URL and publishable key are public by design. What protects the
// handbook is the member list and row level security in the database.
const URL_BASE = import.meta.env.VITE_SUPABASE_URL || 'https://olmdtrgrutbnwovfedyr.supabase.co';
const KEY = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_slw1udspdwcLHPUpeLPYUw_ORaGgl0d';

// Separate Supabase project from the Equipment Hub, which shares this origin.
const supabase = createClient(URL_BASE, KEY, { auth: { storageKey: 'wbak-tutor-auth' } });

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g,'$1<i>$2</i>');
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');

function md(src){
  const L = src.split('\n'); let h = ''; let i = 0;
  while(i < L.length){
    const l = L[i];
    if(!l.trim()){i++;continue}
    let m;
    if(m = l.match(/^(#{1,3}) (.*)/)){const n=m[1].length;const id=n===2?' id="'+slug(m[2])+'"':'';h+='<h'+n+id+'>'+inl(m[2])+'</h'+n+'>';i++;continue}
    if(l.startsWith('|')){
      const rows=[];while(i<L.length&&L[i].startsWith('|')){rows.push(L[i]);i++}
      const cells=r=>r.replace(/^\||\|$/g,'').split('|').map(c=>c.trim());
      const head=cells(rows[0]);const body=rows.slice(2).map(cells);
      h+='<div class="scroll"><table class="stack"><thead><tr>'+head.map(c=>'<th>'+inl(c)+'</th>').join('')+'</tr></thead><tbody>'+body.map(r=>'<tr>'+r.map(c=>'<td>'+inl(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
      continue;
    }
    if(/^\s*[-*] /.test(l)){const it=[];while(i<L.length&&/^\s*[-*] /.test(L[i])){it.push(L[i].replace(/^\s*[-*] /,''));i++}h+='<ul>'+it.map(x=>'<li>'+inl(x)+'</li>').join('')+'</ul>';continue}
    if(/^\s*\d+[.)] /.test(l)){const it=[];while(i<L.length&&/^\s*\d+[.)] /.test(L[i])){it.push(L[i].replace(/^\s*\d+[.)] /,''));i++}h+='<ol>'+it.map(x=>'<li>'+inl(x)+'</li>').join('')+'</ol>';continue}
    const p=[];while(i<L.length&&L[i].trim()&&!/^(#{1,3} |\||\s*[-*] |\s*\d+[.)] )/.test(L[i])){p.push(L[i]);i++}
    h+='<p>'+p.map(inl).join('<br>')+'</p>';
  }
  return h;
}

// Column labels for the stacked tables on phones
function labelCells(root) {
  for (const table of root.querySelectorAll('table.stack')) {
    const head = [...table.rows[0].cells].map(c => c.textContent);
    for (const row of table.tBodies[0].rows) [...row.cells].forEach((c, i) => { c.dataset.l = head[i] || ''; });
  }
}

const VIEWS = ['login', 'chat', 'book'];
const show = v => {
  for (const k of VIEWS) $('v-' + k).classList.toggle('hide', k !== v);
  $('tabs').classList.toggle('hide', v === 'login');
  for (const k of ['chat', 'book']) $('t-' + k).setAttribute('aria-selected', k === v);
};
$('t-chat').onclick = () => show('chat');
$('t-book').onclick = () => show('book');

// ---- Sign in ----
let userId = null;

function signedOut(message = '') {
  userId = null;
  if (ac) ac.abort();
  hist = [];
  log.innerHTML = '';
  book.innerHTML = '';
  bookHtml = '';
  $('toc').innerHTML = '';
  $('ideas').innerHTML = '';
  $('topic').innerHTML = '';
  $('find').value = '';
  $('q').value = '';
  $('pass').value = '';
  $('login-error').textContent = message;
  show('login');
}

async function open(session) {
  const { data, error } = await supabase.from('tutor_content').select('key, body');
  if (error) return signedOut('Could not load the tutor. Check your connection and try again.');
  const content = Object.fromEntries(data.map(r => [r.key, r.body]));
  if (!content.handbook) {
    await supabase.auth.signOut({ scope: 'local' });
    return signedOut('This login has no access to WBAK Tutor yet. Ask your manager to add you.');
  }
  userId = session.user.id;
  const ui = JSON.parse(content.ui || '{}');
  renderBook(content.handbook);
  $('topic').innerHTML = (ui.topics || ['Everything']).map(t => '<option>' + esc(t) + '</option>').join('');
  ideas = ui.ideas || [];
  $('ideas').innerHTML = ideas.map((t, i) => '<button type="button" data-i="' + i + '">' + esc(t) + '</button>').join('');
  try { score = JSON.parse(localStorage.getItem(scoreKey())) || { c: 0, q: 0 }; } catch { score = { c: 0, q: 0 }; }
  paintScore();
  greet();
  show('chat');
}

// An invite link (#invite=code) turns the sign-in form into "choose a password".
let invite = new URLSearchParams(location.hash.slice(1)).get('invite');
function paintLogin() {
  $('login-title').textContent = invite ? 'Set up your login' : 'Sign in';
  $('enter').textContent = invite ? 'Create login' : 'Sign in';
  $('pass-label').textContent = invite ? 'Choose a password (8 characters or more)' : 'Password';
  $('pass').autocomplete = invite ? 'new-password' : 'current-password';
  $('login-note').textContent = invite ? "Next time, just sign in with this email and password." : 'No login, or forgotten your password? Ask your manager.';
}
const JOIN_ERRORS = {
  bad_invite: 'This invite link has been used or has expired. If you already set up your login, sign in below. If not, ask your manager for a new link.',
  email_exists: 'That email already has a login. Sign in below.',
  weak_password: 'Choose a password that is harder to guess, with 8 characters or more.',
  bad_request: 'Check the email address and try again.'
};
async function join(email, password) {
  const r = await fetch(URL_BASE + '/functions/v1/tutor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY },
    body: JSON.stringify({ join: { code: invite, email, password } })
  }).catch(() => null);
  if (r?.ok) return null;
  return (await r?.json().catch(() => null))?.error || 'server';
}
function leaveInvite() {
  invite = null;
  history.replaceState(null, '', location.pathname);
  paintLogin();
}

$('login').addEventListener('submit', async e => {
  e.preventDefault();
  $('login-error').textContent = '';
  $('enter').disabled = true;
  const email = $('email').value.trim().toLowerCase();
  const password = $('pass').value;
  try {
    if (invite) {
      const problem = await join(email, password);
      if (problem === 'bad_invite' || problem === 'email_exists' || !problem) leaveInvite();
      if (problem) {
        $('login-error').textContent = JOIN_ERRORS[problem] || 'Could not set up your login. Try again in a minute.';
        return;
      }
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      $('login-error').textContent = error.code === 'invalid_credentials' ? 'Wrong email or password.' : 'Could not sign in. Try again in a minute.';
    } else {
      await open(data.session);
    }
  } finally {
    $('enter').disabled = false;
  }
});
$('out').onclick = async () => {
  await supabase.auth.signOut({ scope: 'local' });
  signedOut();
};

// ---- Handbook ----
const book = $('book');
let bookHtml = '';
function renderBook(source) {
  book.innerHTML = md(source);
  labelCells(book);
  bookHtml = book.innerHTML;
  $('toc').innerHTML = [...book.querySelectorAll('h2')].map(h => '<a href="#' + h.id + '">' + esc(h.textContent.replace(/^\d+\.\s*/, '')) + '</a>').join('');
}
$('toc').addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  document.getElementById(a.getAttribute('href').slice(1))?.scrollIntoView({ behavior: 'smooth' });
});
let findTimer;
$('find').addEventListener('input', e => {
  clearTimeout(findTimer);
  findTimer = setTimeout(() => {
    const q = e.target.value.trim();
    book.innerHTML = bookHtml;
    if (q.length < 2) return;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const walker = document.createTreeWalker(book, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      const parts = document.createDocumentFragment();
      let last = 0;
      for (const m of n.nodeValue.matchAll(re)) {
        const mark = document.createElement('mark');
        mark.textContent = m[0];
        parts.append(n.nodeValue.slice(last, m.index), mark);
        last = m.index + m[0].length;
      }
      if (last) { parts.append(n.nodeValue.slice(last)); n.replaceWith(parts); }
    }
    book.querySelector('mark')?.scrollIntoView({ block: 'center' });
  }, 250);
});

// ---- Tutor ----
const log = $('log');
let hist = [];
let busy = false;
let ac = null;
let ideas = [];
let score = { c: 0, q: 0 };
const scoreKey = () => 'wbak-score:' + userId;
const paintScore = () => {
  $('sc').textContent = score.c;
  $('sq').textContent = score.q;
  try { localStorage.setItem(scoreKey(), JSON.stringify(score)); } catch { /* storage off: score lasts for this visit */ }
};

function bubble(role, text, tag) {
  const d = document.createElement('div');
  d.className = 'msg ' + role;
  if (role === 'a') { const i = new Image(); i.src = ICON; i.alt = ''; i.className = 'av'; d.append(i); }
  if (tag) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = tag; d.append(t); }
  const b = document.createElement('div');
  if (role === 'a') b.innerHTML = md(text); else b.textContent = text;
  d.append(b);
  log.append(d);
  log.scrollTop = log.scrollHeight;
  return b;
}
function greet() {
  log.innerHTML = '';
  bubble('a', "Hi, I'm WBAK Tutor. Ask me anything in the handbook. Or pick a quiz topic and press **Quiz me** to practise.");
}

const ERRORS = {
  daily_limit: "You've hit today's question limit. It resets at midnight. The Handbook tab still works.",
  busy: 'The tutor is busy. Wait a minute and try again.',
  not_member: 'This login has no access to WBAK Tutor. Ask your manager to add you.',
  not_set_up: "The tutor isn't set up yet. The Handbook tab still works.",
  refused: "The tutor couldn't answer that one. Try wording it differently."
};

async function ask(messages, signal, onText) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw Object.assign(new Error(), { code: 'signed_out' });
  const r = await fetch(URL_BASE + '/functions/v1/tutor', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + session.access_token },
    body: JSON.stringify({ messages })
  });
  if (!r.ok) throw Object.assign(new Error(), { code: r.status === 401 ? 'signed_out' : (await r.json().catch(() => ({}))).error });
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const l of lines) {
      const m = JSON.parse(l);
      if (m.error) throw Object.assign(new Error(), { code: m.error });
      if (m.done) return text;
      text += m.t;
      onText(text);
    }
  }
  throw new Error('The answer was cut off');
}

async function send(text, tag, shown) {
  if (busy || !text.trim()) return;
  busy = true;
  $('send').disabled = $('quiz').disabled = true;
  const last = hist.at(-1);
  const wasQuizAnswer = last?.quiz && !text.startsWith('[QUIZ]');
  bubble('u', shown || text, tag);
  hist.push({ role: 'user', content: text });
  const thread = hist;
  const out = bubble('a', 'Thinking…');
  const mine = ac = new AbortController();
  try {
    const answer = await ask(hist.slice(-24).map(({ role, content }) => ({ role, content })), mine.signal, t => {
      out.innerHTML = md(t);
      log.scrollTop = log.scrollHeight;
    });
    thread.push({ role: 'assistant', content: answer, quiz: text.startsWith('[QUIZ]') });
    if (wasQuizAnswer && thread === hist) {
      const f = answer.trim().toLowerCase();
      const mark = f.startsWith('correct') ? 1 : f.startsWith('partly') ? 0.5 : f.startsWith('incorrect') ? 0 : null;
      if (mark !== null) { score.c += mark; score.q++; paintScore(); }
    }
  } catch (e) {
    if (thread === hist) thread.pop();
    if (e.code === 'signed_out') signedOut('Your session ended. Sign in again.');
    else if (!mine.signal.aborted) {
      out.parentElement.classList.add('err');
      out.textContent = ERRORS[e.code] || 'Something went wrong. Try again.';
    }
  }
  if (ac !== mine) return;
  busy = false;
  $('send').disabled = $('quiz').disabled = false;
  if (userId) $('q').focus({ preventScroll: true });
}

$('ideas').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) send(ideas[b.dataset.i]);
});
$('ask').addEventListener('submit', e => {
  e.preventDefault();
  if (busy) return;
  const v = $('q').value;
  $('q').value = '';
  send(v);
});
$('q').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('ask').requestSubmit(); }
});
$('quiz').addEventListener('click', () => {
  const t = $('topic').value;
  send('[QUIZ] Topic: ' + t + '. Ask me one question.', 'Quiz', 'Quiz me on: ' + t);
});
$('reset').addEventListener('click', () => {
  if (ac) ac.abort();
  hist = [];
  score = { c: 0, q: 0 };
  paintScore();
  greet();
});

paintLogin();
supabase.auth.getSession().then(({ data: { session } }) => session ? open(session) : show('login'));

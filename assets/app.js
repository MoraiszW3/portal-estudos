(() => {
const $ = s => document.querySelector(s);
const el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };
const NO_CACHE = { cache: 'no-store' };

const API = (window.SAP_API || '').replace(/\/$/, '');
const q = p => (API + p);

let INDICE = [], DISC = null, DADOS = null, CARREGADOS = [], hls = null, indiceAtual = -1;
const CACHE = new Map();
const FEITOS = new Set(JSON.parse(localStorage.getItem('feitos') || '[]'));
const marcar = t => { FEITOS.add(t); localStorage.setItem('feitos', JSON.stringify([...FEITOS])); };
const MUDO = new URLSearchParams(location.search).has('mudo');

/* ------------------------------------------------------------------ lateral */

function pintarDisciplinas(lista) {
  const nav = $('#disciplinas');
  nav.innerHTML = '';
  if (!lista.length) { nav.innerHTML = '<div class="meta" style="padding:10px">nada encontrado</div>'; return; }
  lista.forEach(d => {
    const b = el('button');
    b.innerHTML = `<span>${d.nome}</span><span class="n">${d.total || ''}</span>`;
    if (DISC && d.token === DISC.token) b.classList.add('ativo');
    b.onclick = () => {
      if (location.hash !== '#d=' + d.token) location.hash = 'd=' + d.token;
      else abrir(d.token);
      $('#lateral').classList.remove('aberto');
    };
    nav.appendChild(b);
  });
  const c = $('#contador');
  if (c) c.textContent = lista.length + ' disciplinas';
}

/* ------------------------------------------------------------------ render */

function linha(it) {
  const rotulo = it.k === 'D' ? 'PDF' : it.k === 'V' ? '\u25B6' : '\u00B7';
  const a = el('a', 'item');
  a.dataset.busca = (it.t || '').toLowerCase();
  a.innerHTML = `
    <div class="tipo ${it.k === 'D' ? 'pdf' : ''}">${rotulo}</div>
    <div class="txt"><b>${it.t}</b><span>${it.dur || (it.k === 'D' ? 'material' : 'v\u00EDdeo')}</span></div>
    ${FEITOS.has(it.tok) ? '<div class="visto">\u2713</div>' : ''}`;
  a.onclick = e => {
    e.preventDefault();
    if (it.k === 'V') tocar(it, a);
    else if (it.k === 'D') abrirPdf(it, a);
  };
  return a;
}

function renderNo(no, box, nivel) {
  if (!no) return;
  const itens = no.itens || [];
  const filhos = no.filhos || [];

  if (no.nome) {
    const h = el('div', 'secao' + (nivel ? ' secao-' + Math.min(nivel, 3) : ''));
    h.innerHTML = `<span>${no.nome}</span><span class="n">${no.total || itens.length || ''}</span>`;
    if (nivel <= 1) h.id = 't-' + (no.nome || '').replace(/\W+/g, '-').toLowerCase();
    box.appendChild(h);
  }

  const alvo = el('div', nivel ? 'bloco' : '');
  itens.forEach(it => {
    alvo.appendChild(linha(it));
    if (it.k === 'V') CARREGADOS.push(it);
  });
  box.appendChild(alvo);

  filhos.forEach(f => renderNo(f, nivel >= 2 ? box : alvo, nivel + 1));
}

/* -------------------------------------------------------------- disciplina */

async function abrir(token) {
  DISC = INDICE.find(d => d.token === token) || null;
  if (!DISC) {
    // token de sessao antiga: redireciona pra primeira disciplina com conteudo
    const alt = INDICE.find(d => d.total >= 20) || INDICE.find(d => d.total > 0);
    if (alt && token !== alt.token) { location.hash = 'd=' + alt.token; return; }
    return;
  }
  pararPlayer();
  pintarDisciplinas(INDICE);
  $('#vazio').hidden = true;
  $('#cabecalho').hidden = false;
  $('#discNome').textContent = DISC.nome;
  const box = $('#itens');
  box.innerHTML = '<p class="meta">carregando...</p>';
  CARREGADOS = [];

  let dados = CACHE.get(token);
  if (!dados) {
    try {
      const r = await fetch(`dados/${token}.json`, NO_CACHE);
      if (!r.ok) throw new Error('arquivo ausente');
      dados = await r.json();
      CACHE.set(token, dados);
    } catch (e) {
      box.innerHTML = `<p class="meta">catálogo desta disciplina ainda não foi gerado (${e.message}).</p>`;
      return;
    }
  }
  DADOS = dados;
  box.innerHTML = '';
  (dados.topicos || []).forEach(t => renderNo(t, box, 0));

  const videos = CARREGADOS.length;
  const pdfs = box.querySelectorAll('.tipo.pdf').length;
  const total = videos + pdfs;

  if (!total) {
    box.innerHTML = `
      <div class="aviso">
        <h3>Sem aulas nesta disciplina</h3>
        <p>Esta é uma disciplina de <b>banco de questões</b>: não tem vídeo nem PDF,
           só simulados. No portal original ela fica na aba <b>Simulados</b>.</p>
        <p class="meta">Escolha outra disciplina na lista à esquerda.</p>
      </div>`;
    $('#discMeta').textContent = '0 aulas · 0 materiais';
    return;
  }

  $('#discMeta').textContent =
    `${videos} ${videos === 1 ? 'aula' : 'aulas'} · ${pdfs} ${pdfs === 1 ? 'material' : 'materiais'}` +
    (dados.total ? ` · ${dados.total} itens` : '');
  document.querySelector('#palco').scrollTop = 0;
}

/* ------------------------------------------------------------------- midia */

function pararPlayer() {
  const v = $('#video'), wrap = $('#playerWrap');
  if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
  if (v) {
    v.pause();
    v.removeAttribute('src');
    try { v.load(); } catch (e) {}
  }
  if (wrap) wrap.hidden = true;
  const t = $('#aulaTitulo'); if (t) t.textContent = '';
  const m = $('#aulaMeta'); if (m) m.textContent = '';
  const sel = $('#qualidade'); if (sel) sel.innerHTML = '<option value="-1">Auto</option>';
  indiceAtual = -1;
}

async function tocar(it, alvoEl) {
  const v = $('#video'), wrap = $('#playerWrap');
  if (!DISC) return;
  v.muted = MUDO;
  wrap.hidden = false;
  $('#aulaTitulo').textContent = it.t;
  $('#aulaMeta').textContent = 'resolvendo...';
  marcar(it.tok);

  let url = it._u || it.u;
  if (!url) {
    try {
      const r = await fetch(q(`/api/video?c=${DISC.token}&t=${it.tok}&s=${encodeURIComponent(DISC.slug)}`), NO_CACHE);
      const j = await r.json();
      if (!j.url) throw new Error(j.error || 'sem fonte');
      url = it._u = j.url;
    } catch (e) {
      $('#aulaMeta').textContent = 'não foi possível carregar (' + e.message + ')';
      checarStatus();
      return;
    }
  }
  $('#aulaMeta').textContent = it.dur || '';
  const st = $('#status');
  if (st) { st.textContent = 'conectado'; st.className = 'status ok'; }

  if (hls) { hls.destroy(); hls = null; }
  if (window.Hls && window.Hls.isSupported()) {
    hls = new Hls({ maxBufferLength: 40 });
    hls.loadSource(url);
    hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const sel = $('#qualidade');
      sel.innerHTML = '<option value="-1">Auto</option>' +
        (hls.levels || []).map((l, i) => `<option value="${i}">${l.height}p</option>`).join('');
      const alvo = Math.min(3, (hls.levels || []).length - 1);
      sel.value = String(alvo); hls.currentLevel = alvo;
    });
  } else { v.src = url; }
  v.play().catch(() => {});
  indiceAtual = CARREGADOS.indexOf(it);
  history.replaceState(null, '', `#d=${DISC.token}&a=${it.tok}`);
}

async function abrirPdf(it) {
  if (!DISC) return;
  marcar(it.tok);
  const alvo = it.p ? it.p : q(`/api/pdf?c=${DISC.token}&t=${it.tok}&s=${encodeURIComponent(DISC.slug)}`);
  if (it.p) { window.open(alvo, '_blank', 'noopener'); return; }

  // busca antes de abrir: assim erro de sessao vira aviso, nao JSON na cara
  const janela = window.open('', '_blank');
  try {
    const r = await fetch(alvo, NO_CACHE);
    const tipo = r.headers.get('content-type') || '';
    if (!r.ok || !tipo.includes('pdf')) {
      let msg = 'não foi possível abrir o material';
      try { const j = await r.json(); if (j && j.error) msg = j.error; } catch (e) {}
      if (janela) janela.close();
      avisar(msg);
      checarStatus();
      return;
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    if (janela) janela.location = url;
    else window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) {
    if (janela) janela.close();
    avisar('falhou: ' + e.message);
  }
}

function avisar(msg) {
  const box = $('#itens');
  const antigo = document.querySelector('.toast');
  if (antigo) antigo.remove();
  const t = el('div', 'toast');
  t.textContent = msg;
  box.parentElement.appendChild(t);
  setTimeout(() => t.remove(), 6000);
}

function passo(d) {
  if (!CARREGADOS.length) return;
  indiceAtual = Math.min(CARREGADOS.length - 1, Math.max(0, (indiceAtual < 0 ? 0 : indiceAtual) + d));
  tocar(CARREGADOS[indiceAtual]);
}

/* ------------------------------------------------------------------- busca */

function filtrar(txt) {
  const n = txt.trim().toLowerCase();
  pintarDisciplinas(n ? INDICE.filter(d => d.nome.toLowerCase().includes(n)) : INDICE);
  if (!DADOS) return;
  document.querySelectorAll('#itens .item').forEach(a => {
    a.style.display = !n || (a.dataset.busca || '').includes(n) ? '' : 'none';
  });
  document.querySelectorAll('#itens .secao, #itens .bloco').forEach(b => { b.style.display = ''; });
}

$('#busca').addEventListener('input', e => filtrar(e.target.value));
$('#btnAnterior').onclick = () => passo(-1);
$('#btnProximo').onclick = () => passo(1);
$('#btnFechar').onclick = () => pararPlayer();
$('#btnMenu').onclick = () => $('#lateral').classList.toggle('aberto');
$('#qualidade').onchange = e => { if (hls) hls.currentLevel = parseInt(e.target.value, 10); };

document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowRight' || e.key === 'j') passo(1);
  if (e.key === 'ArrowLeft' || e.key === 'k') passo(-1);
  if (e.key === 'Escape') pararPlayer();
});

/* ------------------------------------------------------------------ status */

async function checarStatus() {
  const s = $('#status');
  try {
    const j = await fetch(q('/api/ping'), NO_CACHE).then(r => r.json());
    if (!j.logado) { s.textContent = 'sessão do portal expirada — aulas não carregam'; s.className = 'status ruim'; }
    else { s.textContent = 'conectado'; s.className = 'status ok'; }
  } catch { s.textContent = 'sem worker'; s.className = 'status ruim'; }
}

/* -------------------------------------------------------------------- boot */

function hashToken() {
  const m = /d=([0-9a-f]{32})/.exec(decodeURIComponent(location.hash.slice(1)));
  return m ? m[1] : null;
}

async function boot() {
  try {
    INDICE = await fetch('dados/index.json', NO_CACHE).then(r => r.json());
    if (!Array.isArray(INDICE)) throw new Error('index inválido');
  } catch (e) {
    $('#disciplinas').innerHTML = `<div class="meta" style="padding:10px">
      Catálogo não encontrado. Rode <code>python gerar_catalogo.py</code>.</div>`;
    return;
  }
  pintarDisciplinas(INDICE);
  checarStatus();

  const d = hashToken();
  if (d) {
    await abrir(d);
    const a = /a=([0-9a-f]+)/.exec(decodeURIComponent(location.hash.slice(1)));
    if (a) { const it = CARREGADOS.find(i => i.tok === a[1]); if (it) tocar(it); }
  } else if (INDICE[0]) {
    const primeira = INDICE.find(d => d.total > 0) || INDICE[0];
    location.hash = 'd=' + primeira.token;
  }
}

window.addEventListener('hashchange', () => {
  const d = hashToken();
  if (d && (!DISC || d !== DISC.token)) abrir(d);
});

boot();
})();

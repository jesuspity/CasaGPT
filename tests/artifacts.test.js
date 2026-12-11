import test from 'node:test';
import assert from 'node:assert/strict';
import { scanArtifacts, parseArtifactSource, extractArtifacts, userEditNotes, sanitizeEdits, artifactFilename } from '../src/artifacts.js';
import { extractCodeBlocks } from '../src/codefiles.js';

const block = (header, body, fence = '```') => `${fence}artefato\n${header}\n---\n${body}\n${fence}`;
const ai = (id, text) => ({ id, role: 'assistant', text, createdAt: 1 });

test('lê tipo, id, título e conteúdo', () => {
  const [a] = scanArtifacts(`Segue:\n\n${block('tipo: html\nid: calc\ntitulo: Calculadora', '<!doctype html><p>oi</p>')}\n\nPronto.`);
  assert.equal(a.type, 'html'); assert.equal(a.id, 'calc'); assert.equal(a.title, 'Calculadora');
  assert.equal(a.content, '<!doctype html><p>oi</p>'); assert.ok(a.closed);
});

test('cerca longa aceita ``` dentro do conteúdo', () => {
  const body = '# Título\n\n```js\nconst a = 1;\n```\n\nfim';
  const [a] = scanArtifacts(block('tipo: documento\ntitulo: Nota', body, '~~~~'));
  assert.equal(a.content, body);
});

test('apelidos de tipo, id gerado do título e tipo adivinhado', () => {
  assert.equal(parseArtifactSource('tipo: página\ntitulo: Meu Site Legal\n---\n<p>x</p>').type, 'html');
  assert.equal(parseArtifactSource('tipo: página\ntitulo: Meu Site Legal\n---\n<p>x</p>').id, 'meu-site-legal');
  assert.equal(parseArtifactSource('<svg viewBox="0 0 1 1"></svg>').type, 'svg');
  assert.equal(parseArtifactSource('texto solto').type, 'documento');
});

test('bloco ainda chegando (sem fechar) é reconhecido', () => {
  const items = scanArtifacts('```artefato\ntipo: html\nid: x\ntitulo: T\n---\n<p>par');
  assert.equal(items.length, 1); assert.equal(items[0].closed, false); assert.equal(items[0].content, '<p>par');
  const early = scanArtifacts('```artefato\ntipo: ht');
  assert.equal(early[0].content, '');
});

test('versões da IA na ordem e edições do usuário entre elas', () => {
  const messages = [
    { id: 'u1', role: 'user', text: 'faça' },
    ai('m1', block('tipo: html\nid: p\ntitulo: P', 'v1')),
    ai('m2', block('tipo: html\nid: p\ntitulo: P', 'v2')),
    ai('m3', block('tipo: documento\nid: d\ntitulo: D', 'doc'))
  ];
  const edits = { p: [{ content: 'v1-editada', at: 5, base: 1 }] };
  const list = extractArtifacts(messages, edits);
  assert.deepEqual(list.map(a => a.id), ['p', 'd']);
  assert.deepEqual(list[0].versions.map(v => [v.content, v.by]), [['v1', 'ia'], ['v1-editada', 'usuario'], ['v2', 'ia']]);
  assert.equal(list[0].aiCount, 2);
});

test('aviso ao modelo só quando a última versão é do usuário', () => {
  const messages = [ai('m1', block('tipo: html\nid: p\ntitulo: P', 'v1'))];
  assert.equal(userEditNotes(messages, {}), '');
  const note = userEditNotes(messages, { p: [{ content: 'MINHA-EDICAO', at: 1, base: 1 }] });
  assert.match(note, /MINHA-EDICAO/); assert.match(note, /id: p/);
  const later = [...messages, ai('m2', block('tipo: html\nid: p\ntitulo: P', 'v2'))];
  assert.equal(userEditNotes(later, { p: [{ content: 'x', at: 1, base: 1 }] }), '');
});

test('edições recebidas do navegador são limpas', () => {
  const clean = sanitizeEdits({ 'Meu Id!': [{ content: 'a', base: '2.7' }, { content: '   ' }], '': [{ content: 'x' }] });
  assert.deepEqual(Object.keys(clean), ['meu-id']);
  assert.equal(clean['meu-id'].length, 1); assert.equal(clean['meu-id'][0].base, 2);
});

test('nome do arquivo baixado e inclusão no .zip de códigos', () => {
  assert.equal(artifactFilename({ type: 'html', title: 'Minha Página', id: 'x' }, '<p>'), 'minha-pagina.html');
  assert.equal(artifactFilename({ type: 'codigo', lang: 'python', title: 'Soma', id: 's' }, 'x'), 'soma.py');
  const blocks = extractCodeBlocks(block('tipo: html\ntitulo: Minha Página', '<p>oi</p>'));
  assert.equal(blocks[0].filename, 'minha-pagina.html'); assert.equal(blocks[0].code, '<p>oi</p>');
});

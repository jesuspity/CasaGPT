import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempEnv } from './helpers.js';

const dir = tempEnv('storage');
const data = process.env.CASA_DATA_DIR;
// Conversas no formato antigo (um .json por conversa), antes do banco existir.
fs.mkdirSync(path.join(data, 'chats'), { recursive: true });
const old = (id, owner, title, text) => fs.writeFileSync(path.join(data, 'chats', `${id}.json`), JSON.stringify({
  id, owner, title, createdAt: 1000, updatedAt: 2000, model: 'x::y', pinned: false,
  messages: [{ id: 'm1', role: 'user', text }, { id: 'm2', role: 'assistant', text: 'resposta' }]
}));
old('cold0001', 'ana', 'Receita de bolo', 'quero uma receita com 100% de chocolate');
old('cold0002', 'bia', 'Segredo da Bia', 'texto privado');
old('cold0003', '', 'Sem dono', 'conversa antiga sem dono');
fs.writeFileSync(path.join(data, 'chats', 'quebrado.json'), '{ isso nao e json');

const s = await import('../server/lib/storage.js');
const ana = { username: 'ana', admin: false };
const admin = { username: 'root', admin: true };

test('conversas antigas são importadas e a pasta original vira backup (com problema: não renomeia)', () => {
  assert.equal(s.getChat('cold0001').messages.length, 2);
  // Um arquivo quebrado impede a troca de nome da pasta: nada se perde.
  assert.ok(fs.existsSync(path.join(data, 'chats')));
});

test('cada usuário só vê as próprias conversas; admin vê as suas e as sem dono', () => {
  assert.deepEqual(s.listChats(ana).map(c => c.id), ['cold0001']);
  assert.deepEqual(s.listChats(admin).map(c => c.id), ['cold0003']);
});

test('busca no conteúdo, com trecho, e sem tratar % e _ como curingas', () => {
  const found = s.listChats(ana, { q: '100%' });
  assert.equal(found.length, 1);
  assert.match(found[0].snippet, /100% de chocolate/);
  assert.equal(s.listChats(ana, { q: 'bolo' })[0].snippet, '');
  assert.equal(s.listChats(ana, { q: '%' }).length, 1);
  assert.equal(s.listChats(ana, { q: 'zzz_' }).length, 0);
});

test('arquivar, etiquetas e projeto filtram a lista e não mudam a ordem por data', () => {
  const chat = s.getChat('cold0001');
  Object.assign(chat, { archived: true, tags: ['receitas', 'casa'], projectId: 'pj0001' });
  s.saveChat(chat, { touch: false });
  assert.equal(s.getChat('cold0001').updatedAt, 2000);
  assert.equal(s.listChats(ana).length, 0);
  const archived = s.listChats(ana, { archived: true });
  assert.equal(archived.length, 1);
  assert.deepEqual(archived[0].tags, ['receitas', 'casa']);
  assert.equal(s.listChats(ana, { archived: true, projectId: 'pj0001' }).length, 1);
  assert.equal(s.listChats(ana, { archived: true, tag: 'casa' }).length, 1);
  assert.equal(s.listChats(ana, { archived: true, tag: 'outra' }).length, 0);
  assert.deepEqual(s.listTags(ana).map(t => t.name), ['casa', 'receitas']);
});

test('criar, salvar mensagens e excluir', () => {
  const chat = s.createChat('Teste', 'ana');
  chat.messages.push({ id: 'm1', role: 'user', text: 'olá mundo' });
  s.saveChat(chat);
  assert.equal(s.listChats(ana, { q: 'mundo' }).length, 1);
  s.deleteChat(chat.id);
  assert.equal(s.getChat(chat.id), null);
});

test('ids inválidos são rejeitados', () => {
  assert.equal(s.getChat('../etc/passwd'), null);
  assert.equal(s.deleteChat('a/b'), false);
});

test('backup diário do banco é criado', () => {
  const backups = fs.readdirSync(path.join(data, 'backups'));
  assert.ok(backups.some(n => /^casagpt-\d{4}-\d{2}-\d{2}\.db$/.test(n)));
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

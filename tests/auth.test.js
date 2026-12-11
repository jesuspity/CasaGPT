import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempEnv } from './helpers.js';

const dir = tempEnv('auth');
fs.writeFileSync(process.env.CASA_USERS_FILE, JSON.stringify({
  _instrucoes: 'não apagar',
  usuarios: [
    { usuario: 'admin', senha: 'Admin#2026', nome: 'Admin', admin: true, agente: true },
    { usuario: 'ana', senha: 'senha-da-ana', nome: 'Ana' }
  ]
}));
const auth = await import('../server/lib/auth.js');
const { verifyPassword, hashPassword, isHashed } = await import('../server/lib/passwords.js');

test('senhas em texto do users.json viram hash e o resto do arquivo é preservado', () => {
  auth.loadUsers();
  const file = JSON.parse(fs.readFileSync(process.env.CASA_USERS_FILE, 'utf8'));
  assert.equal(file._instrucoes, 'não apagar');
  assert.ok(file.usuarios.every(u => isHashed(u.senha)));
  assert.ok(!fs.readFileSync(process.env.CASA_USERS_FILE, 'utf8').includes('senha-da-ana'));
});

test('login com a senha certa funciona e com a errada falha', () => {
  const ok = auth.login('ANA', 'senha-da-ana', '1.1.1.1');
  assert.equal(ok.user.username, 'ana');
  assert.equal(auth.authenticate(ok.token).username, 'ana');
  assert.throws(() => auth.login('ana', 'errada', '1.1.1.2'), /incorretos/);
  assert.throws(() => auth.login('naoexiste', 'x', '1.1.1.3'), /incorretos/);
});

test('hash é diferente a cada vez (sal) mas confere', () => {
  const a = hashPassword('abc123');
  const b = hashPassword('abc123');
  assert.notEqual(a, b);
  assert.ok(verifyPassword('abc123', a) && verifyPassword('abc123', b));
  assert.ok(!verifyPassword('abc124', a));
});

test('bloqueia depois de 5 tentativas erradas seguidas', () => {
  for (let i = 0; i < 5; i++) assert.throws(() => auth.login('ana', 'x', '9.9.9.9'), /incorretos/);
  assert.throws(() => auth.login('ana', 'senha-da-ana', '9.9.9.9'), /Aguarde/);
});

test('criar, editar e excluir usuários', () => {
  assert.throws(() => auth.createUser({ username: 'Joao Silva', password: '123456' }), /Usuário:/);
  assert.throws(() => auth.createUser({ username: 'joao', password: '123' }), /6 caracteres/);
  auth.createUser({ username: 'joao', name: 'João', password: 'joao-1234' });
  assert.throws(() => auth.createUser({ username: 'joao', password: 'outra-senha' }), /Já existe/);
  assert.equal(auth.login('joao', 'joao-1234', '2.2.2.2').user.name, 'João');
  auth.updateUser('joao', { agent: true, name: 'João S.' });
  assert.equal(auth.loadUsers().find(u => u.username === 'joao').agent, true);
  auth.deleteUser('joao', { actor: 'admin' });
  assert.equal(auth.loadUsers().some(u => u.username === 'joao'), false);
});

test('não permite remover o último administrador nem a si mesmo', () => {
  assert.throws(() => auth.deleteUser('admin', { actor: 'admin' }), /próprio/);
  assert.throws(() => auth.updateUser('admin', { admin: false }, { actor: 'ana' }), /pelo menos um administrador/);
});

test('trocar a senha encerra a sessão antiga e exige a senha atual', () => {
  const s = auth.login('ana', 'senha-da-ana', '3.3.3.3');
  assert.throws(() => auth.changeOwnPassword('ana', 'errada', 'nova-senha1'), /não confere/);
  auth.changeOwnPassword('ana', 'senha-da-ana', 'nova-senha1');
  assert.equal(auth.authenticate(s.token), null);
  assert.equal(auth.login('ana', 'nova-senha1', '3.3.3.4').user.username, 'ana');
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

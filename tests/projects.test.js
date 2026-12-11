import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempEnv } from './helpers.js';

const dir = tempEnv('projects');
const s = await import('../server/lib/storage.js');
const p = await import('../server/lib/projects.js');

test('projeto: criar, editar, limites e isolamento entre usuários', () => {
  const project = p.createProject('ana', { name: '  Obra  ', instructions: 'Cite a norma.', color: 'blue' });
  assert.equal(project.name, 'Obra');
  assert.equal(p.getProject('bia', project.id), null);
  assert.throws(() => p.updateProject('ana', project.id, { name: '   ' }), /nome/);
  assert.equal(p.updateProject('ana', project.id, { color: 'inexistente' }).color, '');
  assert.equal(p.listProjects('ana').length, 1);
});

test('contexto do modelo reúne instruções pessoais, memória e projeto', () => {
  const project = p.listProjects('ana')[0];
  p.setPrefs('ana', { about: 'Engenheira eletricista', style: 'Seja direta' });
  p.addMemory('ana', 'Trabalho com NR-10');
  const off = p.addMemory('ana', 'Item desligado');
  p.updateMemory('ana', off.id, { enabled: false });
  const context = p.buildUserContext('ana', project.id);
  assert.match(context, /Engenheira eletricista/);
  assert.match(context, /Seja direta/);
  assert.match(context, /- Trabalho com NR-10/);
  assert.doesNotMatch(context, /Item desligado/);
  assert.match(context, /PROJETO "Obra"/);
  assert.match(context, /Cite a norma\./);
  // Outro usuário não recebe nada de ana.
  assert.equal(p.buildUserContext('bia', project.id), '');
});

test('memória: duplicados, limite de tamanho e desligar tudo', () => {
  assert.throws(() => p.addMemory('ana', 'trabalho com nr-10'), /já está/);
  assert.throws(() => p.addMemory('ana', '   '), /Escreva/);
  p.setPrefs('ana', { memoryEnabled: false });
  assert.doesNotMatch(p.buildUserContext('ana'), /NR-10/);
});

test('arquivos do projeto entram no contexto (com texto extraído)', async () => {
  const project = p.listProjects('ana')[0];
  const file = { originalname: 'norma.txt', mimetype: 'text/plain', size: 30, buffer: Buffer.from('A NBR 5410 trata de instalações de baixa tensão.') };
  const updated = await p.addProjectFiles('ana', project.id, [file]);
  assert.equal(updated.files.length, 1);
  assert.match(p.buildUserContext('ana', project.id), /NBR 5410 trata de instalações/);
  const removed = p.removeProjectFile('ana', project.id, updated.files[0].stored);
  assert.equal(removed.files.length, 0);
});

test('excluir projeto mantém as conversas, só tira do projeto', () => {
  const project = p.listProjects('ana')[0];
  const chat = s.createChat('Conversa do projeto', 'ana', { projectId: project.id });
  assert.equal(p.listProjects('ana')[0].chatCount, 1);
  p.deleteProject('ana', project.id);
  assert.equal(s.getChat(chat.id).projectId, '');
  assert.equal(s.listChats({ username: 'ana' }, { projectId: project.id }).length, 0);
  assert.equal(s.listChats({ username: 'ana' }).length, 1);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

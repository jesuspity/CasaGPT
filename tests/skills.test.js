import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempEnv } from './helpers.js';

const dir = tempEnv('skills');
const k = await import('../server/lib/skills.js');
const { default: JSZip } = await import('jszip');

test('SKILL.md: cabeçalho simples, descrição dobrada e sem cabeçalho', () => {
  const a = k.parseSkillMd('---\nname: Resumo de Livro\ndescription: >\n  Resume livros\n  em tópicos.\n---\n# Passos\n- um');
  assert.equal(a.name, 'resumo-de-livro'); assert.equal(a.description, 'Resume livros em tópicos.'); assert.match(a.body, /^# Passos/);
  const b = k.parseSkillMd('# Revisar contrato\n\nLeia com atenção.', '');
  assert.equal(b.name, 'revisar-contrato'); assert.equal(b.description, 'Leia com atenção.');
  assert.equal(k.parseSkillMd('---\nname: "Com Aspas"\n---\ncorpo').name, 'com-aspas');
});

test('criar, nome repetido, editar e excluir skill (e tirar do assistente)', () => {
  const s = k.createSkill('ana', { name: 'Minha Skill', description: 'd', body: 'faça X' });
  assert.equal(s.name, 'minha-skill');
  assert.throws(() => k.createSkill('ana', { name: 'minha-skill', body: 'y' }), /Já existe/);
  assert.throws(() => k.createSkill('ana', { name: 'vazia', body: '  ' }), /instruções/);
  assert.equal(k.listSkills('bia').length, 0);
  const a = k.createAssistant('ana', { name: 'Ajudante', instructions: 'Seja breve.', skillIds: [s.id, 'inexistente'] });
  assert.deepEqual(a.skillIds, [s.id]);
  k.updateSkill('ana', s.id, { body: 'faça Y' });
  assert.equal(k.getSkill('ana', s.id).body, 'faça Y');
  k.deleteSkill('ana', s.id);
  assert.deepEqual(k.getAssistant('ana', a.id).skillIds, []);
  assert.equal(k.getAssistant('bia', a.id), null);
});

test('comando /skill só vale para skills existentes do próprio usuário', () => {
  k.createSkill('ana', { name: 'resumo', body: 'RESUMA EM 3 LINHAS' });
  assert.equal(k.resolveSkillCommand('ana', '/resumo isto aqui').rest, 'isto aqui');
  assert.equal(k.resolveSkillCommand('ana', '/naoexiste x'), null);
  assert.equal(k.resolveSkillCommand('bia', '/resumo x'), null);
  assert.equal(k.resolveSkillCommand('ana', 'olá /resumo'), null);
  const ctx = k.buildSkillContext('ana', { lastUserText: '/resumo texto' });
  assert.match(ctx, /RESUMA EM 3 LINHAS/); assert.match(ctx, /comando \/resumo/);
  assert.equal(k.buildSkillContext('ana', { lastUserText: 'sem comando' }), '');
});

test('assistente injeta instruções e skills em toda a conversa', () => {
  const sk = k.listSkills('ana')[0];
  const a = k.createAssistant('ana', { name: 'Perito', instructions: 'Aja como perito.', skillIds: [sk.id] });
  const ctx = k.buildSkillContext('ana', { assistantId: a.id, lastUserText: 'oi' });
  assert.match(ctx, /ASSISTENTE "Perito"/); assert.match(ctx, /Aja como perito\./); assert.match(ctx, /SKILL "resumo"/);
});

test('importar .md e .zip (pastas com SKILL.md e textos de referência)', async () => {
  const zip = new JSZip();
  zip.file('pacote/calculo/SKILL.md', '---\nname: calculo-cabos\ndescription: Dimensiona cabos\n---\nUse a tabela.');
  zip.file('pacote/calculo/references/tabela.md', 'Tabela de seções: 2,5 mm² = 24 A');
  zip.file('pacote/calculo/scripts/run.py', 'print("não deve entrar")');
  zip.file('pacote/outra/SKILL.md', '---\nname: outra\n---\nOutra skill.');
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  const result = await k.importSkills('ana', [
    { originalname: 'pacote.zip', buffer },
    { originalname: 'SKILL.md', buffer: Buffer.from('---\nname: avulsa\ndescription: x\n---\ncorpo avulso') },
    { originalname: 'foto.png', buffer: Buffer.from('x') }
  ]);
  assert.deepEqual(result.imported.map(i => i.name).sort(), ['avulsa', 'calculo-cabos', 'outra']);
  const cabos = k.listSkills('ana').find(s => s.name === 'calculo-cabos');
  assert.match(cabos.body, /Use a tabela/); assert.match(cabos.body, /2,5 mm² = 24 A/); assert.doesNotMatch(cabos.body, /não deve entrar/);
  const again = await k.importSkills('ana', [{ originalname: 'SKILL.md', buffer: Buffer.from('---\nname: avulsa\n---\nnovo corpo') }]);
  assert.equal(again.imported[0].updated, true);
  await assert.rejects(k.importSkills('ana', [{ originalname: 'foto.png', buffer: Buffer.from('x') }]), /Nenhum/);
});

test('modelos prontos: instalar skill e assistente (com as skills dele)', () => {
  const before = k.listTemplates('caio');
  assert.ok(before.skills.length >= 5 && before.assistants.length >= 3);
  const { assistant } = k.installTemplate('caio', 'assistant', 'engenheiro-eletricista');
  assert.equal(assistant.skillIds.length, 2);
  assert.ok(k.listSkills('caio').some(s => s.name === 'engenharia-eletrica'));
  assert.equal(k.installTemplate('caio', 'assistant', 'engenheiro-eletricista').assistant.id, assistant.id);
  assert.ok(k.listTemplates('caio').assistants.find(t => t.id === 'engenheiro-eletricista').installed);
  assert.throws(() => k.installTemplate('caio', 'skill', 'nada'), /não encontrado/);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

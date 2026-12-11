import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempEnv } from './helpers.js';

const dir = tempEnv('schedules');
const s = await import('../server/lib/schedules.js');

test('próximo horário: diário, semanal e por intervalo', () => {
  const from = new Date(2026, 0, 5, 10, 0, 0).getTime(); // segunda-feira 10:00
  assert.equal(new Date(s.computeNext({ kind: 'daily', time: '08:00' }, from)).getDate(), 6);
  assert.equal(new Date(s.computeNext({ kind: 'daily', time: '12:30' }, from)).getHours(), 12);
  assert.equal(new Date(s.computeNext({ kind: 'daily', time: '12:30' }, from)).getDate(), 5);
  const friday = new Date(s.computeNext({ kind: 'weekly', time: '09:00', days: [5] }, from));
  assert.equal(friday.getDay(), 5); assert.equal(friday.getDate(), 9);
  assert.equal(s.computeNext({ kind: 'interval', everyMinutes: 5 }, from), from + 15 * 60000);
});

test('validação e limites', () => {
  assert.throws(() => s.normalize({ name: 'a', prompt: 'b', model: 'sem-separador' }), /modelo/);
  assert.throws(() => s.normalize({ name: 'a', prompt: '', model: 'p::m' }), /pedido/);
  const t = s.createSchedule('ana', { name: 'Teste', prompt: 'oi', model: 'p::m', kind: 'interval', everyMinutes: 1 });
  assert.equal(t.everyMinutes, 15);
  assert.equal(s.listSchedules('ana').length, 1);
  assert.equal(s.listSchedules('bia').length, 0);
  assert.equal(s.updateSchedule('bia', t.id, { name: 'x' }), null);
  const paused = s.updateSchedule('ana', t.id, { enabled: false });
  assert.equal(paused.nextRunAt, null);
  for (let i = 0; i < 19; i += 1) s.createSchedule('ana', { name: `t${i}`, prompt: 'x', model: 'p::m' });
  assert.throws(() => s.createSchedule('ana', { name: 'extra', prompt: 'x', model: 'p::m' }), /Limite/);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

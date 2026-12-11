// Cada arquivo de teste usa uma pasta de dados própria e temporária (nunca os dados reais).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function tempEnv(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `casagpt-${name}-`));
  process.env.CASA_DATA_DIR = path.join(dir, 'data');
  process.env.CASA_USERS_FILE = path.join(dir, 'users.json');
  return dir;
}

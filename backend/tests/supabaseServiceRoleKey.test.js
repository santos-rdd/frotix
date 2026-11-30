import { test } from 'node:test';
import assert from 'node:assert/strict';
import { obterChaveServiceRole } from '../database/supabaseServiceRoleKey.js';

function chaveJwt(role) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role })).toString('base64url');
  return `${header}.${payload}.assinatura`;
}

test('usa SUPABASE_SERVICE_ROLE_KEY quando configurada', () => {
  const chave = chaveJwt('service_role');
  assert.equal(obterChaveServiceRole({
    SUPABASE_SERVICE_ROLE_KEY: chave,
    SUPABASE_KEY: chaveJwt('anon'),
  }), chave);
});

test('aceita SUPABASE_KEY temporariamente somente quando o papel é service_role', () => {
  const chave = chaveJwt('service_role');
  assert.equal(obterChaveServiceRole({ SUPABASE_KEY: chave }), chave);
});

test('rejeita chave pública configurada como chave administrativa', () => {
  assert.throws(
    () => obterChaveServiceRole({ SUPABASE_SERVICE_ROLE_KEY: chaveJwt('anon') }),
    /deve ser uma chave Supabase service_role/
  );
  assert.throws(
    () => obterChaveServiceRole({ SUPABASE_KEY: 'sb_publishable_publica' }),
    /deve ser uma chave Supabase service_role/
  );
});

test('aceita chave secreta Supabase no formato atual', () => {
  assert.equal(
    obterChaveServiceRole({ SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_valor-teste' }),
    'sb_secret_valor-teste'
  );
});

test('falha claramente quando não há chave administrativa', () => {
  assert.throws(
    () => obterChaveServiceRole({}),
    /Configure SUPABASE_SERVICE_ROLE_KEY/
  );
});

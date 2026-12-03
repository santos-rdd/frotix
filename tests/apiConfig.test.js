import { test } from 'node:test';
import assert from 'node:assert/strict';

test('desenvolvimento respeita EXPO_PUBLIC_API_URL e produção usa somente o Render', async () => {
  const apiUrlAnterior = process.env.EXPO_PUBLIC_API_URL;
  const modoAnterior = globalThis.__DEV__;

  try {
    process.env.EXPO_PUBLIC_API_URL = 'http://10.0.2.2:3000/';
    globalThis.__DEV__ = true;
    const desenvolvimento = await import('../src/config/api.js?ambiente=desenvolvimento');
    assert.equal(desenvolvimento.API_URL, 'http://10.0.2.2:3000');

    globalThis.__DEV__ = false;
    const producao = await import('../src/config/api.js?ambiente=producao');
    assert.equal(producao.API_URL, 'https://frotix.onrender.com');

    delete process.env.EXPO_PUBLIC_API_URL;
    globalThis.__DEV__ = true;
    await assert.rejects(
      import('../src/config/api.js?ambiente=desenvolvimento-sem-url'),
      /Configure EXPO_PUBLIC_API_URL com o endereço do backend local/
    );
  } finally {
    if (apiUrlAnterior === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = apiUrlAnterior;
    if (modoAnterior === undefined) delete globalThis.__DEV__;
    else globalThis.__DEV__ = modoAnterior;
  }
});

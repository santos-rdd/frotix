







const RENDER_URL = 'https://frotix.onrender.com';
const desenvolvimento = typeof __DEV__ !== 'undefined' && __DEV__;
const urlDesenvolvimento = desenvolvimento
  ? process.env.EXPO_PUBLIC_API_URL?.trim()
  : undefined;

if (desenvolvimento && !urlDesenvolvimento) {
  throw new Error('Configure EXPO_PUBLIC_API_URL com o endereço do backend local.');
}

export const API_URL = (desenvolvimento ? urlDesenvolvimento : RENDER_URL).replace(/\/+$/, '');

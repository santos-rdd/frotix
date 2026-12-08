let instanciaFileSystem = null;

export function definirFileSystem(instancia) {
  instanciaFileSystem = instancia;
}

async function obterFileSystem() {
  if (instanciaFileSystem) return instanciaFileSystem;
  try {
    const mod = await import('expo-file-system/legacy');
    return mod.default || mod;
  } catch (error) {
    throw new Error(`O módulo de armazenamento de arquivos não está disponível: ${error.message}`);
  }
}

export async function garantirDiretorioComprovantes() {
  const fs = await obterFileSystem();
  if (!fs?.documentDirectory || !fs.makeDirectoryAsync || !fs.getInfoAsync) {
    throw new Error('O armazenamento local de comprovantes não está disponível.');
  }
  const dir = `${fs.documentDirectory}frotix_comprovantes/`;
  const info = await fs.getInfoAsync(dir);
  if (!info.exists) {
    await fs.makeDirectoryAsync(dir, { intermediates: true });
  }
  return dir;
}

export async function preservarArquivoComprovante(uriOrigem, nomeOriginal = null) {
  if (!uriOrigem) {
    throw new Error('URI do arquivo não informada.');
  }

  const dir = await garantirDiretorioComprovantes();

  const nomeBase = nomeOriginal || uriOrigem.split('/').pop() || 'comprovante.jpg';
  const matchExtensao = /\.(\w+)$/.exec(nomeBase);
  const extensao = matchExtensao ? matchExtensao[1].toLowerCase() : 'jpg';

  const tipos = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    pdf: 'application/pdf',
  };
  const mimeType = tipos[extensao] || 'image/jpeg';

  const nomeArquivo = `comp_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${extensao}`;
  const uriDestino = `${dir}${nomeArquivo}`;

  const fs = await obterFileSystem();
  if (!fs?.copyAsync || !fs?.getInfoAsync) {
    throw new Error('Não foi possível persistir o comprovante no dispositivo.');
  }

  await fs.copyAsync({
    from: uriOrigem,
    to: uriDestino,
  });
  const infoFinal = await fs.getInfoAsync(uriDestino);
  if (!infoFinal?.exists || !Number.isFinite(infoFinal.size) || infoFinal.size <= 0) {
    throw new Error('A cópia do comprovante não foi confirmada no dispositivo.');
  }

  return {
    uriLocal: uriDestino,
    nomeArquivo,
    mimeType,
    tamanhoBytes: infoFinal.size,
  };
}

export async function removerArquivoComprovante(uriLocal) {
  if (!uriLocal) return;
  const fs = await obterFileSystem();
  if (!fs?.getInfoAsync || !fs?.deleteAsync) {
    throw new Error('O armazenamento local de comprovantes não está disponível.');
  }
  const info = await fs.getInfoAsync(uriLocal);
  if (info.exists) await fs.deleteAsync(uriLocal, { idempotent: true });
}

import { abrirBanco, listarEventosDiagnostico, registrarEventoDiagnostico } from '../database/index.js';

export async function registrarEventoDiagnosticoSeguro(db, evento) {
  try {
    await registrarEventoDiagnostico(db, evento);
  } catch (error) {
    console.error('Não foi possível persistir o diagnóstico de sincronização:', {
      nome: error?.name || 'Error',
      codigo: error?.code || null,
    });
  }
}

export async function exportarDiagnosticosSync() {
  const db = await abrirBanco();
  const eventos = await listarEventosDiagnostico(db);
  const [fileSystem, sharing] = await Promise.all([
    import('expo-file-system'),
    import('expo-sharing'),
  ]);
  if (!await sharing.isAvailableAsync()) {
    throw new Error('O compartilhamento de arquivos não está disponível neste dispositivo.');
  }

  const arquivo = new fileSystem.File(
    fileSystem.Paths.cache,
    `frotix-sync-diagnostics-${Date.now()}.json`
  );
  arquivo.create({ overwrite: true });
  arquivo.write(JSON.stringify({
    versao: 1,
    exportadoEm: new Date().toISOString(),
    eventos,
  }, null, 2));

  await sharing.shareAsync(arquivo.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Exportar diagnóstico de sincronização',
  });
  return { uri: arquivo.uri, eventos: eventos.length };
}

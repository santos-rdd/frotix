export const migracao007 = {
  versao: 7,
  nome: '007_sync_diagnostics',
  async executar(db) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS sync_diagnostics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        correlation_id TEXT NOT NULL,
        id_local TEXT,
        usuario_ref TEXT,
        evento TEXT NOT NULL,
        metodo TEXT,
        rota TEXT,
        status_http INTEGER,
        codigo_erro TEXT,
        mensagem_tecnica TEXT,
        detalhes TEXT,
        registrada_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sync_diagnostics_local
        ON sync_diagnostics (id_local, id);
      CREATE INDEX IF NOT EXISTS idx_sync_diagnostics_correlation
        ON sync_diagnostics (correlation_id, id);
    `);
  },
};

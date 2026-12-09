export async function registrarEventoDiagnostico(db, evento) {
  const detalhes = evento.detalhes === undefined ? null : JSON.stringify(evento.detalhes);
  await db.runAsync(
    `INSERT INTO sync_diagnostics (
       correlation_id, id_local, usuario_ref, evento, metodo, rota, status_http,
       codigo_erro, mensagem_tecnica, detalhes, registrada_em
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(evento.correlationId),
      evento.idLocal ? String(evento.idLocal) : null,
      evento.usuarioRef || null,
      String(evento.evento),
      evento.metodo || null,
      evento.rota || null,
      Number.isInteger(evento.statusHttp) ? evento.statusHttp : null,
      evento.codigoErro || null,
      evento.mensagemTecnica || null,
      detalhes,
      evento.registradaEm || new Date().toISOString(),
    ]
  );
}

export async function listarEventosDiagnostico(db) {
  return db.getAllAsync(
    `SELECT correlation_id, id_local, usuario_ref, evento, metodo, rota, status_http,
            codigo_erro, mensagem_tecnica, detalhes, registrada_em
     FROM sync_diagnostics
     ORDER BY id ASC`
  );
}

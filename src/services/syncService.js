import { API_URL } from '../config/api.js';
import {
  abrirBanco,
  listarOperacoesPendentes,
  marcarOperacaoProcessando,
  marcarOperacaoPendente,
  marcarOperacaoFalha,
  recuperarOperacoesEmProcessamento,
  recuperarComprovantesPresos,
  removerOperacaoSync,
  salvarMapeamentoId,
  obterIdRemoto,
  obterComprovanteLocal,
  atualizarStatusComprovante,
  atualizarStatusTransacaoLocal,
  obterDadoLocal,
  salvarDadoLocal,
} from '../database/index.js';
import {
  criarCategoria,
  listarCategorias,
  removerCategoria,
  enviarComprovante,
  registrarTransacao,
  cadastrarVeiculo,
  listarVeiculos,
  cadastrarRota,
  abrirViagem,
  concluirViagem,
} from './frotix.js';
import { obterUsuarioLogado } from './api.js';
import {
  sincronizarPosicoesGpsDaViagem,
  sincronizarPosicoesGpsPendentes,
} from './rastreamentoGpsService.js';
import { notificarSincronizacaoFinanceira } from './financialSyncEvents.js';
import { registrarEventoDiagnosticoSeguro } from './syncDiagnostics.js';
import {
  gerarCorrelationIdSync,
  hashUsuarioDiagnostico,
  normalizarCodigoDiagnostico,
} from '../../shared/syncDiagnostics.js';

let sincronizacaoEmAndamento = false;
let sincronizacaoSolicitada = null;
let instanciaNetInfo = null;
let monitorSubscricao = null;
let monitorConectado = null;
let monitorInternetConfirmada = false;
let retentativaTimer = null;
let tentativasRetentativa = 0;

export function definirNetInfo(instancia) {
  instanciaNetInfo = instancia;
}

async function carregarNetInfo() {
  if (instanciaNetInfo) return instanciaNetInfo;
  const mod = await import('@react-native-community/netinfo');
  return mod.default || mod;
}

async function notificarResultadoBackend(onDiagnostico, resultado) {
  if (typeof onDiagnostico !== 'function') return;
  try {
    await onDiagnostico(resultado);
  } catch (error) {
    console.error('Não foi possível registrar o diagnóstico de conectividade:', {
      nome: error?.name || 'Error',
      codigo: error?.code || null,
    });
  }
}

export async function verificarDisponibilidadeBackend(onDiagnostico, correlationId) {
  let timeoutId;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    timeoutId = setTimeout(() => controller?.abort(), 3000);
    const resposta = await fetch(`${API_URL}/`, {
      method: 'GET',
      headers: correlationId ? { 'X-Correlation-ID': correlationId } : undefined,
      signal: controller?.signal,
    });
    await notificarResultadoBackend(onDiagnostico, {
      disponivel: resposta.ok,
      statusHttp: resposta.status,
    });
    return resposta.ok;
  } catch (error) {
    await notificarResultadoBackend(onDiagnostico, {
      disponivel: false,
      codigoErro: error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR',
      mensagemTecnica: error?.name === 'AbortError' ? 'TIMEOUT_SEM_RESPOSTA_HTTP' : 'FALHA_DE_REDE',
    });
    return false;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function recuperarOperacoesInterrompidas(usuarioId = null) {
  const db = await abrirBanco();
  await recuperarOperacoesEmProcessamento(db, usuarioId);
  await recuperarComprovantesPresos(db, usuarioId);
}

async function obterIdUsuarioAtual() {
  const usuario = await obterUsuarioLogado();
  const idUsuario = usuario?.sub || usuario?.id;
  return idUsuario ? String(idUsuario) : null;
}

async function validarSessaoUsuario(usuarioId) {
  const idUsuarioAtual = await obterIdUsuarioAtual();
  if (!idUsuarioAtual) {
    return { valido: false, motivo: 'sessao_indisponivel' };
  }
  if (idUsuarioAtual !== String(usuarioId)) {
    return { valido: false, motivo: 'sessao_usuario_diferente' };
  }
  return { valido: true };
}

function erroUsuarioDivergente() {
  const erro = new Error('A operação pertence a outra sessão. Entre na conta que a criou para sincronizar.');
  erro.status = 403;
  erro.codigo = 'USUARIO_DIVERGENTE';
  return erro;
}

async function registrarEventoSync(db, evento) {
  await registrarEventoDiagnosticoSeguro(db, {
    ...evento,
    correlationId: evento.correlationId || gerarCorrelationIdSync(),
    usuarioRef: hashUsuarioDiagnostico(evento.usuarioId),
    idLocal: evento.idLocal || null,
    codigoErro: normalizarCodigoDiagnostico(evento.codigoErro),
    registradaEm: new Date().toISOString(),
  });
}

async function registrarEventoSyncSemBanco(evento) {
  try {
    const db = await abrirBanco();
    await registrarEventoSync(db, evento);
  } catch (error) {
    console.error('Não foi possível registrar o evento de sincronização:', {
      nome: error?.name || 'Error',
      codigo: error?.code || null,
    });
  }
}

function mensagemTecnicaDiagnostico(erro) {
  if (Number.isInteger(erro?.status)) return `HTTP_${erro.status}`;
  if (erro?.codigo === 'TIMEOUT') return 'TIMEOUT_SEM_RESPOSTA_HTTP';
  if (erro?.codigo === 'NETWORK_ERROR') {
    const nome = /^[A-Za-z0-9_.-]{1,48}$/.test(String(erro.nomeCausaTecnica || ''))
      ? erro.nomeCausaTecnica
      : 'Error';
    return `FALHA_DE_REDE_${nome}`;
  }
  return normalizarCodigoDiagnostico(erro?.codigo) ||
    normalizarCodigoDiagnostico(erro?.name) ||
    'ERRO_CLIENTE';
}

export async function sincronizarOperacoesDaSessaoAtual(gatilho = 'sessao_atual') {
  const idUsuario = await obterIdUsuarioAtual();
  if (!idUsuario) {
    await registrarEventoSyncSemBanco({
      evento: 'sync_blocked_no_session',
      detalhes: { gatilho },
    });
    return { sucesso: false, motivo: 'sessao_indisponivel' };
  }
  await recuperarOperacoesInterrompidas(idUsuario);
  return sincronizarOperacoes(idUsuario, gatilho);
}

export async function sincronizarOperacoes(usuarioId, gatilho = 'explicit') {
  const idCiclo = gerarCorrelationIdSync();
  if (!usuarioId) {
    await registrarEventoSyncSemBanco({
      correlationId: idCiclo,
      evento: 'sync_blocked_invalid_user',
      detalhes: { gatilho },
    });
    return { sucesso: false, motivo: 'usuario_invalido' };
  }

  const sessao = await validarSessaoUsuario(usuarioId);
  if (!sessao.valido) {
    await registrarEventoSyncSemBanco({
      correlationId: idCiclo,
      evento: 'sync_blocked_identity',
      usuarioId,
      mensagemTecnica: sessao.motivo,
      detalhes: { gatilho },
    });
    return { sucesso: false, motivo: sessao.motivo };
  }

  if (sincronizacaoEmAndamento) {
    sincronizacaoSolicitada = gatilho;
    await registrarEventoSyncSemBanco({
      correlationId: idCiclo,
      evento: 'sync_skipped_busy',
      usuarioId,
      detalhes: { gatilho },
    });
    return { sucesso: false, motivo: 'ocupado' };
  }

  if (retentativaTimer) {
    clearTimeout(retentativaTimer);
    retentativaTimer = null;
  }
  if (gatilho !== 'retry_backoff') tentativasRetentativa = 0;
  sincronizacaoEmAndamento = true;

  try {
    const db = await abrirBanco();
    await registrarEventoSync(db, {
      correlationId: idCiclo,
      evento: 'sync_started',
      usuarioId,
      detalhes: { gatilho },
    });

    const pendencias = await listarOperacoesPendentes(db, usuarioId);
    const resumoFila = await db.getAllAsync(
      `SELECT status, COUNT(*) AS quantidade,
              SUM(CASE WHEN tentativas >= 5 THEN 1 ELSE 0 END) AS tentativas_esgotadas
       FROM sync_queue WHERE usuario_id = ? GROUP BY status`,
      [String(usuarioId)]
    );
    const outrasIdentidades = await db.getFirstAsync(
      `SELECT COUNT(*) AS quantidade
       FROM sync_queue WHERE usuario_id != ?`,
      [String(usuarioId)]
    );
    await registrarEventoSync(db, {
      correlationId: idCiclo,
      evento: 'queue_selected',
      usuarioId,
      detalhes: {
        selecionadas: pendencias.length,
        porStatus: Object.fromEntries(resumoFila.map((item) => [item.status, {
          quantidade: Number(item.quantidade) || 0,
          tentativasEsgotadas: Number(item.tentativas_esgotadas) || 0,
        }])),
        operacoesDeOutrasIdentidades: Number(outrasIdentidades?.quantidade) || 0,
      },
    });

    if (pendencias.length === 0) {
      await registrarEventoSync(db, {
        correlationId: idCiclo,
        evento: 'queue_empty_for_session',
        usuarioId,
      });
      const gps = await sincronizarPosicoesGpsPendentes(usuarioId);
      return { sucesso: gps.sucesso, processadas: 0, posicoesGps: gps.processadas || 0 };
    }

    let processadas = 0;
    let falhasRecuperaveis = 0;

    for (const item of pendencias) {
      let dados;
      try {
        dados = typeof item.dados === 'string' ? JSON.parse(item.dados) : item.dados;
      } catch {
        dados = item.dados;
      }

      const idLocal = dados?.idLocal || dados?.id ||
        (item.entidade === 'transacoes' ? String(item.id).replace(/^sync_/, '') : null);
      const correlationId = gerarCorrelationIdSync(idLocal || item.id);
      let etapa = 'selecionada_da_fila';

      const sessaoAtual = await validarSessaoUsuario(usuarioId);
      if (!sessaoAtual.valido) {
        if (item.entidade === 'transacoes') {
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'identity_blocked_before_send',
            usuarioId: item.usuario_id,
            mensagemTecnica: sessaoAtual.motivo,
          });
        }
        return { sucesso: false, motivo: sessaoAtual.motivo, processadas };
      }

      if (String(item.usuario_id) !== String(usuarioId)) {
        await registrarEventoSync(db, {
          correlationId,
          idLocal,
          evento: 'queue_owner_mismatch',
          usuarioId,
          mensagemTecnica: 'operacao_usuario_diferente',
        });
        return { sucesso: false, motivo: 'operacao_usuario_diferente', processadas };
      }

      try {
        if (item.entidade === 'transacoes') {
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'sync_attempt_started',
            usuarioId: item.usuario_id,
            detalhes: { statusFila: item.status, tentativasAnteriores: item.tentativas || 0 },
          });
        }

        etapa = 'marcar_processando';
        await marcarOperacaoProcessando(db, item.id);
        if (item.entidade === 'transacoes' && idLocal) {
          await atualizarStatusTransacaoLocal(db, idLocal, 'PENDENTE', null, null);
        }
        if (item.entidade === 'transacoes') {
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'queue_processing',
            usuarioId: item.usuario_id,
          });
        }

        if (item.entidade === 'categorias') {
          if (item.operacao === 'CRIAR') {
            let categoriaRemota = null;
            try {
              categoriaRemota = await criarCategoria(dados.nome, dados.tipo);
            } catch (erroEnvio) {
              const msg = erroEnvio?.message || '';
              if (/já existe/i.test(msg)) {
                const categoriasServidor = await listarCategorias();
                categoriaRemota = (categoriasServidor || []).find(
                  (c) => c.tipo === dados.tipo && c.nome.trim().toLowerCase() === dados.nome.trim().toLowerCase()
                );
              } else {
                throw erroEnvio;
              }
            }

            if (categoriaRemota && categoriaRemota.id) {
              await salvarMapeamentoId(db, 'categorias', dados.id, categoriaRemota.id);

              const chaveColecao = 'colecao_categorias';
              const colecao = (await obterDadoLocal(db, usuarioId, chaveColecao)) || [];
              const colecaoAtualizada = colecao.map((c) => {
                if (c.id === dados.id) {
                  return {
                    ...c,
                    id: categoriaRemota.id,
                    pendenteSincronizacao: false,
                  };
                }
                return c;
              });
              await salvarDadoLocal(db, usuarioId, chaveColecao, colecaoAtualizada);

              await removerOperacaoSync(db, item.id);
              processadas++;
            }
          } else if (item.operacao === 'EXCLUIR') {
            let idRemoto = dados.id;
            if (String(idRemoto).startsWith('local_')) {
              idRemoto = await obterIdRemoto(db, 'categorias', idRemoto);
            }
            if (idRemoto) {
              try {
                await removerCategoria(idRemoto);
              } catch (erroExcluir) {
                const msg = erroExcluir?.message || '';
                if (!/não encontrada|404/i.test(msg)) {
                  throw erroExcluir;
                }
              }
            }

            const chaveColecao = 'colecao_categorias';
            const colecao = (await obterDadoLocal(db, usuarioId, chaveColecao)) || [];
            const colecaoAtualizada = colecao.filter((c) => c.id !== dados.id && c.id !== idRemoto);
            await salvarDadoLocal(db, usuarioId, chaveColecao, colecaoAtualizada);

            await removerOperacaoSync(db, item.id);
            processadas++;
          }
        } else if (item.entidade === 'comprovantes') {
          etapa = 'preparar_comprovante';
          const idComp = dados.id || dados.idComprovante;
          const compLocal = await obterComprovanteLocal(db, idComp);

          if (!compLocal) {
            throw new Error('O comprovante da fila não foi encontrado no armazenamento local.');
          }
          if (String(compLocal.usuario_id) !== String(usuarioId)) {
            throw erroUsuarioDivergente();
          }

          if (compLocal.caminho_remoto) {
            if (compLocal.id_lancamento_local && !compLocal.id_lancamento_remoto) {
              const idLancamento = await obterIdRemoto(db, 'transacoes', compLocal.id_lancamento_local);
              if (!idLancamento) {
                throw new Error('O lançamento vinculado ainda aguarda sincronização.');
              }
              await atualizarStatusComprovante(
                db,
                idComp,
                'SINCRONIZADO',
                compLocal.caminho_remoto,
                null,
                idLancamento
              );
              await removerOperacaoSync(db, item.id);
              processadas++;
              continue;
            }
            await atualizarStatusComprovante(db, idComp, 'SINCRONIZADO', compLocal.caminho_remoto);
            await removerOperacaoSync(db, item.id);
            processadas++;
            continue;
          }

          if (compLocal.uri_local) {
            const sessaoAntesDoUpload = await validarSessaoUsuario(usuarioId);
            if (!sessaoAntesDoUpload.valido) throw erroUsuarioDivergente();
            await atualizarStatusComprovante(db, idComp, 'ENVIANDO');

            let idLancamentoFinal = compLocal.id_lancamento_remoto;
            if (!idLancamentoFinal && compLocal.id_lancamento_local) {
              idLancamentoFinal = await obterIdRemoto(db, 'transacoes', compLocal.id_lancamento_local);
            }
            if (compLocal.id_lancamento_local && !idLancamentoFinal) {
              throw new Error('O lançamento vinculado ainda aguarda sincronização.');
            }

            etapa = 'http_upload_comprovante';
            const caminhoRemoto = await enviarComprovante(
              {
                uri: compLocal.uri_local,
                name: compLocal.nome_arquivo,
                mimeType: compLocal.mime_type,
              },
              idLancamentoFinal,
              usuarioId,
              {
                correlationId,
                expectedUserId: String(usuarioId),
                timeoutMs: 60000,
                onHttpResponse: ({ statusHttp, metodo, rota }) => registrarEventoSync(db, {
                  correlationId,
                  idLocal: idLancamentoFinal || idComp,
                  evento: 'http_response',
                  usuarioId,
                  statusHttp,
                  metodo,
                  rota,
                }),
                onTransportError: ({ nome }) => registrarEventoSync(db, {
                  correlationId,
                  idLocal: idLancamentoFinal || idComp,
                  evento: 'http_transport_error',
                  usuarioId,
                  metodo: 'POST',
                  rota: '/comprovantes/upload',
                  codigoErro: normalizarCodigoDiagnostico(nome),
                  mensagemTecnica: 'FALHA_DE_TRANSPORTE',
                }),
              }
            );

            await atualizarStatusComprovante(db, idComp, 'SINCRONIZADO', caminhoRemoto);
            await removerOperacaoSync(db, item.id);
            processadas++;
          } else {
            throw new Error('O comprovante local não possui arquivo nem caminho remoto.');
          }
        } else if (item.entidade === 'transacoes') {
          etapa = 'preparar_transacao';

          let idCatFinal = dados.idCategoria;
          if (idCatFinal && String(idCatFinal).startsWith('local_')) {
            const mapeado = await obterIdRemoto(db, 'categorias', idCatFinal);
            if (mapeado) idCatFinal = mapeado;
          }

          let idFormaFinal = dados.idFormaPagamento;
          if (idFormaFinal && String(idFormaFinal).startsWith('local_')) {
            const mapeado = await obterIdRemoto(db, 'formas_pagamento', idFormaFinal);
            if (mapeado) idFormaFinal = mapeado;
          }

          let idViagemFinal = dados.idViagem || dados.id_viagem || null;
          if (idViagemFinal && String(idViagemFinal).startsWith('local_')) {
            idViagemFinal = (await obterIdRemoto(db, 'viagens', idViagemFinal))
              || (await obterIdRemoto(db, 'rotas', idViagemFinal));
            if (!idViagemFinal) {
              throw new Error('A viagem vinculada ainda aguarda sincronização.');
            }
          }

          const anexosMontados = { fotos: [], documentos: [], comprovantes: [] };
          const anexosLocais = dados.anexosLocais || [];

          for (const anexoItem of anexosLocais) {
            const idComp = anexoItem.id || anexoItem.idComprovante;
            const compLocal = await obterComprovanteLocal(db, idComp);
            if (!compLocal) {
              throw new Error('Um comprovante vinculado não foi encontrado no armazenamento local.');
            }
            if (String(compLocal.usuario_id) !== String(usuarioId)) {
              throw erroUsuarioDivergente();
            }

            let caminhoRemoto = compLocal?.caminho_remoto;
            if (!caminhoRemoto && compLocal?.uri_local) {
              const sessaoAntesDoUpload = await validarSessaoUsuario(usuarioId);
              if (!sessaoAntesDoUpload.valido) throw erroUsuarioDivergente();
              await atualizarStatusComprovante(db, idComp, 'ENVIANDO');
              etapa = 'http_upload_comprovante';
              caminhoRemoto = await enviarComprovante({
                uri: compLocal.uri_local,
                name: compLocal.nome_arquivo,
                mimeType: compLocal.mime_type,
              }, null, usuarioId, {
                correlationId,
                expectedUserId: String(usuarioId),
                timeoutMs: 60000,
                onHttpResponse: ({ statusHttp, metodo, rota }) => registrarEventoSync(db, {
                  correlationId,
                  idLocal,
                  evento: 'http_response',
                  usuarioId,
                  statusHttp,
                  metodo,
                  rota,
                }),
                onTransportError: ({ nome }) => registrarEventoSync(db, {
                  correlationId,
                  idLocal,
                  evento: 'http_transport_error',
                  usuarioId,
                  metodo: 'POST',
                  rota: '/comprovantes/upload',
                  codigoErro: normalizarCodigoDiagnostico(nome),
                  mensagemTecnica: 'FALHA_DE_TRANSPORTE',
                }),
              });
              await atualizarStatusComprovante(db, idComp, 'ENVIADO_PENDENTE', caminhoRemoto);
            }

            if (caminhoRemoto) {
              const tipoDestino = anexoItem.tipoAnexo === 'fotos' ? 'fotos'
                : anexoItem.tipoAnexo === 'documentos' ? 'documentos'
                : 'comprovantes';
              anexosMontados[tipoDestino].push(caminhoRemoto);
            }
          }

          const payloadEnvio = {
            idLocal,
            tipo: dados.tipo,
            descricao: dados.descricao,
            valorParcela: dados.valorParcela || dados.valor,
            valor: dados.valor || dados.valorParcela,
            idCategoria: idCatFinal,
            idFormaPagamento: idFormaFinal,
            idViagem: idViagemFinal,
            data: dados.data,
            estadoOuStatus: dados.estadoOuStatus,
            credor: dados.credor,
            quantidadeParcelas: dados.quantidadeParcelas,
            vencimentoPrimeira: dados.vencimentoPrimeira,
            valorQuitacaoAntecipada: dados.valorQuitacaoAntecipada,
            clienteOuVeiculo: dados.clienteOuVeiculo,
            usuarioId: String(item.usuario_id),
            anexos: anexosMontados,
          };

          const sessaoAntesDoEnvio = await validarSessaoUsuario(usuarioId);
          if (!sessaoAntesDoEnvio.valido) throw erroUsuarioDivergente();
          etapa = 'http_registrar_transacao';
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'http_request_started',
            usuarioId,
            metodo: 'POST',
            rota: '/financeiro/transacoes',
          });
          const resposta = await registrarTransacao(payloadEnvio, {
            correlationId,
            expectedUserId: String(item.usuario_id),
            timeoutMs: 30000,
            onHttpResponse: ({ statusHttp, metodo, rota }) => registrarEventoSync(db, {
              correlationId,
              idLocal,
              evento: 'http_response',
              usuarioId,
              statusHttp,
              metodo,
              rota,
            }),
            onTransportError: ({ nome }) => registrarEventoSync(db, {
              correlationId,
              idLocal,
              evento: 'http_transport_error',
              usuarioId,
              metodo: 'POST',
              rota: '/financeiro/transacoes',
              codigoErro: normalizarCodigoDiagnostico(nome),
              mensagemTecnica: 'FALHA_DE_TRANSPORTE',
            }),
          });
          etapa = 'validar_confirmacao_remota';
          if (!resposta?.sucesso) {
            throw new Error(resposta?.mensagem || 'O backend não confirmou a persistência da transação.');
          }
          const idRemoto = resposta?.financiamentoId || resposta?.lancamento?.id;
          if (!idRemoto) {
            throw new Error('O backend confirmou a requisição sem retornar o identificador remoto da transação.');
          }
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'remote_confirmation',
            usuarioId,
            detalhes: { idRemoto },
          });

          etapa = 'persistir_confirmacao_local';
          for (const anexoItem of anexosLocais) {
            const idComp = anexoItem.id || anexoItem.idComprovante;
            const compLocal = await obterComprovanteLocal(db, idComp);
            if (compLocal?.caminho_remoto) {
              await atualizarStatusComprovante(
                db,
                idComp,
                'SINCRONIZADO',
                compLocal.caminho_remoto,
                null,
                idRemoto
              );
            }
          }

          await salvarMapeamentoId(db, 'transacoes', idLocal, idRemoto);
          await salvarMapeamentoId(db, 'lancamentos', idLocal, idRemoto);

          await atualizarStatusTransacaoLocal(db, idLocal, 'SINCRONIZADO', idRemoto);

          const chaveColecao = 'colecao_transacoes';
          const colecao = (await obterDadoLocal(db, usuarioId, chaveColecao)) || [];
          const colecaoAtualizada = colecao.map((t) => {
            if (t.id === idLocal || t.idLocal === idLocal) {
              return { ...t, idRemoto, statusSync: 'SINCRONIZADO', pendenteSincronizacao: false };
            }
            return t;
          });
          await salvarDadoLocal(db, usuarioId, chaveColecao, colecaoAtualizada);

          etapa = 'remover_operacao_fila';
          await removerOperacaoSync(db, item.id);
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'queue_item_removed',
            usuarioId,
            detalhes: { idRemoto },
          });
          processadas++;
        } else if (item.entidade === 'veiculos') {
          if (item.operacao === 'CRIAR') {
            let veiculoRemoto = null;
            try {
              veiculoRemoto = await cadastrarVeiculo({
                modelo: dados.modelo,
                placa: dados.placa,
                ano: dados.ano,
                hodometro: dados.hodometro,
                consumoMedio: dados.consumoMedio,
                status: dados.status,
              });
            } catch (erroEnvio) {
              const msg = erroEnvio?.message || '';
              if (/já existe|placa/i.test(msg)) {
                const lista = await listarVeiculos();
                veiculoRemoto = (lista || []).find(
                  (v) => String(v.placa).replace(/[^A-Z0-9]/gi, '').toLowerCase() === String(dados.placa).replace(/[^A-Z0-9]/gi, '').toLowerCase()
                );
              } else {
                throw erroEnvio;
              }
            }

            if (veiculoRemoto && veiculoRemoto.id) {
              await salvarMapeamentoId(db, 'veiculos', dados.id, veiculoRemoto.id);

              const chaveColecao = 'colecao_veiculos';
              const colecao = (await obterDadoLocal(db, usuarioId, chaveColecao)) || [];
              const colecaoAtualizada = colecao.map((v) => {
                if (v.id === dados.id || v.idLocal === dados.id) {
                  return { ...v, id: veiculoRemoto.id, pendenteSincronizacao: false };
                }
                return v;
              });
              await salvarDadoLocal(db, usuarioId, chaveColecao, colecaoAtualizada);

              await removerOperacaoSync(db, item.id);
              processadas++;
            }
          }
        } else if (item.entidade === 'rotas') {
          if (item.operacao === 'CRIAR') {
            let idVeiculoFinal = dados.veiculoId;
            if (idVeiculoFinal && String(idVeiculoFinal).startsWith('local_')) {
              const mapeado = await obterIdRemoto(db, 'veiculos', idVeiculoFinal);
              if (mapeado) {
                idVeiculoFinal = mapeado;
              } else {

                throw new Error('Veículo vinculado ainda pendente de sincronização remota.');
              }
            }

            const rotaRemota = await cadastrarRota({
              origem: dados.origem,
              destino: dados.destino,
              veiculoId: idVeiculoFinal,
              motoristaId: dados.motoristaId,
              dataSaida: dados.dataSaida || dados.dataInicial,
              hodometroInicial: dados.hodometroInicial,
              receita: dados.receita,
              distanciaPrevistaKm: dados.distanciaPrevistaKm,
            });

            if (rotaRemota && rotaRemota.id) {
              await salvarMapeamentoId(db, 'rotas', dados.id, rotaRemota.id);
              await salvarMapeamentoId(db, 'viagens', dados.id, rotaRemota.id);

              const chaveColecao = 'colecao_rotas';
              const colecao = (await obterDadoLocal(db, usuarioId, chaveColecao)) || [];
              const colecaoAtualizada = colecao.map((r) => {
                if (r.id === dados.id || r.idLocal === dados.id) {
                  return { ...r, id: rotaRemota.id, pendenteSincronizacao: false };
                }
                return r;
              });
              await salvarDadoLocal(db, usuarioId, chaveColecao, colecaoAtualizada);

              await removerOperacaoSync(db, item.id);
              processadas++;
            }
          }
        } else if (item.entidade === 'viagens') {
          if (item.operacao === 'ABRIR') {
            let idRotaFinal = dados.rotaId;
            if (String(idRotaFinal).startsWith('local_')) {
              idRotaFinal = (await obterIdRemoto(db, 'rotas', idRotaFinal)) || (await obterIdRemoto(db, 'viagens', idRotaFinal));
              if (!idRotaFinal) {
                throw new Error('Rota vinculada ainda pendente de sincronização remota.');
              }
            }

            let idVeiculoFinal = dados.veiculoId;
            if (idVeiculoFinal && String(idVeiculoFinal).startsWith('local_')) {
              idVeiculoFinal = await obterIdRemoto(db, 'veiculos', idVeiculoFinal);
            }

            await abrirViagem(idRotaFinal, {
              veiculoId: idVeiculoFinal || undefined,
              hodometroInicial: dados.hodometroInicial,
            });

            await removerOperacaoSync(db, item.id);
            processadas++;
          } else if (item.operacao === 'CONCLUIR') {
            const gps = await sincronizarPosicoesGpsDaViagem(usuarioId, dados.rotaId);
            if (!gps.sucesso && gps.pendentes > 0) {
              await marcarOperacaoPendente(db, item.id, gps.erro || 'Posições GPS aguardam sincronização.');
              return { sucesso: false, processadas, posicoesGps: gps.processadas || 0 };
            }

            let idRotaFinal = dados.rotaId;
            if (String(idRotaFinal).startsWith('local_')) {
              idRotaFinal = (await obterIdRemoto(db, 'rotas', idRotaFinal)) || (await obterIdRemoto(db, 'viagens', idRotaFinal));
              if (!idRotaFinal) {
                throw new Error('Rota vinculada ainda pendente de sincronização remota.');
              }
            }

            await concluirViagem(idRotaFinal, dados.hodometroFinal, dados.confirmarDistanciaElevada);

            await removerOperacaoSync(db, item.id);
            processadas++;
          }
        }
      } catch (erroOperacao) {
        const mensagemErro = erroOperacao?.message || 'Falha de sincronização';
        const statusHttp = Number.isInteger(erroOperacao?.status) ? erroOperacao.status : null;
        const codigoErro = erroOperacao?.codigo;
        const ehErroRede = /conexão|internet|network|timeout|failed|econnrefused/i.test(mensagemErro);
        if (item.entidade === 'transacoes') {
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'sync_attempt_error',
            usuarioId: item.usuario_id,
            statusHttp,
            codigoErro: codigoErro || erroOperacao?.nomeCausaTecnica || erroOperacao?.name,
            mensagemTecnica: mensagemTecnicaDiagnostico(erroOperacao),
            detalhes: { etapa },
          });
        }
        const atualizarEstadoTransacao = async (statusSync) => {
          if (item.entidade === 'transacoes' && idLocal) {
            await atualizarStatusTransacaoLocal(db, idLocal, statusSync, null, mensagemErro);
          }
        };

        if (statusHttp === 401 || codigoErro === 'USUARIO_DIVERGENTE') {
          await marcarOperacaoPendente(db, item.id, mensagemErro);
          await atualizarEstadoTransacao('AGUARDANDO_AUTENTICACAO');
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'queue_status_updated',
            usuarioId: item.usuario_id,
            detalhes: { statusFila: 'PENDENTE', estadoTransacao: 'AGUARDANDO_AUTENTICACAO' },
          });
          if (item.entidade === 'comprovantes') {
            const idComp = dados?.id || dados?.idComprovante;
            if (idComp) {
              await atualizarStatusComprovante(db, idComp, 'AGUARDANDO_ENVIO', null, mensagemErro);
            }
          }
          break;
        } else if (
          statusHttp === 409 ||
          statusHttp === 408 ||
          statusHttp === 429 ||
          (statusHttp !== null && statusHttp >= 500) ||
          (statusHttp === null && ehErroRede)
        ) {
          await marcarOperacaoPendente(db, item.id, mensagemErro);
          await atualizarEstadoTransacao('AGUARDANDO_REENVIO');
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'queue_status_updated',
            usuarioId: item.usuario_id,
            detalhes: { statusFila: 'PENDENTE', estadoTransacao: 'AGUARDANDO_REENVIO' },
          });
          if (item.entidade === 'comprovantes') {
            const idComp = dados?.id || dados?.idComprovante;
            if (idComp) {
              await atualizarStatusComprovante(db, idComp, 'AGUARDANDO_ENVIO', null, mensagemErro);
            }
          }
          falhasRecuperaveis++;
          continue;
        } else {
          const ehDefinitivo = [400, 403, 422].includes(statusHttp) ||
            /inválid|obrigatór|não permitid|400|403|422/i.test(mensagemErro);
          await marcarOperacaoFalha(db, item.id, mensagemErro, ehDefinitivo);
          await atualizarEstadoTransacao('FALHA_SYNC');
          await registrarEventoSync(db, {
            correlationId,
            idLocal,
            evento: 'queue_status_updated',
            usuarioId: item.usuario_id,
            detalhes: {
              statusFila: ehDefinitivo ? 'FALHA_DEFINITIVA' : 'FALHA',
              estadoTransacao: 'FALHA_SYNC',
            },
          });
          if (item.entidade === 'comprovantes') {
            const idComp = dados?.id || dados?.idComprovante;
            if (idComp) {
              await atualizarStatusComprovante(db, idComp, 'ERRO', null, mensagemErro);
            }
          }
          if (!ehDefinitivo) falhasRecuperaveis++;
        }
      }
    }

    if (falhasRecuperaveis > 0) {
      agendarRetentativaSincronizacao();
    } else {
      tentativasRetentativa = 0;
    }

    const gps = await sincronizarPosicoesGpsPendentes(usuarioId);
    if (processadas > 0) {
      notificarSincronizacaoFinanceira({ sucesso: gps.sucesso, processadas });
    }
    return {
      sucesso: gps.sucesso,
      processadas,
      posicoesGps: gps.processadas || 0,
    };
  } finally {
    sincronizacaoEmAndamento = false;
    if (sincronizacaoSolicitada) {
      const proximoGatilho = sincronizacaoSolicitada;
      sincronizacaoSolicitada = null;
      Promise.resolve()
        .then(() => sincronizarOperacoesDaSessaoAtual(proximoGatilho))
        .catch((erro) => {
          console.error('Não foi possível executar a sincronização solicitada durante outra operação:', erro);
        });
    }
  }
}

function agendarRetentativaSincronizacao() {
  if (retentativaTimer || !monitorSubscricao || monitorConectado === false) return;
  const atraso = Math.min(1000 * (2 ** tentativasRetentativa), 30000);
  tentativasRetentativa++;
  retentativaTimer = setTimeout(() => {
    retentativaTimer = null;
    sincronizarOperacoesDaSessaoAtual('retry_backoff').catch((erro) => {
      console.error('Não foi possível repetir a sincronização após uma falha recuperável:', erro);
    });
  }, atraso);
}

export function iniciarMonitorConectividade(onSyncConcluido) {
  pararMonitorConectividade();

  let ativo = true;

  (async () => {
    try {
      const NetInfo = await carregarNetInfo();
      if (!NetInfo || !ativo) return;

      monitorSubscricao = NetInfo.addEventListener((estado) => {
        if (!ativo) return;

        const conectado = Boolean(estado?.isConnected && estado?.isInternetReachable !== false);
        const internetConfirmada = estado?.isInternetReachable === true;
        const transicaoOnline = conectado && (
          monitorConectado !== true ||
          (internetConfirmada && !monitorInternetConfirmada)
        );
        monitorConectado = conectado;
        monitorInternetConfirmada = internetConfirmada;
        if (!conectado) {
          if (retentativaTimer) clearTimeout(retentativaTimer);
          retentativaTimer = null;
          return;
        }
        if (!transicaoOnline) return;

        if (retentativaTimer) clearTimeout(retentativaTimer);
        retentativaTimer = null;
        tentativasRetentativa = 0;
        sincronizarOperacoesDaSessaoAtual('network_reconnect')
          .then((resultado) => {
            if (resultado?.processadas > 0 && typeof onSyncConcluido === 'function') {
              onSyncConcluido(resultado);
            }
          })
          .catch((erro) => {
            console.error('Não foi possível sincronizar operações ao restabelecer a conexão:', erro);
          });
      });
    } catch (erro) {
      console.error('Não foi possível iniciar o monitor de conectividade:', erro);
    }
  })();

  return () => {
    ativo = false;
    pararMonitorConectividade();
  };
}

export function pararMonitorConectividade() {
  if (retentativaTimer) {
    clearTimeout(retentativaTimer);
    retentativaTimer = null;
  }
  monitorConectado = null;
  monitorInternetConfirmada = false;
  if (monitorSubscricao) {
    if (typeof monitorSubscricao === 'function') {
      monitorSubscricao();
    } else if (typeof monitorSubscricao.remove === 'function') {
      monitorSubscricao.remove();
    }
    monitorSubscricao = null;
  }
}

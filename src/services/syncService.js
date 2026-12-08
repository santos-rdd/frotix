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

let sincronizacaoEmAndamento = false;
let instanciaNetInfo = null;
let monitorSubscricao = null;
let monitorTimer = null;

export function definirNetInfo(instancia) {
  instanciaNetInfo = instancia;
}

async function carregarNetInfo() {
  if (instanciaNetInfo) return instanciaNetInfo;
  const mod = await import('@react-native-community/netinfo');
  return mod.default || mod;
}

export async function verificarDisponibilidadeBackend() {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = setTimeout(() => controller?.abort(), 3000);
    const resposta = await fetch(`${API_URL}/`, {
      method: 'GET',
      signal: controller?.signal,
    });
    clearTimeout(timeoutId);
    return resposta.ok;
  } catch {
    return false;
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

export async function sincronizarOperacoesDaSessaoAtual() {
  const idUsuario = await obterIdUsuarioAtual();
  if (!idUsuario) return { sucesso: false, motivo: 'sessao_indisponivel' };
  await recuperarOperacoesInterrompidas(idUsuario);
  return sincronizarOperacoes(idUsuario);
}

export async function sincronizarOperacoes(usuarioId) {
  if (!usuarioId) {
    return { sucesso: false, motivo: 'usuario_invalido' };
  }

  const sessao = await validarSessaoUsuario(usuarioId);
  if (!sessao.valido) return { sucesso: false, motivo: sessao.motivo };

  if (sincronizacaoEmAndamento) {
    return { sucesso: false, motivo: 'ocupado' };
  }

  sincronizacaoEmAndamento = true;

  try {
    const online = await verificarDisponibilidadeBackend();
    if (!online) {
      const gps = await sincronizarPosicoesGpsPendentes(usuarioId);
      return {
        sucesso: false,
        motivo: 'backend_offline',
        posicoesGps: gps.processadas || 0,
      };
    }

    const db = await abrirBanco();
    const pendencias = await listarOperacoesPendentes(db, usuarioId);

    if (pendencias.length === 0) {
      const gps = await sincronizarPosicoesGpsPendentes(usuarioId);
      return { sucesso: gps.sucesso, processadas: 0, posicoesGps: gps.processadas || 0 };
    }

    let processadas = 0;

    for (const item of pendencias) {
      const sessaoAtual = await validarSessaoUsuario(usuarioId);
      if (!sessaoAtual.valido) {
        return { sucesso: false, motivo: sessaoAtual.motivo, processadas };
      }

      if (String(item.usuario_id) !== String(usuarioId)) {
        return { sucesso: false, motivo: 'operacao_usuario_diferente', processadas };
      }

      let dados;
      try {
        dados = typeof item.dados === 'string' ? JSON.parse(item.dados) : item.dados;
      } catch {
        dados = item.dados;
      }

      await marcarOperacaoProcessando(db, item.id);
      if (item.entidade === 'transacoes') {
        const idLocal = dados?.idLocal || dados?.id;
        if (idLocal) await atualizarStatusTransacaoLocal(db, idLocal, 'PENDENTE', null, null);
      }

      try {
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

            const caminhoRemoto = await enviarComprovante(
              {
                uri: compLocal.uri_local,
                name: compLocal.nome_arquivo,
                mimeType: compLocal.mime_type,
              },
              idLancamentoFinal,
              usuarioId
            );

            await atualizarStatusComprovante(db, idComp, 'SINCRONIZADO', caminhoRemoto);
            await removerOperacaoSync(db, item.id);
            processadas++;
          } else {
            throw new Error('O comprovante local não possui arquivo nem caminho remoto.');
          }
        } else if (item.entidade === 'transacoes') {
          const idLocal = dados.idLocal || dados.id;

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
              caminhoRemoto = await enviarComprovante({
                uri: compLocal.uri_local,
                name: compLocal.nome_arquivo,
                mimeType: compLocal.mime_type,
              }, null, usuarioId);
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
          const resposta = await registrarTransacao(payloadEnvio);
          if (!resposta?.sucesso) {
            throw new Error(resposta?.mensagem || 'O backend não confirmou a persistência da transação.');
          }
          const idRemoto = resposta?.financiamentoId || resposta?.lancamento?.id;
          if (!idRemoto) {
            throw new Error('O backend confirmou a requisição sem retornar o identificador remoto da transação.');
          }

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

          await removerOperacaoSync(db, item.id);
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
        const idLocal = dados?.idLocal || dados?.id;
        const atualizarEstadoTransacao = async (statusSync) => {
          if (item.entidade === 'transacoes' && idLocal) {
            await atualizarStatusTransacaoLocal(db, idLocal, statusSync, null, mensagemErro);
          }
        };

        if (statusHttp === 401 || codigoErro === 'USUARIO_DIVERGENTE') {
          await marcarOperacaoPendente(db, item.id, mensagemErro);
          await atualizarEstadoTransacao('AGUARDANDO_AUTENTICACAO');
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
          if (item.entidade === 'comprovantes') {
            const idComp = dados?.id || dados?.idComprovante;
            if (idComp) {
              await atualizarStatusComprovante(db, idComp, 'AGUARDANDO_ENVIO', null, mensagemErro);
            }
          }
          break;
        } else {
          const ehDefinitivo = [400, 403, 422].includes(statusHttp) ||
            /inválid|obrigatór|não permitid|400|403|422/i.test(mensagemErro);
          await marcarOperacaoFalha(db, item.id, mensagemErro, ehDefinitivo);
          await atualizarEstadoTransacao('FALHA_SYNC');
          if (item.entidade === 'comprovantes') {
            const idComp = dados?.id || dados?.idComprovante;
            if (idComp) {
              await atualizarStatusComprovante(db, idComp, 'ERRO', null, mensagemErro);
            }
          }
        }
      }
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
  }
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

        if (conectado) {
          if (monitorTimer) clearTimeout(monitorTimer);
          monitorTimer = setTimeout(async () => {
            try {
              const resultado = await sincronizarOperacoesDaSessaoAtual();
              if (resultado?.processadas > 0 && typeof onSyncConcluido === 'function') {
                onSyncConcluido(resultado);
              }
            } catch (erro) {
              console.error('Não foi possível sincronizar operações ao restabelecer a conexão:', erro);
            }
          }, 1500);
        }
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
  if (monitorTimer) {
    clearTimeout(monitorTimer);
    monitorTimer = null;
  }
  if (monitorSubscricao) {
    if (typeof monitorSubscricao === 'function') {
      monitorSubscricao();
    } else if (typeof monitorSubscricao.remove === 'function') {
      monitorSubscricao.remove();
    }
    monitorSubscricao = null;
  }
}

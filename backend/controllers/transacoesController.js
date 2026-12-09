import supabase from '../database/db.js';
import { PERFIS } from '../middleware/auth.js';
import { viagensConcluidasNoPeriodo, somarKm, custoPorKm, arredondar, dataDoLancamento } from '../utils/calculos.js';
import {
  exigeComprovanteFinanceiro,
  parcelasParaNumero,
  totalDividaEmCentavos,
  valorParaCentavos,
} from '../../shared/financialRules.js';
import { correlationIdDaRequisicao, logSyncDiagnostic } from '../services/syncDiagnosticLogger.js';

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const formatarData = (valor) => {
  if (!valor) return '';
  const texto = String(valor);
  const temHorario = /[T ]\d{2}:\d{2}/.test(texto);

  if (!temHorario) {
    const [ano, mes, dia] = texto.split('T')[0].split('-').map(Number);
    if (!ano || !mes || !dia) return texto;
    return `${dia} ${MESES[mes - 1]}`;
  }

  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(new Date(texto));
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value]));
  return `${Number(p.day)} ${MESES[Number(p.month) - 1]} ${p.hour}:${p.minute}`;
};

const formatarMoeda = (n) =>
  'R$ ' + Math.abs(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const listarAtividadesRecentes = async (req, res) => {
  try {
    const limite = Math.min(Math.max(parseInt(req.query.limite, 10) || 4, 1), 50);


    let consulta = supabase.from('lancamentos_financeiros').select('*');
    if (![PERFIS.ADMIN, PERFIS.FINANCEIRO].includes(req.usuario?.perfil)) {
      consulta = consulta.eq('id_usuario', req.usuario.id);
    }
    const { data, error } = await consulta;
    if (error) throw error;

    const lancamentosValidos = (data || []).filter((item) => {
      const tipo = (item.tipo || '').toUpperCase().trim();
      const status = (item.status || '').toUpperCase().trim();
      if (tipo === 'DIVIDA') return status === 'PAGO' || status === 'PENDENTE';
      return tipo === 'ENTRADA' || tipo === 'SAIDA';
    });

    const dividas = lancamentosValidos.filter(
      (item) => (item.tipo || '').toUpperCase().trim() === 'DIVIDA'
    );
    const idsFinanciamento = [...new Set(dividas.map((item) => item.id_financiamento).filter(Boolean))];
    let financiamentos = [];
    if (idsFinanciamento.length) {
      const { data: dadosFinanciamentos, error: erroFinanciamentos } = await supabase
        .from('financiamentos')
        .select('*')
        .in('id', idsFinanciamento);
      if (erroFinanciamentos) throw erroFinanciamentos;
      financiamentos = dadosFinanciamentos || [];
    }

    const financiamentoPorId = new Map(financiamentos.map((item) => [item.id, item]));
    const parcelasPorFinanciamento = new Map();
    const lancamentos = lancamentosValidos.filter(
      (item) => (item.tipo || '').toUpperCase().trim() !== 'DIVIDA'
    );
    for (const parcela of dividas) {
      const chave = parcela.id_financiamento || parcela.id;
      const grupo = parcelasPorFinanciamento.get(chave) || [];
      grupo.push(parcela);
      parcelasPorFinanciamento.set(chave, grupo);
    }
    for (const [idFinanciamento, parcelas] of parcelasPorFinanciamento) {
      const parcela = [...parcelas].sort(
        (a, b) => Number(a.numero_parcela || 0) - Number(b.numero_parcela || 0)
      )[0];
      const financiamento = financiamentoPorId.get(idFinanciamento);
      const status = parcelas.some((item) => (item.status || '').toUpperCase().trim() === 'PENDENTE')
        ? 'PENDENTE'
        : 'PAGO';
      lancamentos.push({
        id: financiamento?.id || parcela.id,
        id_local: financiamento?.id_local || null,
        id_categoria: financiamento?.id_categoria || parcela.id_categoria,
        descricao: financiamento?.descricao || String(parcela.descricao || '').replace(/\s+Parcela\s+\d+\/\d+$/i, ''),
        valor: financiamento?.valor_parcela ?? parcela.valor,
        tipo: 'DIVIDA',
        status,
        data_lancamento: financiamento?.data_primeiro_vencimento || parcela.data_vencimento || parcela.data_lancamento,
        created_at: financiamento?.created_at || parcela.created_at,
      });
    }

    const chave = (i) => `${i.data_lancamento || ''}|${i.created_at || ''}|${i.id}`;
    lancamentos.sort((a, b) => chave(a).localeCompare(chave(b)));

    const idsCategoria = [...new Set(lancamentos.map((i) => i.id_categoria).filter(Boolean))];
    const nomesCategoria = {};
    if (idsCategoria.length) {
      const { data: cats, error: erroCat } = await supabase
        .from('categorias_financeiras')
        .select('id, nome')
        .in('id', idsCategoria);
      if (erroCat) throw erroCat;
      for (const c of cats || []) nomesCategoria[c.id] = c.nome;
    }

    let saldo = 0;
    const atividades = lancamentos.map((item) => {
      const tipo = (item.tipo || '').toUpperCase().trim();
      const valor = Number(item.valor) || 0;
      const ehEntrada = tipo === 'ENTRADA';
      saldo += ehEntrada ? valor : -valor;

      return {
        id: item.id,
        idLocal: item.id_local || null,
        titulo: item.descricao || nomesCategoria[item.id_categoria] || 'Outro',
        tipo: tipo.toLowerCase(),
        data: formatarData(item.data_lancamento),
        dataISO: item.data_lancamento || null,
        createdAt: item.created_at || null,
        valor: `${ehEntrada ? '+' : '-'} ${formatarMoeda(valor)}`,
        saldoApos: tipo === 'DIVIDA' && (item.status || '').toUpperCase() === 'PENDENTE'
          ? 'Dívida pendente'
          : `${saldo < 0 ? '- ' : ''}${formatarMoeda(saldo)}`
      };
    });

    const recencia = (i) => `${i.created_at || ''}|${i.data_lancamento || ''}|${i.id}`;
    const porId = Object.fromEntries(lancamentos.map((i) => [i.id, i]));

    const recentes = atividades
      .sort((a, b) => recencia(porId[b.id]).localeCompare(recencia(porId[a.id])))
      .slice(0, limite);

    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ sucesso: true, atividades: recentes });
  } catch (error) {
    console.error('Erro ao listar atividades recentes:', error);
    return res.status(500).json({
      sucesso: false,
      mensagem: 'Erro interno ao consultar atividades recentes.'
    });
  }
};



async function idPorNome(tabela, nome) {
  if (!nome) return null;
  const { data, error } = await supabase
    .from(tabela)
    .select('id')
    .ilike('nome', String(nome).trim())
    .eq('ativo', true)
    .limit(1);
  if (error) throw error;
  return data?.[0]?.id || null;
}



const anexoValido = (valor) =>
  typeof valor === 'string' && valor.length > 0 && !/^(file|content|ph|assets-library):/i.test(valor);

const primeiroAnexo = (lista) => (Array.isArray(lista) ? lista.find(anexoValido) : null) || null;

async function validarAnexosRemotos(anexos, usuarioId) {
  const resultado = { fotos: [], documentos: [], comprovantes: [] };
  for (const tipo of Object.keys(resultado)) {
    const lista = anexos?.[tipo];
    if (lista === undefined) continue;
    if (!Array.isArray(lista)) return null;

    for (const caminho of lista) {
      if (!anexoValido(caminho)) return null;
      const partes = caminho.split('/');
      const nome = partes.pop();
      const pasta = partes.join('/');
      if (
        partes.length < 2 ||
        partes[0] !== String(usuarioId) ||
        partes.some((parte) => !parte || parte === '.' || parte === '..') ||
        !nome ||
        nome === '.' ||
        nome === '..'
      ) {
        return null;
      }

      const { data, error } = await supabase.storage
        .from('comprovantes')
        .list(pasta, { search: nome, limit: 100 });
      if (error) throw error;
      if (!data?.some((arquivo) => arquivo.name === nome)) return null;
      resultado[tipo].push(caminho);
    }
  }
  return resultado;
}

async function vincularComprovantesDivida(financiamentoId, usuarioId, caminhos) {
  const comprovante = primeiroAnexo(caminhos.comprovantes)
    || primeiroAnexo(caminhos.documentos)
    || primeiroAnexo(caminhos.fotos);
  if (!comprovante) return;
  const { data, error } = await supabase
    .from('lancamentos_financeiros')
    .update({ comprovante_url: comprovante })
    .eq('id_financiamento', financiamentoId)
    .eq('id_usuario', usuarioId)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Não foi possível vincular o comprovante às parcelas.');
}

async function complementarAnexosLancamentoExistente(lancamento, usuarioId, anexos) {
  const atualizacao = {};
  if (!lancamento.comprovante_url) {
    atualizacao.comprovante_url = primeiroAnexo(anexos.comprovantes);
  }
  if (!lancamento.foto_url) atualizacao.foto_url = primeiroAnexo(anexos.fotos);
  if (!lancamento.documento_url) atualizacao.documento_url = primeiroAnexo(anexos.documentos);
  for (const chave of Object.keys(atualizacao)) {
    if (!atualizacao[chave]) delete atualizacao[chave];
  }
  if (!Object.keys(atualizacao).length) return lancamento;

  const { data, error } = await supabase
    .from('lancamentos_financeiros')
    .update(atualizacao)
    .eq('id', lancamento.id)
    .eq('id_usuario', usuarioId)
    .select('*')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Não foi possível confirmar a associação dos anexos ao lançamento.');
  return data;
}

const cadastrarTransacao = async (req, res) => {
  let etapa = 'validar_identidade';
  const idLocalRecebido = req.body?.idLocal;
  const logSync = (evento, dados = {}) => logSyncDiagnostic(evento, {
    correlationId: correlationIdDaRequisicao(req),
    idLocal: idLocalRecebido,
    usuarioId: req.usuario?.id,
    method: req.method,
    route: req.path,
    stage: etapa,
    ...dados,
  });

  try {
    const usuarioIdEnviado = req.body?.usuarioId || req.body?.id_usuario;
    if (usuarioIdEnviado && String(usuarioIdEnviado) !== String(req.usuario.id)) {
      logSync('identity_rejected', { httpStatus: 403, errorCode: 'USUARIO_DIVERGENTE' });
      return res.status(403).json({
        sucesso: false,
        codigo: 'USUARIO_DIVERGENTE',
        mensagem: 'A operação pertence a outro usuário autenticado.',
      });
    }

    const {
      tipo,
      actionType,
      descricao,
      categoria,
      idCategoria,
      formaPagamento,
      idFormaPagamento,
      idViagem,
      data,
      estadoOuStatus,
      credor,
      valorParcela,
      quantidadeParcelas,
      vencimentoPrimeira,
      valorQuitacaoAntecipada,
      anexos,
      idLocal
    } = req.body || {};

    const tipoTransacao = String(tipo || actionType || '').toUpperCase().trim();
    if (!['ENTRADA', 'SAIDA', 'DIVIDA'].includes(tipoTransacao)) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Informe o tipo: entrada, saida ou divida.'
      });
    }

    if (!descricao || !String(descricao).trim()) {
      return res.status(400).json({ sucesso: false, mensagem: 'Informe a descrição.' });
    }

    const valorParcelaCentavos = valorParaCentavos(valorParcela);
    const valorParcelaNum = valorParcelaCentavos === null ? null : valorParcelaCentavos / 100;
    if (valorParcelaCentavos === null) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Informe um valor entre R$ 0,01 e R$ 999.999,99, com no máximo duas casas decimais.',
      });
    }

    const usuarioId = req.usuario.id;
    etapa = 'validar_anexos';
    const anexosValidados = await validarAnexosRemotos(anexos, usuarioId);
    if (!anexosValidados) {
      return res.status(400).json({ sucesso: false, mensagem: 'Um ou mais anexos não existem no armazenamento autorizado.' });
    }
    if (
      tipoTransacao !== 'DIVIDA' &&
      exigeComprovanteFinanceiro(valorParcelaCentavos) &&
      !Object.values(anexosValidados).some((lista) => lista.length > 0)
    ) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Anexe um comprovante ou documento para lançamentos de R$ 10.000,00 ou mais.',
      });
    }

    if (idViagem) {
      const { data: viagem, error: erroViagem } = await supabase
        .from('viagens')
        .select('id, id_motorista')
        .eq('id', idViagem)
        .maybeSingle();
      if (erroViagem) throw erroViagem;
      if (!viagem) return res.status(400).json({ sucesso: false, mensagem: 'Viagem não encontrada.' });
      if (req.usuario.perfil === PERFIS.MOTORISTA && viagem.id_motorista !== usuarioId) {
        return res.status(403).json({ sucesso: false, mensagem: 'Essa viagem é de outro motorista.' });
      }
    }

    const categoriaId = idCategoria || (await idPorNome('categorias_financeiras', categoria));
    const formaPagamentoId = idFormaPagamento || (await idPorNome('formas_pagamento', formaPagamento));
    const dataAtual = new Date().toISOString().split('T')[0];

    if (tipoTransacao === 'DIVIDA') {
      const qtd = parcelasParaNumero(quantidadeParcelas);
      if (qtd === null) {
        return res.status(400).json({
          sucesso: false,
          mensagem: 'Uma dívida precisa ter de 2 a 360 parcelas. Para pagamento único, registre uma saída.'
        });
      }
      const centavosTotal = totalDividaEmCentavos(valorParcelaNum, qtd);
      if (centavosTotal === null) {
        return res.status(400).json({
          sucesso: false,
          mensagem: 'O total da dívida não pode ultrapassar R$ 999.999,99.',
        });
      }
      if (
        exigeComprovanteFinanceiro(centavosTotal) &&
        !Object.values(anexosValidados).some((lista) => lista.length > 0)
      ) {
        return res.status(400).json({
          sucesso: false,
          mensagem: 'Anexe um comprovante ou documento para lançamentos de R$ 10.000,00 ou mais.',
        });
      }

      if (idLocal) {
        etapa = 'idempotency_lookup_financing';
        const { data: existente, error: erroBuscaFinanciamento } = await supabase
          .from('financiamentos')
          .select('id')
          .eq('id_usuario', usuarioId)
          .eq('id_local', String(idLocal))
          .maybeSingle();
        if (erroBuscaFinanciamento) throw erroBuscaFinanciamento;

        if (existente) {
          logSync('supabase_existing_record', { remoteId: existente.id });
          await vincularComprovantesDivida(existente.id, usuarioId, anexosValidados);
          return res.status(200).json({
            sucesso: true,
            mensagem: 'Dívida e parcelas já cadastradas anteriormente.',
            financiamentoId: existente.id,
            jaExistente: true
          });
        }
      }

      const temQuitacao = valorQuitacaoAntecipada !== undefined &&
        valorQuitacaoAntecipada !== null &&
        String(valorQuitacaoAntecipada).trim() !== '';
      const valorQuitacaoCentavos = temQuitacao
        ? valorParaCentavos(valorQuitacaoAntecipada)
        : null;
      if (
        temQuitacao &&
        (valorQuitacaoCentavos === null || valorQuitacaoCentavos > centavosTotal)
      ) {
        return res.status(400).json({
          sucesso: false,
          mensagem: 'Informe uma quitação entre R$ 0,01 e o valor total da dívida.',
        });
      }
      const valorQuitacaoNum = valorQuitacaoCentavos === null ? null : valorQuitacaoCentavos / 100;
      const primeiraDataValida = vencimentoPrimeira || data || dataAtual;


      if (typeof supabase.rpc === 'function') {
        try {
          etapa = 'rpc_financing_insert';
          logSync('supabase_write_started');
          const { data: rpcResp, error: erroRpc } = await supabase.rpc('cadastrar_financiamento_com_parcelas', {
            p_id_usuario: usuarioId,
            p_descricao: descricao,
            p_valor_total: centavosTotal / 100,
            p_valor_parcela: valorParcelaNum,
            p_quantidade_parcelas: qtd,
            p_data_primeiro_vencimento: primeiraDataValida,
            p_valor_quitacao_antecipada: valorQuitacaoNum,
            p_credor: credor || null,
            p_id_categoria: categoriaId || null,
            p_id_forma_pagamento: formaPagamentoId || null,
            p_id_viagem: idViagem || null,
            p_id_local: idLocal ? String(idLocal) : null,
            p_data_lancamento: dataAtual
          });

          if (!erroRpc && rpcResp) {
            logSync('supabase_write_confirmed', { remoteId: rpcResp.financiamentoId });
            await vincularComprovantesDivida(rpcResp.financiamentoId, usuarioId, anexosValidados);
            const statusHttp = rpcResp.jaExistente ? 200 : 201;
            return res.status(statusHttp).json({
              sucesso: true,
              mensagem: rpcResp.mensagem || (rpcResp.jaExistente ? 'Dívida e parcelas já cadastradas anteriormente.' : 'Dívida e parcelas cadastradas com sucesso!'),
              financiamentoId: rpcResp.financiamentoId,
              jaExistente: Boolean(rpcResp.jaExistente)
            });
          }

          const codigoErro = erroRpc?.code;
          const msgErro = erroRpc?.message || '';
          const funcaoNaoExiste = codigoErro === '42883' || codigoErro === 'PGRST202' || /function.*does not exist/i.test(msgErro);
          if (!funcaoNaoExiste && erroRpc) {
            throw erroRpc;
          }
          if (funcaoNaoExiste) logSync('supabase_rpc_unavailable', { errorCode: codigoErro });
        } catch (eRpc) {
          const codigoErro = eRpc?.code;
          const msgErro = eRpc?.message || '';
          const funcaoNaoExiste = codigoErro === '42883' || codigoErro === 'PGRST202' || /function.*does not exist/i.test(msgErro);
          if (!funcaoNaoExiste) throw eRpc;
          logSync('supabase_rpc_unavailable', { errorCode: codigoErro });
        }
      }


      const payloadFinanciamento = {
        descricao,
        valor_total: centavosTotal / 100,
        valor_parcela: valorParcelaNum,
        quantidade_parcelas: qtd,
        data_primeiro_vencimento: primeiraDataValida,
        valor_quitacao_antecipada: valorQuitacaoNum,
        credor: credor || null,
        id_usuario: usuarioId,
        id_categoria: categoriaId,
        id_forma_pagamento: formaPagamentoId,
        ...(idLocal ? { id_local: String(idLocal) } : {})
      };

      etapa = 'financing_insert';
      logSync('supabase_write_started');
      let { data: financiamentoCriado, error: erroFinanciamento } = await supabase
        .from('financiamentos')
        .insert([payloadFinanciamento])
        .select()
        .single();

      if (erroFinanciamento && idLocal && erroFinanciamento.code === '23505') {
        const { data: existente, error: erroBuscaFinanciamento } = await supabase
          .from('financiamentos')
          .select('id')
          .eq('id_usuario', usuarioId)
          .eq('id_local', String(idLocal))
          .maybeSingle();
        if (erroBuscaFinanciamento) throw erroBuscaFinanciamento;

        if (existente) {
          return res.status(200).json({
            sucesso: true,
            mensagem: 'Dívida e parcelas já cadastradas anteriormente.',
            financiamentoId: existente.id,
            jaExistente: true
          });
        }
      }

      if (erroFinanciamento) throw erroFinanciamento;

      const financiamentoId = financiamentoCriado.id;
      logSync('supabase_financing_insert_confirmed', { remoteId: financiamentoId });
      const parcelasArray = [];
      const dataBase = new Date(`${primeiraDataValida}T12:00:00`);

      for (let i = 1; i <= qtd; i++) {
        parcelasArray.push({
          descricao: `${descricao} Parcela ${i}/${qtd}`,
          valor: valorParcelaNum,
          tipo: 'DIVIDA',
          id_categoria: categoriaId,
          id_forma_pagamento: formaPagamentoId,
          id_usuario: usuarioId,
          id_viagem: idViagem || null,
          data_lancamento: dataAtual,
          data_vencimento: dataBase.toISOString().split('T')[0],
          status: 'PENDENTE',
          id_financiamento: financiamentoId,
          comprovante_url: primeiroAnexo(anexosValidados.comprovantes) || primeiroAnexo(anexosValidados.documentos) || primeiroAnexo(anexosValidados.fotos),
          numero_parcela: i,
          total_parcelas: qtd
        });

        dataBase.setMonth(dataBase.getMonth() + 1);
      }

      etapa = 'installments_insert';
      logSync('supabase_write_started', { details: { quantidadeParcelas: parcelasArray.length } });
      const { error: erroParcelas } = await supabase
        .from('lancamentos_financeiros')
        .insert(parcelasArray);

      if (erroParcelas) {
        await supabase.from('financiamentos').delete().eq('id', financiamentoId);
        throw erroParcelas;
      }

      logSync('supabase_installments_insert_confirmed', { remoteId: financiamentoId });
      return res.status(201).json({
        sucesso: true,
        mensagem: 'Dívida e parcelas cadastradas com sucesso!',
        financiamentoId
      });
    }

    const status = estadoOuStatus ? String(estadoOuStatus).toUpperCase() : 'PAGO';

    if (idLocal) {
      etapa = 'idempotency_lookup_transaction';
      const { data: existente, error: erroBuscaLancamento } = await supabase
        .from('lancamentos_financeiros')
        .select('*')
        .eq('id_usuario', usuarioId)
        .eq('id_local', String(idLocal))
        .maybeSingle();
      if (erroBuscaLancamento) throw erroBuscaLancamento;

      if (existente) {
        logSync('supabase_existing_record', { remoteId: existente.id });
        const lancamentoExistente = await complementarAnexosLancamentoExistente(
          existente,
          usuarioId,
          anexosValidados
        );
        return res.status(200).json({
          sucesso: true,
          mensagem: `${tipoTransacao === 'ENTRADA' ? 'Entrada' : 'Saída'} já cadastrada anteriormente.`,
          lancamento: lancamentoExistente,
          jaExistente: true
        });
      }
    }

    const payloadLancamento = {
      descricao,
      valor: valorParcelaNum,
      tipo: tipoTransacao,
      id_categoria: categoriaId,
      id_forma_pagamento: formaPagamentoId,
      id_usuario: usuarioId,
      id_viagem: idViagem || null,
      data_lancamento: data || dataAtual,
      data_vencimento: data || dataAtual,
      data_pagamento: status === 'PAGO' ? (data || dataAtual) : null,
      status,
      comprovante_url: primeiroAnexo(anexosValidados.comprovantes),
      foto_url: primeiroAnexo(anexosValidados.fotos),
      documento_url: primeiroAnexo(anexosValidados.documentos),
      ...(idLocal ? { id_local: String(idLocal) } : {})
    };

    etapa = 'transaction_insert';
    logSync('supabase_write_started');
    let { data: lancamentoCriado, error: erroLancamento } = await supabase
      .from('lancamentos_financeiros')
      .insert([payloadLancamento])
      .select()
      .single();

    if (erroLancamento && idLocal && erroLancamento.code === '23505') {
      const { data: existente, error: erroBuscaLancamento } = await supabase
        .from('lancamentos_financeiros')
        .select('*')
        .eq('id_usuario', usuarioId)
        .eq('id_local', String(idLocal))
        .maybeSingle();
      if (erroBuscaLancamento) throw erroBuscaLancamento;

      if (existente) {
        const lancamentoExistente = await complementarAnexosLancamentoExistente(
          existente,
          usuarioId,
          anexosValidados
        );
        return res.status(200).json({
          sucesso: true,
          mensagem: `${tipoTransacao === 'ENTRADA' ? 'Entrada' : 'Saída'} já cadastrada anteriormente.`,
          lancamento: lancamentoExistente,
          jaExistente: true
        });
      }
    }

    if (erroLancamento) throw erroLancamento;

    logSync('supabase_write_confirmed', { remoteId: lancamentoCriado.id });
    return res.status(201).json({
      sucesso: true,
      mensagem: `${tipoTransacao === 'ENTRADA' ? 'Entrada' : 'Saída'} cadastrada com sucesso!`,
      lancamento: lancamentoCriado
    });
  } catch (error) {
    logSync('supabase_or_controller_error', {
      httpStatus: 500,
      errorCode: error?.code || error?.name,
    });
    return res.status(500).json({
      sucesso: false,
      mensagem: 'Erro interno ao salvar no banco de dados.'
    });
  }
};

const listarParcelasPendentes = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('lancamentos_financeiros')
      .select('*')
      .eq('id_financiamento', id)
      .eq('status', 'PENDENTE')
      .order('numero_parcela', { ascending: true });

    if (error) throw error;

    return res.status(200).json({ sucesso: true, parcelasPendentes: data });
  } catch (error) {
    console.error('Erro ao listar parcelas pendentes:', error);
    return res.status(500).json({ sucesso: false, erro: 'Erro interno ao consultar parcelas.' });
  }
};

const obterResumoGeral = async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('lancamentos_financeiros')
      .select('*');

    if (error) throw error;

    const now = new Date();
    const mesAtual = req.query.mes ? parseInt(req.query.mes, 10) : (now.getMonth() + 1);
    const anoAtual = req.query.ano ? parseInt(req.query.ano, 10) : now.getFullYear();

    let somaTotalEntradas = 0;
    let somaTotalSaidas = 0;
    let somaParcelasDivida = 0;

    let dividasPendentes = 0;
    let dividasPagas = 0;

    const itensDetalhados = [];

    for (const item of (data || [])) {
      const tipo = (item.tipo || '').toUpperCase().trim();
      const status = (item.status || '').toUpperCase().trim();
      const valor = Number(item.valor) || 0;
      const totalParcelas = Number(item.total_parcelas) > 0 ? Number(item.total_parcelas) : 1;

      const dataRef = item.data_pagamento || item.data_vencimento || item.data_lancamento;
      let itemAno = null;
      let itemMes = null;
      if (dataRef) {
        const parts = String(dataRef).split('T')[0].split('-');
        if (parts.length >= 2) {
          itemAno = parseInt(parts[0], 10);
          itemMes = parseInt(parts[1], 10);
        }
      }

      const isMesAtual = (itemMes === mesAtual && itemAno === anoAtual);

      if (tipo === 'ENTRADA') {
        somaTotalEntradas += valor;
        itensDetalhados.push({
          id: item.id,
          idLocal: item.id_local || null,
          descricao: item.descricao,
          tipo: 'ENTRADA',
          valor,
          status,
          data: dataRef
        });
      } else if (tipo === 'SAIDA') {
        somaTotalSaidas += valor;
        itensDetalhados.push({
          id: item.id,
          idLocal: item.id_local || null,
          descricao: item.descricao,
          tipo: 'SAIDA',
          valor,
          status,
          data: dataRef
        });
      } else if (tipo === 'DIVIDA') {
        const valorParcela = valor / totalParcelas;

        if (status === 'PENDENTE') {
          somaParcelasDivida += valorParcela;
          dividasPendentes += valorParcela;
          itensDetalhados.push({
            id: item.id,
            idLocal: item.id_local || null,
            descricao: item.descricao,
            tipo: 'DIVIDA',
            status: 'PENDENTE',
            valorTotal: valor,
            totalParcelas,
            numeroParcela: item.numero_parcela,
            valorParcela,
            data: dataRef,
            contabilizado: true
          });
        } else if (status === 'PAGO') {
          if (isMesAtual) {
            somaParcelasDivida += valorParcela;
            dividasPagas += valorParcela;
            itensDetalhados.push({
              id: item.id,
              descricao: item.descricao,
              tipo: 'DIVIDA',
              status: 'PAGO',
              valorTotal: valor,
              totalParcelas,
              numeroParcela: item.numero_parcela,
              valorParcela,
              data: dataRef,
              contabilizado: true
            });
          }
        }
      }
    }

    const totalEntradas = Number(somaTotalEntradas.toFixed(2));
    const totalSaidasCalculado = Number((somaTotalSaidas + somaParcelasDivida).toFixed(2));

    return res.status(200).json({
      sucesso: true,
      mes: mesAtual,
      ano: anoAtual,
      totalEntradas,
      totalSaidas: totalSaidasCalculado,
      detalhes: {
        somaEntradas: Number(somaTotalEntradas.toFixed(2)),
        somaSaidas: Number(somaTotalSaidas.toFixed(2)),
        somaParcelasDivida: Number(somaParcelasDivida.toFixed(2)),
        dividasPendentes: Number(dividasPendentes.toFixed(2)),
        dividasPagas: Number(dividasPagas.toFixed(2))
      },
      itens: itensDetalhados
    });
  } catch (error) {
    console.error('Erro ao obter resumo financeiro:', error);
    return res.status(500).json({
      sucesso: false,
      mensagem: 'Erro interno ao consultar resumo financeiro.'
    });
  }
};

const obterVisaoGeralFrota = async (req, res) => {
  try {
    const [{ data: lancamentos, error: erroLanc }, { data: categorias, error: erroCats }, { data: viagens, error: erroViag }] =
      await Promise.all([
        supabase.from('lancamentos_financeiros').select('*'),
        supabase.from('categorias_financeiras').select('*'),
        supabase.from('viagens').select('*')
      ]);

    if (erroLanc) throw erroLanc;
    if (erroCats) throw erroCats;
    if (erroViag) throw erroViag;

    const catMap = Object.fromEntries((categorias || []).map((c) => [c.id, c]));

    const viagensEmAndamento = (viagens || []).filter(
      (v) => (v.status || '').toUpperCase().trim() === 'EM_ANDAMENTO'
    );
    const veiculosEmRota = new Set(
      viagensEmAndamento.map((viagem) => viagem.id_veiculo).filter(Boolean)
    ).size;

    const agora = new Date();
    const diasParam = Math.max(1, parseInt(req.query.dias || req.query.periodo, 10) || 7);
    const seteDiasAtras = new Date(agora.getTime() - diasParam * 24 * 60 * 60 * 1000);
    const seteDiasAtrasStr = seteDiasAtras.toISOString().split('T')[0];

    const todasDespesas = (lancamentos || []).filter((item) => {
      const tipo = (item.tipo || '').toUpperCase().trim();
      const status = (item.status || '').toUpperCase().trim();
      if (tipo === 'DIVIDA') return status === 'PAGO';
      return tipo === 'SAIDA';
    });

    const despesas7Dias = todasDespesas.filter((item) => {
      const dataRef = dataDoLancamento(item);
      if (!dataRef) return false;
      return String(dataRef).split('T')[0] >= seteDiasAtrasStr;
    });

    const despesasBase = despesas7Dias;

    const grupos = {};
    for (const item of despesasBase) {
      const cat = catMap[item.id_categoria];
      let nome = 'Outros';
      if (cat && cat.nome) {
        nome = cat.nome.split('/')[0].trim();
      } 



      if (nome.length > 18) {
        nome = nome.substring(0, 18).trim() + '...';
      }

      const valor = Number(item.valor) || 0;
      if (!grupos[nome]) {
        grupos[nome] = { nome, valor: 0 };
      }
      grupos[nome].valor += valor;
    }

    const categoriasOrdenadas = Object.values(grupos)
      .sort((a, b) => b.valor - a.valor)
      .slice(0, 5);

    const totalDespesas = despesasBase.reduce((acc, i) => acc + (Number(i.valor) || 0), 0);
    const baseCalculo = totalDespesas > 0 ? totalDespesas : 1;

    const top5 = categoriasOrdenadas.map((cat, idx) => {
      const pctExata = (cat.valor / baseCalculo) * 100;
      return {
        id: idx + 1,
        nome: cat.nome,
        valor: Number(cat.valor.toFixed(2)),
        porcentagem: Math.round(pctExata),
        porcentagemExata: Number(pctExata.toFixed(2))
      };
    });



    const concluidasPeriodo = viagensConcluidasNoPeriodo(viagens, seteDiasAtrasStr);
    const kmRodados = somarKm(concluidasPeriodo);
    const custoKm = custoPorKm(totalDespesas, kmRodados);

    const kmFormatado = Math.round(kmRodados).toLocaleString('pt-BR');
    const custoKmFormatado = `R$${custoKm.toFixed(2).replace('.', ',')}`;

    res.set('Cache-Control', 'no-store');
    return res.status(200).json({
      sucesso: true,
      periodoDias: diasParam,
      veiculosEmRota,
      kmRodados: arredondar(kmRodados),
      kmRodadosFormatado: kmFormatado,
      custoPorKm: arredondar(custoKm),
      custoPorKmFormatado: custoKmFormatado,
      totalDespesas: Number(totalDespesas.toFixed(2)),
      despesas: top5
    });
  } catch (error) {
    console.error('Erro ao obter visão geral da frota:', error);
    return res.status(500).json({
      sucesso: false,
      mensagem: 'Erro interno ao consultar dados da frota.'
    });
  }
};

export {
  cadastrarTransacao,
  listarParcelasPendentes,
  obterResumoGeral,
  listarAtividadesRecentes,
  obterVisaoGeralFrota
};

export default {
  cadastrarTransacao,
  listarParcelasPendentes,
  obterResumoGeral,
  listarAtividadesRecentes,
  obterVisaoGeralFrota
};

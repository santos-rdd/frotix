import Text from '../robotoText.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Dimensions,
  Platform,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { WebView } from 'react-native-webview';
import { listarPosicoesViagem, listarViagensEmAndamento } from '../../services/frotix.js';
import {
  calcularGeometriaDaPosicao,
  obterCoordenadas,
} from '../../services/roteamentoService.js';
import {
  calcularRotaReferenciaHistorica,
  criarControladorRota,
  obterPosicaoHistoricaParaRotaReferencia,
} from '../../services/routeProgressService.js';
import {
  PARAMETROS_CAMERA_RASTREAMENTO,
  SCRIPT_CALCULAR_CENTRO_CAMERA,
  SCRIPT_DECISOR_CAMERA_RASTREAMENTO,
  SCRIPT_INTERACAO_MAPA,
  SCRIPT_RECENTRALIZAR_MAPA_GESTAO,
} from '../../services/mapCameraService.js';
import {
  classificarPosicaoGps,
  formatarAtrasoSincronizacaoGps,
  formatarHorarioPosicaoGps,
  formatarIdadePosicaoGps,
  filtrarRotasAtivas,
  montarMarcadoresRota,
  obterPontosRecentralizacao,
  selecionarUltimasPosicoesConhecidas,
} from '../../services/mapPresentationService.js';
import {
  LEAFLET_RESOURCES_HTML,
  MAP_WEBVIEW_USER_AGENT,
  SCRIPT_CONFIGURAR_CAMADA_TILES,
} from '../../services/mapTilesService.js';

const { width } = Dimensions.get('window');
const MAP_WIDTH = width - 40;
const MAP_HEIGHT = 480;
const MENSAGEM_POSICAO_AUSENTE = 'Ainda não há uma posição GPS registrada pelo servidor para esta viagem. O rastreamento pode não ter sido iniciado ou o dispositivo ainda pode não ter sincronizado uma posição.';
const MENSAGEM_CONSULTANDO_POSICOES = 'Consultando posições GPS...';
const MENSAGEM_SEM_VIAGENS_ATIVAS = 'Não há viagens em andamento para monitorar.';

function mensagemStatusPosicaoGps(estado, motoristaAssociado) {
  if (!motoristaAssociado) return 'Esta viagem não possui motorista associado.';
  if (estado.estado === 'sem_posicao') return MENSAGEM_POSICAO_AUSENTE;
  if (estado.estado === 'motorista_divergente') {
    return 'A posição GPS está vinculada a um motorista diferente do associado à viagem e não será exibida.';
  }
  if (estado.estado === 'coordenadas_invalidas') {
    return 'O último registro da viagem não contém coordenadas GPS válidas.';
  }
  if (estado.estado === 'horario_indisponivel' || estado.estado === 'horario_futuro') {
    return 'O horário do registro está indisponível ou inválido; não é possível confirmar se esta posição ainda é atual.';
  }

  const horario = formatarHorarioPosicaoGps(estado.timestamp);
  const idade = formatarIdadePosicaoGps(estado.idadeMs);
  const registro = `Última posição registrada em ${horario} (${idade}).`;
  const atraso = formatarAtrasoSincronizacaoGps(estado.atrasoTransmissaoMs);
  const diagnosticoAtraso = atraso
    ? ` O servidor recebeu esse registro com atraso de ${atraso}.`
    : '';
  if (estado.estado === 'desatualizada') {
    return `${registro} Este é o último local conhecido e não confirma a localização atual.${diagnosticoAtraso}`;
  }
  if (estado.estado === 'fora_limite_recalculo') {
    return `${registro} Posição ainda recente, mas fora do limite de 90 segundos para recálculo da rota.${diagnosticoAtraso}`;
  }
  if (!estado.precisaoAceita) {
    const motivo = Number.isFinite(estado.precisao)
      ? `Precisão acima do limite de 100 m (${Math.round(estado.precisao)} m).`
      : 'Precisão GPS indisponível.';
    return `${registro} ${motivo} A posição não foi usada para recalcular a rota.${diagnosticoAtraso}`;
  }
  return `${registro}${diagnosticoAtraso}`;
}

function rotuloStatusPosicaoGps(estado, modoMotorista, motoristaAssociado) {
  if (!motoristaAssociado) return 'SEM MOTORISTA';
  if (estado.estado === 'desatualizada') return 'POSIÇÃO DESATUALIZADA';
  if (estado.estado === 'fora_limite_recalculo') return 'POSIÇÃO RECENTE';
  if (estado.estado === 'horario_indisponivel' || estado.estado === 'horario_futuro') {
    return 'HORÁRIO INDISPONÍVEL';
  }
  if (estado.estado === 'coordenadas_invalidas') return 'COORDENADAS INVÁLIDAS';
  if (estado.estado === 'motorista_divergente') return 'MOTORISTA DIVERGENTE';
  if (estado.estado === 'sem_posicao') return 'SEM POSIÇÃO GPS';
  if (!estado.precisaoAceita) return 'PRECISÃO INSUFICIENTE';
  return modoMotorista ? 'GPS DA VIAGEM' : 'LOCALIZAÇÃO ATUAL';
}

function generateLeafletHTML(monitorarTodas = false, modoMotorista = false) {
  const parametrosCamera = JSON.stringify(PARAMETROS_CAMERA_RASTREAMENTO);
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=yes" />
  ${LEAFLET_RESOURCES_HTML}
  <style>
    html, body, #map {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      background: #121212;
      overflow: hidden;
      font-family: Roboto, sans-serif;
    }
    .leaflet-popup-content-wrapper {
      background: rgba(18, 18, 18, 0.95);
      color: #FFFFFF;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.2);
      font-size: 13px;
      padding: 4px;
    }
    .leaflet-popup-tip {
      background: rgba(18, 18, 18, 0.95);
    }
    .leaflet-marker-icon.frotix-marker-chegada {
      filter: hue-rotate(-90deg);
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    ${SCRIPT_DECISOR_CAMERA_RASTREAMENTO}
    ${SCRIPT_CALCULAR_CENTRO_CAMERA}
    ${SCRIPT_RECENTRALIZAR_MAPA_GESTAO}
    ${SCRIPT_INTERACAO_MAPA}
    const PARAMETROS_CAMERA_RASTREAMENTO = ${parametrosCamera};
    const monitoramentoTodas = ${JSON.stringify(monitorarTodas)};
    const modoMotoristaMapa = ${JSON.stringify(modoMotorista)};
    let mapa = null;
    let marcadores = null;
    let camadaRotas = null;
    let camadaExtremos = null;
    let iconeChegada = null;
    let ultimaPosicao = null;
    let pontosRotas = [];
    let pontosMarcadoresRota = [];
    let idsRotas = [];
    let assinaturaRotasEnquadradas = '';
    let enquadramentoComPosicaoFeito = false;
    let acompanhamentoAtivo = modoMotoristaMapa && !monitoramentoTodas;
    let usuarioMoveuMapa = false;
    let ultimaInteracaoManualEm = null;
    let movimentoProgramatico = false;
    const reportar = (status) => {
      const mensagem = { tipo: 'mapa', status };
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(mensagem));
      } else if (window.parent !== window) {
        window.parent.postMessage(mensagem, '*');
      }
    };
    window.reportarStatusMapa = reportar;
    if (window.__frotixLeafletCssUnavailable || window.__frotixLeafletJsUnavailable) {
      reportar('leaflet_indisponivel');
    }

    let interacaoMapaAtiva = false;
    function reportarInteracaoMapa(ativa) {
      if (interacaoMapaAtiva === ativa) return;
      interacaoMapaAtiva = ativa;
      const mensagem = { tipo: 'interacaoMapa', ativa };
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(mensagem));
      } else if (window.parent !== window) {
        window.parent.postMessage(mensagem, '*');
      }
    }

    conectarInteracaoMapa(document.getElementById('map'), window, reportarInteracaoMapa);
    window.onerror = () => reportar('erro_script');

    function executarMovimentoProgramatico(acao) {
      movimentoProgramatico = true;
      try {
        acao();
      } finally {
        movimentoProgramatico = false;
      }
    }

    function pausarAcompanhamentoManual() {
      if (movimentoProgramatico) return;
      if (!modoMotoristaMapa || monitoramentoTodas) {
        usuarioMoveuMapa = true;
        return;
      }
      acompanhamentoAtivo = false;
      ultimaInteracaoManualEm = Date.now();
    }

    function garantirMapa(coordenadaInicial) {
      if (mapa) return;
      mapa = L.map('map', { zoomControl: true, attributionControl: true })
        .setView(coordenadaInicial, 14);
      ${SCRIPT_CONFIGURAR_CAMADA_TILES}
      marcadores = L.layerGroup().addTo(mapa);
      camadaRotas = L.layerGroup().addTo(mapa);
      camadaExtremos = L.layerGroup().addTo(mapa);
      iconeChegada = new L.Icon.Default({ className: 'frotix-marker-chegada' });
      mapa.on('movestart zoomstart', pausarAcompanhamentoManual);
    }

    function aplicarCamera(decisao) {
      if (!mapa || decisao?.acao !== 'acompanhar') return false;
      const centro = calcularCentroCamera(mapa, decisao, L.point);
      if (
        Math.abs(mapa.getZoom() - decisao.zoom) < 0.1 &&
        mapa.getCenter().distanceTo(centro) < decisao.distanciaMinimaMovimentoMetros
      ) {
        return false;
      }
      executarMovimentoProgramatico(() => {
        mapa.setView(centro, decisao.zoom, {
          animate: Boolean(mapa._loaded),
          duration: decisao.duracaoAnimacaoSegundos,
        });
      });
      return true;
    }

    function atualizarCameraRastreamento() {
      if (!modoMotoristaMapa) {
        return { acao: 'ignorar', motivo: 'perfil_sem_acompanhamento' };
      }
      const decisao = decidirCameraRastreamento(
        ultimaPosicao,
        {
          monitorarTodas: monitoramentoTodas,
          acompanhamentoAtivo,
          ultimaInteracaoManualEm,
        },
        Date.now(),
        PARAMETROS_CAMERA_RASTREAMENTO
      );
      if (decisao.acao !== 'acompanhar') return decisao;
      acompanhamentoAtivo = true;
      aplicarCamera(decisao);
      return decisao;
    }

    function enquadrarPontos(pontos, zoomMaximo = null) {
      if (pontos.length > 1) {
        const opcoes = { padding: [50, 50] };
        if (zoomMaximo !== null) opcoes.maxZoom = zoomMaximo;
        executarMovimentoProgramatico(() =>
          mapa.fitBounds(L.latLngBounds(pontos), opcoes)
        );
      } else if (pontos.length === 1) {
        executarMovimentoProgramatico(() =>
          mapa.setView(pontos[0], Math.max(mapa.getZoom(), 14))
        );
      }
      enquadramentoComPosicaoFeito = true;
    }

    function horarioDaPosicao(posicao) {
      const horario = posicao.registradaEm || posicao.registrada_em || posicao.timestamp;
      return typeof horario === 'number' ? horario : Date.parse(horario || '');
    }

    function coordenadasValidas(coordenadas) {
      return Array.isArray(coordenadas)
        ? coordenadas.filter((p) =>
          Array.isArray(p) &&
          p.length >= 2 &&
          Number.isFinite(p[0]) && p[0] >= -90 && p[0] <= 90 &&
          Number.isFinite(p[1]) && p[1] >= -180 && p[1] <= 180
        )
        : [];
    }

    function atualizarPosicoes(coordenadas) {
      if (!Array.isArray(coordenadas)) return;
      const validas = coordenadas.filter((p) =>
        Number.isFinite(p.latitude) && p.latitude >= -90 && p.latitude <= 90 &&
        Number.isFinite(p.longitude) && p.longitude >= -180 && p.longitude <= 180
      );
      marcadores.clearLayers();
      ultimaPosicao = null;
      if (validas.length === 0) return;

      const posicoesComData = validas.filter((posicao) =>
        Number.isFinite(horarioDaPosicao(posicao))
      );
      ultimaPosicao = posicoesComData.length
        ? posicoesComData.reduce((maisRecente, posicao) =>
          horarioDaPosicao(posicao) > horarioDaPosicao(maisRecente)
            ? posicao
            : maisRecente
        )
        : validas[validas.length - 1];

      garantirMapa([validas[0].latitude, validas[0].longitude]);

      validas.forEach((posicao) => {
        const rotulo = document.createElement('span');
        rotulo.textContent = posicao.rotulo || 'Posição GPS registrada';
        L.marker([posicao.latitude, posicao.longitude]).addTo(marcadores).bindPopup(rotulo);
      });

      const decisaoCamera = atualizarCameraRastreamento();
      if (monitoramentoTodas) {
        if (!enquadramentoComPosicaoFeito) {
          enquadrarPontos(
            pontosRotas.concat(
              pontosMarcadoresRota,
              validas.map((p) => [p.latitude, p.longitude])
            ),
            modoMotoristaMapa ? null : 15
          );
        }
      } else if (
        decisaoCamera.acao !== 'acompanhar' &&
        decisaoCamera.acao !== 'pausada' &&
        !enquadramentoComPosicaoFeito
      ) {
        enquadrarPontos(
          pontosRotas.concat(
            pontosMarcadoresRota,
            validas.map((p) => [p.latitude, p.longitude])
          ),
          modoMotoristaMapa ? null : 15
        );
      } else if (decisaoCamera.acao === 'acompanhar') {
        enquadramentoComPosicaoFeito = true;
      }
      reportar('disponivel');
    }

    function atualizarRotasPlanejadas(rotas, marcadoresRota = []) {
      const validas = Array.isArray(rotas)
        ? rotas.map((rota) => ({
          id: String(rota?.id ?? ''),
          destino: String(rota?.destino ?? 'Destino / chegada'),
          pontos: coordenadasValidas(rota?.coordenadas),
        })).filter((rota) => rota.pontos.length >= 2)
        : [];
      const marcadoresValidos = Array.isArray(marcadoresRota)
        ? marcadoresRota.filter((marcador) =>
          coordenadasValidas([marcador?.coordenadas]).length === 1
        )
        : [];
      const idsAtuais = validas.map((rota) => rota.id);
      const conjuntoRotasAlterado = idsAtuais.length !== idsRotas.length ||
        idsAtuais.some((id) => !idsRotas.includes(id));
      idsRotas = idsAtuais;
      pontosRotas = validas.flatMap((rota) => rota.pontos);

      if (pontosRotas.length > 0) garantirMapa(pontosRotas[0]);
      if (!mapa) return;
      camadaRotas.clearLayers();
      camadaExtremos.clearLayers();
      pontosMarcadoresRota = marcadoresValidos.map((marcador) => marcador.coordenadas);
      validas.forEach((rota) => {
        L.polyline(rota.pontos, {
          color: '#2541EF',
          weight: 5,
          opacity: 0.9,
          dashArray: '10 8',
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(camadaRotas);
      });
      marcadoresValidos.forEach((marcador) => {
        const rotulo = document.createElement('span');
        rotulo.textContent = marcador.rotulo || 'Destino / chegada';
        const opcoes = marcador.tipo === 'destino' ? { icon: iconeChegada } : {};
        L.marker(marcador.coordenadas, opcoes)
          .addTo(camadaExtremos)
          .bindPopup(rotulo);
      });

      const pontosParaEnquadrar = pontosRotas.concat(
        pontosMarcadoresRota,
        ultimaPosicao ? [[ultimaPosicao.latitude, ultimaPosicao.longitude]] : []
      );
      if (pontosRotas.length === 0) {
        assinaturaRotasEnquadradas = '';
        if (!modoMotoristaMapa && !usuarioMoveuMapa && pontosParaEnquadrar.length > 0) {
          enquadrarPontos(pontosParaEnquadrar, 15);
        }
        reportar('disponivel');
        return;
      }

      if (!modoMotoristaMapa) {
        const assinaturaRotas = validas
          .map((rota) => rota.id + ':' + JSON.stringify(rota.pontos))
          .sort()
          .join('|') + ':' + JSON.stringify(pontosMarcadoresRota);
        if (
          !usuarioMoveuMapa &&
          (!enquadramentoComPosicaoFeito || assinaturaRotas !== assinaturaRotasEnquadradas)
        ) {
          executarMovimentoProgramatico(() =>
            mapa.fitBounds(L.latLngBounds(pontosParaEnquadrar), { padding: [50, 50], maxZoom: 15 })
          );
        }
        assinaturaRotasEnquadradas = assinaturaRotas;
        enquadramentoComPosicaoFeito = true;
      } else if (monitoramentoTodas) {
        if (!enquadramentoComPosicaoFeito || conjuntoRotasAlterado) {
          executarMovimentoProgramatico(() =>
            mapa.fitBounds(L.latLngBounds(pontosParaEnquadrar), { padding: [50, 50] })
          );
        }
        enquadramentoComPosicaoFeito = true;
      } else {
        const decisaoCamera = atualizarCameraRastreamento();
        if (decisaoCamera.acao === 'acompanhar') {
          enquadramentoComPosicaoFeito = true;
        } else if (
          decisaoCamera.acao !== 'pausada' &&
          !enquadramentoComPosicaoFeito
        ) {
          enquadrarPontos(pontosParaEnquadrar);
        }
      }
      reportar('disponivel');
    }

    function recentralizarMapaMotorista() {
      if (!mapa || !ultimaPosicao) return;
      const decisao = decidirCameraRastreamento(
        ultimaPosicao,
        { acompanhamentoAtivo: true, monitorarTodas: false },
        Date.now(),
        PARAMETROS_CAMERA_RASTREAMENTO
      );
      if (decisao.acao !== 'acompanhar') return;
      acompanhamentoAtivo = true;
      ultimaInteracaoManualEm = null;
      aplicarCamera(decisao);
    }

    window.recentralizarMapaGestao = recentralizarMapaGestao;
    window.setGpsPositions = atualizarPosicoes;
    window.setPlannedRoutes = (dados) => {
      const rotas = Array.isArray(dados) ? dados : dados?.rotas;
      atualizarRotasPlanejadas(rotas, dados?.marcadores);
    };
    window.setMapData = (dados) => {
      atualizarPosicoes(dados?.coordenadas);
      atualizarRotasPlanejadas(dados?.rotasPlanejadas, dados?.marcadoresRota);
    };
    window.recentralizarGps = recentralizarMapaMotorista;
    window.addEventListener('message', (evento) => {
      const dados = evento.data;
      if (dados?.tipo === 'dadosMapa') window.setMapData(dados);
      if (dados?.tipo === 'posicoes') atualizarPosicoes(dados.coordenadas);
      if (dados?.tipo === 'rotasPlanejadas') {
        atualizarRotasPlanejadas(dados.rotas, dados.marcadores);
      }
      if (dados?.tipo === 'recentralizar') recentralizarMapaMotorista();
      if (dados?.tipo === 'recentralizarGestao') recentralizarMapaGestao(dados.pontos);
    });
  </script>
</body>
</html>
`;
}

export default function MapCardWithButton({
  onButtonPress,
  viagem,
  modoMotorista = false,
  posicaoLocal = null,
  erroRastreamento = null,
  monitorarTodas = false,
  exibirBotao = true,
  onMapInteractionChange,
}) {
  const [posicoesRemotas, setPosicoesRemotas] = useState([]);
  const [erroMapa, setErroMapa] = useState(null);
  const [erroTiles, setErroTiles] = useState(null);
  const [consultaPosicoesConcluida, setConsultaPosicoesConcluida] = useState(false);
  const [iframeCarregado, setIframeCarregado] = useState(false);
  const [agora, setAgora] = useState(Date.now());
  const [rotasPlanejadas, setRotasPlanejadas] = useState([]);
  const [referenciasOrigem, setReferenciasOrigem] = useState([]);
  const rotasPlanejadasRef = useRef(rotasPlanejadas);
  const webViewRef = useRef(null);
  const iframeRef = useRef(null);
  const controladoresRotaRef = useRef(new Map());
  const diagnosticosRotaRef = useRef(new Map());
  const motoristaPorViagemRef = useRef(new Map());
  const tentativasRotaHistoricaRef = useRef(new Map());
  const viagensAtuaisRef = useRef(new Map());
  const mapaProntoRef = useRef(false);
  const recentralizacaoPendenteRef = useRef(false);
  const pontosRecentralizacaoRef = useRef([]);
  rotasPlanejadasRef.current = rotasPlanejadas;

  const viagemAtiva = Boolean(viagem) &&
    (!viagem.status || ['em_transito', 'EM_ANDAMENTO'].includes(viagem.status));
  const deveExibirMapa = monitorarTodas || viagemAtiva;

  useEffect(() => {
    if (posicoesRemotas.length === 0 && !posicaoLocal) return undefined;
    const timer = setInterval(() => setAgora(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [posicaoLocal, posicoesRemotas.length]);

  useFocusEffect(
    useCallback(() => {
      if (modoMotorista || !deveExibirMapa) {
        setPosicoesRemotas([]);
        return undefined;
      }

      let ativo = true;
      let timer;
      setConsultaPosicoesConcluida(false);
      const atualizar = async () => {
        try {
          let resultado;
          if (monitorarTodas) {
            const [viagensAtivas, posicoesAtuais] = await Promise.all([
              listarViagensEmAndamento(),
              listarPosicoesViagem(),
            ]);
            const posicoesPorViagem = new Map(
              (Array.isArray(posicoesAtuais) ? posicoesAtuais : [])
                .map((posicao) => [String(posicao.viagemId || posicao.id_viagem), posicao])
            );
            resultado = (Array.isArray(viagensAtivas) ? viagensAtivas : []).map((viagemAtiva) => {
              const posicao = posicoesPorViagem.get(String(viagemAtiva.id));
              return {
                ...viagemAtiva,
                ...posicao,
                id: viagemAtiva.id,
                viagemId: viagemAtiva.id,
                origem: viagemAtiva.origem,
                destino: viagemAtiva.destino,
                motorista: viagemAtiva.motorista,
                placa: viagemAtiva.placa,
                temPosicaoGps: Boolean(posicao),
                latitude: posicao?.latitude ?? null,
                longitude: posicao?.longitude ?? null,
                registrada_em: posicao?.registrada_em ?? null,
              };
            });
          } else {
            resultado = await listarPosicoesViagem(viagem.id);
          }
          if (ativo) {
            setPosicoesRemotas(Array.isArray(resultado) ? resultado : []);
            setErroMapa(null);
            setConsultaPosicoesConcluida(true);
          }
        } catch {
          if (ativo) {
            setErroMapa('Não foi possível atualizar as posições pelo servidor.');
            setConsultaPosicoesConcluida(true);
          }
        } finally {
          if (ativo) timer = setTimeout(atualizar, 15_000);
        }
      };

      atualizar();
      return () => {
        ativo = false;
        if (timer) clearTimeout(timer);
      };
    }, [deveExibirMapa, modoMotorista, monitorarTodas, viagem?.id])
  );

  const posicoes = useMemo(() => {
    if (modoMotorista) {
      if (!posicaoLocal || !viagem?.id) return [];
      return [{
        latitude: posicaoLocal.latitude,
        longitude: posicaoLocal.longitude,
        motorista: viagem.motorista,
        placa: viagem.placa,
        origem: viagem.origem,
        destino: viagem.destino,
        registrada_em: posicaoLocal.registradaEm ?? posicaoLocal.timestamp ?? null,
        precisao: posicaoLocal.precisao ?? posicaoLocal.accuracy ?? null,
        rotulo: 'Sua posição GPS',
      }];
    }
    if (monitorarTodas || !viagem?.id) return posicoesRemotas;
    return posicoesRemotas.filter((posicao) =>
      String(posicao.viagemId || posicao.id_viagem || '') === String(viagem.id)
    );
  }, [modoMotorista, monitorarTodas, posicaoLocal, posicoesRemotas, viagem]);

  const posicoesConhecidas = useMemo(
    () => modoMotorista ? posicoes : selecionarUltimasPosicoesConhecidas(posicoes),
    [modoMotorista, posicoes]
  );
  const coordenadas = useMemo(
    () => posicoesConhecidas
      .map((posicao) => {
        const estado = classificarPosicaoGps(posicao, agora);
        if (!estado.coordenadas || estado.estado === 'motorista_divergente') return null;
        return {
          ...estado.coordenadas,
          registradaEm: posicao.registrada_em || posicao.registradaEm || posicao.timestamp || null,
          recebida_em: posicao.recebida_em || posicao.recebidaEm || null,
          precisao: posicao.precisao ?? posicao.precisao_m ?? posicao.accuracy ?? null,
          viagemId: posicao.viagemId || posicao.id_viagem || viagem?.id || null,
          rotulo: modoMotorista
            ? 'Sua posição GPS'
            : [posicao.motorista, posicao.placa, posicao.origem, posicao.destino].filter(Boolean).join(' · '),
        };
      })
      .filter(Boolean),
    [agora, modoMotorista, posicoesConhecidas, viagem?.id]
  );
  const viagensComTrajeto = useMemo(() => {
    const viagens = monitorarTodas
      ? posicoesRemotas
      : (viagemAtiva && viagem ? [viagem] : []);
    return viagens.filter((item) => item?.viagemId || item?.id).map((item) => {
      const id = String(item.viagemId || item.id);
      let posicao;
      if (modoMotorista) {
        posicao = posicaoLocal
          ? {
            latitude: posicaoLocal.latitude,
            longitude: posicaoLocal.longitude,
            precisao: posicaoLocal.precisao ?? posicaoLocal.accuracy ?? null,
            registradaEm: posicaoLocal.registradaEm ?? posicaoLocal.timestamp ?? null,
          }
          : null;
      } else {
        const candidatas = posicoesConhecidas.filter((registro) => {
          if (String(registro.viagemId || registro.id_viagem || '') !== id) return false;
          const estado = classificarPosicaoGps(registro, agora);
          return Boolean(estado.coordenadas) && estado.estado !== 'motorista_divergente';
        });
        posicao = candidatas
          .slice()
          .sort((a, b) =>
            Date.parse(b.registrada_em || b.registradaEm || '') -
            Date.parse(a.registrada_em || a.registradaEm || '')
          )[0] || null;
      }

      return {
        id,
        motoristaId: posicao?.motoristaId || posicao?.id_motorista ||
          item.motoristaId || item.id_motorista || null,
        origem: item.origem,
        destino: item.destino,
        posicao,
      };
    });
  }, [agora, modoMotorista, monitorarTodas, posicaoLocal, posicoesConhecidas, posicoesRemotas, viagem, viagemAtiva]);
  const chaveViagensComTrajeto = JSON.stringify(viagensComTrajeto);
  const chaveVisibilidadeRotas = JSON.stringify(
    viagensComTrajeto.map((item) => ({
      id: item.id,
      motoristaId: item.motoristaId,
      destino: item.destino,
      posicao: item.posicao ? true : null,
    }))
  );
  const chaveOrigens = JSON.stringify(
    viagensComTrajeto.map(({ id, origem }) => [id, String(origem ?? '').trim()])
  );

  useEffect(() => {
    if (modoMotorista) {
      setReferenciasOrigem((atuais) => atuais.length === 0 ? atuais : []);
      return undefined;
    }

    const origens = JSON.parse(chaveOrigens)
      .filter(([, origem]) => origem);
    const origensAtuais = new Map(origens.map(([id, origem]) => [String(id), origem]));
    let ativo = true;
    setReferenciasOrigem((atuais) =>
      atuais.filter((referencia) => origensAtuais.get(String(referencia.id)) === referencia.origem)
    );

    Promise.all(origens.map(async ([id, origem]) => ({
      id: String(id),
      origem,
      coordenadas: await obterCoordenadas(origem),
    }))).then((referencias) => {
      if (ativo) setReferenciasOrigem(referencias.filter((referencia) => referencia.coordenadas));
    });

    return () => {
      ativo = false;
    };
  }, [chaveOrigens, modoMotorista]);

  const origensAtivas = useMemo(() => {
    const origens = new Map(JSON.parse(chaveOrigens).map(([id, origem]) => [String(id), origem]));
    return referenciasOrigem.filter((referencia) =>
      origens.get(String(referencia.id)) === referencia.origem
    );
  }, [chaveOrigens, referenciasOrigem]);

  const idsAtivosTrajeto = useMemo(
    () => viagensComTrajeto
      .filter((item) => String(item.destino ?? '').trim())
      .map((item) => String(item.id)),
    [viagensComTrajeto]
  );
  const rotasAtivas = useMemo(
    () => filtrarRotasAtivas(rotasPlanejadas, JSON.parse(chaveVisibilidadeRotas)),
    [chaveVisibilidadeRotas, rotasPlanejadas]
  );
  const marcadoresRota = useMemo(
    () => montarMarcadoresRota(rotasAtivas),
    [rotasAtivas]
  );
  const pontosRecentralizacao = useMemo(
    () => obterPontosRecentralizacao({
      rotas: rotasAtivas,
      origensReferencia: origensAtivas,
      posicoes: coordenadas,
      idsAtivos: idsAtivosTrajeto,
    }),
    [coordenadas, idsAtivosTrajeto, origensAtivas, rotasAtivas]
  );
  pontosRecentralizacaoRef.current = pontosRecentralizacao;

  useEffect(() => {
    const viagens = JSON.parse(chaveViagensComTrajeto);
    const viagensComDestino = viagens.filter((item) => String(item.destino ?? '').trim());
    const idsAtivos = new Set(viagensComDestino.map((item) => item.id));
    viagensAtuaisRef.current = new Map(viagens.map((item) => [item.id, item]));
    for (const id of tentativasRotaHistoricaRef.current.keys()) {
      if (!idsAtivos.has(id)) tentativasRotaHistoricaRef.current.delete(id);
    }

    for (const [id, controlador] of controladoresRotaRef.current) {
      if (!idsAtivos.has(id)) {
        controlador.encerrar();
        controladoresRotaRef.current.delete(id);
        diagnosticosRotaRef.current.delete(id);
        motoristaPorViagemRef.current.delete(id);
      }
    }

    setRotasPlanejadas((atuais) => {
      const viagensPorId = new Map(viagensComDestino.map((item) => [item.id, item]));
      const filtradas = atuais.filter((rota) => {
        const viagemAtual = viagensPorId.get(rota.id);
        if (!idsAtivos.has(rota.id) || !viagemAtual) return false;
        if (String(rota.destino ?? '').trim() !== String(viagemAtual.destino ?? '').trim()) return false;
        return rota.motoristaId == null ||
          viagemAtual.motoristaId == null ||
          String(rota.motoristaId) === String(viagemAtual.motoristaId);
      });
      return filtradas.length === atuais.length ? atuais : filtradas;
    });

    viagens.forEach((item) => {
      if (!String(item.destino ?? '').trim()) {
        if (diagnosticosRotaRef.current.get(item.id) !== 'destino_ausente') {
          console.warn('[Mapa] Rota indisponível: viagem ativa sem destino cadastrado.');
          diagnosticosRotaRef.current.set(item.id, 'destino_ausente');
        }
      }
    });
    viagensComDestino.forEach((item) => {
      const motoristaId = String(item.motoristaId ?? '');
      const motoristaAnterior = motoristaPorViagemRef.current.get(item.id);
      if (!modoMotorista && motoristaAnterior !== undefined && motoristaAnterior !== motoristaId) {
        controladoresRotaRef.current.get(item.id)?.encerrar();
        controladoresRotaRef.current.delete(item.id);
        setRotasPlanejadas((atuais) => atuais.filter((rota) => rota.id !== item.id));
      }
      motoristaPorViagemRef.current.set(item.id, motoristaId);

      if (!modoMotorista && !item.posicao) {
        return;
      }

      let controlador = controladoresRotaRef.current.get(item.id);
      if (!controlador) {
        controlador = criarControladorRota({
          calcularRota: (posicao, destino) =>
            calcularGeometriaDaPosicao(posicao, destino, item.id),
          aoAtualizarRota: (rota) => {
            setRotasPlanejadas((atuais) => {
              const semRotaAnterior = atuais.filter((atual) => atual.id !== item.id);
              const viagemAtual = viagensAtuaisRef.current.get(item.id);
              return rota
                ? [...semRotaAnterior, {
                  id: item.id,
                  motoristaId: viagemAtual?.motoristaId ?? null,
                  origem: viagemAtual?.origem,
                  destino: rota.destino || viagemAtual?.destino,
                  coordenadas: rota.coordenadas,
                  referenciaHistorica: false,
                }]
                : semRotaAnterior;
            });
          },
          aoFalhar: (erro) => {
            console.warn('[Mapa] Não foi possível atualizar o trajeto planejado.', erro?.message || erro);
          },
        });
        controladoresRotaRef.current.set(item.id, controlador);
      }
      const resultado = controlador.atualizar(item.posicao, item.destino);
      if (
        !modoMotorista &&
        resultado.motivo === 'posicao_antiga' &&
        item.posicao
      ) {
        const origemHistorica = obterPosicaoHistoricaParaRotaReferencia(item.posicao);
        if (origemHistorica) {
          const destino = String(item.destino ?? '').trim();
          const assinatura = JSON.stringify([
            item.id,
            motoristaId,
            destino,
            origemHistorica.latitude,
            origemHistorica.longitude,
            origemHistorica.timestamp,
          ]);
          const rotaExistente = rotasPlanejadasRef.current.some((rota) =>
            rota.id === item.id &&
            String(rota.destino ?? '').trim() === destino &&
            (rota.motoristaId == null || motoristaId === '' ||
              String(rota.motoristaId) === motoristaId) &&
            Array.isArray(rota.coordenadas) &&
            rota.coordenadas.length >= 2
          );
          if (
            !rotaExistente &&
            tentativasRotaHistoricaRef.current.get(item.id) !== assinatura
          ) {
            tentativasRotaHistoricaRef.current.set(item.id, assinatura);
            calcularRotaReferenciaHistorica({
              posicao: item.posicao,
              destino,
              calcularRota: (posicao, destinoAtual) =>
                calcularGeometriaDaPosicao(posicao, destinoAtual, item.id),
            }).then((rota) => {
              if (!rota?.sucesso) {
                if (rota?.erro) console.warn('[Mapa] Rota histórica indisponível.', rota.erro);
                return;
              }
              const viagemAtual = viagensAtuaisRef.current.get(item.id);
              const origemAtual = obterPosicaoHistoricaParaRotaReferencia(viagemAtual?.posicao);
              const assinaturaAtual = origemAtual
                ? JSON.stringify([
                  viagemAtual.id,
                  String(viagemAtual.motoristaId ?? ''),
                  String(viagemAtual.destino ?? '').trim(),
                  origemAtual.latitude,
                  origemAtual.longitude,
                  origemAtual.timestamp,
                ])
                : null;
              if (assinaturaAtual !== assinatura) return;

              setRotasPlanejadas((atuais) => {
                const rotaAtual = atuais.find((rota) =>
                  rota.id === item.id &&
                  String(rota.destino ?? '').trim() === destino &&
                  (rota.motoristaId == null || motoristaId === '' ||
                    String(rota.motoristaId) === motoristaId) &&
                  Array.isArray(rota.coordenadas) &&
                  rota.coordenadas.length >= 2
                );
                if (rotaAtual) return atuais;
                return [
                  ...atuais.filter((atual) => atual.id !== item.id),
                  {
                    id: item.id,
                    motoristaId: viagemAtual.motoristaId ?? null,
                    origem: viagemAtual.origem,
                    destino: rota.destino,
                    coordenadas: rota.coordenadas,
                    referenciaHistorica: true,
                  },
                ];
              });
            }).catch((erro) => {
              console.warn('[Mapa] Rota histórica indisponível.', erro?.message || erro);
            });
          }
        }
      }
      if (!resultado.aceita && resultado.motivo !== 'posicao_repetida') {
        if (modoMotorista && diagnosticosRotaRef.current.get(item.id) !== resultado.motivo) {
          console.warn('[Mapa] Rota dinâmica aguardando posição GPS válida.', resultado.motivo);
          diagnosticosRotaRef.current.set(item.id, resultado.motivo);
        }
      } else {
        diagnosticosRotaRef.current.delete(item.id);
      }
    });
  }, [chaveViagensComTrajeto, modoMotorista]);

  useEffect(() => () => {
    for (const controlador of controladoresRotaRef.current.values()) {
      controlador.encerrar();
    }
    controladoresRotaRef.current.clear();
    diagnosticosRotaRef.current.clear();
    motoristaPorViagemRef.current.clear();
    tentativasRotaHistoricaRef.current.clear();
    viagensAtuaisRef.current.clear();
  }, []);

  const mensagemPosicoesVazias = consultaPosicoesConcluida
    ? MENSAGEM_POSICAO_AUSENTE
    : MENSAGEM_CONSULTANDO_POSICOES;
  const executarRecentralizacao = useCallback(() => {
    const pontos = pontosRecentralizacaoRef.current;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage({
        tipo: modoMotorista ? 'recentralizar' : 'recentralizarGestao',
        pontos,
      }, '*');
    } else if (modoMotorista) {
      webViewRef.current?.injectJavaScript(
        'window.recentralizarGps && window.recentralizarGps(); true;'
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.recentralizarMapaGestao && window.recentralizarMapaGestao(${JSON.stringify(pontos).replace(/</g, '\\u003c')}); true;`
      );
    }
  }, [modoMotorista]);
  const recentralizarMapa = useCallback(() => {
    if (coordenadas.length === 0) return;
    if (!mapaProntoRef.current) {
      recentralizacaoPendenteRef.current = true;
      return;
    }
    executarRecentralizacao();
  }, [coordenadas.length, executarRecentralizacao]);
  const botaoRecentralizar = coordenadas.length > 0 ? (
    <TouchableOpacity
      onPress={recentralizarMapa}
      accessibilityRole="button"
      accessibilityLabel="Recentralizar mapa na posição GPS mais recente"
    >
      <Text style={styles.plateText}>Recentralizar</Text>
    </TouchableOpacity>
  ) : null;
  const htmlContent = useMemo(
    () => generateLeafletHTML(monitorarTodas, modoMotorista),
    [modoMotorista, monitorarTodas]
  );
  const scriptPosicoes = useMemo(
    () => `window.setGpsPositions && window.setGpsPositions(${JSON.stringify(coordenadas).replace(/</g, '\\u003c')}); true;`,
    [coordenadas]
  );
  const scriptRotasPlanejadas = useMemo(
    () => `window.setPlannedRoutes && window.setPlannedRoutes(${JSON.stringify({
      rotas: rotasAtivas,
      marcadores: marcadoresRota,
    }).replace(/</g, '\\u003c')}); true;`,
    [marcadoresRota, rotasAtivas]
  );
  const scriptMapa = useMemo(
    () => `window.setMapData && window.setMapData(${JSON.stringify({
      coordenadas,
      rotasPlanejadas: rotasAtivas,
      marcadoresRota,
    }).replace(/</g, '\\u003c')}); true;`,
    [coordenadas, marcadoresRota, rotasAtivas]
  );
  const estadosPosicoes = posicoes.map((posicao) => ({
    posicao,
    estado: classificarPosicaoGps(posicao, agora),
  }));
  const posicoesDesatualizadas = estadosPosicoes.filter(
    ({ estado }) => estado.estado === 'desatualizada'
  );
  const viagemSemMotorista = !Boolean(viagem?.motoristaId ?? viagem?.id_motorista);
  const posicaoSelecionada = posicoesConhecidas.find((posicao) =>
    String(posicao.viagemId || posicao.id_viagem || posicao.viagem_id || '') === String(viagem?.id || '')
  ) || (modoMotorista ? posicoesConhecidas[0] : null);
  const estadoPosicaoSelecionada = classificarPosicaoGps(posicaoSelecionada, agora);
  const textoStatusPosicao = mensagemStatusPosicaoGps(
    estadoPosicaoSelecionada,
    !viagemSemMotorista
  );
  const temTrajetoPlanejado = rotasAtivas.some(
    (rota) => Array.isArray(rota.coordenadas) && rota.coordenadas.length >= 2
  );
  const deveRenderizarMapa = coordenadas.length > 0 || temTrajetoPlanejado;
  const chaveMotoristas = JSON.stringify(
    viagensComTrajeto.map((item) => [item.id, item.motoristaId])
  );
  const uniqueKey = `${viagem?.id || 'sem-viagem'}:${chaveMotoristas}:${monitorarTodas ? 'monitoramento' : 'viagem'}:${modoMotorista ? 'motorista' : 'gestao'}`;

  useEffect(() => {
    setIframeCarregado(false);
    mapaProntoRef.current = false;
    recentralizacaoPendenteRef.current = false;
    onMapInteractionChange?.(false);
  }, [deveExibirMapa, deveRenderizarMapa, onMapInteractionChange, uniqueKey]);

  useEffect(() => () => {
    onMapInteractionChange?.(false);
  }, [onMapInteractionChange]);

  useEffect(() => {
    if (Platform.OS === 'web' && iframeCarregado) {
      iframeRef.current?.contentWindow?.postMessage({
        tipo: 'posicoes',
        coordenadas,
      }, '*');
    } else if (Platform.OS !== 'web') {
      webViewRef.current?.injectJavaScript(scriptPosicoes);
    }
  }, [coordenadas, iframeCarregado, scriptPosicoes]);

  useEffect(() => {
    if (Platform.OS === 'web' && iframeCarregado) {
      iframeRef.current?.contentWindow?.postMessage({
        tipo: 'rotasPlanejadas',
        rotas: rotasAtivas,
        marcadores: marcadoresRota,
      }, '*');
    } else if (Platform.OS !== 'web') {
      webViewRef.current?.injectJavaScript(scriptRotasPlanejadas);
    }
  }, [iframeCarregado, marcadoresRota, rotasAtivas, scriptRotasPlanejadas]);

  const processarMensagemMapa = useCallback((mensagem) => {
    if (mensagem?.tipo === 'interacaoMapa') {
      onMapInteractionChange?.(Boolean(mensagem.ativa));
      return;
    }
    if (mensagem?.tipo !== 'mapa') return;

    if (mensagem.status === 'tiles_disponiveis') {
      setErroTiles(null);
      return;
    }
    if (mensagem.status === 'tiles_indisponiveis') {
      setErroTiles('Os mapas do OpenStreetMap estão indisponíveis no momento.');
      return;
    }
    if (
      mensagem.status === 'indisponivel' ||
      mensagem.status === 'erro_script' ||
      mensagem.status === 'leaflet_indisponivel'
    ) {
      setErroMapa('Não foi possível carregar o mapa.');
      return;
    }
    if (mensagem.status === 'disponivel') {
      setErroMapa(null);
      mapaProntoRef.current = true;
      if (recentralizacaoPendenteRef.current) {
        recentralizacaoPendenteRef.current = false;
        executarRecentralizacao();
      }
    }
  }, [executarRecentralizacao, onMapInteractionChange]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const receberMensagem = (evento) => {
      if (evento.source !== iframeRef.current?.contentWindow) return;
      processarMensagemMapa(evento.data);
    };
    window.addEventListener('message', receberMensagem);
    return () => window.removeEventListener('message', receberMensagem);
  }, [processarMensagemMapa]);

  const receberStatusMapa = useCallback((evento) => {
    try {
      const mensagem = JSON.parse(evento.nativeEvent.data);
      processarMensagemMapa(mensagem);
    } catch {
      setErroMapa('Não foi possível carregar o mapa.');
    }
  }, [processarMensagemMapa]);

  const erroMapaExibicao = erroRastreamento || erroMapa || erroTiles;

  if (!deveExibirMapa) {
    return (
      <View style={styles.mainContainer}>
        {exibirBotao ? (
          <TouchableOpacity style={styles.button} activeOpacity={0.8} onPress={onButtonPress}>
            <Text style={styles.buttonText}>Registrar Hodômetro</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.mainContainer}>
      <View style={styles.mapCard}>
        {deveRenderizarMapa ? (
          Platform.OS === 'web' ? (
            <iframe
              key={uniqueKey}
              ref={iframeRef}
              srcDoc={htmlContent}
              title="Mapa da localização GPS"
              onLoad={() => setIframeCarregado(true)}
              style={{
                width: '100%',
                height: '100%',
                border: 'none',
                borderRadius: 24,
              }}
            />
          ) : (
            <WebView
              key={uniqueKey}
              ref={webViewRef}
              source={{ html: htmlContent }}
              style={styles.webView}
              userAgent={MAP_WEBVIEW_USER_AGENT}
              originWhitelist={['*']}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              nestedScrollEnabled={true}
              startInLoadingState={true}
              mixedContentMode="always"
              allowsInlineMediaPlayback={true}
              onLoadEnd={() => webViewRef.current?.injectJavaScript(scriptMapa)}
              onMessage={receberStatusMapa}
              onError={() => setErroMapa('Não foi possível carregar o mapa.')}
            />
          )
        ) : (
          modoMotorista || (!monitorarTodas && !viagem) ? (
            <Text style={styles.routeText}>
              {erroMapaExibicao ||
                (modoMotorista
                  ? 'Aguardando uma posição GPS válida da viagem.'
                  : mensagemPosicoesVazias)}
            </Text>
          ) : null
        )}

        {viagem ? (
          <View style={styles.hudOverlay} pointerEvents="box-none">
            <View style={styles.hudHeaderRow}>
              <View style={styles.statusBadge}>
                <View style={[
                  styles.liveDot,
                  estadoPosicaoSelecionada.estado === 'desatualizada' && styles.staleStatusIndicator,
                ]} />
                <Text style={[
                  styles.statusText,
                  estadoPosicaoSelecionada.estado === 'desatualizada' && styles.staleStatusText,
                ]}>
                  {rotuloStatusPosicaoGps(
                    estadoPosicaoSelecionada,
                    modoMotorista,
                    !viagemSemMotorista
                  )}
                </Text>
              </View>
              <Text style={styles.plateText}>{viagem.placa || 'Sem veículo'}</Text>
            </View>
            {!monitorarTodas ? botaoRecentralizar : null}

            <Text style={styles.driverNameText} numberOfLines={1}>
              Motorista: {viagemSemMotorista ? 'Não associado' : viagem.motorista || 'Motorista'}
            </Text>

            <Text style={styles.routeText} numberOfLines={1}>
              {viagem.origem} ➔ {viagem.destino}
            </Text>
            {erroMapaExibicao ? (
              <Text style={styles.routeText} numberOfLines={2}>{erroMapaExibicao}</Text>
            ) : !modoMotorista && !monitorarTodas && coordenadas.length === 0 ? (
              <Text style={styles.routeText}>{textoStatusPosicao}</Text>
            ) : null}
            {coordenadas.length > 0 ? (
              <Text
                style={estadoPosicaoSelecionada.estado === 'desatualizada' ? styles.stalePositionText : styles.routeText}
                numberOfLines={3}
              >
                {textoStatusPosicao}
              </Text>
            ) : null}
          </View>
        ) : null}

        {monitorarTodas ? (
          <View style={styles.hudOverlay} pointerEvents="box-none">
            <View style={styles.hudHeaderRow}>
              <View style={styles.statusBadge}>
                <View style={styles.liveDot} />
                <Text style={styles.statusText}>LOCALIZAÇÕES ATIVAS</Text>
              </View>
              <Text style={styles.plateText}>{posicoes.length} viagens</Text>
            </View>
            {botaoRecentralizar}
            {erroMapaExibicao ? <Text style={styles.routeText}>{erroMapaExibicao}</Text> : null}
            {!erroMapaExibicao && coordenadas.length === 0 && !estadosPosicoes.some(({ estado }) => estado.estado === 'sem_posicao') ? (
              <Text style={styles.routeText}>
                {estadosPosicoes.length === 0 ? MENSAGEM_SEM_VIAGENS_ATIVAS : mensagemPosicoesVazias}
              </Text>
            ) : null}
            {posicoesDesatualizadas.length > 0 ? (
              <Text style={styles.stalePositionText} numberOfLines={2}>
                {posicoesDesatualizadas.length} posição(ões) desatualizada(s). Os marcadores mostram o último local conhecido, que pode não ser o atual.
              </Text>
            ) : null}
            {estadosPosicoes.some(({ estado }) => estado.estado === 'sem_posicao') ? (
              <Text style={styles.routeText}>
                {estadosPosicoes.filter(({ estado }) => estado.estado === 'sem_posicao').length} viagem(ns) sem posição GPS recebida pelo servidor.
              </Text>
            ) : null}
            {posicoes.some((posicao) => !(posicao.motoristaId ?? posicao.id_motorista)) ? (
              <Text style={styles.routeText}>
                {posicoes.filter((posicao) => !(posicao.motoristaId ?? posicao.id_motorista)).length} viagem(ns) sem motorista associado.
              </Text>
            ) : null}
            {estadosPosicoes.some(({ estado }) => estado.estado === 'coordenadas_invalidas') ? (
              <Text style={styles.routeText}>
                {estadosPosicoes.filter(({ estado }) => estado.estado === 'coordenadas_invalidas').length} posição(ões) sem coordenadas válidas.
              </Text>
            ) : null}
            {estadosPosicoes.some(({ estado }) => estado.estado === 'motorista_divergente') ? (
              <Text style={styles.routeText}>
                {estadosPosicoes.filter(({ estado }) => estado.estado === 'motorista_divergente').length} posição(ões) vinculada(s) a outro motorista.
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {exibirBotao ? (
        <TouchableOpacity style={styles.button} activeOpacity={0.8} onPress={onButtonPress}>
          <Text style={styles.buttonText}>Registrar Hodômetro</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  mainContainer: {
    width: '100%',
    backgroundColor: '#121212',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 30,
  },
  mapCard: {
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    backgroundColor: '#1A2332',
    borderRadius: 24,
    overflow: 'hidden',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#333333',
    position: 'relative',
  },
  webView: {
    width: '100%',
    height: '100%',
    backgroundColor: '#121212',
  },
  hudOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    backgroundColor: 'rgba(18, 18, 18, 0.90)',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 8,
    zIndex: 10,
  },
  hudHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10B981',
    marginRight: 6,
  },
  statusText: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  staleStatusIndicator: { backgroundColor: '#EF4444' },
  staleStatusText: { color: '#EF4444' },
  plateText: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  driverNameText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginTop: 2,
  },
  routeText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 13,
    marginTop: 2,
  },
  stalePositionText: {
    color: '#EF4444',
    fontSize: 13,
    marginTop: 2,
  },
  button: {
    width: MAP_WIDTH,
    height: 56,
    backgroundColor: '#2541EF',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});

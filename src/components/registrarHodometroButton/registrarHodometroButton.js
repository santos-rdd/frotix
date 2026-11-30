import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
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
  calcularGeometriaRodoviaria,
} from '../../services/roteamentoService.js';
import { criarControladorRota } from '../../services/routeProgressService.js';
import {
  PARAMETROS_CAMERA_RASTREAMENTO,
  SCRIPT_CALCULAR_CENTRO_CAMERA,
  SCRIPT_DECISOR_CAMERA_RASTREAMENTO,
} from '../../services/mapCameraService.js';

const { width } = Dimensions.get('window');
const MAP_WIDTH = width - 40;
const MAP_HEIGHT = 480;
const MENSAGEM_POSICAO_AUSENTE = 'O motorista ainda não iniciou o rastreamento ou não concedeu permissão para acessar sua localização. Isso também pode ocorrer se ele ainda não iniciou a viagem ou se o aplicativo ainda não conseguiu obter a primeira posição GPS.';
const MENSAGEM_CONSULTANDO_POSICOES = 'Consultando posições GPS...';


function generateLeafletHTML(monitorarTodas = false, modoMotorista = false) {
  const parametrosCamera = JSON.stringify(PARAMETROS_CAMERA_RASTREAMENTO);
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=yes" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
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
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
</head>
<body>
  <div id="map"></div>
  <script>
    ${SCRIPT_DECISOR_CAMERA_RASTREAMENTO}
    ${SCRIPT_CALCULAR_CENTRO_CAMERA}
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

    window.onerror = () => reportar('indisponivel');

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
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(mapa);
      marcadores = L.layerGroup().addTo(mapa);
      camadaRotas = L.layerGroup().addTo(mapa);
      camadaExtremos = L.layerGroup().addTo(mapa);
      iconeChegada = new L.Icon.Default({ className: 'frotix-marker-chegada' });
      mapa.on('tileerror', () => reportar('tiles_indisponiveis'));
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

    function enquadrarPontos(pontos) {
      if (pontos.length > 1) {
        executarMovimentoProgramatico(() =>
          mapa.fitBounds(L.latLngBounds(pontos), { padding: [50, 50] })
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
      if (!Array.isArray(coordenadas) || coordenadas.length === 0) return;
      const validas = coordenadas.filter((p) =>
        Number.isFinite(p.latitude) && p.latitude >= -90 && p.latitude <= 90 &&
        Number.isFinite(p.longitude) && p.longitude >= -180 && p.longitude <= 180
      );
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

      marcadores.clearLayers();
      validas.forEach((posicao) => {
        const rotulo = document.createElement('span');
        rotulo.textContent = posicao.rotulo || 'Posição GPS registrada';
        L.marker([posicao.latitude, posicao.longitude]).addTo(marcadores).bindPopup(rotulo);
      });

      const decisaoCamera = atualizarCameraRastreamento();
      if (monitoramentoTodas) {
        if (!enquadramentoComPosicaoFeito) {
          enquadrarPontos(
            pontosRotas.concat(validas.map((p) => [p.latitude, p.longitude]))
          );
        }
      } else if (
        decisaoCamera.acao !== 'acompanhar' &&
        decisaoCamera.acao !== 'pausada' &&
        !enquadramentoComPosicaoFeito
      ) {
        enquadrarPontos(
          pontosRotas.concat(validas.map((p) => [p.latitude, p.longitude]))
        );
      } else if (decisaoCamera.acao === 'acompanhar') {
        enquadramentoComPosicaoFeito = true;
      }
      reportar('disponivel');
    }

    function atualizarRotasPlanejadas(rotas) {
      const validas = Array.isArray(rotas)
        ? rotas.map((rota) => ({
          id: String(rota?.id ?? ''),
          origem: String(rota?.origem ?? 'Origem / saída'),
          destino: String(rota?.destino ?? 'Destino / chegada'),
          pontos: coordenadasValidas(rota?.coordenadas),
        })).filter((rota) => rota.pontos.length >= 2)
        : [];
      const idsAtuais = validas.map((rota) => rota.id);
      const conjuntoRotasAlterado = idsAtuais.length !== idsRotas.length ||
        idsAtuais.some((id) => !idsRotas.includes(id));
      idsRotas = idsAtuais;
      pontosRotas = validas.flatMap((rota) => rota.pontos);
      if (pontosRotas.length === 0) {
        camadaRotas?.clearLayers();
        camadaExtremos?.clearLayers();
        assinaturaRotasEnquadradas = '';
        enquadramentoComPosicaoFeito = false;
        return;
      }

      garantirMapa(pontosRotas[0]);
      camadaRotas.clearLayers();
      camadaExtremos.clearLayers();
      validas.forEach((rota) => {
        L.polyline(rota.pontos, {
          color: '#2541EF',
          weight: 5,
          opacity: 0.9,
          dashArray: '10 8',
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(camadaRotas);
        if (!modoMotoristaMapa) {
          const origem = document.createElement('span');
          origem.textContent = 'Origem: ' + rota.origem;
          const destino = document.createElement('span');
          destino.textContent = 'Destino: ' + rota.destino;
          L.marker(rota.pontos[0])
            .addTo(camadaExtremos)
            .bindPopup(origem);
          L.marker(rota.pontos[rota.pontos.length - 1], { icon: iconeChegada })
            .addTo(camadaExtremos)
            .bindPopup(destino);
        }
      });

      if (!modoMotoristaMapa) {
        const assinaturaRotas = validas
          .map((rota) => rota.id + ':' + JSON.stringify(rota.pontos[0]) + ':' + JSON.stringify(rota.pontos[rota.pontos.length - 1]))
          .sort()
          .join('|');
        if (
          !usuarioMoveuMapa &&
          (!enquadramentoComPosicaoFeito || assinaturaRotas !== assinaturaRotasEnquadradas)
        ) {
          executarMovimentoProgramatico(() =>
            mapa.fitBounds(L.latLngBounds(pontosRotas), { padding: [50, 50], maxZoom: 15 })
          );
        }
        assinaturaRotasEnquadradas = assinaturaRotas;
        enquadramentoComPosicaoFeito = true;
      } else if (monitoramentoTodas) {
        const pontosParaEnquadrar = ultimaPosicao
          ? pontosRotas.concat([[ultimaPosicao.latitude, ultimaPosicao.longitude]])
          : pontosRotas;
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

    function recentralizarMapa() {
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

    window.setGpsPositions = atualizarPosicoes;
    window.setPlannedRoutes = atualizarRotasPlanejadas;
    window.setMapData = (dados) => {
      atualizarPosicoes(dados?.coordenadas);
      atualizarRotasPlanejadas(dados?.rotasPlanejadas);
    };
    window.recentralizarGps = recentralizarMapa;
    window.addEventListener('message', (evento) => {
      const dados = evento.data;
      if (dados?.tipo === 'dadosMapa') window.setMapData(dados);
      if (dados?.tipo === 'posicoes') atualizarPosicoes(dados.coordenadas);
      if (dados?.tipo === 'rotasPlanejadas') atualizarRotasPlanejadas(dados.rotas);
      if (dados?.tipo === 'recentralizar') recentralizarMapa();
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
}) {
  const [posicoesRemotas, setPosicoesRemotas] = useState([]);
  const [erroMapa, setErroMapa] = useState(null);
  const [consultaPosicoesConcluida, setConsultaPosicoesConcluida] = useState(false);
  const [iframeCarregado, setIframeCarregado] = useState(false);
  const [agora, setAgora] = useState(Date.now());
  const [rotasPlanejadas, setRotasPlanejadas] = useState([]);
  const webViewRef = useRef(null);
  const iframeRef = useRef(null);
  const controladoresRotaRef = useRef(new Map());
  const requisicoesRotaCompletaRef = useRef(new Map());
  const diagnosticosRotaRef = useRef(new Map());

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
    return posicoesRemotas;
  }, [modoMotorista, posicaoLocal, posicoesRemotas, viagem]);

  const coordenadas = useMemo(
    () => posicoes
      .filter((posicao) =>
        posicao.latitude !== null &&
        posicao.latitude !== undefined &&
        posicao.longitude !== null &&
        posicao.longitude !== undefined &&
        Number.isFinite(Number(posicao.latitude)) &&
        Number.isFinite(Number(posicao.longitude))
      )
      .map((posicao) => ({
        latitude: Number(posicao.latitude),
        longitude: Number(posicao.longitude),
        registradaEm: posicao.registrada_em || posicao.registradaEm || posicao.timestamp || null,
        precisao: posicao.precisao ?? posicao.precisao_m ?? posicao.accuracy ?? null,
        rotulo: modoMotorista
          ? 'Sua posição GPS'
          : [posicao.motorista, posicao.placa, posicao.origem, posicao.destino].filter(Boolean).join(' · '),
      })),
    [modoMotorista, posicoes]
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
        const candidatas = monitorarTodas
          ? [item]
          : posicoesRemotas.filter((registro) =>
            String(registro.viagemId || registro.id_viagem || id) === id
          );
        posicao = candidatas
          .slice()
          .sort((a, b) =>
            Date.parse(b.registrada_em || b.registradaEm || '') -
            Date.parse(a.registrada_em || a.registradaEm || '')
          )[0] || null;
      }

      return { id, origem: item.origem, destino: item.destino, posicao };
    });
  }, [modoMotorista, monitorarTodas, posicaoLocal, posicoesRemotas, viagem, viagemAtiva]);
  const chaveViagensComTrajeto = JSON.stringify(viagensComTrajeto);

  useEffect(() => {
    const viagens = JSON.parse(chaveViagensComTrajeto);
    const viagensComDestino = viagens.filter((item) => String(item.destino ?? '').trim());
    const idsAtivos = new Set(viagensComDestino.map((item) => item.id));
    for (const [id, controlador] of controladoresRotaRef.current) {
      if (!modoMotorista || !idsAtivos.has(id)) {
        controlador.encerrar();
        controladoresRotaRef.current.delete(id);
        diagnosticosRotaRef.current.delete(id);
      }
    }

    setRotasPlanejadas((atuais) => {
      const filtradas = atuais.filter((rota) => idsAtivos.has(rota.id));
      return filtradas.length === atuais.length ? atuais : filtradas;
    });

    if (modoMotorista && requisicoesRotaCompletaRef.current.size > 0) {
      const idsRotasCompletas = new Set(requisicoesRotaCompletaRef.current.keys());
      requisicoesRotaCompletaRef.current.clear();
      setRotasPlanejadas((atuais) => {
        const filtradas = atuais.filter((rota) => !idsRotasCompletas.has(rota.id));
        return filtradas.length === atuais.length ? atuais : filtradas;
      });
    } else {
      for (const id of requisicoesRotaCompletaRef.current.keys()) {
        if (!idsAtivos.has(id)) requisicoesRotaCompletaRef.current.delete(id);
      }
    }

    if (!modoMotorista) {
      for (const item of viagens) {
        const id = item.id;
        const origem = String(item.origem ?? '').trim();
        const destino = String(item.destino ?? '').trim();
        if (!origem || !destino) {
          requisicoesRotaCompletaRef.current.delete(id);
          setRotasPlanejadas((atuais) => {
            const filtradas = atuais.filter((rota) => rota.id !== id);
            return filtradas.length === atuais.length ? atuais : filtradas;
          });
          if (diagnosticosRotaRef.current.get(id) !== 'origem_destino_ausente') {
            console.warn('[Mapa] Rota completa indisponível: viagem sem origem ou destino cadastrado.');
            diagnosticosRotaRef.current.set(id, 'origem_destino_ausente');
          }
          continue;
        }

        const assinatura = JSON.stringify([origem, destino]);
        const requisicaoAtual = requisicoesRotaCompletaRef.current.get(id);
        if (
          requisicaoAtual?.assinatura === assinatura &&
          (requisicaoAtual.estado !== 'falhou' || Date.now() < requisicaoAtual.tentarNovamenteEm)
        ) {
          continue;
        }

        const requisicao = { assinatura, estado: 'pendente', tentarNovamenteEm: 0 };
        requisicoesRotaCompletaRef.current.set(id, requisicao);
        setRotasPlanejadas((atuais) => {
          const filtradas = atuais.filter((rota) => rota.id !== id);
          return filtradas.length === atuais.length ? atuais : filtradas;
        });

        Promise.resolve()
          .then(() => calcularGeometriaRodoviaria(origem, destino))
          .then((resultado) => {
            if (requisicoesRotaCompletaRef.current.get(id) !== requisicao) return;
            const coordenadasRota = resultado?.coordenadas;
            const geometriaValida = resultado?.sucesso === true &&
              Array.isArray(coordenadasRota) &&
              coordenadasRota.length >= 2 &&
              coordenadasRota.every((ponto) =>
                Array.isArray(ponto) &&
                ponto.length >= 2 &&
                Number.isFinite(ponto[0]) &&
                ponto[0] >= -90 &&
                ponto[0] <= 90 &&
                Number.isFinite(ponto[1]) &&
                ponto[1] >= -180 &&
                ponto[1] <= 180
              );
            if (!geometriaValida) {
              requisicao.estado = 'falhou';
              requisicao.tentarNovamenteEm = Date.now() + 60_000;
              if (diagnosticosRotaRef.current.get(id) !== 'rota_completa_indisponivel') {
                console.warn('[Mapa] Não foi possível obter a geometria rodoviária completa da viagem.');
                diagnosticosRotaRef.current.set(id, 'rota_completa_indisponivel');
              }
              return;
            }

            requisicao.estado = 'concluida';
            diagnosticosRotaRef.current.delete(id);
            setRotasPlanejadas((atuais) => {
              if (requisicoesRotaCompletaRef.current.get(id) !== requisicao) return atuais;
              return [
                ...atuais.filter((rota) => rota.id !== id),
                { id, origem, destino, coordenadas: coordenadasRota },
              ];
            });
          })
          .catch(() => {
            if (requisicoesRotaCompletaRef.current.get(id) !== requisicao) return;
            requisicao.estado = 'falhou';
            requisicao.tentarNovamenteEm = Date.now() + 60_000;
            if (diagnosticosRotaRef.current.get(id) !== 'rota_completa_indisponivel') {
              console.warn('[Mapa] Não foi possível calcular a geometria rodoviária completa da viagem.');
              diagnosticosRotaRef.current.set(id, 'rota_completa_indisponivel');
            }
          });
      }
      return;
    }

    viagens.forEach((item) => {
      if (!String(item.destino ?? '').trim()) {
        if (diagnosticosRotaRef.current.get(item.id) !== 'destino_ausente') {
          console.warn('[Mapa] Rota dinâmica indisponível: viagem ativa sem destino cadastrado.');
          diagnosticosRotaRef.current.set(item.id, 'destino_ausente');
        }
      }
    });
    viagensComDestino.forEach((item) => {
      let controlador = controladoresRotaRef.current.get(item.id);
      if (!controlador) {
        controlador = criarControladorRota({
          calcularRota: calcularGeometriaDaPosicao,
          aoAtualizarRota: (rota) => {
            setRotasPlanejadas((atuais) => {
              const semRotaAnterior = atuais.filter((atual) => atual.id !== item.id);
              return rota
                ? [...semRotaAnterior, { id: item.id, coordenadas: rota.coordenadas }]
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
      if (!resultado.aceita && resultado.motivo !== 'posicao_repetida') {
        if (diagnosticosRotaRef.current.get(item.id) !== resultado.motivo) {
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
    requisicoesRotaCompletaRef.current.clear();
    diagnosticosRotaRef.current.clear();
  }, []);

  const mensagemPosicoesVazias = consultaPosicoesConcluida
    ? MENSAGEM_POSICAO_AUSENTE
    : MENSAGEM_CONSULTANDO_POSICOES;
  const recentralizarMapa = useCallback(() => {
    if (coordenadas.length === 0) return;
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage({ tipo: 'recentralizar' }, '*');
    } else {
      webViewRef.current?.injectJavaScript(
        'window.recentralizarGps && window.recentralizarGps(); true;'
      );
    }
  }, [coordenadas.length]);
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
    () => `window.setPlannedRoutes && window.setPlannedRoutes(${JSON.stringify(rotasPlanejadas).replace(/</g, '\\u003c')}); true;`,
    [rotasPlanejadas]
  );
  const scriptMapa = useMemo(
    () => `window.setMapData && window.setMapData(${JSON.stringify({
      coordenadas,
      rotasPlanejadas,
    }).replace(/</g, '\\u003c')}); true;`,
    [coordenadas, rotasPlanejadas]
  );
  const posicoesDesatualizadas = posicoes.filter((posicao) => {
    if (posicao.latitude == null || posicao.longitude == null) return false;
    const registrada = Date.parse(posicao.registrada_em || posicao.registradaEm);
    return !Number.isFinite(registrada) || agora - registrada > 120_000;
  });
  const temTrajetoPlanejado = rotasPlanejadas.some(
    (rota) => Array.isArray(rota.coordenadas) && rota.coordenadas.length >= 2
  );
  const deveRenderizarMapa = coordenadas.length > 0 || temTrajetoPlanejado;
  const uniqueKey = `${viagem?.id || 'sem-viagem'}:${monitorarTodas ? 'monitoramento' : 'viagem'}:${modoMotorista ? 'motorista' : 'gestao'}`;

  useEffect(() => {
    setIframeCarregado(false);
  }, [uniqueKey]);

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
        rotas: rotasPlanejadas,
      }, '*');
    } else if (Platform.OS !== 'web') {
      webViewRef.current?.injectJavaScript(scriptRotasPlanejadas);
    }
  }, [iframeCarregado, rotasPlanejadas, scriptRotasPlanejadas]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const receberMensagem = (evento) => {
      if (evento.source !== iframeRef.current?.contentWindow || evento.data?.tipo !== 'mapa') return;
      setErroMapa(evento.data.status === 'disponivel'
        ? null
        : 'Os mapas do OpenStreetMap estão indisponíveis no momento.');
    };
    window.addEventListener('message', receberMensagem);
    return () => window.removeEventListener('message', receberMensagem);
  }, []);

  const receberStatusMapa = useCallback((evento) => {
    try {
      const mensagem = JSON.parse(evento.nativeEvent.data);
      if (mensagem.tipo === 'mapa') {
        setErroMapa(mensagem.status === 'disponivel'
          ? null
          : 'Os mapas do OpenStreetMap estão indisponíveis no momento.');
      }
    } catch {
      setErroMapa('Não foi possível carregar o mapa.');
    }
  }, []);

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
              originWhitelist={['*']}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              startInLoadingState={true}
              mixedContentMode="always"
              allowsInlineMediaPlayback={true}
              onLoadEnd={() => webViewRef.current?.injectJavaScript(scriptMapa)}
              onMessage={receberStatusMapa}
              onError={() => setErroMapa('Não foi possível carregar o mapa.')}
              onHttpError={() => setErroMapa('Os mapas do OpenStreetMap estão indisponíveis no momento.')}
            />
          )
        ) : (
          modoMotorista || (!monitorarTodas && !viagem) ? (
            <Text style={styles.routeText}>
              {erroRastreamento ||
                erroMapa ||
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
                <View style={styles.liveDot} />
                <Text style={styles.statusText}>
                  {posicoesDesatualizadas.length
                    ? 'ÚLTIMA POSIÇÃO'
                    : modoMotorista
                      ? 'GPS DA VIAGEM'
                      : 'LOCALIZAÇÃO ATUAL'}
                </Text>
              </View>
              <Text style={styles.plateText}>{viagem.placa || 'Sem veículo'}</Text>
            </View>
            {!monitorarTodas ? botaoRecentralizar : null}

            <Text style={styles.driverNameText} numberOfLines={1}>
              Motorista: {viagem.motorista || 'Motorista'}
            </Text>

            <Text style={styles.routeText} numberOfLines={1}>
              {viagem.origem} ➔ {viagem.destino}
            </Text>
            {erroRastreamento || erroMapa ? (
              <Text style={styles.routeText} numberOfLines={2}>{erroRastreamento || erroMapa}</Text>
            ) : !modoMotorista && !monitorarTodas && coordenadas.length === 0 ? (
              <Text style={styles.routeText}>{mensagemPosicoesVazias}</Text>
            ) : null}
            {posicoesDesatualizadas.length > 0 ? (
              <Text style={styles.routeText} numberOfLines={2}>
                {modoMotorista ? 'Última posição GPS sem atualização recente.' : 'Última posição sem atualização recente.'}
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
            {erroMapa ? <Text style={styles.routeText}>{erroMapa}</Text> : null}
            {!erroMapa && coordenadas.length === 0 ? (
              <Text style={styles.routeText}>{mensagemPosicoesVazias}</Text>
            ) : null}
            {posicoesDesatualizadas.length > 0 ? (
              <Text style={styles.routeText} numberOfLines={2}>
                {posicoesDesatualizadas.length} posição(ões) sem atualização recente.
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

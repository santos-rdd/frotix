import Text from '../../components/robotoText.js';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  FlatList,
  TouchableOpacity,
  Image,
  Animated,
  Dimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import BottomNavigation from '../../components/bottomNavigation/bottomNavigation.js';
import QuickActionsCards from '../../components/quickActionsCards/quickActionsCards.js';
import PaymentCardsCarousel from '../../components/paymentCardsCarousel/paymentCardsCarousel.js';
import InteractiveCarousel from '../../components/interactiveCarousel/interactiveCarousel.js';
import ViagemAtualCard from '../../components/viagemAtualCard/viagemAtualCard.js';
import RegistrarHodometroButton from '../../components/registrarHodometroButton/registrarHodometroButton.js';
import ValueSliderModal from '../../components/valueSliderModal/valueSliderModal.js';
import { colors } from '../../constants/theme.js';

import {
  listarVeiculos,
  listarRotas,
  listarViagensEmAndamento,
  listarFormas,
} from '../../services/frotix.js';
import { montarDetalhesDaViagem } from '../../services/routeDetailsService.js';

import {
  listarVeiculosPermitidosLocais,
  listarRotasLocais,
  listarViagensLocais,
  atualizarCacheVeiculos,
  atualizarCacheRotas,
  listarFormasPagamentoLocais,
  salvarFormasPagamentoLocais,
} from '../../services/localDataService.js';

import { obterUsuarioLogado } from '../../services/api.js';
import {
  iniciarMonitorSincronizacaoGps,
  iniciarRastreamentoGps,
  sincronizarPosicoesGpsPendentes,
} from '../../services/rastreamentoGpsService.js';
import useDados from '../../hooks/useDados.js';
import EstadoDados from '../../components/estadoDados/estadoDados.js';
import { obterSaudacao } from '../../services/greeting.js';

const { height } = Dimensions.get('window');

export default function MotoristaHomeScreen(props) {
  const insets = useSafeAreaInsets();

  const safeAreaPadding = {
    paddingTop: insets.top,
    paddingRight: insets.right,
    paddingBottom: insets.bottom,
    paddingLeft: insets.left,
  };

  const navigation = props.navigation;
  const route = props.route || {};
  const authGoogle = route?.params?.auth || null;
  const authenticatedUser = route?.params?.authenticatedUser || {};
  const bankUser = route?.params?.bankUser || null;
  const usuarioParam = route?.params?.usuario || {};

  const [usuarioId, setUsuarioId] = useState(
    authenticatedUser.id || bankUser?.id || usuarioParam?.id
      ? String(authenticatedUser.id || bankUser?.id || usuarioParam?.id)
      : null
  );

  const [usuarioNome, setUsuarioNome] = useState(
    authenticatedUser.nome ||
      props.userName ||
      usuarioParam?.nome ||
      authGoogle?.user?.givenName ||
      bankUser?.nome ||
      bankUser?.name ||
      'Motorista'
  );

  const usuarioFoto =
    props.userPhoto ||
    usuarioParam?.foto ||
    authGoogle?.user?.photo ||
    bankUser?.imagem ||
    null;

  const [usuarioRole, setUsuarioRole] = useState(
    authenticatedUser.role ||
      bankUser?.role ||
      authGoogle?.user?.role ||
      usuarioParam?.role ||
      4
  );

  const usuarioAtual = {
    ...usuarioParam,
    id: usuarioId || usuarioParam?.id,
    nome: usuarioNome,
    role: usuarioRole,
    foto: usuarioFoto,
  };


  const [selectedAction, setSelectedAction] = useState('finance');
  const [formasPagamento, setFormasPagamento] = useState([]);
  const [viagemSelecionada, setViagemSelecionada] = useState(null);
  const [viagensUsandoCache, setViagensUsandoCache] = useState(false);
  const [posicaoGps, setPosicaoGps] = useState(null);
  const [erroGps, setErroGps] = useState(null);
  const [mapaEmInteracao, setMapaEmInteracao] = useState(false);

  const [isSliderVisible, setIsSliderVisible] = useState(false);
  const [actionType, setActionType] = useState('entrada');
  const [amountValue, setAmountValue] = useState('0');
  const [isEditingAmount, setIsEditingAmount] = useState(false);

  const slideAnim = useRef(new Animated.Value(height)).current;

  const carregarDadosMotorista = useCallback(async (podeAtualizar = () => true) => {
    try {
      const uLogado = await obterUsuarioLogado();
      if (!podeAtualizar()) return null;

      const id = uLogado?.id || uLogado?.sub || usuarioParam?.id;
      const nome =
        uLogado?.nome ||
        authenticatedUser.nome ||
        props.userName ||
        usuarioParam?.nome ||
        authGoogle?.user?.givenName ||
        bankUser?.nome ||
        bankUser?.name ||
        'Motorista';
      const perfil =
        uLogado?.perfil ??
        authenticatedUser.role ??
        bankUser?.role ??
        authGoogle?.user?.role ??
        usuarioParam?.role ??
        4;

      if (id) setUsuarioId(String(id));

      setUsuarioNome(nome || 'Motorista');
      setUsuarioRole(Number(perfil) || 4);

      return id;
    } catch {
      return null;
    }
  }, [
    authenticatedUser.nome,
    authenticatedUser.role,
    authGoogle?.user?.givenName,
    authGoogle?.user?.role,
    bankUser?.id,
    bankUser?.nome,
    bankUser?.name,
    bankUser?.role,
    props.userName,
    usuarioParam?.id,
    usuarioParam?.nome,
    usuarioParam?.role,
  ]);

  const carregarVeiculos = useCallback(async () => {
    if (!usuarioId) return [];

    try {
      const servidor = await listarVeiculos();

      await atualizarCacheVeiculos(
        usuarioId,
        servidor || []
      ).catch(() => {});

      return servidor || [];
    } catch {
      return await listarVeiculosPermitidosLocais(usuarioId);
    }
  }, [usuarioId]);

  const carregarRotas = useCallback(async () => {
    if (!usuarioId) return [];

    try {
      const servidor = await listarRotas();

      await atualizarCacheRotas(
        usuarioId,
        servidor || []
      ).catch(() => {});

      return servidor || [];
    } catch {
      return await listarRotasLocais(usuarioId);
    }
  }, [usuarioId]);

  const carregarViagens = useCallback(async () => {
    if (!usuarioId) {
      setViagensUsandoCache(false);
      return [];
    }

    try {
      const servidor = await listarViagensEmAndamento();

      setViagensUsandoCache(false);

      return Array.isArray(servidor) ? servidor : [];
    } catch {
      setViagensUsandoCache(true);

      const locais = await listarViagensLocais(usuarioId);

      return (locais || []).filter(
        (viagem) => viagem.status === 'em_transito'
      );
    }
  }, [usuarioId]);

  useEffect(() => {
    let ativo = true;
    carregarDadosMotorista(() => ativo);

    return () => {
      ativo = false;
    };
  }, [carregarDadosMotorista]);

  useFocusEffect(
    useCallback(() => {
    let ativo = true;

    const carregarFormasPagamento = async () => {
      try {
        if (usuarioId) {
          const locais = await listarFormasPagamentoLocais(usuarioId);
          if (ativo && Array.isArray(locais) && locais.length > 0) {
            setFormasPagamento(locais);
          }
        }

        const formas = await listarFormas();

        if (ativo) {
          if (Array.isArray(formas) && formas.length > 0) {
            setFormasPagamento(formas);
            if (usuarioId) {
              salvarFormasPagamentoLocais(usuarioId, formas).catch(() => {});
            }
          }
        }
      } catch {
        if (ativo && !usuarioId) setFormasPagamento([]);
      }
    };

    carregarFormasPagamento();

    return () => {
      ativo = false;
    };
    }, [usuarioId])
  );

  const {
    dados: veiculos,
    carregando: carregandoVeiculos,
    erro: erroVeiculos,
    recarregar: recarregarVeiculos,
  } = useDados(carregarVeiculos, []);

  const {
    dados: rotas,
    carregando: carregandoRotas,
    erro: erroRotas,
    recarregar: recarregarRotas,
  } = useDados(carregarRotas, []);

  const {
    dados: viagensEmAndamento,
    carregando: carregandoViagens,
    erro: erroViagens,
    recarregar: recarregarViagens,
  } = useDados(carregarViagens, []);

  const veiculosLista = veiculos || [];
  const rotasLista = rotas || [];
  const andamentoLista = viagensEmAndamento || [];

  const rotasAgendadas = rotasLista.filter(
    (rota) => rota.status === 'agendada'
  );

  const viagemEmAndamento = andamentoLista[0] || null;
  const viagemSelecionadaAtiva = ['em_transito', 'EM_ANDAMENTO'].includes(viagemSelecionada?.status)
    ? viagemSelecionada
    : viagemEmAndamento;

  useEffect(() => {
    let ativo = true;
    let pararRastreamento = null;
    setPosicaoGps(null);
    setErroGps(null);

    if (Number(usuarioRole) !== 4 || !usuarioId || !viagemSelecionadaAtiva?.id) {
      return () => {
        ativo = false;
      };
    }

    iniciarRastreamentoGps({
      usuarioId,
      viagemId: viagemSelecionadaAtiva.id,
      onPosicao: (posicao) => {
        if (ativo) setPosicaoGps(posicao);
      },
      onErro: (erro) => {
        if (ativo) setErroGps(erro?.message || 'Não foi possível registrar a localização GPS.');
      },
    }).then((parar) => {
      if (ativo) pararRastreamento = parar;
      else parar();
    }).catch((erro) => {
      if (ativo) setErroGps(erro?.message || 'Não foi possível iniciar o rastreamento GPS.');
    });

    return () => {
      ativo = false;
      pararRastreamento?.();
    };
  }, [usuarioId, usuarioRole, viagemSelecionadaAtiva?.id]);

  useFocusEffect(
    useCallback(() => {
      if (usuarioId) {
        sincronizarPosicoesGpsPendentes(usuarioId).catch((erro) => {
          console.error('Falha ao sincronizar posições GPS pendentes:', erro);
        });
      }
    }, [usuarioId])
  );

  useFocusEffect(
    useCallback(() => {
      if (!usuarioId || Number(usuarioRole) !== 4) return undefined;
      return iniciarMonitorSincronizacaoGps(usuarioId);
    }, [usuarioId, usuarioRole])
  );

  const rotaEmDestaque =
    viagemEmAndamento || rotasAgendadas[0] || null;

  const veiculoEmDestaque = veiculosLista.find((veiculo) =>
    [veiculo.id, veiculo.idLocal].some(
      (id) =>
        id != null &&
        String(id) === String(rotaEmDestaque?.veiculoId)
    )
  );

  const modeloEmDestaque =
    rotaEmDestaque?.veiculoModelo || veiculoEmDestaque?.modelo;

  const placaEmDestaque =
    rotaEmDestaque?.placa ||
    veiculoEmDestaque?.placa ||
    'Sem veículo atribuído';

  const carregandoDados =
    carregandoVeiculos ||
    carregandoRotas ||
    carregandoViagens;

  const erroDados =
    erroVeiculos || erroRotas || erroViagens;

  const recarregarTudo = async () => {
    await Promise.all([
      recarregarVeiculos(),
      recarregarRotas(),
      recarregarViagens(),
    ]);
  };

  const usuarioIdAnteriorRef = useRef(usuarioId);

  useEffect(() => {
    if (!usuarioId || usuarioId === usuarioIdAnteriorRef.current) return undefined;
    usuarioIdAnteriorRef.current = usuarioId;

    Promise.all([
      recarregarVeiculos(),
      recarregarRotas(),
      recarregarViagens(),
    ]);

    return undefined;
  }, [
    usuarioId,
    recarregarVeiculos,
    recarregarRotas,
    recarregarViagens,
  ]);

  const abrirViagens = () => {
    navigation.navigate('Viagens', {
      usuario: usuarioAtual,
      modo: 'motorista',
    });
  };

  const handleOpenSlider = (type) => {
    setActionType(type);
    setAmountValue('0');
    setIsSliderVisible(true);

    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true,
    }).start();
  };

  const handleCloseSlider = () => {
    Animated.timing(slideAnim, {
      toValue: height,
      duration: 250,
      useNativeDriver: true,
    }).start(() => {
      setIsSliderVisible(false);
      setIsEditingAmount(false);
    });
  };

  const handleNextStep = () => handleCloseSlider();

  const abrirExtrato = () => {
    navigation.navigate('Extrato', {
      usuario: usuarioAtual,
    });
  };

  const abrirDetalhesViagem = (viagem) => {
    if (!viagem) {
      abrirViagens();
      return;
    }

    navigation.navigate('DetalhesRota', {
      usuario: usuarioAtual,
      rota: montarDetalhesDaViagem(viagem),
    });
  };

  if (Number(usuarioRole) !== 4) {
    return (
      <View style={[styles.container, safeAreaPadding]}>
        <Text style={styles.cityName}>
          Esta área é exclusiva para motoristas.
        </Text>
      </View>
    );
  }

  const acoesPrincipais = [
    {
      id: 'finance',
      name: 'Financeiro',
      image: '',
    },
    {
      id: 'routes',
      name: 'Rotas',
      image: '',
    },
  ];

  return (
    <View style={[styles.container, safeAreaPadding]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        scrollEnabled={!mapaEmInteracao}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>{obterSaudacao()}</Text>
            <Text style={styles.userName}>{usuarioNome}</Text>
          </View>

          {usuarioFoto ? (
            <Image
              source={{ uri: usuarioFoto }}
              style={styles.avatar}
            />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Ionicons
                name="person"
                size={20}
                color="#FFFFFF"
              />
            </View>
          )}
        </View>

        <View style={styles.quickActionsContainer}>
          <Text style={styles.quickActionsTitle}>
            Ações Rápidas
          </Text>

          <FlatList
            data={acoesPrincipais}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.actionsCarousel}
            renderItem={({ item }) => (
              <QuickActionsCards
                {...item}
                onPress={() => setSelectedAction(item.id)}
                selectCardPass={
                  selectedAction === item.id
                    ? selectedAction
                    : null
                }
              />
            )}
          />
        </View>

        {selectedAction === 'finance' ? (
          <View>
            <PaymentCardsCarousel
              key={`formas-pagamento-${formasPagamento.length}`}
              formas={formasPagamento}
            />

            <InteractiveCarousel
              onOpenSlider={handleOpenSlider}
              onMenuAtividades={abrirExtrato}
            />
          </View>
        ) : null}

        {selectedAction === 'routes' ? (
          <View>
            {(carregandoDados || erroDados) ? (
              <EstadoDados
                carregando={carregandoDados}
                erro={erroDados}
                onTentarDeNovo={recarregarTudo}
                temDados={
                  veiculosLista.length > 0 ||
                  rotasLista.length > 0 ||
                  andamentoLista.length > 0
                }
              />
            ) : null}

            {andamentoLista.length > 0 && !viagensUsandoCache ? (
              <ViagemAtualCard
                key={`viagens-${andamentoLista.length}-${viagemEmAndamento?.id || 'lista'}`}
                viagemSelecionada={viagemSelecionada}
                onSelectViagem={setViagemSelecionada}
                onOpenTripDetails={abrirDetalhesViagem}
                viagensIniciais={andamentoLista}
              />
            ) : (
              <View style={styles.tripCard}>
                <Text style={styles.tripTag}>
                  {rotaEmDestaque?.status === 'em_transito'
                    ? 'VIAGEM EM ANDAMENTO'
                    : rotaEmDestaque?.status === 'agendada'
                      ? 'VIAGEM AGENDADA'
                      : 'VIAGENS EM CURSO'}
                </Text>

                {rotaEmDestaque ? (
                  <>
                    <View style={styles.routeTimeline}>
                      <View style={styles.dotStart} />
                      <View style={styles.line} />
                      <View style={styles.dotEnd} />
                    </View>

                    <View style={styles.routeLabels}>
                      <View>
                        <Text style={styles.cityTitle}>
                          Origem
                        </Text>

                        <Text style={styles.cityName}>
                          {rotaEmDestaque.origem}
                        </Text>
                      </View>

                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.cityTitle}>
                          Destino
                        </Text>

                        <Text style={styles.cityName}>
                          {rotaEmDestaque.destino}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.divider} />

                    <View style={styles.licenseBox}>
                      <Text
                        style={[
                          styles.licenseText,
                          { flexShrink: 1 },
                        ]}
                        numberOfLines={1}
                      >
                        {modeloEmDestaque || 'Veículo'}
                      </Text>

                      <View style={styles.licenseDashedLine} />

                      <Text
                        style={styles.plateText}
                        numberOfLines={1}
                      >
                        {placaEmDestaque}
                      </Text>
                    </View>
                  </>
                ) : (
                  <Text style={styles.cityName}>
                    {viagensUsandoCache
                      ? 'Nenhuma viagem atribuída está disponível no cache offline. Conecte-se à internet para atualizar os dados.'
                      : 'Nenhuma viagem atribuída a você. Peça ao Gestor para associar uma rota e um veículo ao seu usuário.'}
                  </Text>
                )}
              </View>
            )}

            <RegistrarHodometroButton
              viagem={viagemSelecionadaAtiva}
              modoMotorista
              posicaoLocal={posicaoGps}
              erroRastreamento={erroGps}
              onMapInteractionChange={setMapaEmInteracao}
              onButtonPress={abrirViagens}
            />
          </View>
        ) : null}
      </ScrollView>

      <ValueSliderModal
        visible={isSliderVisible}
        actionType={actionType}
        amountValue={amountValue}
        setAmountValue={setAmountValue}
        isEditingAmount={isEditingAmount}
        setIsEditingAmount={setIsEditingAmount}
        slideAnim={slideAnim}
        onClose={handleCloseSlider}
        onNext={handleNextStep}
        formasPagamento={formasPagamento}
      />

      <BottomNavigation
        navigation={navigation}
        userRole={usuarioRole}
        usuario={usuarioAtual}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  scrollContent: {
    padding: 16,
    paddingBottom: 120,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    marginTop: 10,
  },

  greeting: {
    color: colors.textSecondary,
    fontSize: 14,
  },

  userName: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: 'bold',
  },

  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: '#374151',
  },

  avatarPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#1E1E22',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#3B56FF',
  },

  quickActionsContainer: {
    width: '100%',
    height: 200,
    flexDirection: 'column',
  },

  quickActionsTitle: {
    fontSize: 24,
    fontWeight: '400',
    paddingTop: 15,
    paddingLeft: 20,
    paddingBottom: 10,
    color: 'white',
  },

  actionsCarousel: {
    height: 120,
    padding: 10,
    gap: 15,
  },

  tripCard: {
    backgroundColor: colors.primaryBlue,
    borderRadius: 20,
    padding: 20,
    marginVertical: 8,
  },

  tripTag: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
  },

  routeTimeline: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 18,
    paddingHorizontal: 10,
  },

  dotStart: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    backgroundColor: colors.primaryBlue,
  },

  line: {
    flex: 1,
    height: 2,
    backgroundColor: '#FFFFFF',
  },

  dotEnd: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
  },

  routeLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },

  cityTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },

  cityName: {
    color: '#E0E0E0',
    fontSize: 12,
  },

  divider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    marginVertical: 16,
  },

  licenseBox: {
    backgroundColor: '#1D3BBD',
    borderRadius: 12,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  licenseText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },

  licenseDashedLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.3)',
    marginHorizontal: 10,
  },

  plateText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
});
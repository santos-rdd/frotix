import Text, { RobotoTextInput as TextInput } from '../../components/robotoText.js';
import React, { useState } from 'react';
import {
  View, TouchableOpacity, ScrollView, StyleSheet, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';

import BottomNavigation from '../../components/bottomNavigation/bottomNavigation.js';
import { colors } from '../../constants/theme.js';
import { STATUS_ROTA, formatarKm, formatarMoeda } from '../../constants/frota.js';
import { concluirViagem } from '../../services/frotix.js';
import { concluirViagemOffline } from '../../services/localDataService.js';
import { obterUsuarioLogado } from '../../services/api.js';
import { sincronizarPosicoesGpsDaViagem } from '../../services/rastreamentoGpsService.js';
import { validarHodometroFinal } from '../../services/odometerValidation.js';






export default function DetalhesRota({ navigation, route }) {
  const usuario = route?.params?.usuario;
  const motorista = Number(usuario?.role) === 4;
  const rota = route?.params?.rota;
  const editavel = !motorista && rota?.status === 'agendada';
  const [hodometroFinal, setHodometroFinal] = useState(rota?.hodometroFinal ? String(rota.hodometroFinal) : '');
  const [salvando, setSalvando] = useState(false);

  if (!rota) {
    return (
      <View style={[styles.container, styles.centro]}>
        <Text style={styles.textoClaro}>Rota não encontrada.</Text>
      </View>
    );
  }

  const status = STATUS_ROTA[rota.status];
  const inicial = rota.hodometroInicial == null ? null : Number(rota.hodometroInicial);
  const final = hodometroFinal ? Number(hodometroFinal) : null;
  const total = inicial !== null && Number.isFinite(inicial) && final !== null && final > inicial
    ? final - inicial
    : null;

  const despesasDisponiveis = Array.isArray(rota.despesas);
  const despesas = despesasDisponiveis ? rota.despesas : [];
  const receita = rota.receita == null ? null : Number(rota.receita);
  const valoresDespesasValidos = despesas.every(
    (despesa) => despesa.valor != null && Number.isFinite(Number(despesa.valor))
  );
  const dadosFinanceirosValidos =
    despesasDisponiveis && Number.isFinite(receita) && valoresDespesasValidos;
  const custos = dadosFinanceirosValidos
    ? despesas.reduce((soma, despesa) => soma + Number(despesa.valor), 0)
    : null;
  const saldo = dadosFinanceirosValidos ? receita - custos : null;
  const margem = dadosFinanceirosValidos && receita > 0
    ? Math.round((saldo / receita) * 100)
    : null;


  const salvar = async (confirmarDistanciaElevada = false) => {
    const erroHodometro = inicial === null
      ? { mensagem: 'O hodômetro inicial da viagem está indisponível.' }
      : validarHodometroFinal(inicial, final, { confirmarDistanciaElevada });
    if (erroHodometro) {
      if (erroHodometro.confirmacaoNecessaria) {
        Alert.alert(
          'Confirmar distância da viagem',
          erroHodometro.mensagem,
          [
            { text: 'Corrigir', style: 'cancel' },
            { text: 'Confirmar', onPress: () => salvar(true) },
          ]
        );
        return;
      }
      Alert.alert(
        'Hodômetro final inválido',
        erroHodometro.mensagem
      );
      return;
    }
    if (salvando) return;
    setSalvando(true);
    try {
      const uLogado = await obterUsuarioLogado();
      const uId = uLogado?.id || uLogado?.sub || usuario?.id;
      if (uId) {
        const gps = await sincronizarPosicoesGpsDaViagem(uId, rota.id);
        if (!gps.sucesso && gps.pendentes > 0) {
          const erroConexao = /failed|network|conex|timeout|http_5\d\d/i.test(gps.erro || '');
          throw new Error(erroConexao
            ? 'Sem conexão com o servidor para sincronizar as posições da viagem.'
            : 'Não foi possível sincronizar as posições GPS antes de concluir a viagem.');
        }
      }
      await concluirViagem(rota.id, final, confirmarDistanciaElevada);
      Alert.alert('Rota concluída', `Total percorrido: ${total.toLocaleString('pt-BR')} km.`);
      navigation.goBack();
    } catch (e) {
      const msg = e?.message || '';
      const ehErroConexao = /conexão|internet|network|failed|timeout|servidor|econnrefused/i.test(msg);
      if (ehErroConexao) {
        try {
          const uLogado = await obterUsuarioLogado();
          const uId = uLogado?.id || uLogado?.sub || usuario?.id;
          if (uId) {
            await concluirViagemOffline(uId, rota.id, { hodometroFinal: final, confirmarDistanciaElevada });
            Alert.alert(
              'Conclusão salva no dispositivo',
              `Total percorrido: ${total.toLocaleString('pt-BR')} km.\nA conclusão foi salva localmente e será sincronizada assim que a internet voltar.`,
              [{ text: 'OK', onPress: () => navigation.goBack() }]
            );
            return;
          }
        } catch (erroConclusaoLocal) {
          console.error('Erro ao salvar conclusão de viagem offline:', erroConclusaoLocal);
          Alert.alert(
            'Não foi possível salvar offline',
            erroConclusaoLocal?.message || 'Falha ao gravar a conclusão no dispositivo.'
          );
          return;
        }
      }
      Alert.alert('Não foi possível salvar', e.message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.container} contentContainerStyle={styles.conteudo} keyboardShouldPersistTaps="handled">
          <View style={styles.topo}>
            <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}>
              <Feather name="chevron-left" size={28} color="#FFF" />
            </TouchableOpacity>
            <View style={[styles.selo, { backgroundColor: status.cor }]}>
              <Text style={styles.seloTexto}>{status.label}</Text>
            </View>
            <View style={styles.espaco} />
          </View>

          <Text style={styles.secao}>Hodômetro e Km totais</Text>
          <View style={styles.hodometros}>
            <View style={styles.caixaKm}>
              <Text style={styles.km}>
                {Number.isFinite(inicial) ? `${inicial.toLocaleString('pt-BR')} km` : '- km'}
              </Text>
            </View>
            <View style={[styles.caixaKm, editavel && styles.caixaEditavel]}>
              {editavel ? (
                <View style={styles.inputLinha}>
                  <TextInput
                    style={styles.inputKm}
                    value={hodometroFinal}
                    onChangeText={(t) => setHodometroFinal(t.replace(/\D/g, ''))}
                    keyboardType="numeric"
                    placeholder="-"
                    placeholderTextColor="#FFF"
                  />
                  <Text style={styles.km}> km</Text>
                </View>
              ) : (
                <Text style={styles.km}>
                  {rota.hodometroFinal ? `${rota.hodometroFinal.toLocaleString('pt-BR')} km` : '- km'}
                </Text>
              )}
            </View>
          </View>
          <View style={styles.total}>
            <Text style={styles.totalTexto}>
              TOTAL: {total !== null ? `${total.toLocaleString('pt-BR')} KM` : '- KM'}
            </Text>
          </View>

          {rota.distanciaPrevistaKm ? (
            <View style={styles.caixaPrevista}>
              <MaterialCommunityIcons name="map-marker-distance" size={18} color="#93C5FD" />
              <Text style={styles.textoPrevista}>
                Distância prevista: ~{formatarKm(rota.distanciaPrevistaKm)} (estimativa rodoviária)
              </Text>
            </View>
          ) : null}

          <View style={styles.datas}>
            {[
              { rotulo: 'Data inicial', valor: rota.dataInicial },
              { rotulo: 'Data final', valor: rota.dataFinal },
            ].map((d) => (
              <View key={d.rotulo} style={styles.data}>
                <MaterialCommunityIcons name="calendar-blank-outline" size={24} color="#FFF" />
                <View style={styles.dataTextos}>
                  <Text style={styles.dataRotulo}>{d.rotulo}</Text>
                  <Text style={styles.dataValor}>{d.valor || '--/--/----'}</Text>
                </View>
              </View>
            ))}
          </View>

          {editavel ? (
            <TouchableOpacity style={styles.salvar} onPress={salvar} disabled={salvando}>
              <Text style={styles.salvarTexto}>Salvar</Text>
            </TouchableOpacity>
          ) : null}

          {!motorista ? (
            <>
              <Text style={styles.secao}>Despesas Associadas</Text>
              <View style={styles.despesas}>
                {!despesasDisponiveis ? (
                  <Text style={styles.vazio}>Dados de despesas indisponíveis para esta viagem.</Text>
                ) : despesas.length === 0 ? (
                  <Text style={styles.vazio}>Nenhuma despesa registrada.</Text>
                ) : (
                  despesas.map((d) => (
                    <View key={d.id} style={styles.despesa}>
                      <Feather name="file-text" size={18} color="#FFF" />
                      <View>
                        <Text style={styles.despesaTitulo}>
                          {d.descricao} - {
                            d.valor != null && Number.isFinite(Number(d.valor))
                              ? formatarMoeda(Number(d.valor))
                              : 'Valor indisponível'
                          }
                        </Text>
                        <Text style={styles.despesaSub}>{d.comprovante}</Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </>
          ) : null}

          {!editavel && !motorista ? (
            <>
              <Text style={[styles.secao, styles.secaoRentabilidade]}>Rentabilidade</Text>
              {dadosFinanceirosValidos ? (
                <View style={styles.rentabilidade}>
                  <Text style={styles.rentTitulo}>Rentabilidade da Viagem</Text>
                  <Text style={styles.rentLinha}>Receita: {formatarMoeda(receita)}</Text>
                  <Text style={styles.rentLinha}>Custos: {formatarMoeda(custos)}</Text>
                  <View style={styles.rentDivisor} />
                  <Text style={styles.rentSaldo}>SALDO LÍQUIDO: {formatarMoeda(saldo)}</Text>
                  <Text style={styles.rentLinha}>({margem}%) Margem</Text>
                </View>
              ) : (
                <Text style={styles.vazio}>Dados financeiros indisponíveis para esta viagem.</Text>
              )}
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <BottomNavigation navigation={navigation} userRole={usuario?.role} usuario={usuario} />
    </>
  );
}

const caixaBase = {
  backgroundColor: '#3A3A3A',
  borderWidth: 1,
  borderColor: '#BDBDBD',
  borderRadius: 8,
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: colors.background },
  centro: { justifyContent: 'center', alignItems: 'center' },
  textoClaro: { color: '#FFF' },
  conteudo: { paddingBottom: 150, paddingHorizontal: 16 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 50 },
  espaco: { width: 28 },
  selo: { borderRadius: 8, paddingHorizontal: 18, paddingVertical: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  seloTexto: { color: '#FFF', fontSize: 13 },
  secao: { color: '#FFF', fontSize: 22, marginTop: 28, marginBottom: 14 },
  secaoRentabilidade: { marginTop: 48 },
  hodometros: { flexDirection: 'row', gap: 8, zIndex: 1 },
  caixaKm: { ...caixaBase, flex: 1, height: 64, justifyContent: 'center', alignItems: 'center' },
  caixaEditavel: { borderColor: colors.primaryBlue },
  inputLinha: { flexDirection: 'row', alignItems: 'center' },
  inputKm: { color: '#FFF', fontSize: 22, minWidth: 40, textAlign: 'right', paddingVertical: 0 },
  km: { color: '#FFF', fontSize: 22 },
  total: {
    borderWidth: 1,
    borderColor: '#BDBDBD',
    borderTopWidth: 0,
    borderRadius: 8,
    marginTop: -8,
    paddingTop: 22,
    paddingBottom: 18,
    alignItems: 'center',
  },
  totalTexto: { color: colors.primaryBlue, fontSize: 22, fontWeight: '600' },
  caixaPrevista: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(147, 197, 253, 0.3)',
  },
  textoPrevista: { color: '#93C5FD', fontSize: 13, fontWeight: '500' },
  datas: { flexDirection: 'row', gap: 8, marginTop: 20, paddingHorizontal: 16 },
  data: { ...caixaBase, flex: 1, flexDirection: 'row', alignItems: 'center', padding: 10, gap: 6 },
  dataTextos: { flex: 1 },
  dataRotulo: { color: '#FFF', fontSize: 12 },
  dataValor: { color: '#AAA', fontSize: 10 },
  salvar: {
    backgroundColor: '#F2F2F7',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 24,
    marginHorizontal: 12,
  },
  salvarTexto: { color: '#121212', fontSize: 16, fontWeight: '600' },
  despesas: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  despesa: { ...caixaBase, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 10 },
  despesaTitulo: { color: '#FFF', fontSize: 12 },
  despesaSub: { color: '#AAA', fontSize: 10 },
  vazio: { color: colors.textMuted },
  rentabilidade: { backgroundColor: colors.primaryBlue, borderRadius: 8, padding: 16 },
  rentTitulo: { color: '#FFF', fontSize: 14, fontWeight: '600', marginBottom: 8 },
  rentLinha: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  rentDivisor: { height: 1, backgroundColor: '#FFF', marginVertical: 8 },
  rentSaldo: { color: '#FFF', fontSize: 13, fontWeight: '700' },
});

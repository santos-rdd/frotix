import Text from '../../components/robotoText.js';
import React, { useCallback, useState, useEffect } from 'react';
import { View, ScrollView, TouchableOpacity, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';

import ScreenHeader from '../../components/screenHeader/screenHeader.js';
import VoltarButton from '../../components/voltarButton/voltarButton.js';
import BottomNavigation from '../../components/bottomNavigation/bottomNavigation.js';
import { colors } from '../../constants/theme.js';
import { STATUS_ROTA, formatarKm, formatarMoeda } from '../../constants/frota.js';
import { relatorio as buscarRelatorio } from '../../services/frotix.js';
import { gerarCsv, gerarHtml } from '../../services/relatorioExport.js';
import useDados from '../../hooks/useDados.js';
import EstadoDados from '../../components/estadoDados/estadoDados.js';

const PERIODOS = [
  { id: '30', label: 'Últimos 30 dias', dias: 30 },
  { id: '90', label: 'Últimos 90 dias', dias: 90 },
  { id: 'tudo', label: 'Tudo', dias: null },
];


const RELATORIO_VAZIO = {
  rotasPeriodo: [], manutencoesPeriodo: [], receita: 0, despesasViagem: 0, custoManutencao: 0,
  despesas: 0, saldo: 0, margem: 0, kmRodados: 0, custoKm: 0, porStatus: [], ranking: [],
};


const completarStatus = (porStatus) =>
  porStatus.map((s) => ({ ...s, label: STATUS_ROTA[s.id]?.label || s.id, cor: STATUS_ROTA[s.id]?.cor || '#888' }));


const nomeArquivo = (extensao) => `relatorio-frotix-${new Date().toISOString().slice(0, 10)}.${extensao}`;


export default function Relatorios({ navigation, route }) {
  const usuario = route?.params?.usuario;
  const [periodo, setPeriodo] = useState(route?.params?.periodoInicial || '30');
  const [exportando, setExportando] = useState(null);

  useEffect(() => {
    if (route?.params?.periodoInicial) {
      setPeriodo(route.params.periodoInicial);
    }
  }, [route?.params?.periodoInicial]);

  const periodoAtual = PERIODOS.find((p) => p.id === periodo);


  const carregar = useCallback(() => buscarRelatorio(periodoAtual.dias), [periodoAtual.dias]);
  const { dados, carregando, erro, recarregar } = useDados(carregar);
  const rel = dados ? { ...dados, porStatus: completarStatus(dados.porStatus) } : RELATORIO_VAZIO;

  const trocarPeriodo = (id) => {
    if (id === periodo) return;
    setPeriodo(id);
  };

  const compartilhar = async (uri, mimeType, UTI) => {
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Arquivo gerado', `O compartilhamento não está disponível neste aparelho.\n${uri}`);
      return;
    }
    await Sharing.shareAsync(uri, { mimeType, UTI, dialogTitle: 'Exportar relatório' });
  };

  const exportarPdf = async () => {
    setExportando('pdf');
    try {
      const { uri } = await Print.printToFileAsync({ html: gerarHtml(rel, periodoAtual.label) });

      let arquivoFinal = uri;
      try {
        const destino = new File(Paths.cache, nomeArquivo('pdf'));
        if (destino.exists) destino.delete();
        new File(uri).move(destino);
        arquivoFinal = destino.uri;
      } catch (e) {
        console.warn('Não foi possível renomear o PDF:', e?.message || e);
      }
      await compartilhar(arquivoFinal, 'application/pdf', 'com.adobe.pdf');
    } catch (erro) {
      Alert.alert('Erro', `Não foi possível gerar o PDF: ${erro.message || erro}`);
    } finally {
      setExportando(null);
    }
  };

  const exportarExcel = async () => {
    setExportando('excel');
    try {
      const arquivo = new File(Paths.cache, nomeArquivo('csv'));
      if (arquivo.exists) arquivo.delete();
      arquivo.create();
      arquivo.write(gerarCsv(rel, periodoAtual.label));
      await compartilhar(arquivo.uri, 'text/csv', 'public.comma-separated-values-text');
    } catch (erro) {
      Alert.alert('Erro', `Não foi possível gerar a planilha: ${erro.message || erro}`);
    } finally {
      setExportando(null);
    }
  };

  const maiorStatus = Math.max(1, ...rel.porStatus.map((s) => s.total));

  return (
    <>
      <ScrollView style={styles.container} contentContainerStyle={styles.conteudo}>
        <ScreenHeader usuario={usuario} titulo="Relatórios" />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {PERIODOS.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={[styles.chip, periodo === p.id && styles.chipAtivo]}
              onPress={() => trocarPeriodo(p.id)}
            >
              <Text style={styles.chipTexto}>{p.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <EstadoDados carregando={carregando} erro={erro} onTentarDeNovo={recarregar} temDados={false} />

        <Text style={styles.secao}>Financeiro</Text>
        <View style={styles.cardAzul}>
          <Text style={styles.cardAzulTitulo}>Saldo líquido</Text>
          <Text style={styles.saldo}>{formatarMoeda(rel.saldo)}</Text>
          <Text style={styles.margem}>{rel.margem}% de margem</Text>
          <View style={styles.divisor} />
          <View style={styles.linha}>
            <Text style={styles.cardAzulTexto}>Receita</Text>
            <Text style={styles.cardAzulTexto}>{formatarMoeda(rel.receita)}</Text>
          </View>
          <View style={styles.linha}>
            <Text style={styles.cardAzulTexto}>Despesas lançadas</Text>
            <Text style={styles.cardAzulTexto}>{formatarMoeda(rel.despesasViagem)}</Text>
          </View>
          <View style={styles.linha}>
            <Text style={styles.cardAzulTexto}>Manutenção</Text>
            <Text style={styles.cardAzulTexto}>{formatarMoeda(rel.custoManutencao)}</Text>
          </View>
        </View>

        <Text style={styles.secao}>Operacional</Text>
        <View style={styles.metricas}>
          <View style={styles.metrica}>
            <Text style={styles.metricaValor}>{Math.round(rel.kmRodados).toLocaleString('pt-BR')}</Text>
            <Text style={styles.metricaRotulo}>km rodados</Text>
          </View>
          <View style={styles.metrica}>
            <Text style={styles.metricaValor}>{formatarMoeda(rel.custoKm)}</Text>
            <Text style={styles.metricaRotulo}>custo por km</Text>
          </View>
          <View style={styles.metrica}>
            <Text style={styles.metricaValor}>{rel.rotasPeriodo.length}</Text>
            <Text style={styles.metricaRotulo}>rotas</Text>
          </View>
        </View>

        <View style={styles.cardEscuro}>
          <Text style={styles.cardEscuroTitulo}>Rotas por status</Text>
          {rel.porStatus.map((s) => (
            <View key={s.id} style={styles.barraLinha}>
              <Text style={styles.barraRotulo}>{s.label}</Text>
              <View style={styles.barraFundo}>
                <View style={[styles.barra, { width: `${(s.total / maiorStatus) * 100}%`, backgroundColor: s.cor }]} />
              </View>
              <Text style={styles.barraValor}>{s.total}</Text>
            </View>
          ))}
        </View>

        <View style={styles.cardEscuro}>
          <Text style={styles.cardEscuroTitulo}>Ranking de eficiência</Text>
          {rel.ranking.map((v, i) => (
            <View key={v.id} style={styles.rankingLinha}>
              <Text style={styles.rankingPosicao}>{i + 1}º</Text>
              <View style={styles.flex}>
                <Text style={styles.rankingModelo}>{v.modelo}</Text>
                <Text style={styles.rankingPlaca}>{v.placa}</Text>
              </View>
              <Text style={styles.rankingCusto}>{formatarMoeda(v.custoKm)} / km</Text>
            </View>
          ))}
        </View>

        <Text style={styles.secao}>Exportar</Text>
        <View style={styles.exportar}>
          <TouchableOpacity style={[styles.botaoExportar, styles.botaoPdf]} onPress={exportarPdf} disabled={!!exportando}>
            {exportando === 'pdf' ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <>
                <MaterialCommunityIcons name="file-pdf-box" size={22} color="#FFF" />
                <Text style={styles.botaoExportarTexto}>PDF</Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={[styles.botaoExportar, styles.botaoExcel]} onPress={exportarExcel} disabled={!!exportando}>
            {exportando === 'excel' ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <>
                <MaterialCommunityIcons name="microsoft-excel" size={22} color="#FFF" />
                <Text style={styles.botaoExportarTexto}>Excel</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
        <View style={styles.aviso}>
          <Feather name="info" size={14} color={colors.textMuted} />
          <Text style={styles.avisoTexto}>A planilha é gerada em CSV, que abre direto no Excel.</Text>
        </View>

        <VoltarButton navigation={navigation} />
      </ScrollView>

      <BottomNavigation navigation={navigation} userRole={usuario?.role} usuario={usuario} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: colors.background },
  conteudo: { paddingBottom: 150 },
  chips: { paddingHorizontal: 18, gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: colors.primaryBlue,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipAtivo: { backgroundColor: colors.primaryBlue },
  chipTexto: { color: '#FFF', fontSize: 12 },
  secao: { color: '#FFF', fontSize: 18, paddingHorizontal: 18, marginTop: 24, marginBottom: 10 },
  cardAzul: { backgroundColor: colors.cardBlue, borderRadius: 16, padding: 20, marginHorizontal: 18 },
  cardAzulTitulo: { color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  saldo: { color: '#FFF', fontSize: 30, fontWeight: '700', marginTop: 4 },
  margem: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  divisor: { height: 1, backgroundColor: 'rgba(255,255,255,0.3)', marginVertical: 12 },
  linha: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  cardAzulTexto: { color: '#FFF', fontSize: 13 },
  metricas: { flexDirection: 'row', gap: 10, paddingHorizontal: 18 },
  metrica: {
    flex: 1,
    backgroundColor: '#E5E7EB',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  metricaValor: { color: '#121212', fontSize: 15, fontWeight: '700' },
  metricaRotulo: { color: '#444', fontSize: 11, marginTop: 2 },
  cardEscuro: { backgroundColor: colors.cardBg, borderRadius: 16, padding: 16, marginHorizontal: 18, marginTop: 14 },
  cardEscuroTitulo: { color: '#FFF', fontSize: 15, marginBottom: 12 },
  barraLinha: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 10 },
  barraRotulo: { color: '#CCC', fontSize: 12, width: 82 },
  barraFundo: { flex: 1, height: 10, backgroundColor: '#2A2A2A', borderRadius: 5, overflow: 'hidden' },
  barra: { height: 10, borderRadius: 5 },
  barraValor: { color: '#FFF', fontSize: 12, width: 20, textAlign: 'right' },
  rankingLinha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  rankingPosicao: { color: colors.primaryBlue, fontSize: 16, fontWeight: '700', width: 28 },
  rankingModelo: { color: '#FFF', fontSize: 14 },
  rankingPlaca: { color: '#888', fontSize: 11 },
  rankingCusto: { color: '#FFF', fontSize: 13 },
  exportar: { flexDirection: 'row', gap: 12, paddingHorizontal: 18 },
  botaoExportar: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  botaoPdf: { backgroundColor: '#B71C1C' },
  botaoExcel: { backgroundColor: '#1E7E45' },
  botaoExportarTexto: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  aviso: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, marginTop: 10 },
  avisoTexto: { color: colors.textMuted, fontSize: 12, flex: 1 },
});
